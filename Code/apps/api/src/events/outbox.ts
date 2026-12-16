import type { ProjectEventType } from "@genesis/contracts";
import {
  outboxRecords,
  projectEvents,
  type GenesisDb,
  type GenesisTx,
} from "@genesis/database";
import { redactSecrets } from "@genesis/shared";
import { and, asc, eq, gt, lt, sql } from "drizzle-orm";
import type { Redis } from "ioredis";
import { createRedisClient } from "../queues/redis.js";

export interface EmittedProjectEvent {
  id: string;
  projectId: string;
  runId: string | null;
  seqNo: number;
  eventVersion: number;
  eventType: string;
  payloadJson: Record<string, unknown>;
  createdAt: Date;
}

export function eventChannelForProject(projectId: string): string {
  return `genesis:project-events:${projectId}`;
}

/**
 * Persists a project event AND its transactional outbox record inside an active PostgreSQL transaction.
 * Uses a transaction-local advisory lock per project_id so `seq_no` ordering is gap-free and unique.
 */
export async function emitProjectEventTx(
  tx: GenesisTx,
  input: {
    projectId: string;
    runId?: string | null;
    eventType: ProjectEventType;
    idempotencyKey: string;
    payload: Record<string, unknown>;
  },
): Promise<EmittedProjectEvent> {
  const existing = await tx
    .select()
    .from(projectEvents)
    .where(
      and(
        eq(projectEvents.projectId, input.projectId),
        eq(projectEvents.idempotencyKey, input.idempotencyKey),
      ),
    )
    .limit(1);

  if (existing[0]) {
    return existing[0];
  }

  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.projectId}))`);

  const maxRows = await tx
    .select({ maxSeq: sql<string>`COALESCE(MAX(${projectEvents.seqNo}), 0)::text` })
    .from(projectEvents)
    .where(eq(projectEvents.projectId, input.projectId));

  const nextSeq = Number(maxRows[0]?.maxSeq ?? "0") + 1;
  const safePayload = redactSecrets(input.payload);

  const [inserted] = await tx
    .insert(projectEvents)
    .values({
      projectId: input.projectId,
      runId: input.runId ?? null,
      seqNo: nextSeq,
      eventVersion: 1,
      eventType: input.eventType,
      idempotencyKey: input.idempotencyKey,
      payloadJson: safePayload,
    })
    .returning();

  await tx.insert(outboxRecords).values({
    eventId: inserted!.id,
    projectId: input.projectId,
    status: "pending",
  });

  return inserted!;
}

/**
 * Retrieves ordered project events strictly for `projectId`, supporting numeric `Last-Event-ID`
 * (`seqNo`) or UUID event-id cursor replay.
 */
export async function listProjectEventsForReplay(
  db: GenesisDb,
  options: {
    projectId: string;
    lastEventId?: string | null;
    limit?: number;
  },
): Promise<EmittedProjectEvent[]> {
  let afterSeq = 0;

  if (options.lastEventId) {
    const trimmed = options.lastEventId.trim();
    if (/^\d+$/.test(trimmed)) {
      afterSeq = Number(trimmed);
    } else {
      const ref = await db
        .select({ seqNo: projectEvents.seqNo })
        .from(projectEvents)
        .where(
          and(
            eq(projectEvents.projectId, options.projectId),
            eq(projectEvents.id, trimmed),
          ),
        )
        .limit(1);
      if (ref[0]) {
        afterSeq = ref[0].seqNo;
      }
    }
  }

  return db
    .select()
    .from(projectEvents)
    .where(
      and(
        eq(projectEvents.projectId, options.projectId),
        gt(projectEvents.seqNo, afterSeq),
      ),
    )
    .orderBy(asc(projectEvents.seqNo))
    .limit(options.limit ?? 100);
}

/**
 * Publishes pending PostgreSQL outbox rows onto Redis Pub/Sub after commit,
 * then marks those outbox rows `dispatched` without deleting `orchestration.project_events`.
 */
export class OutboxRelay {
  public readonly pubRedis: Redis;
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private closed = false;

  constructor(
    private readonly db: GenesisDb,
    private readonly redisUrl: string,
  ) {
    this.pubRedis = createRedisClient(redisUrl);
  }

  public createSubscriber(): Redis {
    return createRedisClient(this.redisUrl);
  }

  public startPolling(intervalMs = 200): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.flushPendingOutbox().catch(() => undefined);
    }, intervalMs);
  }

  public async flushPendingOutbox(batchSize = 50): Promise<number> {
    if (this.closed || this.polling) return 0;
    this.polling = true;
    try {
      const pending = await this.db
        .select({
          outboxId: outboxRecords.id,
          attempts: outboxRecords.attempts,
          event: projectEvents,
        })
        .from(outboxRecords)
        .innerJoin(projectEvents, eq(outboxRecords.eventId, projectEvents.id))
        .where(eq(outboxRecords.status, "pending"))
        .orderBy(asc(projectEvents.seqNo))
        .limit(batchSize);

      let dispatchedCount = 0;
      for (const row of pending) {
        try {
          const message = JSON.stringify({
            id: row.event.id,
            seq_no: row.event.seqNo,
            event_version: row.event.eventVersion,
            project_id: row.event.projectId,
            run_id: row.event.runId,
            event_type: row.event.eventType,
            payload_json: row.event.payloadJson,
            created_at: row.event.createdAt.toISOString(),
          });
          await this.pubRedis.publish(eventChannelForProject(row.event.projectId), message);
          await this.db
            .update(outboxRecords)
            .set({
              status: "dispatched",
              attempts: row.attempts + 1,
              dispatchedAt: new Date(),
              lastError: null,
            })
            .where(eq(outboxRecords.id, row.outboxId));
          dispatchedCount += 1;
        } catch (err) {
          const nextAttempts = row.attempts + 1;
          await this.db
            .update(outboxRecords)
            .set({
              status: nextAttempts >= 5 ? "failed" : "pending",
              attempts: nextAttempts,
              lastError: err instanceof Error ? err.message : String(err),
            })
            .where(eq(outboxRecords.id, row.outboxId));
        }
      }
      return dispatchedCount;
    } finally {
      this.polling = false;
    }
  }

  public async purgeDispatchedOlderThan(hours: number): Promise<number> {
    const cutoff = new Date(Date.now() - hours * 3600 * 1000);
    const deleted = await this.db
      .delete(outboxRecords)
      .where(
        and(
          eq(outboxRecords.status, "dispatched"),
          lt(outboxRecords.dispatchedAt, cutoff),
        ),
      )
      .returning({ id: outboxRecords.id });
    return deleted.length;
  }

  public async shutdown(): Promise<void> {
    this.closed = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.pubRedis.quit();
  }
}
