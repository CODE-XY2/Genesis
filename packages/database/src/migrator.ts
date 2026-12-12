import fs from "node:fs";
import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type pg from "pg";
import { createDbClient } from "./client.js";
import { seedReferenceData } from "./seeds.js";

export interface MigrationExecutionResult {
  appliedAt: string;
  migrationsFolder: string;
  migrationCount: number;
  schemasVerified: string[];
  migrationError?: string;
}

export function resolveDefaultMigrationsFolder(): string {
  const candidates = [
    path.resolve(import.meta.dirname, "../../../infra/database/migrations"),
    path.resolve(process.cwd(), "infra/database/migrations"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "meta", "_journal.json"))) {
      return candidate;
    }
  }
  return candidates[0]!;
}

/**
 * Applies ordered Drizzle SQL migrations from `migrationsFolder` inside
 * Drizzle's tracked transaction runner, then idempotently seeds RBAC & embedding reference data.
 */
export async function runGenesisMigrations(
  pool: pg.Pool,
  migrationsFolder = resolveDefaultMigrationsFolder(),
): Promise<MigrationExecutionResult> {
  if (!fs.existsSync(path.join(migrationsFolder, "meta", "_journal.json"))) {
    throw new Error(`Drizzle migration journal not found under: ${migrationsFolder}`);
  }

  const db = createDbClient(pool);
  await migrate(db, {
    migrationsFolder,
    migrationsSchema: "drizzle",
    migrationsTable: "__drizzle_migrations",
  });

  await seedReferenceData(db);

  const migrationRows = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations`,
  );
  const schemaRows = await pool.query<{ schema_name: string }>(
    `SELECT schema_name FROM information_schema.schemata
     WHERE schema_name IN ('auth', 'collaboration', 'knowledge', 'orchestration', 'research', 'audit')
     ORDER BY schema_name`,
  );

  return {
    appliedAt: new Date().toISOString(),
    migrationsFolder,
    migrationCount: Number(migrationRows.rows[0]?.count ?? "0"),
    schemasVerified: schemaRows.rows.map((r) => r.schema_name),
  };
}

export async function getMigrationStatus(pool: pg.Pool): Promise<{
  migrationsApplied: number;
  hashes: string[];
  schemas: string[];
}> {
  const migTable = await pool.query<{ exists: string | null }>(
    `SELECT to_regclass('drizzle.__drizzle_migrations')::text AS exists`,
  );
  const hashes: string[] = [];
  if (migTable.rows[0]?.exists) {
    const res = await pool.query<{ hash: string }>(
      `SELECT hash FROM drizzle.__drizzle_migrations ORDER BY id ASC`,
    );
    for (const row of res.rows) {
      hashes.push(row.hash);
    }
  }

  const schemaRows = await pool.query<{ schema_name: string }>(
    `SELECT schema_name FROM information_schema.schemata
     WHERE schema_name IN ('auth', 'collaboration', 'knowledge', 'orchestration', 'research', 'audit', 'app')
     ORDER BY schema_name`,
  );

  return {
    migrationsApplied: hashes.length,
    hashes,
    schemas: schemaRows.rows.map((r) => r.schema_name),
  };
}
