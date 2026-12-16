import crypto from "node:crypto";
import { redactSecrets } from "@genesis/shared";
import type { MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import type { AppEnvConfig } from "../config/env.js";
import { payloadTooLargeError, rateLimitedError } from "../lib/errors.js";

export function createCorsMiddleware(env: AppEnvConfig): MiddlewareHandler {
  const allowedOrigins = new Set([env.CORS_ORIGIN, env.BETTER_AUTH_URL]);
  if (env.NODE_ENV !== "production") {
    allowedOrigins.add("http://127.0.0.1:3000");
    allowedOrigins.add("http://localhost:3000");
  }
  return cors({
    origin: (origin) => (allowedOrigins.has(origin) ? origin : ""),
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Request-Id", "Last-Event-ID"],
    exposeHeaders: [
      "X-Request-Id",
      "X-Genesis-Artifact-Sha256",
      "Retry-After",
      "X-RateLimit-Limit",
      "X-RateLimit-Remaining",
      "X-RateLimit-Reset",
    ],
    credentials: true,
    maxAge: 600,
  });
}

export function createSecurityAndRequestContextMiddleware(env?: AppEnvConfig): MiddlewareHandler {
  const enableHsts = Boolean(
    env && (env.NODE_ENV === "production" || env.BETTER_AUTH_URL.startsWith("https://")),
  );
  return async (c, next) => {
    const incomingId = c.req.header("x-request-id");
    const requestId =
      incomingId && /^[a-zA-Z0-9._-]{8,64}$/.test(incomingId)
        ? incomingId
        : crypto.randomUUID();
    c.set("requestId", requestId);

    const startedAt = performance.now();
    await next();

    c.header("x-request-id", requestId);
    c.header("x-content-type-options", "nosniff");
    c.header("x-frame-options", "DENY");
    c.header("referrer-policy", "no-referrer");
    c.header("permissions-policy", "camera=(), geolocation=(), payment=()");
    c.header("x-permitted-cross-domain-policies", "none");
    c.header("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    if (enableHsts && env?.BETTER_AUTH_URL.startsWith("https://")) {
      c.header("strict-transport-security", "max-age=31536000; includeSubDomains");
    }

    const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
    if (process.env.GENESIS_ACCESS_LOGS === "1") {
      console.log(
        JSON.stringify(
          redactSecrets({
            requestId,
            method: c.req.method,
            path: c.req.path,
            status: c.res.status,
            durationMs,
          }),
        ),
      );
    }
  };
}

export function createJsonSizeLimitMiddleware(maxJsonBytes = 1_048_576): MiddlewareHandler {
  return async (c, next) => {
    const contentType = c.req.header("content-type") ?? "";
    const contentLength = Number(c.req.header("content-length") ?? "0");
    if (
      contentType.includes("application/json") &&
      Number.isFinite(contentLength) &&
      contentLength > maxJsonBytes
    ) {
      throw payloadTooLargeError(`JSON payload exceeds ${maxJsonBytes} bytes.`);
    }
    await next();
  };
}

export function createRateLimitMiddleware(options: {
  windowMs: number;
  maxRequests: number;
}): MiddlewareHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return async (c, next) => {
    const key =
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
      c.req.header("x-real-ip") ||
      "local";
    const now = Date.now();
    if (buckets.size > 1000) {
      for (const [bucketKey, bucket] of buckets) {
        if (now >= bucket.resetAt) buckets.delete(bucketKey);
      }
    }

    let current = buckets.get(key);
    if (!current || now >= current.resetAt) {
      current = { count: 1, resetAt: now + options.windowMs };
      buckets.set(key, current);
    } else {
      current.count += 1;
    }

    const resetEpochSeconds = Math.ceil(current.resetAt / 1000);
    const remaining = Math.max(0, options.maxRequests - current.count);
    c.header("x-ratelimit-limit", String(options.maxRequests));
    c.header("x-ratelimit-remaining", String(remaining));
    c.header("x-ratelimit-reset", String(resetEpochSeconds));

    if (current.count > options.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      c.header("retry-after", String(retryAfterSeconds));
      throw rateLimitedError(undefined, { retry_after_seconds: retryAfterSeconds });
    }

    await next();
  };
}
