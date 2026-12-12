import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { createDbPool } from "./client.js";
import { getMigrationStatus, runGenesisMigrations } from "./migrator.js";

const rootEnv = path.resolve(import.meta.dirname, "../../../.env");
if (!process.env.DATABASE_URL && existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

const command = process.argv[2] ?? "migrate";
const pool = createDbPool();

try {
  if (command === "status") {
    const status = await getMigrationStatus(pool);
    console.log(JSON.stringify(status, null, 2));
  } else {
    const result = await runGenesisMigrations(pool);
    console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  console.error("Database migration failed:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await pool.end();
}
