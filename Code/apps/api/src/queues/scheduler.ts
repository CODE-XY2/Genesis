import { Queue, Worker, type Job } from "bullmq";
import { and, eq } from "drizzle-orm";
import { backgroundJobs, type GenesisDb } from "@genesis/database";
import { GLOBAL_INFERENCE_CONCURRENCY } from "@genesis/shared";
import type { Redis } from "ioredis";
import { createRedisClient } from "./redis.js";

export const GLOBAL_INFERENCE_QUEUE_NAME = "genesis-global-inference";
export const BACKGROUND_TASKS_QUEUE_NAME = "genesis-background-tasks";

export interface BackgroundJobPayload {
  projectId?: string | null;
  jobType: string;
  isModelJob?: boolean;
  data?: Record<string, unknown>;
}

export type BackgroundTaskHandler = (payload: BackgroundJobPayload, job: Job) => Promise<Record<string, unknown>>;

export class GenesisQueueSystem {
  public readonly queueRedis: Redis;
  public readonly workerRedis: Redis;
  public readonly backgroundQueue: Queue<BackgroundJobPayload>;
  public readonly globalInferenceQueue: Queue<BackgroundJobPayload>;
  public readonly backgroundWorker: Worker<BackgroundJobPayload>;
  private readonly handlers = new Map<string, BackgroundTaskHandler>();
  private closed = false;

  constructor(
    private readonly db: GenesisDb,
    redisUrl: string,
  ) {
    this.queueRedis = createRedisClient(redisUrl);
    this.workerRedis = createRedisClient(redisUrl);

    this.backgroundQueue = new Queue<BackgroundJobPayload>(BACKGROUND_TASKS_QUEUE_NAME, {
      connection: this.queueRedis,
      prefix: "genesis",
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 250,
        },
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    });

    // Global single-slot inference queue reserved for Stage 4 model scheduling (concurrency = 1).
    this.globalInferenceQueue = new Queue<BackgroundJobPayload>(GLOBAL_INFERENCE_QUEUE_NAME, {
      connection: this.queueRedis,
      prefix: "genesis",
      defaultJobOptions: {
        attempts: 2,
        backoff: {
          type: "exponential",
          delay: 500,
        },
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    });

    // Built-in deterministic Stage 2 smoke handler
    this.handlers.set("system.noop", async (payload) => ({
      acknowledged: true,
      jobType: payload.jobType,
      processedAt: new Date().toISOString(),
    }));

    this.backgroundWorker = new Worker<BackgroundJobPayload>(
      BACKGROUND_TASKS_QUEUE_NAME,
      async (job) => {
        if (job.data.isModelJob) {
          throw new Error("Model jobs must route strictly through global-inference scheduler (Stage 4).");
        }
        await this.updateDbJob(BACKGROUND_TASKS_QUEUE_NAME, String(job.id), {
          status: "active",
          attemptsMade: job.attemptsMade + 1,
        });

        const handler = this.handlers.get(job.data.jobType);
        if (!handler) {
          throw new Error(`No handler registered for jobType=${job.data.jobType}`);
        }
        const result = await handler(job.data, job);
        await this.updateDbJob(BACKGROUND_TASKS_QUEUE_NAME, String(job.id), {
          status: "completed",
          resultJson: result,
          completedAt: new Date(),
        });
        return result;
      },
      {
        connection: this.workerRedis,
        prefix: "genesis",
        concurrency: 4,
      },
    );

    this.backgroundWorker.on("failed", (job, err) => {
      if (!job) return;
      void this.updateDbJob(BACKGROUND_TASKS_QUEUE_NAME, String(job.id), {
        status: "failed",
        attemptsMade: job.attemptsMade,
        errorMessage: err.message,
      }).catch(() => undefined);
    });
  }

  public registerHandler(jobType: string, handler: BackgroundTaskHandler): void {
    this.handlers.set(jobType, handler);
  }

  public async enqueueBackgroundJob(
    payload: BackgroundJobPayload,
    options?: { attempts?: number; backoffDelayMs?: number },
  ): Promise<{ dbJobId: string; bullmqJobId: string }> {
    if (payload.isModelJob) {
      throw new Error(
        `Model execution jobs cannot bypass the global single-slot scheduler (GLOBAL_INFERENCE_CONCURRENCY=${GLOBAL_INFERENCE_CONCURRENCY}).`,
      );
    }

    const job = await this.backgroundQueue.add(payload.jobType, payload, {
      attempts: options?.attempts ?? 3,
      backoff: {
        type: "exponential",
        delay: options?.backoffDelayMs ?? 200,
      },
    });
    const bullmqJobId = String(job.id);

    const [row] = await this.db
      .insert(backgroundJobs)
      .values({
        queueName: BACKGROUND_TASKS_QUEUE_NAME,
        bullmqJobId,
        projectId: payload.projectId ?? null,
        jobType: payload.jobType,
        isModelJob: false,
        status: "queued",
        payloadJson: payload.data ?? {},
      })
      .returning({ id: backgroundJobs.id });

    return {
      dbJobId: row!.id,
      bullmqJobId,
    };
  }

  private async updateDbJob(
    queueName: string,
    bullmqJobId: string,
    patch: {
      status: "queued" | "active" | "completed" | "failed";
      attemptsMade?: number;
      resultJson?: Record<string, unknown>;
      errorMessage?: string;
      completedAt?: Date;
    },
  ): Promise<void> {
    await this.db
      .update(backgroundJobs)
      .set({
        status: patch.status,
        ...(patch.attemptsMade !== undefined ? { attemptsMade: patch.attemptsMade } : {}),
        ...(patch.resultJson !== undefined ? { resultJson: patch.resultJson } : {}),
        ...(patch.errorMessage !== undefined ? { errorMessage: patch.errorMessage } : {}),
        ...(patch.completedAt !== undefined ? { completedAt: patch.completedAt } : {}),
      })
      .where(
        and(
          eq(backgroundJobs.queueName, queueName),
          eq(backgroundJobs.bullmqJobId, bullmqJobId),
        ),
      );
  }

  public async getHealth(): Promise<{
    ok: boolean;
    globalInferenceConcurrencyInvariant: number;
    backgroundCounts: Record<string, number>;
    inferenceCounts: Record<string, number>;
  }> {
    const [backgroundCounts, inferenceCounts, pong] = await Promise.all([
      this.backgroundQueue.getJobCounts(),
      this.globalInferenceQueue.getJobCounts(),
      this.queueRedis.ping(),
    ]);
    return {
      ok: pong === "PONG" && this.backgroundWorker.isRunning(),
      globalInferenceConcurrencyInvariant: GLOBAL_INFERENCE_CONCURRENCY,
      backgroundCounts,
      inferenceCounts,
    };
  }

  public async shutdown(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.backgroundWorker.close();
    await this.backgroundQueue.close();
    await this.globalInferenceQueue.close();
    await this.workerRedis.quit();
    await this.queueRedis.quit();
  }
}
