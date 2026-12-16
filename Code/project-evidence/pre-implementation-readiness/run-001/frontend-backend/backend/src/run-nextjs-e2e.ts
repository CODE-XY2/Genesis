import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import pg from "pg";

async function main() {
  const fbRoot = path.resolve(import.meta.dirname, "../..");
  const evidenceRoot = path.resolve(fbRoot, "..");
  const envText = fs.readFileSync(path.join(evidenceRoot, "infrastructure/.env"), "utf8");
  const infraEnv = Object.fromEntries(envText.trim().split("\n").map((l) => l.split("=")));

  const pool = new pg.Pool({
    host: "127.0.0.1",
    port: 55432,
    user: infraEnv.PG_USER,
    password: infraEnv.PG_PASSWORD,
    database: "genesis_p05_db2",
  });

  const app = new Hono();
  app.use("*", cors({ origin: "http://127.0.0.1:18873", allowMethods: ["GET", "POST", "OPTIONS"], allowHeaders: ["content-type", "x-test-user"] }));

  const schema = z.object({ projectId: z.string().min(1), title: z.string().min(2), state: z.enum(["running", "paused", "failed", "completed"]) });
  const vec = "[" + Array.from({ length: 1024 }, () => "0.01").join(",") + "]";

  app.post("/api/probes", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || "Invalid", code: "VALIDATION_ERROR" }, 400);
    const ins = await pool.query(
      "INSERT INTO p05_drizzle_probes (project_id, title, state, embedding) VALUES ($1, $2, $3, $4::vector) RETURNING id, project_id, title, state, created_at",
      [parsed.data.projectId, parsed.data.title, parsed.data.state, vec]
    );
    await pool.query(
      "INSERT INTO p05_persisted_events (run_id, workflow_state, payload) VALUES ($1, $2, $3)",
      ["run-nextjs-e2e", parsed.data.state, JSON.stringify({ probeId: ins.rows[0].id })]
    );
    return c.json({ data: ins.rows[0] }, 201);
  });

  app.get("/api/workflows/:runId/stream", async (c) => {
    const runId = c.req.param("runId");
    for (const st of ["paused", "failed", "completed"]) {
      await pool.query("INSERT INTO p05_persisted_events (run_id, workflow_state, payload) VALUES ($1, $2, $3)", [runId, st, JSON.stringify({ step: st })]);
    }
    const rows = await pool.query("SELECT id, workflow_state, payload FROM p05_persisted_events WHERE run_id = $1 ORDER BY id ASC", [runId]);
    return streamSSE(c, async (stream) => {
      for (const r of rows.rows) {
        await stream.writeSSE({ id: String(r.id), event: "workflow.state", data: JSON.stringify({ id: r.id, state: r.workflow_state, payload: r.payload }) });
      }
    });
  });

  const apiServer = serve({ fetch: app.fetch, port: 18872, hostname: "127.0.0.1" });

  const webDir = path.join(fbRoot, "web");
  const nextProc = spawn("npx", ["next", "start", "-p", "18873", "-H", "127.0.0.1"], {
    cwd: webDir,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let nextReady = false;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch("http://127.0.0.1:18873/");
      if (r.status === 200) { nextReady = true; break; }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }

  const pageRes = await fetch("http://127.0.0.1:18873/");
  const pageHtml = await pageRes.text();

  const corsPreflight = await fetch("http://127.0.0.1:18872/api/probes", {
    method: "OPTIONS",
    headers: { Origin: "http://127.0.0.1:18873", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
  });

  const okCreate = await fetch("http://127.0.0.1:18872/api/probes", {
    method: "POST",
    headers: { Origin: "http://127.0.0.1:18873", "content-type": "application/json" },
    body: JSON.stringify({ projectId: "proj-alpha", title: "Live NextJS->Hono->PG", state: "running" }),
  });
  const okBody = await okCreate.json();

  const errCreate = await fetch("http://127.0.0.1:18872/api/probes", {
    method: "POST",
    headers: { Origin: "http://127.0.0.1:18873", "content-type": "application/json" },
    body: JSON.stringify({ projectId: "", title: "a", state: "invalid" }),
  });
  const errBody = await errCreate.json();

  const sseRes = await fetch("http://127.0.0.1:18872/api/workflows/run-nextjs-e2e/stream", {
    headers: { Origin: "http://127.0.0.1:18873" },
  });
  const sseText = await sseRes.text();
  const parsedStates = sseText
    .split("\n")
    .filter((l) => l.startsWith("data:"))
    .map((l) => JSON.parse(l.slice(5).trim()).state);

  nextProc.kill("SIGTERM");
  apiServer.close();
  await pool.end();

  const result = {
    timestamp: new Date().toISOString(),
    nextReady,
    nextPageStatus: pageRes.status,
    nextPageContainsHeading: pageHtml.includes("Genesis P0.5 Next.js Compatibility Probe"),
    corsAllowOrigin: corsPreflight.headers.get("access-control-allow-origin"),
    createStatus: okCreate.status,
    persistedRow: okBody.data,
    errorStatus: errCreate.status,
    errorBody: errBody,
    sseStatesConsumed: parsedStates,
  };
  fs.writeFileSync(path.join(fbRoot, "03-nextjs-e2e-contract.json"), JSON.stringify(result, null, 2));
  console.log("NEXTJS E2E CONTRACT:", JSON.stringify(result, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
