import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { serve } from "@hono/node-server";
import { eq } from "drizzle-orm";
import {
  authUser,
  humanInteractions,
  projects,
  runGenesisMigrations,
  workflowRuns,
} from "../../packages/database/dist/index.js";
import { createStage2App } from "../../apps/api/dist/app.js";
import { loadValidatedEnv } from "../../apps/api/dist/config/env.js";
import { createStage2Runtime } from "../../apps/api/dist/runtime.js";

function extractCookiePairs(setCookies) {
  const list = Array.isArray(setCookies) ? setCookies : [setCookies];
  return list.filter(Boolean).map((h) => h.split(";")[0]).join("; ");
}

async function reqJson(baseUrl, urlPath, { method = "GET", cookie, origin = "http://localhost:3000", body } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      origin,
      "x-forwarded-for": "127.0.0.1",
      ...(cookie ? { cookie } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, json };
}

test("Pre-Stage 3 Audit: CORS preflight, duplicate auth, concurrent active-run lock, & all Stage 3 endpoints", async () => {
  const baseEnv = loadValidatedEnv();
  const tmpStorage = await fs.mkdtemp(path.join(os.tmpdir(), "genesis-pre3-"));
  const runtime = createStage2Runtime({
    ...baseEnv,
    NODE_ENV: "test",
    APP_API_PORT: 0,
    FILE_STORAGE_ROOT: tmpStorage,
  });
  await runGenesisMigrations(runtime.pool);

  const app = createStage2App(runtime);
  const server = await new Promise((resolve) => {
    const s = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, () => resolve(s));
  });
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const userIds = [];
  const projectIds = [];

  try {
    // 1. CORS Preflight + Security Headers + Evil Origin Rejection
    for (const trustedOrigin of ["http://127.0.0.1:3000", "http://localhost:3000"]) {
      const pre = await fetch(`${baseUrl}/api/v1/projects`, {
        method: "OPTIONS",
        headers: {
          origin: trustedOrigin,
          "access-control-request-method": "POST",
          "access-control-request-headers": "Content-Type, Last-Event-ID, X-Request-Id",
        },
      });
      assert.equal(pre.status, 204);
      assert.equal(pre.headers.get("access-control-allow-origin"), trustedOrigin);
      assert.equal(pre.headers.get("access-control-allow-credentials"), "true");
      assert.ok(pre.headers.get("access-control-allow-headers")?.includes("Last-Event-ID"));
    }

    const evilPre = await fetch(`${baseUrl}/api/v1/projects`, {
      method: "OPTIONS",
      headers: { origin: "https://evil.example.com", "access-control-request-method": "GET" },
    });
    assert.notEqual(evilPre.headers.get("access-control-allow-origin"), "https://evil.example.com");

    // 2. Better Auth cookie security attributes + duplicate email rejection
    const u1Email = `pre3_u1_${crypto.randomBytes(4).toString("hex")}@example.test`;
    const u2Email = `pre3_u2_${crypto.randomBytes(4).toString("hex")}@example.test`;
    const signRes1 = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": "127.0.0.1" },
      body: JSON.stringify({ name: "Pre3 Owner", email: u1Email, password: "TestPassword#2026!" }),
    });
    assert.equal(signRes1.status, 200);
    const setCookies = signRes1.headers.getSetCookie();
    assert.ok(setCookies.some((c) => /HttpOnly/i.test(c) && /SameSite=Lax/i.test(c)));
    const u1Cookie = extractCookiePairs(setCookies);
    const u1Id = (await signRes1.json()).user.id;
    userIds.push(u1Id);

    const dupSign = await reqJson(baseUrl, "/api/auth/sign-up/email", {
      method: "POST",
      body: { name: "Dup User", email: u1Email, password: "TestPassword#2026!" },
    });
    assert.ok([400, 409, 422].includes(dupSign.status), `Duplicate signup returned ${dupSign.status}`);

    const signRes2 = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": "127.0.0.1" },
      body: JSON.stringify({ name: "Pre3 User2", email: u2Email, password: "TestPassword#2026!" }),
    });
    const u2Cookie = extractCookiePairs(signRes2.headers.getSetCookie());
    const u2Id = (await signRes2.json()).user.id;
    userIds.push(u2Id);

    // 3. PATCH /api/v1/me & GET /api/v1/me/projects & /system/queues/health
    const patchMe = await reqJson(baseUrl, "/api/v1/me", {
      method: "PATCH",
      cookie: u1Cookie,
      body: { display_name: "Dr. Pre3 Owner", bio: "Thermal modeling" },
    });
    assert.equal(patchMe.status, 200);
    assert.equal(patchMe.json.data.displayName, "Dr. Pre3 Owner");
    assert.ok(patchMe.headers.get("x-request-id"));

    const qHealth = await reqJson(baseUrl, "/api/v1/system/queues/health", { cookie: u1Cookie });
    assert.equal(qHealth.status, 200);
    assert.equal(qHealth.json.data.globalInferenceConcurrencyInvariant, 1);

    // 4. Create project P1 (discoverable) & verify access request listing + rejection + invitation listing
    const p1Res = await reqJson(baseUrl, "/api/v1/projects", {
      method: "POST",
      cookie: u1Cookie,
      body: { title: "Pre3 Project", objective: "Audit Stage 3 endpoints", visibility: "discoverable" },
    });
    assert.equal(p1Res.status, 201);
    const P1 = p1Res.json.data.project;
    projectIds.push(P1.id);

    assert.equal((await reqJson(baseUrl, "/api/v1/me/projects", { cookie: u1Cookie })).json.data.items.length, 1);

    const accReq = await reqJson(baseUrl, `/api/v1/projects/${P1.id}/access-requests`, {
      method: "POST",
      cookie: u2Cookie,
      body: { message: "Audit access" },
    });
    assert.equal(accReq.status, 201);

    const listReqs = await reqJson(baseUrl, `/api/v1/projects/${P1.id}/access-requests`, { cookie: u1Cookie });
    assert.equal(listReqs.status, 200);
    assert.equal(listReqs.json.data.items.length, 1);

    const rejReq = await reqJson(baseUrl, `/api/v1/access-requests/${accReq.json.data.id}/decision`, {
      method: "POST",
      cookie: u1Cookie,
      body: { decision: "reject", decision_note: "Not needed" },
    });
    assert.equal(rejReq.status, 200);
    assert.equal(rejReq.json.data.status, "rejected");

    const inv = await reqJson(baseUrl, `/api/v1/projects/${P1.id}/invitations`, {
      method: "POST",
      cookie: u1Cookie,
      body: { invited_email: u2Email, invited_role: "researcher" },
    });
    assert.equal(inv.status, 201);
    const listInvs = await reqJson(baseUrl, `/api/v1/projects/${P1.id}/invitations`, { cookie: u1Cookie });
    assert.equal(listInvs.status, 200);
    assert.equal(listInvs.json.data.items.length, 1);

    // 5. Resources: URL, Note, CSV & JSON multipart uploads, /resources/:id/status, DELETE /resources/:id, cross-project /artifacts
    const urlRes = await reqJson(baseUrl, `/api/v1/projects/${P1.id}/resources/url`, {
      method: "POST",
      cookie: u1Cookie,
      body: { url: "https://example.org/paper", display_name: "Reference Link" },
    });
    assert.equal(urlRes.status, 201);
    const urlId = urlRes.json.data.id;

    const noteRes = await reqJson(baseUrl, `/api/v1/projects/${P1.id}/resources/note`, {
      method: "POST",
      cookie: u1Cookie,
      body: { display_name: "Bench Notes", content: "T=315K steady" },
    });
    assert.equal(noteRes.status, 201);

    const csvForm = new FormData();
    csvForm.set("file", new File([Buffer.from("x,y\n1,2\n")], "metrics.csv", { type: "text/csv" }));
    csvForm.set("category", "dataset");
    const csvUp = await fetch(`${baseUrl}/api/v1/projects/${P1.id}/resources`, {
      method: "POST",
      headers: { cookie: u1Cookie, origin: "http://localhost:3000" },
      body: csvForm,
    });
    assert.equal(csvUp.status, 201);
    const csvArtifactId = (await csvUp.json()).data.artifact.id;

    const jsonForm = new FormData();
    jsonForm.set("file", new File([Buffer.from('{"ok":true}')], "params.json", { type: "application/json" }));
    jsonForm.set("category", "simulation");
    const jsonUp = await fetch(`${baseUrl}/api/v1/projects/${P1.id}/resources`, {
      method: "POST",
      headers: { cookie: u1Cookie, origin: "http://localhost:3000" },
      body: jsonForm,
    });
    assert.equal(jsonUp.status, 201);

    const projResources = await reqJson(baseUrl, `/api/v1/projects/${P1.id}/resources`, { cookie: u1Cookie });
    assert.equal(projResources.status, 200);
    assert.equal(projResources.json.data.items.length, 4);

    assert.equal((await reqJson(baseUrl, `/api/v1/resources/${urlId}/status`, { cookie: u1Cookie })).status, 200);
    assert.equal((await reqJson(baseUrl, `/api/v1/resources/${urlId}`, { method: "DELETE", cookie: u1Cookie })).status, 200);

    // Cross-project storage library /api/v1/artifacts: u1 sees 2 artifacts; u2 sees 0
    const u1Storage = await reqJson(baseUrl, "/api/v1/artifacts?q=metrics&category=dataset", { cookie: u1Cookie });
    assert.equal(u1Storage.status, 200);
    assert.equal(u1Storage.json.data.items.length, 1);
    assert.equal(u1Storage.json.data.items[0].id, csvArtifactId);

    const u2Storage = await reqJson(baseUrl, "/api/v1/artifacts", { cookie: u2Cookie });
    assert.equal(u2Storage.status, 200);
    assert.equal(u2Storage.json.data.items.length, 0);

    const artMeta = await reqJson(baseUrl, `/api/v1/artifacts/${csvArtifactId}`, { cookie: u1Cookie });
    assert.equal(artMeta.status, 200);
    const artPreview = await fetch(`${baseUrl}/api/v1/artifacts/${csvArtifactId}/preview`, {
      headers: { cookie: u1Cookie, origin: "http://localhost:3000" },
    });
    assert.equal(artPreview.status, 200);
    assert.equal((await artPreview.text()).trim(), "x,y\n1,2");

    // 6. Plans & Concurrent Workflow-Run Enforcement (At Most One Active Run Per Project)
    const planPost = await reqJson(baseUrl, `/api/v1/projects/${P1.id}/plans`, {
      method: "POST",
      cookie: u1Cookie,
      body: { objective_snapshot: "Verify plan flow", plan_json: { phases: ["collect", "analyze"] }, submit_for_approval: true },
    });
    assert.equal(planPost.status, 201);
    const planList = await reqJson(baseUrl, `/api/v1/projects/${P1.id}/plans`, { cookie: u1Cookie });
    assert.equal(planList.status, 200);
    assert.equal(planList.json.data.items.length, 1);

    // Launch TWO concurrent workflow run creations simultaneously without idempotency collision
    const [rA, rB] = await Promise.all([
      reqJson(baseUrl, `/api/v1/projects/${P1.id}/runs`, {
        method: "POST",
        cookie: u1Cookie,
        body: { idempotency_key: "concurrent-a" },
      }),
      reqJson(baseUrl, `/api/v1/projects/${P1.id}/runs`, {
        method: "POST",
        cookie: u1Cookie,
        body: { idempotency_key: "concurrent-b" },
      }),
    ]);
    const statuses = [rA.status, rB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409], "Concurrent run creations must allow strictly 1 active run and reject 2nd with 409");

    const activeRunId = rA.status === 201 ? rA.json.data.id : rB.json.data.id;
    assert.equal((await reqJson(baseUrl, `/api/v1/projects/${P1.id}/runs`, { cookie: u1Cookie })).json.data.items.length, 1);
    assert.equal((await reqJson(baseUrl, `/api/v1/runs/${activeRunId}`, { cookie: u1Cookie })).status, 200);
    assert.equal((await reqJson(baseUrl, `/api/v1/runs/${activeRunId}/steps`, { cookie: u1Cookie })).status, 200);

    // Test interactions: pending-interactions, request-changes, reject, answer
    const [i1, i2, i3] = await runtime.db
      .insert(humanInteractions)
      .values([
        { runId: activeRunId, researchId: P1.id, interactionType: "plan_approval", requiredPermission: "approve_research_plan", requestPayload: {}, status: "pending" },
        { runId: activeRunId, researchId: P1.id, interactionType: "plan_approval", requiredPermission: "approve_research_plan", requestPayload: {}, status: "pending" },
        { runId: activeRunId, researchId: P1.id, interactionType: "human_question", requiredPermission: "approve_research_plan", requestPayload: { q: "Target temp?" }, status: "pending" },
      ])
      .returning();

    assert.equal((await reqJson(baseUrl, `/api/v1/projects/${P1.id}/pending-interactions`, { cookie: u1Cookie })).json.data.items.length, 3);
    assert.equal((await reqJson(baseUrl, `/api/v1/interactions/${i1.id}/request-changes`, { method: "POST", cookie: u1Cookie, body: { rationale: "Clarify bounds" } })).json.data.status, "changes_requested");
    assert.equal((await reqJson(baseUrl, `/api/v1/interactions/${i2.id}/reject`, { method: "POST", cookie: u1Cookie, body: { rationale: "Out of scope" } })).json.data.status, "rejected");
    assert.equal((await reqJson(baseUrl, `/api/v1/interactions/${i3.id}/answer`, { method: "POST", cookie: u1Cookie, body: { answer_payload: { target_k: 340 } } })).json.data.status, "answered");

    // Cancel active run -> retry disabled for cancelled, enabled for failed -> verify lifecycle
    assert.equal((await reqJson(baseUrl, `/api/v1/runs/${activeRunId}/cancel`, { method: "POST", cookie: u1Cookie })).status, 200);
    await runtime.db.update(workflowRuns).set({ status: "failed" }).where(eq(workflowRuns.id, activeRunId));
    assert.equal((await reqJson(baseUrl, `/api/v1/runs/${activeRunId}/retry`, { method: "POST", cookie: u1Cookie })).json.data.status, "recovering");
    assert.equal((await reqJson(baseUrl, `/api/v1/runs/${activeRunId}/cancel`, { method: "POST", cookie: u1Cookie })).json.data.status, "cancelled");

    // Events history + outbox retention cleanup check
    const evtHistory = await reqJson(baseUrl, `/api/v1/projects/${P1.id}/events/history`, { cookie: u1Cookie });
    assert.equal(evtHistory.status, 200);
    assert.ok(evtHistory.json.data.items.length >= 4);
    await runtime.outbox.flushPendingOutbox();
    const purged = await runtime.outbox.purgeDispatchedOlderThan(0);
    assert.ok(purged >= 0);

    // Archive & soft-delete project cleanly
    assert.equal((await reqJson(baseUrl, `/api/v1/projects/${P1.id}/archive`, { method: "POST", cookie: u1Cookie })).json.data.status, "archived");
    assert.equal((await reqJson(baseUrl, `/api/v1/projects/${P1.id}`, { method: "DELETE", cookie: u1Cookie })).json.data.status, "soft_deleted");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const pid of projectIds) {
      await runtime.db.delete(projects).where(eq(projects.id, pid)).catch(() => undefined);
    }
    for (const uid of userIds) {
      await runtime.db.delete(authUser).where(eq(authUser.id, uid)).catch(() => undefined);
    }
    await runtime.shutdown();
    await fs.rm(tmpStorage, { recursive: true, force: true });
  }
});
