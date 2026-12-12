import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  GENESIS_API_HOST: z.string().min(1).default("127.0.0.1"),
  CORS_ORIGIN: z.string().url().default("http://127.0.0.1:3000"),
  BETTER_AUTH_URL: z.string().url().default("http://127.0.0.1:3001"),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  DATABASE_URL: z.string().min(10),
  REDIS_URL: z.string().min(8).default("redis://127.0.0.1:6379/0"),
  GLOBAL_INFERENCE_CONCURRENCY: z.coerce.number().int().refine((n) => n === 1, {
    message: "GLOBAL_INFERENCE_CONCURRENCY must equal 1",
  }).default(1),
  FILE_STORAGE_ROOT: z.string().min(1).default("./data/storage"),
  MAX_UPLOAD_FILE_BYTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(52_428_800)
    .default(52_428_800),
  SCI_SERVICE_URL: z.string().url().default("http://127.0.0.1:8001"),
  SCI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(15_000),
  SCI_INTERNAL_TOKEN: z.string().optional(),
  OUTBOX_RETENTION_HOURS: z.coerce.number().int().min(1).default(168),
  TRUEFORGE_BASE_URL: z.string().url().default("http://127.0.0.1:8791"),
  TRUEFORGE_API_KEY: z.string().optional(),
  GENESIS_MCP_URL: z.string().url().default("http://127.0.0.1:3002/mcp"),
  GENESIS_MCP_AUTH_TOKEN: z.string().optional(),
  OLLAMA_BASE_URL: z.string().url().default("http://127.0.0.1:11434"),
  OLLAMA_DOCKER_BASE_URL: z.string().url().default("http://host.docker.internal:11434"),
  OLLAMA_EMBEDDING_MODEL: z.string().min(1).default("qwen3-embedding:0.6b"),
  DAYTONA_API_KEY: z.string().optional(),
  DAYTONA_API_URL: z.string().url().default("https://app.daytona.io/api"),
  DAYTONA_TARGET: z.string().trim().min(1).optional(),
  PARALLEL_API_KEY: z.string().optional(),
  OPENALEX_API_KEY: z.string().optional(),
  SEMANTIC_SCHOLAR_API_KEY: z.string().optional(),
  CROSSREF_MAILTO: z.string().optional(),
  MAX_PROJECT_STORAGE_BYTES: z.coerce.number().int().positive().default(1_073_741_824),
  WHISPER_ENGINE: z.enum(["auto", "whisper.cpp", "faster-whisper"]).default("auto"),
});

export type AppEnvConfig = z.infer<typeof EnvSchema>;

let envLoaded = false;

export function loadWorkspaceEnvIfNeeded(): void {
  if (envLoaded) return;
  envLoaded = true;
  if (!process.env.DATABASE_URL) {
    const startDirs = [import.meta.dirname, process.cwd()];
    for (const start of startDirs) {
      let dir = path.resolve(start);
      for (let depth = 0; depth < 6; depth += 1) {
        const candidate = path.join(dir, ".env");
        if (existsSync(candidate)) {
          process.loadEnvFile(candidate);
          return;
        }
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
    }
  }
}

export function loadValidatedEnv(source: Record<string, string | undefined> = process.env): AppEnvConfig {
  loadWorkspaceEnvIfNeeded();
  const parsed = EnvSchema.safeParse(source === process.env ? process.env : source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}
