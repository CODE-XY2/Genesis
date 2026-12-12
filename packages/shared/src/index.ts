import crypto from "node:crypto";

export const MAX_UPLOAD_FILE_BYTES = 52_428_800; // 50 MB per-file initial limit
export const GLOBAL_INFERENCE_CONCURRENCY = 1;

const SENSITIVE_KEY_RE = /key|token|secret|password|credential|auth|cookie/i;

/**
 * Redacts sensitive scalar or nested fields from diagnostic payloads before logging.
 */
export function redactSecrets<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => redactSecrets(item)) as unknown as T;
  }
  if (input !== null && typeof input === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k) && v != null && typeof v !== "boolean") {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSecrets(v);
      }
    }
    return out as T;
  }
  return input;
}

/**
 * Computes lowercase SHA-256 hex digest for artifact integrity verification.
 */
export function sha256Hex(payload: Buffer | string): string {
  return crypto.createHash("sha256").update(payload).digest("hex");
}

/**
 * Builds an opaque server-side artifact storage key without exposing host filesystem paths.
 */
export function buildOpaqueArtifactKey(researchId: string, artifactId: string, version: number): string {
  const safeResearch = researchId.replace(/[^a-zA-Z0-9_-]/g, "");
  const safeArtifact = artifactId.replace(/[^a-zA-Z0-9_-]/g, "");
  return `research/${safeResearch}/artifacts/${safeArtifact}/v${String(version)}`;
}

/**
 * Builds an opaque Stage 2+ project-scoped storage key aligned with Appendix A §9.3.
 */
export function buildProjectScopedStorageKey(
  researchId: string,
  category: string,
  artifactId: string,
  version: number,
): string {
  const safeResearch = researchId.replace(/[^a-zA-Z0-9_-]/g, "");
  const safeCategory = category.replace(/[^a-zA-Z0-9_-]/g, "");
  const safeArtifact = artifactId.replace(/[^a-zA-Z0-9_-]/g, "");
  return `projects/${safeResearch}/${safeCategory}/${safeArtifact}/v${String(version)}`;
}

/**
 * Normalizes a client-supplied filename into a safe basename without path separators or traversal.
 */
export function sanitizeClientFilename(input: string): string {
  const base = input.split(/[\\/]/).pop() ?? "upload.bin";
  const cleaned = base.replace(/[^\w.\- ]+/g, "_").replace(/^\.+/, "").trim();
  return cleaned.length > 0 ? cleaned.slice(0, 180) : "upload.bin";
}

/**
 * Checks presence of required environment variables without returning or printing secret values.
 */
export function checkEnvPresence(
  env: Record<string, string | undefined>,
  requiredNames: readonly string[],
): { ok: boolean; missing: string[]; presentCount: number } {
  const missing = requiredNames.filter((name) => !env[name] || env[name]?.trim() === "");
  return {
    ok: missing.length === 0,
    missing,
    presentCount: requiredNames.length - missing.length,
  };
}
