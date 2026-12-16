import type pg from "pg";
import {
  createDbClient,
  createDbPool,
  type GenesisDb,
} from "@genesis/database";
import { createAuthInstance, type GenesisAuth } from "./auth/better-auth.js";
import { loadValidatedEnv, type AppEnvConfig } from "./config/env.js";
import { OutboxRelay } from "./events/outbox.js";
import { GlobalInferenceScheduler } from "./queues/inference-scheduler.js";
import { GenesisQueueSystem } from "./queues/scheduler.js";
import { GenesisDaytonaExecutor } from "./services/daytona-executor.js";
import { registerStage5IngestionHandlers } from "./services/ingestion.js";
import { registerStage6WorkflowHandlers } from "./services/orchestrator.js";
import { ScientificServiceClient } from "./services/scientific-client.js";
import { GenesisTrueForgeAdapter } from "./services/trueforge-adapter.js";
import { LocalFilesystemStorageAdapter } from "./storage/local-adapter.js";
import type { ArtifactStorageAdapter } from "./storage/types.js";

export interface Stage2Runtime {
  env: AppEnvConfig;
  pool: pg.Pool;
  db: GenesisDb;
  auth: GenesisAuth;
  storage: ArtifactStorageAdapter;
  queues: GenesisQueueSystem;
  inferenceScheduler: GlobalInferenceScheduler;
  trueforge: GenesisTrueForgeAdapter;
  daytona: GenesisDaytonaExecutor;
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
  const inferenceScheduler = new GlobalInferenceScheduler(db, queues);
  const trueforge = new GenesisTrueForgeAdapter({
    baseUrl: env.TRUEFORGE_BASE_URL,
    apiKey: env.TRUEFORGE_API_KEY,
  });
  const daytona = new GenesisDaytonaExecutor(db, storage, {
    apiKey: env.DAYTONA_API_KEY,
    apiUrl: env.DAYTONA_API_URL,
    target: env.DAYTONA_TARGET,
  });
  const outbox = new OutboxRelay(db, env.REDIS_URL);
  const scientific = new ScientificServiceClient(
    env.SCI_SERVICE_URL,
    env.SCI_REQUEST_TIMEOUT_MS,
    env.SCI_INTERNAL_TOKEN,
  );

  const runtime: Stage2Runtime = {
    env,
    pool,
    db,
    auth,
    storage,
    queues,
    inferenceScheduler,
    trueforge,
    daytona,
    outbox,
    scientific,
    async shutdown() {
      await inferenceScheduler.shutdown();
      await outbox.shutdown();
      await queues.shutdown();
      await pool.end();
    },
  };
  registerStage5IngestionHandlers(runtime);
  registerStage6WorkflowHandlers(runtime);
  return runtime;
}
