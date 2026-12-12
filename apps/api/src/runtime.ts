import type pg from "pg";
import {
  createDbClient,
  createDbPool,
  type GenesisDb,
} from "@genesis/database";
import { createAuthInstance, type GenesisAuth } from "./auth/better-auth.js";
import { loadValidatedEnv, type AppEnvConfig } from "./config/env.js";
import { OutboxRelay } from "./events/outbox.js";
import { GenesisQueueSystem } from "./queues/scheduler.js";
import { ScientificServiceClient } from "./services/scientific-client.js";
import { LocalFilesystemStorageAdapter } from "./storage/local-adapter.js";
import type { ArtifactStorageAdapter } from "./storage/types.js";

export interface Stage2Runtime {
  env: AppEnvConfig;
  pool: pg.Pool;
  db: GenesisDb;
  auth: GenesisAuth;
  storage: ArtifactStorageAdapter;
  queues: GenesisQueueSystem;
  outbox: OutboxRelay;
  scientific: ScientificServiceClient;
  shutdown(): Promise<void>;
}

export function createStage2Runtime(
  envOverride?: AppEnvConfig,
): Stage2Runtime {
  const env = envOverride ?? loadValidatedEnv();
  const pool = createDbPool(env.DATABASE_URL);
  const db = createDbClient(pool);
  const auth = createAuthInstance(db, env);
  const storage = new LocalFilesystemStorageAdapter(
    env.FILE_STORAGE_ROOT,
    env.MAX_UPLOAD_FILE_BYTES,
  );
  const queues = new GenesisQueueSystem(db, env.REDIS_URL);
  const outbox = new OutboxRelay(db, env.REDIS_URL);
  const scientific = new ScientificServiceClient(
    env.SCI_SERVICE_URL,
    env.SCI_REQUEST_TIMEOUT_MS,
    env.SCI_INTERNAL_TOKEN,
  );

  return {
    env,
    pool,
    db,
    auth,
    storage,
    queues,
    outbox,
    scientific,
    async shutdown() {
      await outbox.shutdown();
      await queues.shutdown();
      await pool.end();
    },
  };
}
