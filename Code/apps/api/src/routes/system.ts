import { Hono } from "hono";
import {
  CANONICAL_CONNECTION_IDS,
  CONTRACT_SCHEMA_VERSION,
  type HealthBoundaryResponse,
} from "@genesis/contracts";
import {
  checkPostgresConnectivity,
  DATABASE_BOUNDARY,
  GENESIS_LOGICAL_SCHEMAS,
} from "@genesis/database";
import {
  GLOBAL_INFERENCE_CONCURRENCY,
  MAX_UPLOAD_FILE_BYTES,
} from "@genesis/shared";
import { getRequestId, jsonSuccess } from "../lib/responses.js";
import { createRequireSystemAdminMiddleware } from "../middleware/auth.js";
import type { Stage2Runtime } from "../runtime.js";
import { listGenesisAgentRegistry } from "../services/agent-runtime.js";

export function createSystemRoutes(runtime?: Stage2Runtime): Hono {
  const router = new Hono();

  router.get("/health", (c) => {
    const payload: HealthBoundaryResponse = {
      status: "ok",
      service: "@genesis/api",
      stage: runtime ? "stage-2-backend" : "stage-1-foundation",
      contractVersion: CONTRACT_SCHEMA_VERSION,
      globalInferenceConcurrency: GLOBAL_INFERENCE_CONCURRENCY,
    };
    return c.json(payload);
  });

  router.get("/api/v1/meta/boundaries", (c) => {
    return c.json({
      stage: runtime ? "stage-2-backend" : "stage-1-foundation",
      contractVersion: CONTRACT_SCHEMA_VERSION,
      globalInferenceConcurrency: GLOBAL_INFERENCE_CONCURRENCY,
      maxUploadFileBytes: MAX_UPLOAD_FILE_BYTES,
      databaseBoundary: {
        ...DATABASE_BOUNDARY,
        logicalSchemas: [...GENESIS_LOGICAL_SCHEMAS],
      },
      connectionIds: [...CANONICAL_CONNECTION_IDS],
      implementedRoutes: runtime
        ? [
            "/health",
            "/ready",
            "/api/auth/*",
            "/api/v1/meta/boundaries",
            "/api/v1/me",
            "/api/v1/me/profile",
            "/api/v1/me/preferences",
            "/api/v1/me/projects",
            "/api/v1/projects",
            "/api/v1/projects/discover",
            "/api/v1/projects/:id",
            "/api/v1/projects/:id/archive",
            "/api/v1/projects/:id/members",
            "/api/v1/projects/:id/access-requests",
            "/api/v1/projects/:id/invitations",
            "/api/v1/projects/:id/transfer-ownership",
            "/api/v1/projects/:id/plans",
            "/api/v1/projects/:id/runs",
            "/api/v1/projects/:id/resources",
            "/api/v1/projects/:id/resources/url",
            "/api/v1/projects/:id/resources/note",
            "/api/v1/projects/:id/artifacts",
            "/api/v1/projects/:id/pending-interactions",
            "/api/v1/projects/:id/events",
            "/api/v1/projects/:id/events/history",
            "/api/v1/access-requests/:id/decision",
            "/api/v1/invitations/accept",
            "/api/v1/resources/:id/status",
            "/api/v1/resources/:id",
            "/api/v1/artifacts",
            "/api/v1/artifacts/:id",
            "/api/v1/artifacts/:id/versions",
            "/api/v1/artifacts/:id/download",
            "/api/v1/artifacts/:id/preview",
            "/api/v1/runs/:id",
            "/api/v1/runs/:id/steps",
            "/api/v1/runs/:id/cancel",
            "/api/v1/runs/:id/retry",
            "/api/v1/interactions/:id/approve",
            "/api/v1/interactions/:id/reject",
            "/api/v1/interactions/:id/request-changes",
            "/api/v1/interactions/:id/answer",
            "/api/v1/system/*",
          ]
        : ["/health", "/api/v1/meta/boundaries"],
    });
  });

  if (runtime) {
    router.get("/ready", async (c) => {
      const [pgStatus, queueStatus] = await Promise.all([
        checkPostgresConnectivity(runtime.pool).catch((err) => ({
          ok: false,
          pgvectorVersion: null,
          error:
            runtime.env.NODE_ENV === "production"
              ? "PostgreSQL connectivity check failed."
              : err instanceof Error
                ? err.message
                : String(err),
        })),
        runtime.queues.getHealth().catch((err) => ({
          ok: false,
          globalInferenceConcurrencyInvariant: GLOBAL_INFERENCE_CONCURRENCY,
          error:
            runtime.env.NODE_ENV === "production"
              ? "Redis connectivity check failed."
              : err instanceof Error
                ? err.message
                : String(err),
        })),
      ]);

      let pythonStatus: Record<string, unknown>;
      try {
        const health = await runtime.scientific.getHealth(getRequestId(c));
        pythonStatus = { ok: true, ...health };
      } catch (err) {
        pythonStatus = {
          ok: false,
          error:
            runtime.env.NODE_ENV === "production"
              ? "Scientific service connectivity check failed."
              : err instanceof Error
                ? err.message
                : String(err),
        };
      }

      const ready = Boolean(pgStatus.ok && queueStatus.ok);
      return c.json(
        {
          status: ready ? "ready" : "degraded",
          postgres: pgStatus,
          redis_bullmq: queueStatus,
          scientific_service: pythonStatus,
          request_id: getRequestId(c),
        },
        ready ? 200 : 503,
      );
    });
  }

  return router;
}

export function createAuthenticatedSystemRoutes(runtime: Stage2Runtime): Hono {
  const router = new Hono();

  router.get("/scientific/status", async (c) => {
    const status = await runtime.scientific.getContractsStatus(getRequestId(c));
    return jsonSuccess(c, status);
  });

  router.get("/daytona/health", async (c) => {
    const readiness = await runtime.daytona.checkReadiness(8_000);
    return jsonSuccess(c, readiness);
  });

  router.post("/queues/smoke", async (c) => {
    const job = await runtime.queues.enqueueBackgroundJob({
      jobType: "system.noop",
      isModelJob: false,
      data: { requested_by_request_id: getRequestId(c) },
    });
    return jsonSuccess(c, job, 202);
  });

  router.get("/queues/health", async (c) => {
    const health = await runtime.queues.getHealth();
    return jsonSuccess(c, health);
  });

  router.get("/agents", async (c) => {
    const agents = await listGenesisAgentRegistry(runtime.db);
    return jsonSuccess(c, { items: agents });
  });

  router.get("/inference-scheduler", async (c) => {
    const [lease, diagnostics] = await Promise.all([
      runtime.inferenceScheduler.inspectActiveLease(),
      Promise.resolve(runtime.inferenceScheduler.getConcurrencyDiagnostics()),
    ]);
    return jsonSuccess(c, {
      invariant_concurrency: diagnostics.invariantConcurrency,
      active_count: diagnostics.activeCount,
      max_observed_concurrent: diagnostics.maxObservedConcurrent,
      active_lease: lease,
    });
  });

  // Fail-closed system administrator diagnostics route (403 for all standard Researcher accounts)
  router.get("/admin/overview", createRequireSystemAdminMiddleware(), async (c) => {
    const readiness = await runtime.daytona.checkReadiness(5_000);
    return jsonSuccess(c, {
      node_env: runtime.env.NODE_ENV,
      global_inference_concurrency: GLOBAL_INFERENCE_CONCURRENCY,
      daytona_ready: readiness.ok,
      daytona_status: readiness.status,
    });
  });

  return router;
}
