import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { AppError } from "./lib/errors.js";
import { jsonError } from "./lib/responses.js";
import { createRequireAuthMiddleware } from "./middleware/auth.js";
import {
  createCorsMiddleware,
  createJsonSizeLimitMiddleware,
  createRateLimitMiddleware,
  createSecurityAndRequestContextMiddleware,
} from "./middleware/request-context.js";
import { createCollaborationRoutes } from "./routes/collaboration.js";
import { createEventRoutes } from "./routes/events.js";
import { createMeRoutes } from "./routes/me.js";
import { createProjectRoutes } from "./routes/projects.js";
import { createResearchAndWorkflowRoutes } from "./routes/research.js";
import { createResourceAndArtifactRoutes } from "./routes/resources.js";
import {
  createAuthenticatedSystemRoutes,
  createSystemRoutes,
} from "./routes/system.js";
import type { Stage2Runtime } from "./runtime.js";

/**
 * Lightweight Stage 1 foundation app preserved for zero-dependency module import checks.
 */
export function createFoundationApp(): Hono {
  const app = new Hono();
  app.route("/", createSystemRoutes());
  return app;
}

/**
 * Complete Stage 2 Hono application wired to real PostgreSQL, Better Auth, Redis/BullMQ,
 * transactional outbox/SSE, storage adapter, and Python scientific service client.
 */
export function createStage2App(runtime: Stage2Runtime): Hono {
  const app = new Hono();

  app.use("*", createSecurityAndRequestContextMiddleware(runtime.env));
  app.use("*", createCorsMiddleware(runtime.env));
  app.use("*", createJsonSizeLimitMiddleware(1_048_576));

  app.onError((err, c) => {
    if (err instanceof AppError) {
      if (
        err.status === 429 &&
        err.details &&
        typeof err.details === "object" &&
        "retry_after_seconds" in err.details
      ) {
        const retrySec = Number((err.details as { retry_after_seconds: unknown }).retry_after_seconds);
        if (Number.isFinite(retrySec) && retrySec > 0) {
          c.header("retry-after", String(Math.ceil(retrySec)));
        }
      }
      return jsonError(
        c,
        err.status as ContentfulStatusCode,
        err.code,
        err.message,
        err.details,
      );
    }
    const safeMsg =
      runtime.env.NODE_ENV === "production"
        ? "An unexpected internal error occurred."
        : err instanceof Error
          ? err.message
          : "Unexpected internal error.";
    return jsonError(c, 500, "INTERNAL_ERROR", safeMsg, null);
  });

  app.notFound((c) => {
    return jsonError(c, 404, "RESOURCE_NOT_FOUND", "Endpoint not found.", null);
  });

  // Public system/health & Better Auth endpoints
  app.route("/", createSystemRoutes(runtime));

  app.use(
    "/api/auth/*",
    createRateLimitMiddleware({
      windowMs: 60_000,
      maxRequests: runtime.env.NODE_ENV === "test" ? 2000 : 120,
    }),
  );
  app.on(["GET", "POST"], "/api/auth/*", (c) => runtime.auth.handler(c.req.raw));

  // Protected /api/v1 routes (with API rate limiting + authentication)
  const v1 = new Hono();
  v1.use(
    "*",
    createRateLimitMiddleware({
      windowMs: 60_000,
      maxRequests: runtime.env.NODE_ENV === "test" ? 5000 : 240,
    }),
  );
  v1.use("*", createRequireAuthMiddleware(runtime.auth, runtime.db));

  v1.route("/me", createMeRoutes(runtime));
  v1.route("/projects", createProjectRoutes(runtime));
  v1.route("/", createCollaborationRoutes(runtime));
  v1.route("/", createResourceAndArtifactRoutes(runtime));
  v1.route("/", createResearchAndWorkflowRoutes(runtime));
  v1.route("/", createEventRoutes(runtime));
  v1.route("/system", createAuthenticatedSystemRoutes(runtime));

  app.route("/api/v1", v1);

  return app;
}

export const app = createFoundationApp();
