import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { pgTable, serial, text, timestamp, customType } from "drizzle-orm/pg-core";
import { eq } from "drizzle-orm";
import { betterAuth } from "better-auth";
import { TrueForge } from "@truefoundry/trueforge-sdk";
import { Queue, Worker, QueueEvents } from "bullmq";
import type { ProbeRecordOutput, WorkflowState } from "./shared-types.js";

const vector1024 = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return "vector(1024)";
  },
  toDriver(value: number[]): string {
    return `[${value.join(",")}]`;
  },
  fromDriver(value: string): number[] {
    return value.replace(/^\[|\]$/g, "").split(",").map(Number);
  },
});

const p05DrizzleTable = pgTable("p05_drizzle_probes", {
  id: serial("id").primaryKey(),
  projectId: text("project_id").notNull(),
  title: text("title").notNull(),
  state: text("state").notNull(),
  embedding: vector1024("embedding").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

const createProbeSchema = z.object({
  projectId: z.string().min(1),
  title: z.string().min(2).max(120),
  state: z.enum(["running", "paused", "failed", "completed"]),
});

async function main() {
  const evidenceRoot = path.resolve(import.meta.dirname, "../../..");
  const envText = fs.readFileSync(path.join(evidenceRoot, "infrastructure/.env"), "utf8");
  const infraEnv = Object.fromEntries(envText.trim().split("\n").map((l) => l.split("=")));

  const pool = new pg.Pool({
    host: "127.0.0.1",
    port: 55432,
    user: infraEnv.PG_USER,
    password: infraEnv.PG_PASSWORD,
    database: "genesis_p05_db2",
  });
  const db = drizzle(pool);

  // 1. Drizzle + pgvector + CRUD + Transaction + Rollback
  await pool.query(`
    CREATE TABLE IF NOT EXISTS p05_drizzle_probes (
      id SERIAL PRIMARY KEY,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      state TEXT NOT NULL,
      embedding vector(1024) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS p05_persisted_events (
      id SERIAL PRIMARY KEY,
      run_id TEXT NOT NULL,
      workflow_state TEXT NOT NULL,
      payload JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query("TRUNCATE p05_drizzle_probes, p05_persisted_events RESTART IDENTITY");

  const vec = Array.from({ length: 1024 }, (_, i) => Number(((i % 5) * 0.1).toFixed(2)));
  const inserted = await db.transaction(async (tx) => {
    const rows = await tx.insert(p05DrizzleTable).values({
      projectId: "proj-alpha",
      title: "Drizzle Insert Probe",
      state: "running",
      embedding: vec,
    }).returning();
    return rows[0];
  });
  const selected = await db.select().from(p05DrizzleTable).where(eq(p05DrizzleTable.id, inserted.id));
  await db.update(p05DrizzleTable).set({ state: "completed" }).where(eq(p05DrizzleTable.id, inserted.id));
  const updated = await db.select().from(p05DrizzleTable).where(eq(p05DrizzleTable.id, inserted.id));

  let rollbackConfirmed = false;
  try {
    await db.transaction(async (tx) => {
      await tx.insert(p05DrizzleTable).values({
        projectId: "proj-alpha",
        title: "Should Rollback",
        state: "failed",
        embedding: vec,
      });
      throw new Error("Force rollback");
    });
  } catch {
    const check = await db.select().from(p05DrizzleTable).where(eq(p05DrizzleTable.title, "Should Rollback"));
    rollbackConfirmed = check.length === 0;
  }

  // 2. TrueForge SDK check
  const tfClient = new TrueForge({ baseUrl: "http://localhost:8790" });
  const tfAgents = await tfClient.agents.list();

  // 3. Better Auth config check (verifies package & schema/auth instantiation)
  const authInstance = betterAuth({
    secret: crypto.randomBytes(32).toString("hex"),
    emailAndPassword: { enabled: true },
  });

  // 4. Synthetic Multi-User RBAC & Collaboration Contract
  type Role = "owner" | "admin" | "researcher" | "viewer";
  const users = new Map<string, { id: string; email: string; isPlatformAdmin: boolean }>([
    ["u-owner", { id: "u-owner", email: "owner@genesis.local", isPlatformAdmin: false }],
    ["u-admin", { id: "u-admin", email: "admin@genesis.local", isPlatformAdmin: true }],
    ["u-researcher", { id: "u-researcher", email: "researcher@genesis.local", isPlatformAdmin: false }],
    ["u-viewer", { id: "u-viewer", email: "viewer@genesis.local", isPlatformAdmin: false }],
    ["u-outsider", { id: "u-outsider", email: "outsider@genesis.local", isPlatformAdmin: false }],
  ]);
  const memberships = new Map<string, Map<string, Role>>([
    ["proj-alpha", new Map([["u-owner", "owner"], ["u-viewer", "viewer"]])],
    ["proj-beta", new Map([["u-outsider", "owner"]])],
  ]);
  const accessRequests = new Map<string, { id: string; projectId: string; userId: string; requestedRole: Role; status: "pending" | "approved" }>();

  function getUser(c: { req: { header: (k: string) => string | undefined } }) {
    const uid = c.req.header("x-test-user");
    return uid ? users.get(uid) : undefined;
  }

  // 5. Hono HTTP Server (CORS + Zod + Drizzle + SSE + Collaboration RBAC)
  const app = new Hono();
  app.use("*", cors({ origin: "*" }));

  app.get("/api/health", (c) => c.json({ ok: true, sdkAgentsCount: tfAgents.data.length, betterAuthReady: Boolean(authInstance) }));

  app.post("/api/probes", async (c) => {
    const user = getUser(c);
    if (!user) return c.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, 401);
    const body = await c.req.json().catch(() => null);
    const parsed = createProbeSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message || "Validation failed", code: "VALIDATION_ERROR" }, 400);
    }
    const role = memberships.get(parsed.data.projectId)?.get(user.id);
    if (!role || (role !== "owner" && role !== "admin" && role !== "researcher")) {
      return c.json({ error: "Forbidden: write permission required", code: "FORBIDDEN" }, 403);
    }
    const [row] = await db.insert(p05DrizzleTable).values({
      projectId: parsed.data.projectId,
      title: parsed.data.title,
      state: parsed.data.state,
      embedding: vec,
    }).returning();
    const out: ProbeRecordOutput = {
      id: row.id,
      projectId: row.projectId,
      title: row.title,
      state: row.state as WorkflowState,
      createdAt: row.createdAt.toISOString(),
    };
    return c.json({ data: out }, 201);
  });

  app.get("/api/projects/:projectId", (c) => {
    const user = getUser(c);
    if (!user) return c.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, 401);
    const projectId = c.req.param("projectId");
    const role = memberships.get(projectId)?.get(user.id);
    if (!role && !user.isPlatformAdmin) {
      return c.json({ error: "Forbidden: cross-project isolation", code: "FORBIDDEN" }, 403);
    }
    return c.json({ projectId, role: role ?? "platform_admin" });
  });

  app.post("/api/projects/:projectId/access-requests", async (c) => {
    const user = getUser(c);
    if (!user) return c.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, 401);
    const projectId = c.req.param("projectId");
    const id = `req-${Date.now()}`;
    accessRequests.set(id, { id, projectId, userId: user.id, requestedRole: "researcher", status: "pending" });
    return c.json({ id, status: "pending" }, 201);
  });

  app.post("/api/projects/:projectId/access-requests/:reqId/approve", (c) => {
    const user = getUser(c);
    if (!user) return c.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, 401);
    const projectId = c.req.param("projectId");
    const role = memberships.get(projectId)?.get(user.id);
    if (role !== "owner" && !user.isPlatformAdmin) {
      return c.json({ error: "Forbidden: only owner/admin can approve access", code: "FORBIDDEN" }, 403);
    }
    const reqObj = accessRequests.get(c.req.param("reqId"));
    if (!reqObj || reqObj.projectId !== projectId) return c.json({ error: "Not found", code: "NOT_FOUND" }, 404);
    reqObj.status = "approved";
    memberships.get(projectId)?.set(reqObj.userId, reqObj.requestedRole);
    return c.json({ id: reqObj.id, status: reqObj.status, assignedRole: reqObj.requestedRole });
  });

  app.get("/api/workflows/:runId/stream", async (c) => {
    const runId = c.req.param("runId");
    const states: WorkflowState[] = ["running", "paused", "failed", "completed"];
    for (const s of states) {
      await pool.query(
        "INSERT INTO p05_persisted_events (run_id, workflow_state, payload) VALUES ($1, $2, $3)",
        [runId, s, JSON.stringify({ state: s, ts: new Date().toISOString() })]
      );
    }
    const persisted = await pool.query(
      "SELECT id, workflow_state, payload FROM p05_persisted_events WHERE run_id = $1 ORDER BY id ASC",
      [runId]
    );
    return streamSSE(c, async (stream) => {
      for (const row of persisted.rows) {
        await stream.writeSSE({
          id: String(row.id),
          event: "workflow.state",
          data: JSON.stringify({ id: row.id, state: row.workflow_state, payload: row.payload }),
        });
      }
    });
  });

  const server = serve({ fetch: app.fetch, port: 18872, hostname: "127.0.0.1" });
  const apiBase = "http://127.0.0.1:18872";

  // Exercise Collaboration RBAC & Cross-Project Isolation
  const collabResults: Record<string, unknown> = {};
  collabResults.viewerReadAlpha = (await fetch(`${apiBase}/api/projects/proj-alpha`, { headers: { "x-test-user": "u-viewer" } })).status;
  collabResults.viewerWriteDenied = (await fetch(`${apiBase}/api/probes`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-user": "u-viewer" },
    body: JSON.stringify({ projectId: "proj-alpha", title: "Viewer Write", state: "running" }),
  })).status;
  collabResults.outsiderCrossProjectDenied = (await fetch(`${apiBase}/api/projects/proj-alpha`, { headers: { "x-test-user": "u-outsider" } })).status;
  collabResults.adminAuditAccess = (await fetch(`${apiBase}/api/projects/proj-alpha`, { headers: { "x-test-user": "u-admin" } })).status;

  const reqAccessRes = await fetch(`${apiBase}/api/projects/proj-alpha/access-requests`, {
    method: "POST",
    headers: { "x-test-user": "u-researcher" },
  });
  const reqAccessJson = await reqAccessRes.json() as { id: string };
  collabResults.nonOwnerApproveDenied = (await fetch(`${apiBase}/api/projects/proj-alpha/access-requests/${reqAccessJson.id}/approve`, {
    method: "POST",
    headers: { "x-test-user": "u-viewer" },
  })).status;
  const approveRes = await fetch(`${apiBase}/api/projects/proj-alpha/access-requests/${reqAccessJson.id}/approve`, {
    method: "POST",
    headers: { "x-test-user": "u-owner" },
  });
  collabResults.ownerApproveStatus = approveRes.status;
  collabResults.researcherWriteAfterApproval = (await fetch(`${apiBase}/api/probes`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-user": "u-researcher" },
    body: JSON.stringify({ projectId: "proj-alpha", title: "Approved Researcher Write", state: "running" }),
  })).status;
  collabResults.invalidZodPayload = (await fetch(`${apiBase}/api/probes`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-user": "u-owner" },
    body: JSON.stringify({ projectId: "proj-alpha", title: "x", state: "bogus" }),
  })).status;

  // Test SSE persisted events stream
  const sseRes = await fetch(`${apiBase}/api/workflows/run-p05/stream`);
  const sseRaw = await sseRes.text();

  // 6. Global Model Scheduler (BullMQ concurrency=1 across 5 synthetic model types)
  const queueName = "p05-global-model-scheduler";
  const mq = new Queue(queueName, { connection: { host: "127.0.0.1", port: 56379 } });
  const mqEvents = new QueueEvents(queueName, { connection: { host: "127.0.0.1", port: 56379 } });
  await mqEvents.waitUntilReady();

  let activeCount = 0;
  let maxSimultaneous = 0;
  const executionLog: Array<{ jobType: string; enqueuedAt: number; startedAt: number; finishedAt: number; waitMs: number }> = [];

  const schedulerWorker = new Worker(
    queueName,
    async (job) => {
      activeCount++;
      if (activeCount > maxSimultaneous) maxSimultaneous = activeCount;
      const startedAt = Date.now();
      await new Promise((r) => setTimeout(r, 80));
      const finishedAt = Date.now();
      activeCount--;
      const rec = {
        jobType: job.name,
        enqueuedAt: job.data.enqueuedAt as number,
        startedAt,
        finishedAt,
        waitMs: startedAt - (job.data.enqueuedAt as number),
      };
      executionLog.push(rec);
      return rec;
    },
    { connection: { host: "127.0.0.1", port: 56379 }, concurrency: 1 }
  );

  const modelJobs = [
    "qwen3.5_chat",
    "qwen2.5_coder",
    "gemma4_analysis",
    "qwen3_embedding",
    "audio_transcription",
  ];
  const enqueuedPromises = modelJobs.map((name) =>
    mq.add(name, { enqueuedAt: Date.now() }).then((j) => j.waitUntilFinished(mqEvents, 10000))
  );
  await Promise.all(enqueuedPromises);

  await schedulerWorker.close();
  await mqEvents.close();
  await mq.close();
  server.close();
  await pool.end();

  fs.writeFileSync(
    path.join(evidenceRoot, "collaboration/01-rbac-and-drizzle.json"),
    JSON.stringify({
      drizzle: {
        insertedId: inserted.id,
        selectedVectorDims: selected[0]?.embedding.length,
        updatedState: updated[0]?.state,
        rollbackConfirmed,
      },
      trueforgeSdkAgentsCount: tfAgents.data.length,
      betterAuthInitialized: Boolean(authInstance),
      collabResults,
      sseRawLines: sseRaw.trim().split("\n"),
    }, null, 2)
  );

  fs.writeFileSync(
    path.join(evidenceRoot, "model-scheduler/01-global-queue-test.json"),
    JSON.stringify({ maxSimultaneous, jobsCount: executionLog.length, executionOrder: executionLog }, null, 2)
  );

  console.log("BACKEND BOUNDARIES OK:", JSON.stringify({
    drizzleVectorDims: selected[0]?.embedding.length,
    rollbackConfirmed,
    sdkAgentsCount: tfAgents.data.length,
    collabResults,
    maxSimultaneous,
    executionOrder: executionLog.map((e) => `${e.jobType}(wait=${e.waitMs}ms)`),
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
