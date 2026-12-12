import { Hono } from "hono";
import {
  CANONICAL_CONNECTION_IDS,
  CONTRACT_SCHEMA_VERSION,
  type HealthBoundaryResponse,
} from "@genesis/contracts";
import {
  DATABASE_BOUNDARY,
  GENESIS_LOGICAL_SCHEMAS,
} from "@genesis/database";
import {
  GLOBAL_INFERENCE_CONCURRENCY,
  MAX_UPLOAD_FILE_BYTES,
} from "@genesis/shared";

/**
 * Create the Stage 1 foundation Hono application.
 * Stage 2+ will mount auth, database-backed routes, SSE streams, and BullMQ dispatchers.
 */
export function createFoundationApp(): Hono {
  const app = new Hono();

  app.get("/health", (c) => {
    const payload: HealthBoundaryResponse = {
      status: "ok",
      service: "@genesis/api",
      stage: "stage-1-foundation",
      contractVersion: CONTRACT_SCHEMA_VERSION,
      globalInferenceConcurrency: GLOBAL_INFERENCE_CONCURRENCY,
    };
    return c.json(payload);
  });

  app.get("/api/v1/meta/boundaries", (c) => {
    return c.json({
      stage: "stage-1-foundation",
      contractVersion: CONTRACT_SCHEMA_VERSION,
      globalInferenceConcurrency: GLOBAL_INFERENCE_CONCURRENCY,
      maxUploadFileBytes: MAX_UPLOAD_FILE_BYTES,
      databaseBoundary: {
        ...DATABASE_BOUNDARY,
        logicalSchemas: [...GENESIS_LOGICAL_SCHEMAS],
      },
      connectionIds: [...CANONICAL_CONNECTION_IDS],
      implementedRoutes: ["/health", "/api/v1/meta/boundaries"],
    });
  });

  return app;
}

export const app = createFoundationApp();
