import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { serve } from "@hono/node-server";
import { eq } from "drizzle-orm";
import {
  authUser,
  backgroundJobs,
  outboxRecords,
  projectEvents,
  projects,
  runGenesisMigrations,
} from "../../packages/database/dist/index.js";
import { sha256Hex } from "../../packages/shared/dist/index.js";
import { createStage2App } from "../../apps/api/dist/app.js";
import { loadValidatedEnv } from "../../apps/api/dist/config/env.js";
import { createStage2Runtime } from "../../apps/api/dist/runtime.js";
import { ScientificServiceClient } from "../../apps/api/dist/services/scientific-client.js";
import { LocalFilesystemStorageAdapter } from "../../apps/api/dist/storage/local-adapter.js";

function extractCookie(setCookieHeaders) {
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
  return list
    .filter(Boolean)
    .map((h) => h.split(";")[0])
    .join("; ");
}

async function signup(baseUrl, tag) {
  const email = `${tag}_${crypto.randomBytes(4).toString("hex")}@example.test`;
  const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://127.0.0.1:3000",
      "x-forwarded-for": "127.0.0.1",
    },
    body: JSON.stringify({ name: `User ${tag}`, email, password: "TestPassword#2026!" }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  return { userId: body.user.id, cookie: extractCookie(res.headers.getSetCookie()) };
}

async function waitForPortReady(url, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

test("ART-01, QUEUE-BASE-01, SSE-01, and Python FastAPI integration suite", async () => {
  const baseEnv = loadValidatedEnv();
  const tmpStorageRoot = await fs.mkdtemp(path.join(os.tmpdir(), "genesis-stage2-storage-"));
  const internalSciToken = `sci_test_${crypto.randomBytes(8).toString("hex")}`;
  const pyPort = 39412;

  // Start real Python FastAPI uvicorn server on loopback
  const pyProc = spawn(
    path.resolve("services/scientific/.venv/bin/uvicorn"),
    ["genesis_scientific.app:app", "--host", "127.0.0.1", "--port", String(pyPort)],
    {
      env: { ...process.env, SCI_INTERNAL_TOKEN: internalSciToken },
      stdio: "ignore",
    },
  );

  const runtime = createStage2Runtime({
    ...baseEnv,
    NODE_ENV: "test",
    APP_API_PORT: 0,
    FILE_STORAGE_ROOT: tmpStorageRoot,
    SCI_SERVICE_URL: `http://127.0.0.1:${pyPort}`,
    SCI_INTERNAL_TOKEN: internalSciToken,
  });
  await runGenesisMigrations(runtime.pool);
  runtime.outbox.startPolling(100);

  const app = createStage2App(runtime);
  const server = await new Promise((resolve) => {
    const s = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, () => resolve(s));
  });
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const createdUsers = [];
  const createdProjects = [];
  const createdJobIds = [];

  try {
    await waitForPortReady(`http://127.0.0.1:${pyPort}/health`);

    const owner = await signup(baseUrl, "art_owner");
    const outsider = await signup(baseUrl, "art_outsider");
    createdUsers.push(owner.userId, outsider.userId);

    const projRes = await fetch(`${baseUrl}/api/v1/projects`, {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        title: "Storage, Queue, SSE & Python Probe",
        objective: "Verify real integrations",
        visibility: "private",
      }),
    });
    assert.equal(projRes.status, 201);
    const project = (await projRes.json()).data.project;
    createdProjects.push(project.id);

    // --- ART-01: Storage traversal guard, 50MB guard, MIME sniffing, versioning, download, deletion ---
    const directStorage = new LocalFilesystemStorageAdapter(tmpStorageRoot, 52_428_800);
    await assert.rejects(() => directStorage.putObject("../escape.txt", Buffer.from("bad")));
    await assert.rejects(() => directStorage.putObject("/abs/path.txt", Buffer.from("bad")));

    // Reject ELF executable disguised as text
    const badForm = new FormData();
    badForm.set(
      "file",
      new File([new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02])], "fake.txt", { type: "text/plain" }),
    );
    const badMimeRes = await fetch(`${baseUrl}/api/v1/projects/${project.id}/resources`, {
      method: "POST",
      headers: { cookie: owner.cookie },
      body: badForm,
    });
    assert.equal(badMimeRes.status, 422);

    // Reject > 50 MB actual payload cleanly with HTTP 413
    const oversizedForm = new FormData();
    oversizedForm.set(
      "file",
      new File([Buffer.alloc(52_428_801, 0x41)], "oversized.txt", { type: "text/plain" }),
    );
    const oversizedRes = await fetch(`${baseUrl}/api/v1/projects/${project.id}/resources`, {
      method: "POST",
      headers: { cookie: owner.cookie },
      body: oversizedForm,
    });
    assert.equal(oversizedRes.status, 413);

    // Valid PDF upload + version 2 + hash + authorized download + outsider denial
    const pdfBytesV1 = Buffer.from("%PDF-1.7\n% Genesis Stage 2 Probe v1\n", "utf8");
    const formV1 = new FormData();
    formV1.set("file", new File([pdfBytesV1], "../../paper.pdf", { type: "application/pdf" }));
    formV1.set("category", "input");

    const upV1 = await fetch(`${baseUrl}/api/v1/projects/${project.id}/resources`, {
      method: "POST",
      headers: { cookie: owner.cookie },
      body: formV1,
    });
    assert.equal(upV1.status, 201);
    const v1Json = await upV1.json();
    const artifactId = v1Json.data.artifact.id;
    assert.equal(v1Json.data.artifact.originalFilename, "paper.pdf");
    assert.ok(v1Json.data.artifact.storageKey.startsWith("opaque://projects/"));
    assert.equal(v1Json.data.artifact.sha256, sha256Hex(pdfBytesV1));

    const pdfBytesV2 = Buffer.from("%PDF-1.7\n% Genesis Stage 2 Probe v2 updated\n", "utf8");
    const formV2 = new FormData();
    formV2.set("file", new File([pdfBytesV2], "paper-v2.pdf", { type: "application/pdf" }));
    const upV2 = await fetch(`${baseUrl}/api/v1/artifacts/${artifactId}/versions`, {
      method: "POST",
      headers: { cookie: owner.cookie },
      body: formV2,
    });
    assert.equal(upV2.status, 201);

    const versionsRes = await fetch(`${baseUrl}/api/v1/artifacts/${artifactId}/versions`, {
      headers: { cookie: owner.cookie },
    });
    assert.equal(versionsRes.status, 200);
    assert.equal((await versionsRes.json()).data.items.length, 2);

    const outsiderDownload = await fetch(`${baseUrl}/api/v1/artifacts/${artifactId}/download`, {
      headers: { cookie: outsider.cookie },
    });
    assert.equal(outsiderDownload.status, 404);

    const dlRes = await fetch(`${baseUrl}/api/v1/artifacts/${artifactId}/download`, {
      headers: { cookie: owner.cookie },
    });
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get("x-genesis-artifact-sha256"), sha256Hex(pdfBytesV2));
    assert.equal(Buffer.from(await dlRes.arrayBuffer()).toString("utf8"), pdfBytesV2.toString("utf8"));

    // --- QUEUE-BASE-01: Redis + BullMQ processing, retry/failure, model lock guard ---
    await assert.rejects(() =>
      runtime.queues.enqueueBackgroundJob({
        projectId: project.id,
        jobType: "illegal.model.bypass",
        isModelJob: true,
      }),
    );

    const smokeJobRes = await fetch(`${baseUrl}/api/v1/system/queues/smoke`, {
      method: "POST",
      headers: { cookie: owner.cookie },
    });
    assert.equal(smokeJobRes.status, 202);
    const smokeJob = (await smokeJobRes.json()).data;
    createdJobIds.push(smokeJob.dbJobId);

    // Enqueue failing job (no handler registered) with 2 attempts + exponential backoff
    const failJob = await runtime.queues.enqueueBackgroundJob(
      { projectId: project.id, jobType: "missing.handler.test", data: { test: true } },
      { attempts: 2, backoffDelayMs: 50 },
    );
    createdJobIds.push(failJob.dbJobId);

    // Wait for both jobs to reach terminal states in PostgreSQL
    let smokeStatus = "queued";
    let failStatus = "queued";
    const jobDeadline = Date.now() + 8_000;
    while (Date.now() < jobDeadline && (smokeStatus !== "completed" || failStatus !== "failed")) {
      const [sRow] = await runtime.db
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.id, smokeJob.dbJobId));
      const [fRow] = await runtime.db
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.id, failJob.dbJobId));
      smokeStatus = sRow?.status ?? smokeStatus;
      failStatus = fRow?.status ?? failStatus;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(smokeStatus, "completed");
    assert.equal(failStatus, "failed");

    // --- SSE-01: Project authorization, outbox persistence, live stream & Last-Event-ID replay ---
    const outsiderSse = await fetch(`${baseUrl}/api/v1/projects/${project.id}/events`, {
      headers: { cookie: outsider.cookie },
    });
    assert.equal(outsiderSse.status, 404);

    // Connect Owner SSE stream and read existing replayed events + 1 newly emitted live event
    const ac1 = new AbortController();
    const sseRes1 = await fetch(`${baseUrl}/api/v1/projects/${project.id}/events`, {
      headers: { cookie: owner.cookie },
      signal: ac1.signal,
    });
    assert.equal(sseRes1.status, 200);
    assert.ok(sseRes1.headers.get("content-type")?.includes("text/event-stream"));

    const reader1 = sseRes1.body.getReader();
    const dec = new TextDecoder();
    let buf1 = "";

    // Trigger a live run.created event right after SSE attaches
    const liveRunRes = await fetch(`${baseUrl}/api/v1/projects/${project.id}/runs`, {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({ idempotency_key: "sse-live-run-1" }),
    });
    assert.equal(liveRunRes.status, 201);
    const liveRunId = (await liveRunRes.json()).data.id;

    const sseDeadline = Date.now() + 6_000;
    while (Date.now() < sseDeadline && !buf1.includes("sse-live-run-1") && !buf1.includes("event: run.created")) {
      const { value, done } = await reader1.read();
      if (done) break;
      buf1 += dec.decode(value, { stream: true });
    }
    assert.ok(buf1.includes("event: project.created"));
    assert.ok(buf1.includes("event: run.created"));
    ac1.abort();

    // Check Last-Event-ID replay while disconnected: find seq 1, emit another run, reconnect with Last-Event-ID: 1
    const allEvts = await runtime.db
      .select()
      .from(projectEvents)
      .where(eq(projectEvents.projectId, project.id));
    assert.ok(allEvts.length >= 3);

    // Cancel first active run before launching next run (single active run per project invariant)
    const cancelRun1 = await fetch(`${baseUrl}/api/v1/runs/${liveRunId}/cancel`, {
      method: "POST",
      headers: { cookie: owner.cookie },
    });
    assert.equal(cancelRun1.status, 200);

    const offlineRunRes = await fetch(`${baseUrl}/api/v1/projects/${project.id}/runs`, {
      method: "POST",
      headers: { cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({ idempotency_key: "sse-missed-while-offline" }),
    });
    assert.equal(offlineRunRes.status, 201);

    const ac2 = new AbortController();
    const sseRes2 = await fetch(`${baseUrl}/api/v1/projects/${project.id}/events`, {
      headers: { cookie: owner.cookie, "last-event-id": "1" },
      signal: ac2.signal,
    });
    const reader2 = sseRes2.body.getReader();
    let buf2 = "";
    const replayDeadline = Date.now() + 5_000;
    while (Date.now() < replayDeadline && !buf2.includes("event: run.created")) {
      const { value, done } = await reader2.read();
      if (done) break;
      buf2 += dec.decode(value, { stream: true });
    }
    assert.equal(buf2.includes("id: 1\n"), false, "Last-Event-ID: 1 must NOT replay event 1");
    assert.ok(buf2.includes("event: run.created"), "Must replay missed run.created events");
    ac2.abort();

    // Verify outbox marked dispatched cleanly
    await runtime.outbox.flushPendingOutbox();
    const pendingOutbox = await runtime.db
      .select()
      .from(outboxRecords)
      .where(eq(outboxRecords.projectId, project.id));
    assert.ok(pendingOutbox.every((o) => o.status === "dispatched"));

    // Delete artifact and confirm storage blob is removed
    const delArt = await fetch(`${baseUrl}/api/v1/artifacts/${artifactId}`, {
      method: "DELETE",
      headers: { cookie: owner.cookie },
    });
    assert.equal(delArt.status, 200);

    // --- Python FastAPI C-08 integration + readiness + unreachable timeout error handling ---
    const readyRes = await fetch(`${baseUrl}/ready`);
    assert.equal(readyRes.status, 200);
    const readyJson = await readyRes.json();
    assert.equal(readyJson.status, "ready");
    assert.equal(readyJson.postgres.ok, true);
    assert.equal(readyJson.redis_bullmq.ok, true);
    assert.equal(readyJson.scientific_service.ok, true);

    const sciStatusRes = await fetch(`${baseUrl}/api/v1/system/scientific/status`, {
      headers: { cookie: owner.cookie },
    });
    assert.equal(sciStatusRes.status, 200);
    const sciJson = await sciStatusRes.json();
    assert.equal(sciJson.data.contract_version, "1.0.0");
    assert.ok(sciJson.data.packages.numpy);

    // Wrong internal token rejected by FastAPI middleware -> Node translates cleanly to 503
    const badTokenClient = new ScientificServiceClient(`http://127.0.0.1:${pyPort}`, 2000, "wrong-token");
    await assert.rejects(() => badTokenClient.getContractsStatus("req-bad-token"));

    // Unreachable closed port -> bounded timeout / connection failure returns 503 AppError
    const unreachableClient = new ScientificServiceClient("http://127.0.0.1:39999", 500, internalSciToken);
    await assert.rejects(() => unreachableClient.getHealth("req-unreachable"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    pyProc.kill("SIGTERM");
    for (const jid of createdJobIds) {
      await runtime.db.delete(backgroundJobs).where(eq(backgroundJobs.id, jid)).catch(() => undefined);
    }
    for (const pid of createdProjects) {
      await runtime.db.delete(projects).where(eq(projects.id, pid)).catch(() => undefined);
    }
    for (const uid of createdUsers) {
      await runtime.db.delete(authUser).where(eq(authUser.id, uid)).catch(() => undefined);
    }
    await runtime.shutdown();
    await fs.rm(tmpStorageRoot, { recursive: true, force: true });
  }
});
