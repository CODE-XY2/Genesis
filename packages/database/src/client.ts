import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema/index.js";

const { Pool } = pg;

export type GenesisDb = NodePgDatabase<typeof schema>;
export type GenesisTx = Parameters<Parameters<GenesisDb["transaction"]>[0]>[0];

export function createDbPool(connectionString = process.env.DATABASE_URL): pg.Pool {
  if (!connectionString || connectionString.trim() === "") {
    throw new Error("DATABASE_URL is required to create a PostgreSQL pool.");
  }
  return new Pool({
    connectionString,
    max: Number(process.env.POSTGRES_POOL_MAX ?? "15"),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}

export function createDbClient(pool: pg.Pool): GenesisDb {
  return drizzle(pool, { schema });
}

export async function withTransaction<T>(
  db: GenesisDb,
  fn: (tx: GenesisTx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => fn(tx));
}

export interface TenantScopeContext {
  userId: string;
  projectId?: string | null;
}

/**
 * Executes a callback inside a PostgreSQL transaction with transaction-local
 * `app.current_user_id` and `app.current_project_id` (`is_local = true`).
 * Using `SET LOCAL` prevents identity leakage across pooled connections.
 */
export async function withTenantContext<T>(
  db: GenesisDb,
  scope: TenantScopeContext,
  fn: (tx: GenesisTx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT
        set_config('app.current_user_id', ${scope.userId}, true),
        set_config('app.current_project_id', ${scope.projectId ?? ""}, true)`,
    );
    return fn(tx);
  });
}

export async function checkPostgresConnectivity(pool: pg.Pool): Promise<{
  ok: boolean;
  pgvectorVersion: string | null;
}> {
  const res = await pool.query<{ extversion: string }>(
    `SELECT extversion FROM pg_extension WHERE extname = 'vector'`,
  );
  return {
    ok: true,
    pgvectorVersion: res.rows[0]?.extversion ?? null,
  };
}
