import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ApiErrorCode } from "@genesis/contracts";

export function getRequestId(c: Context): string {
  const existing = c.get("requestId");
  return typeof existing === "string" && existing.length > 0 ? existing : "unknown-request";
}

export function jsonSuccess<T>(
  c: Context,
  data: T,
  status: ContentfulStatusCode = 200,
): Response {
  return c.json(
    {
      data,
      request_id: getRequestId(c),
      meta: { version: "v1" as const },
    },
    status,
  );
}

export function jsonError(
  c: Context,
  status: ContentfulStatusCode,
  code: ApiErrorCode,
  message: string,
  details: unknown = null,
): Response {
  return c.json(
    {
      error: {
        code,
        message,
        details,
      },
      request_id: getRequestId(c),
    },
    status,
  );
}
