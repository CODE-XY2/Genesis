import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import Redis from "ioredis";
import { Queue, Worker, QueueEvents } from "bullmq";

const envText = fs.readFileSync(path.resolve(import.meta.dirname, ".env"), "utf8");
const env = Object.fromEntries(envText.trim().split("\n").map(l => l.split("=")));

const phase = process.argv[2] || "pre-restart";

async function runPreRestart() {
  const report = { timestamp: new Date().toISOString(), postgres: {}, redis: {}, bullmq: {} };

  // 1. Connect to admin DB and create second test DB
  const adminClient = new pg.Client({
    host: "127.0.0.1",
    port: 55432,
    user: env.PG_USER,
    password: env.PG_PASSWORD,
    database: env.PG_DB,
  });
  await adminClient.connect();
  const ver = await adminClient.query("SELECT version()");
  report.postgres.serverVersion = ver.rows[0].version;

  await adminClient.query("DROP DATABASE IF EXISTS genesis_p05_db2");
  await adminClient.query("CREATE DATABASE genesis_p05_db2");
  report.postgres.databaseCreated = "genesis_p05_db2";
  await adminClient.end();

  // 2. Connect to genesis_p05_db2
  const client = new pg.Client({
    host: "127.0.0.1",
    port: 55432,
    user: env.PG_USER,
    password: env.PG_PASSWORD,
    database: "genesis_p05_db2",
  });
  await client.connect();

  // Enable pgvector
  await client.query("CREATE EXTENSION IF NOT EXISTS vector");
  const ext = await client.query("SELECT extname, extversion FROM pg_extension WHERE extname = 'vector'");
  report.postgres.pgvector = ext.rows[0];

  // Create probe table with 1024-dim vector
  await client.query(`
    CREATE TABLE IF NOT EXISTS p05_vector_probe (
      id SERIAL PRIMARY KEY,
      label TEXT NOT NULL,
      embedding vector(1024) NOT NULL
    )
  `);

  // Transaction commit test
  const vec1024 = "[" + Array.from({ length: 1024 }, (_, i) => ((i % 7) * 0.1).toFixed(2)).join(",") + "]";
  await client.query("BEGIN");
  const ins = await client.query("INSERT INTO p05_vector_probe (label, embedding) VALUES ($1, $2::vector) RETURNING id", ["committed_row", vec1024]);
  await client.query("COMMIT");
  const sel = await client.query("SELECT id, label, vector_dims(embedding) AS dims FROM p05_vector_probe WHERE id = $1", [ins.rows[0].id]);
  report.postgres.transactionCommit = sel.rows[0];

  // Rollback test
  await client.query("BEGIN");
  await client.query("INSERT INTO p05_vector_probe (label, embedding) VALUES ($1, $2::vector)", ["rolled_back_row", vec1024]);
  await client.query("ROLLBACK");
  const rbCheck = await client.query("SELECT count(*)::int AS cnt FROM p05_vector_probe WHERE label = 'rolled_back_row'");
  report.postgres.rollbackVerified = rbCheck.rows[0].cnt === 0;

  await client.end();

  // 3. Redis + BullMQ
  const redis = new Redis({ host: "127.0.0.1", port: 56379, maxRetriesPerRequest: null });
  report.redis.ping = await redis.ping();
  await redis.set("p05:persist_key", "GENESIS_P05_PERSIST_OK");
  report.redis.get = await redis.get("p05:persist_key");

  const queueName = "p05-test-queue";
  const queue = new Queue(queueName, { connection: { host: "127.0.0.1", port: 56379 } });
  const events = new QueueEvents(queueName, { connection: { host: "127.0.0.1", port: 56379 } });
  await events.waitUntilReady();

  let retryAttemptsSeen = 0;
  const completedJobs = [];
  const failedJobs = [];

  const worker = new Worker(
    queueName,
    async (job) => {
      if (job.name === "ok_job") {
        return { processed: true, value: job.data.value * 2 };
      }
      if (job.name === "retry_then_succeed") {
        retryAttemptsSeen++;
        if (retryAttemptsSeen === 1) throw new Error("Simulated transient failure");
        return { recovered: true, attempts: retryAttemptsSeen };
      }
      if (job.name === "always_fail") {
        throw new Error("Simulated terminal failure");
      }
    },
    { connection: { host: "127.0.0.1", port: 56379 }, concurrency: 1 }
  );

  worker.on("completed", (job, res) => completedJobs.push({ id: job.id, name: job.name, res }));
  worker.on("failed", (job, err) => failedJobs.push({ id: job?.id, name: job?.name, attemptsMade: job?.attemptsMade, err: err.message }));

  const j1 = await queue.add("ok_job", { value: 21 });
  const r1 = await j1.waitUntilFinished(events, 10000);

  const j2 = await queue.add("retry_then_succeed", {}, { attempts: 2, backoff: { type: "fixed", delay: 100 } });
  const r2 = await j2.waitUntilFinished(events, 10000);

  const j3 = await queue.add("always_fail", {}, { attempts: 1 });
  let r3Err = null;
  try { await j3.waitUntilFinished(events, 10000); } catch (e) { r3Err = e.message; }

  report.bullmq = {
    okJobResult: r1,
    retryRecoveredResult: r2,
    terminalFailureCaught: r3Err,
    completedCount: completedJobs.length,
    failedEventsCount: failedJobs.length,
  };

  await worker.close();
  await events.close();
  await queue.close();
  await redis.quit();

  fs.writeFileSync(path.resolve(import.meta.dirname, "../postgresql/01-pre-restart.json"), JSON.stringify(report, null, 2));
  console.log("PRE-RESTART:", JSON.stringify(report, null, 2));
}

async function runPostRestart() {
  const client = new pg.Client({
    host: "127.0.0.1",
    port: 55432,
    user: env.PG_USER,
    password: env.PG_PASSWORD,
    database: "genesis_p05_db2",
  });
  await client.connect();
  const res = await client.query("SELECT id, label, vector_dims(embedding) AS dims FROM p05_vector_probe ORDER BY id");
  await client.end();

  const redis = new Redis({ host: "127.0.0.1", port: 56379 });
  const ping = await redis.ping();
  const val = await redis.get("p05:persist_key");
  await redis.quit();

  const out = {
    timestamp: new Date().toISOString(),
    postgresPersistedRows: res.rows,
    redisPing: ping,
    redisPersistedValue: val,
  };
  fs.writeFileSync(path.resolve(import.meta.dirname, "../postgresql/02-post-restart.json"), JSON.stringify(out, null, 2));
  console.log("POST-RESTART:", JSON.stringify(out, null, 2));
}

if (phase === "post-restart") await runPostRestart();
else await runPreRestart();
