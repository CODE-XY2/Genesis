import type { Context } from "hono";
import { z, type ZodType } from "zod";
import { validationError } from "./errors.js";

const UuidSchema = z.string().uuid();

export function parseUuidParam(c: Context, name = "id"): string {
  const raw = c.req.param(name);
  const parsed = UuidSchema.safeParse(raw);
  if (!parsed.success) {
    throw validationError(`Invalid UUID parameter '${name}'.`);
  }
  return parsed.data;
}

export async function parseJsonBody<T>(c: Context, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw validationError("Request body must be valid JSON.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw validationError("Request payload failed schema validation.", {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}

export function parseQueryParams<T>(c: Context, schema: ZodType<T>): T {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) {
    throw validationError("Query parameters failed validation.", {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}
