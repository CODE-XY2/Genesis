import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import { Worker, type Job } from "bullmq";
import { and, eq, sql } from "drizzle-orm";
import {
  backgroundJobs,
  runtimeLeases,
  type GenesisDb,
} from "@genesis/database";
import { GLOBAL_INFERENCE_CONCURRENCY } from "@genesis/shared";
import {
  GLOBAL_INFERENCE_QUEUE_NAME,
  type BackgroundJobPayload,
  type GenesisQueueSystem,
} from "./scheduler.js";

export const GLOBAL_LOCAL_INFERENCE_LEASE_KEY = "global:local_inference_slot";

export interface LeaseHandle {
  resourceKey: string;
  holder: string;
  fencingToken: number;
}

export interface InferenceTimelineEvent {
  jobKey: string;
  kind: "agent_turn" | "embedding" | "summarisation" | "transcription";
  fencingToken: number;
  startedAtMs: number;
  finishedAtMs: number;
  activeDuringWindow: number;
}

export interface SerializedInferenceWorkOptions {
  projectId?: string | null;
  jobType: string;
  kind: InferenceTimelineEvent["kind"];
  ttlMs?: number;
  waitTimeoutMs?: number;
  data?: Record<string, unknown>;
}

/**
 * Enforces strictly ONE concurrent local model inference across all users, projects, agents,
 * embeddings, summarisations, and future transcription/vision workers.
 * Combines BullMQ Worker(concurrency=1) with PostgreSQL distributed lease fencing & heartbeats.
 */
export class GlobalInferenceScheduler {
  private worker: Worker<BackgroundJobPayload> | null = null;
  private readonly handlers = new Map<string, (payload: BackgroundJobPayload, lease: LeaseHandle) => Promise<Record<string, unknown>>>();
  private inProcessActive = 0;
  private maxObservedConcurrent = 0;
  private readonly timeline: InferenceTimelineEvent[] = [];
  private readonly leaseStorage = new AsyncLocalStorage<LeaseHandle>();
  private closed = false;

  constructor(
    private readonly db: GenesisDb,
    private readonly queues: GenesisQueueSystem,
    private readonly instanceId = `worker-${process.pid}-${crypto.randomBytes(4).toString("hex")}`,
  ) {
    if (GLOBAL_INFERENCE_CONCURRENCY !== 1) {
      throw new Error(`Invariant violation: GLOBAL_INFERENCE_CONCURRENCY must be 1, got ${GLOBAL_INFERENCE_CONCURRENCY}`);
    }
  }

  public startWorker(): void {
    if (this.worker) return;
    this.worker = new Worker<BackgroundJobPayload>(
      GLOBAL_INFERENCE_QUEUE_NAME,
      async (job: Job<BackgroundJobPayload>) => {
        const handler = this.handlers.get(job.data.jobType);
        if (!handler) {
          throw new Error(`No global inference handler registered for jobType=${job.data.jobType}`);
        }
        const ttlMs = typeof job.data.data?.ttlMs === "number" ? job.data.data.ttlMs : 60_000;
        const kind = (job.data.data?.kind as InferenceTimelineEvent["kind"] | undefined) ?? "agent_turn";

        const result = await this.runWithGlobalInferenceLease(
          {
            holder: `${this.instanceId}:job:${String(job.id)}`,
            kind,
            jobKey: `${job.data.jobType}:${String(job.id)}`,
            ttlMs,
          },
          async (lease) => handler(job.data, lease),
        );

        await this.db
          .update(backgroundJobs)
          .set({
            status: "completed",
            attemptsMade: job.attemptsMade + 1,
            resultJson: result,
            completedAt: new Date(),
          })
          .where(
            and(
              eq(backgroundJobs.queueName, GLOBAL_INFERENCE_QUEUE_NAME),
              eq(backgroundJobs.bullmqJobId, String(job.id)),
            ),
          )
          .catch(() => undefined);

        return result;
      },
      {
        connection: this.queues.workerRedis,
        prefix: "genesis",
        concurrency: GLOBAL_INFERENCE_CONCURRENCY,
      },
    );

    this.worker.on("failed", (job, err) => {
      if (!job) return;
      void this.db
        .update(backgroundJobs)
        .set({
          status: "failed",
          attemptsMade: job.attemptsMade,
          errorMessage: err.message,
        })
        .where(
          and(
            eq(backgroundJobs.queueName, GLOBAL_INFERENCE_QUEUE_NAME),
            eq(backgroundJobs.bullmqJobId, String(job.id)),
          ),
        )
        .catch(() => undefined);
    });
  }

  public registerHandler(
    jobType: string,
    handler: (payload: BackgroundJobPayload, lease: LeaseHandle) => Promise<Record<string, unknown>>,
  ): void {
    this.handlers.set(jobType, handler);
  }

  /**
   * Acquires the single PostgreSQL distributed lease with fencing token.
   * Only steals an existing row if `expires_at <= NOW()` (stale-lease crash recovery).
   */
  public async tryAcquireLease(holder: string, ttlMs = 60_000): Promise<LeaseHandle | null> {
    const expiresAt = new Date(Date.now() + ttlMs);
    const acquired = await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(90421001)`);
      const existing = await tx
        .select()
        .from(runtimeLeases)
        .where(eq(runtimeLeases.resourceKey, GLOBAL_LOCAL_INFERENCE_LEASE_KEY))
        .limit(1);

      const now = new Date();
      if (!existing[0]) {
        const [inserted] = await tx
          .insert(runtimeLeases)
          .values({
            resourceKey: GLOBAL_LOCAL_INFERENCE_LEASE_KEY,
            holder,
            fencingToken: 1,
            acquiredAt: now,
            expiresAt,
          })
          .returning();
        return inserted!;
      }

      if (existing[0].expiresAt > now) {
        return null;
      }

      const nextToken = existing[0].fencingToken + 1;
      const [updated] = await tx
        .update(runtimeLeases)
        .set({
          holder,
          fencingToken: nextToken,
          acquiredAt: now,
          expiresAt,
        })
        .where(
          and(
            eq(runtimeLeases.resourceKey, GLOBAL_LOCAL_INFERENCE_LEASE_KEY),
            eq(runtimeLeases.fencingToken, existing[0].fencingToken),
          ),
        )
        .returning();
      return updated ?? null;
    });

    if (!acquired) return null;
    return {
      resourceKey: acquired.resourceKey,
      holder: acquired.holder,
      fencingToken: acquired.fencingToken,
    };
  }

  public async renewLease(lease: LeaseHandle, ttlMs = 60_000): Promise<boolean> {
    const nextExpiry = new Date(Date.now() + ttlMs);
    const updated = await this.db
      .update(runtimeLeases)
      .set({ expiresAt: nextExpiry })
      .where(
        and(
          eq(runtimeLeases.resourceKey, lease.resourceKey),
          eq(runtimeLeases.holder, lease.holder),
          eq(runtimeLeases.fencingToken, lease.fencingToken),
        ),
      )
      .returning({ fencingToken: runtimeLeases.fencingToken });
    return updated.length > 0;
  }

  public async releaseLease(lease: LeaseHandle): Promise<boolean> {
    const released = await this.db
      .update(runtimeLeases)
      .set({ expiresAt: new Date(0) })
      .where(
        and(
          eq(runtimeLeases.resourceKey, lease.resourceKey),
          eq(runtimeLeases.holder, lease.holder),
          eq(runtimeLeases.fencingToken, lease.fencingToken),
        ),
      )
      .returning({ fencingToken: runtimeLeases.fencingToken });
    return released.length > 0;
  }

  public async inspectActiveLease(): Promise<{
    held: boolean;
    holder: string | null;
    fencingToken: number | null;
    expiresAt: Date | null;
  }> {
    const rows = await this.db
      .select()
      .from(runtimeLeases)
      .where(eq(runtimeLeases.resourceKey, GLOBAL_LOCAL_INFERENCE_LEASE_KEY))
      .limit(1);
    const row = rows[0];
    if (!row) return { held: false, holder: null, fencingToken: null, expiresAt: null };
    return {
      held: row.expiresAt > new Date(),
      holder: row.holder,
      fencingToken: row.fencingToken,
      expiresAt: row.expiresAt,
    };
  }

  /**
   * Acquires the single global lease (waiting cleanly for stale/held slots up to waitTimeoutMs),
   * maintains heartbeat renewal for the full turn/inference duration, and releases idempotently.
   */
  public async runWithGlobalInferenceLease<T>(
    options: {
      holder?: string;
      kind: InferenceTimelineEvent["kind"];
      jobKey: string;
      ttlMs?: number;
      waitTimeoutMs?: number;
    },
    workFn: (lease: LeaseHandle) => Promise<T>,
  ): Promise<T> {
    const ttlMs = options.ttlMs ?? 60_000;
    const waitTimeoutMs = options.waitTimeoutMs ?? 120_000;
    const holder = options.holder ?? `${this.instanceId}:${options.jobKey}:${crypto.randomBytes(3).toString("hex")}`;
    const deadline = Date.now() + waitTimeoutMs;

    let lease: LeaseHandle | null = null;
    while (!lease) {
      lease = await this.tryAcquireLease(holder, ttlMs);
      if (lease) break;
      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting for global local inference lease (${holder}).`);
      }
      await new Promise((r) => setTimeout(r, 75));
    }

    const heartbeatMs = Math.max(250, Math.floor(ttlMs / 3));
    const timer = setInterval(() => {
      void this.renewLease(lease!, ttlMs).catch(() => undefined);
    }, heartbeatMs);

    const startedAtMs = Date.now();
    this.inProcessActive += 1;
    if (this.inProcessActive > this.maxObservedConcurrent) {
      this.maxObservedConcurrent = this.inProcessActive;
    }

    try {
      return await this.leaseStorage.run(lease, () => workFn(lease));
    } finally {
      const finishedAtMs = Date.now();
      this.timeline.push({
        jobKey: options.jobKey,
        kind: options.kind,
        fencingToken: lease.fencingToken,
        startedAtMs,
        finishedAtMs,
        activeDuringWindow: this.inProcessActive,
      });
      this.inProcessActive = Math.max(0, this.inProcessActive - 1);
      clearInterval(timer);
      await this.releaseLease(lease).catch(() => undefined);
    }
  }

  /**
   * Executes an Ollama embedding call strictly inside the global single-inference scheduler.
   * Never bypasses concurrency=1 or global lease.
   */
  public async embedTextSerialized(options: {
    ollamaBaseUrl: string;
    modelTag: string;
    input: string;
    projectId?: string | null;
    waitTimeoutMs?: number;
  }): Promise<{ model: string; dimension: number; vector: number[]; fencingToken: number }> {
    const endpoint = `${options.ollamaBaseUrl.replace(/\/+$/, "")}/api/embed`;
    return this.runWithGlobalInferenceLease(
      {
        kind: "embedding",
        jobKey: `embed:${options.projectId ?? "global"}`,
        ttlMs: 30_000,
        waitTimeoutMs: options.waitTimeoutMs ?? 120_000,
      },
      async (lease) => {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model: options.modelTag, input: options.input }),
        });
        if (!res.ok) {
          throw new Error(`Ollama embedding failed with status ${res.status}`);
        }
        const json = (await res.json()) as { model?: string; embeddings?: number[][] };
        const vec = json.embeddings?.[0] ?? [];
        if (vec.length === 0) {
          throw new Error("Ollama embedding returned empty vector.");
        }
        return {
          model: json.model ?? options.modelTag,
          dimension: vec.length,
          vector: vec,
          fencingToken: lease.fencingToken,
        };
      },
    );
  }

  /**
   * Embeds a batch of chunks inside a SINGLE global inference lease so extraction workers
   * preserve strict concurrency=1 against chat turns and transcription.
   */
  public async embedTextsBatchSerialized(options: {
    ollamaBaseUrl: string;
    modelTag: string;
    inputs: string[];
    projectId?: string | null;
    waitTimeoutMs?: number;
  }): Promise<{ model: string; dimension: number; vectors: number[][]; fencingToken: number }> {
    if (options.inputs.length === 0) {
      return { model: options.modelTag, dimension: 0, vectors: [], fencingToken: 0 };
    }
    const endpoint = `${options.ollamaBaseUrl.replace(/\/+$/, "")}/api/embed`;
    return this.runWithGlobalInferenceLease(
      {
        kind: "embedding",
        jobKey: `embed-batch:${options.projectId ?? "global"}`,
        ttlMs: 60_000,
        waitTimeoutMs: options.waitTimeoutMs ?? 120_000,
      },
      async (lease) => {
        const vectors: number[][] = [];
        let modelName = options.modelTag;
        // Slice in groups of 16 texts to avoid huge payloads while holding 1 lease
        for (let i = 0; i < options.inputs.length; i += 16) {
          const slice = options.inputs.slice(i, i + 16);
          const res = await fetch(endpoint, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ model: options.modelTag, input: slice }),
          });
          if (!res.ok) {
            throw new Error(`Ollama batch embedding failed with status ${res.status}`);
          }
          const json = (await res.json()) as { model?: string; embeddings?: number[][] };
          if (json.model) modelName = json.model;
          const embs = json.embeddings ?? [];
          if (embs.length !== slice.length) {
            throw new Error(`Ollama batch embedding count mismatch (${embs.length} != ${slice.length})`);
          }
          for (const vec of embs) {
            if (!Array.isArray(vec) || vec.length === 0) {
              throw new Error("Ollama embedding returned empty vector in batch.");
            }
            vectors.push(vec);
          }
        }
        return {
          model: modelName,
          dimension: vectors[0]?.length ?? 0,
          vectors,
          fencingToken: lease.fencingToken,
        };
      },
    );
  }

  public async enqueueSerializedJob(options: SerializedInferenceWorkOptions): Promise<{
    dbJobId: string;
    bullmqJobId: string;
  }> {
    this.startWorker();
    const job = await this.queues.globalInferenceQueue.add(
      options.jobType,
      {
        projectId: options.projectId ?? null,
        jobType: options.jobType,
        isModelJob: true,
        data: {
          ...(options.data ?? {}),
          ttlMs: options.ttlMs ?? 60_000,
          kind: options.kind,
        },
      },
      {
        attempts: 2,
        backoff: { type: "exponential", delay: 500 },
      },
    );
    const bullmqJobId = String(job.id);
    const [row] = await this.db
      .insert(backgroundJobs)
      .values({
        queueName: GLOBAL_INFERENCE_QUEUE_NAME,
        bullmqJobId,
        projectId: options.projectId ?? null,
        jobType: options.jobType,
        isModelJob: true,
        status: "queued",
        payloadJson: options.data ?? {},
      })
      .returning({ id: backgroundJobs.id });

    return {
      dbJobId: row!.id,
      bullmqJobId,
    };
  }

  public isInActiveInferenceLease(): boolean {
    return this.leaseStorage.getStore() !== undefined || this.inProcessActive > 0;
  }

  public getActiveContextLease(): LeaseHandle | null {
    return this.leaseStorage.getStore() ?? null;
  }

  /**
   * Executes a local LLM summarisation / compaction call strictly inside GlobalInferenceScheduler.
   */
  public async summarizeTextSerialized(options: {
    ollamaBaseUrl: string;
    modelTag: string;
    prompt: string;
    systemPrompt?: string;
    projectId?: string | null;
    waitTimeoutMs?: number;
  }): Promise<{ summary: string; model: string; fencingToken: number }> {
    const endpoint = `${options.ollamaBaseUrl.replace(/\/+$/, "")}/api/chat`;
    return this.runWithGlobalInferenceLease(
      {
        kind: "summarisation",
        jobKey: `summarize:${options.projectId ?? "global"}`,
        ttlMs: 90_000,
        waitTimeoutMs: options.waitTimeoutMs ?? 120_000,
      },
      async (lease) => {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            model: options.modelTag,
            stream: false,
            think: false,
            options: { temperature: 0.2, num_predict: 512 },
            messages: [
              {
                role: "system",
                content:
                  options.systemPrompt ??
                  "You are a concise scientific research memory compactor. Output plain factual summary text without chain-of-thought.",
              },
              { role: "user", content: options.prompt },
            ],
          }),
          signal: AbortSignal.timeout(85_000),
        });
        if (!res.ok) {
          throw new Error(`Ollama summarisation failed with status ${res.status}`);
        }
        const json = (await res.json()) as {
          model?: string;
          message?: { content?: string };
        };
        const raw = (json.message?.content ?? "")
          .replace(/<think>[\s\S]*?<\/think>/gi, "")
          .trim();
        if (!raw) {
          throw new Error("Ollama summarisation returned empty summary.");
        }
        return {
          summary: raw,
          model: json.model ?? options.modelTag,
          fencingToken: lease.fencingToken,
        };
      },
    );
  }

  public getConcurrencyDiagnostics() {
    return {
      invariantConcurrency: GLOBAL_INFERENCE_CONCURRENCY,
      activeCount: this.inProcessActive,
      maxObservedConcurrent: this.maxObservedConcurrent,
      timeline: [...this.timeline],
    };
  }

  public async shutdown(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.worker) {
      await this.worker.close();
      this.worker = null;
    }
  }
}
