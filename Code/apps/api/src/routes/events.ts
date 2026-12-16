import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { PaginationQuerySchema } from "@genesis/contracts";
import {
  eventChannelForProject,
  listProjectEventsForReplay,
} from "../events/outbox.js";
import { getRequestId, jsonSuccess } from "../lib/responses.js";
import { parseQueryParams, parseUuidParam } from "../lib/validate.js";
import { getAuthenticatedActor } from "../middleware/auth.js";
import type { Stage2Runtime } from "../runtime.js";
import { resolveAndAuthorizeProjectAccess } from "../services/rbac.js";

export function createEventRoutes(runtime: Stage2Runtime): Hono {
  const router = new Hono();

  router.get("/projects/:id/events/history", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const page = parseQueryParams(c, PaginationQuerySchema);
    const lastEventId = c.req.query("lastEventId") ?? c.req.header("last-event-id");

    await resolveAndAuthorizeProjectAccess(runtime.db, {
      userId: actor.userId,
      projectId,
      requiredPermission: "view_project",
      requestId: getRequestId(c),
    });

    const events = await listProjectEventsForReplay(runtime.db, {
      projectId,
      lastEventId,
      limit: page.limit,
    });

    return jsonSuccess(c, { items: events });
  });

  router.get("/projects/:id/events", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const lastEventId = c.req.header("last-event-id") ?? c.req.query("lastEventId");

    await resolveAndAuthorizeProjectAccess(runtime.db, {
      userId: actor.userId,
      projectId,
      requiredPermission: "view_project",
      requestId: getRequestId(c),
    });

    return streamSSE(c, async (stream) => {
      let lastDeliveredSeq = 0;
      const subscriber = runtime.outbox.createSubscriber();
      const channel = eventChannelForProject(projectId);
      let closed = false;
      let heartbeatTimer: ReturnType<typeof setInterval> | undefined;

      const sendFormatted = async (evt: {
        id: string;
        seq_no: number;
        event_version: number;
        project_id: string;
        run_id: string | null;
        event_type: string;
        payload_json: Record<string, unknown>;
        created_at: string;
      }) => {
        if (closed || evt.seq_no <= lastDeliveredSeq) return;
        lastDeliveredSeq = evt.seq_no;
        await stream.writeSSE({
          id: String(evt.seq_no),
          event: evt.event_type,
          data: JSON.stringify(evt),
        });
      };

      const cleanup = async () => {
        if (closed) return;
        closed = true;
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = undefined;
        }
        await subscriber.unsubscribe(channel).catch(() => undefined);
        await subscriber.quit().catch(() => undefined);
      };

      stream.onAbort(() => {
        void cleanup();
      });

      const pendingMessages: string[] = [];
      let replayDone = false;

      subscriber.on("message", (_ch, raw) => {
        if (!replayDone) {
          pendingMessages.push(raw);
          return;
        }
        try {
          const parsed = JSON.parse(raw);
          void sendFormatted(parsed).catch(() => undefined);
        } catch {
          // Ignore malformed channel messages
        }
      });

      await subscriber.subscribe(channel);

      // Flush persisted backlog from PostgreSQL BEFORE processing live pubsub buffer
      const replayRows = await listProjectEventsForReplay(runtime.db, {
        projectId,
        lastEventId,
        limit: 200,
      });

      for (const row of replayRows) {
        await sendFormatted({
          id: row.id,
          seq_no: row.seqNo,
          event_version: row.eventVersion,
          project_id: row.projectId,
          run_id: row.runId,
          event_type: row.eventType,
          payload_json: row.payloadJson,
          created_at: row.createdAt.toISOString(),
        });
      }

      replayDone = true;
      for (const raw of pendingMessages) {
        try {
          const parsed = JSON.parse(raw);
          await sendFormatted(parsed);
        } catch {
          // Ignore
        }
      }

      heartbeatTimer = setInterval(() => {
        if (closed) return;
        void stream
          .writeSSE({
            event: "heartbeat",
            data: JSON.stringify({ ts: new Date().toISOString() }),
          })
          .catch(() => undefined);
      }, 15_000);

      while (!closed) {
        await stream.sleep(500);
      }
    });
  });

  return router;
}
