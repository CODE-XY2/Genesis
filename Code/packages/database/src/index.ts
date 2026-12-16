/**
 * Canonical Genesis application PostgreSQL logical schemas (Stage 1+ boundary).
 * Note: There are exactly 6 approved Genesis schemas (`app` schema excluded per directive).
 * TrueForge runtime tables live separately in the `trueforge` database/schema.
 */
export const GENESIS_LOGICAL_SCHEMAS = [
  "auth",
  "research",
  "collaboration",
  "knowledge",
  "orchestration",
  "audit",
] as const;

export type GenesisLogicalSchema = (typeof GENESIS_LOGICAL_SCHEMAS)[number];

export const TRUEFORGE_INTERNAL_DATABASE = "trueforge" as const;
export const GENESIS_APPLICATION_DATABASE = "genesis_app" as const;

export interface DatabaseBoundaryConfig {
  connectionStringEnvKey: "DATABASE_URL";
  databaseName: typeof GENESIS_APPLICATION_DATABASE;
  logicalSchemas: readonly GenesisLogicalSchema[];
  isolatedFromTrueForgeDb: typeof TRUEFORGE_INTERNAL_DATABASE;
}

export const DATABASE_BOUNDARY: DatabaseBoundaryConfig = {
  connectionStringEnvKey: "DATABASE_URL",
  databaseName: GENESIS_APPLICATION_DATABASE,
  logicalSchemas: GENESIS_LOGICAL_SCHEMAS,
  isolatedFromTrueForgeDb: TRUEFORGE_INTERNAL_DATABASE,
};

export * from "./schema/index.js";
export * from "./client.js";
export * from "./migrator.js";
export * from "./seeds.js";
