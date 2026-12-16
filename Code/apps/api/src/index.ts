import process from "node:process";
import { serve } from "@hono/node-server";
import { checkPostgresConnectivity } from "@genesis/database";
import { createStage2App } from "./app.js";
import { loadValidatedEnv } from "./config/env.js";
import { checkRedisConnectivity } from "./queues/redis.js";
import { createStage2Runtime } from "./runtime.js";

const env = loadValidatedEnv();
const runtime = createStage2Runtime(env);

// Fail fast if required PostgreSQL/Redis dependencies cannot connect
await checkPostgresConnectivity(runtime.pool);
await checkRedisConnectivity(runtime.queues.queueRedis);

runtime.outbox.startPolling(200);
const app = createStage2App(runtime);

const server = serve(
  {
    fetch: app.fetch,
    hostname: env.GENESIS_API_HOST,
    port: env.APP_API_PORT,
  },
  (info) => {
    console.log(
      `@genesis/api (Stage 2) listening on http://${info.address}:${info.port}`,
    );
  },
);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; shutting down @genesis/api gracefully...`);
  server.close(async () => {
    await runtime.shutdown();
    process.exit(0);
  });
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
