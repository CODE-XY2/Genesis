import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { createDbPool } from "./client.js";
import { getMigrationStatus, runGenesisMigrations } from "./migrator.js";

function loadNearestEnvIfNeeded(): void {
  if (process.env.DATABASE_URL) return;
  for (const start of [import.meta.dirname, process.cwd()]) {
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
loadNearestEnvIfNeeded();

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
