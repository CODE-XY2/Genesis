import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "drizzle-kit";

const rootEnv = path.resolve(import.meta.dirname, "../../.env");
if (!process.env.DATABASE_URL && existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

export default defineConfig({
  schema: "./src/schema/index.ts",
  out: "../../infra/database/migrations",
  dialect: "postgresql",
  schemaFilter: [
    "auth",
    "collaboration",
    "knowledge",
    "orchestration",
    "research",
    "audit",
  ],
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      "postgresql://genesis:placeholder@127.0.0.1:5432/genesis_app",
  },
});
