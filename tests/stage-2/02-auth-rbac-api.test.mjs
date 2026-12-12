import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { serve } from "@hono/node-server";
import { and, eq, sql } from "drizzle-orm";
import {
  approvalAuditRecords,
  auditEvents,
  authSession,
  authUser,
  humanInteractions,
  projectMemberships,
  projects,
  runGenesisMigrations,
  withTenantContext,
} from "../../packages/database/dist/index.js";
import { createStage2App } from "../../apps/api/dist/app.js";
import { loadValidatedEnv } from "../../apps/api/dist/config/env.js";
import { createStage2Runtime } from "../../apps/api/dist/runtime.js";

function extractCookie(setCookieHeaders) {
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
  return list
    .filter(Boolean)
    .map((h) => h.split(";")[0])
    .join("; ");
}

async function apiJson(baseUrl, path, { method = "GET", cookie, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      origin: "http://127.0.0.1:3000",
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

async function registerUser(baseUrl, tag) {
  const email = `${tag}_${crypto.randomBytes(4).toString("hex")}@example.test`;
  const password = "TestPassword#2026!";
  const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://127.0.0.1:3000",
      "x-forwarded-for": "127.0.0.1",
    },
    body: JSON.stringify({ name: `User ${tag}`, email, password }),
  });
  assert.equal(res.status, 200, `Signup failed for ${tag}`);
  const body = await res.json();
  const cookie = extractCookie(res.headers.getSetCookie());
  assert.ok(cookie.includes("better-auth"), "Expected Better Auth session cookie");
  return { userId: body.user.id, email, password, cookie };
}

test("AUTH-01, RBAC-01, API-01, PG RLS, and AUDIT-BASE-01 end-to-end suite", async () => {
  const baseEnv = loadValidatedEnv();
  const runtime = createStage2Runtime({ ...baseEnv, NODE_ENV: "test", APP_API_PORT: 0 });
  await runGenesisMigrations(runtime.pool);

  const app = createStage2App(runtime);
  const server = await new Promise((resolve) => {
    const s = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, () => resolve(s));
  });
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const createdUserIds = [];
  const createdProjectIds = [];

  try {
    // Unauthenticated rejected cleanly with 401
    const unauth = await apiJson(baseUrl, "/api/v1/projects");
    assert.equal(unauth.status, 401);
    assert.equal(unauth.json.error.code, "UNAUTHENTICATED");

    // Signup synthetic users: Owner (alice), Admin (bob), Researcher (carol), Viewer/Outsider (eve)
    const alice = await registerUser(baseUrl, "alice");
    const bob = await registerUser(baseUrl, "bob");
    const carol = await registerUser(baseUrl, "carol");
    const eve = await registerUser(baseUrl, "eve");
    createdUserIds.push(alice.userId, bob.userId, carol.userId, eve.userId);

    // AUTH-01: Invalid password fails; logout invalidates session; expired session fails
    const badLogin = await apiJson(baseUrl, "/api/auth/sign-in/email", {
      method: "POST",
      body: { email: alice.email, password: "WrongPassword#1" },
    });
    assert.equal(badLogin.status, 401);

    const meRes = await apiJson(baseUrl, "/api/v1/me", { cookie: alice.cookie });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.data.user.email, alice.email);
    assert.equal(meRes.json.data.profile.accountStatus, "active");

    const prefRes = await apiJson(baseUrl, "/api/v1/me/preferences", {
      method: "PATCH",
      cookie: alice.cookie,
      body: { theme: "dark", reduce_motion: true },
    });
    assert.equal(prefRes.status, 200);
    assert.equal(prefRes.json.data.theme, "dark");

    // Sign out eve, verify old cookie fails, then re-login eve
    const logoutRes = await fetch(`${baseUrl}/api/auth/sign-out`, {
      method: "POST",
      headers: {
        cookie: eve.cookie,
        origin: "http://127.0.0.1:3000",
        "x-forwarded-for": "127.0.0.1",
      },
    });
    assert.equal(logoutRes.status, 200);
    const afterLogout = await apiJson(baseUrl, "/api/v1/me", { cookie: eve.cookie });
    assert.equal(afterLogout.status, 401);

    const relogin = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
        "x-forwarded-for": "127.0.0.1",
      },
      body: JSON.stringify({ email: eve.email, password: eve.password }),
    });
    assert.equal(relogin.status, 200);
    eve.cookie = extractCookie(relogin.headers.getSetCookie());

    // Force-expire bob's first session in DB, verify rejected, then re-login bob
    await runtime.db
      .update(authSession)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(authSession.userId, bob.userId));
    const expiredBob = await apiJson(baseUrl, "/api/v1/me", { cookie: bob.cookie });
    assert.equal(expiredBob.status, 401);

    const bobRelogin = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
        "x-forwarded-for": "127.0.0.1",
      },
      body: JSON.stringify({ email: bob.email, password: bob.password }),
    });
    bob.cookie = extractCookie(bobRelogin.headers.getSetCookie());

    // API-01: Schema validation & malformed UUID errors
    const badUuid = await apiJson(baseUrl, "/api/v1/projects/not-a-uuid", { cookie: alice.cookie });
    assert.equal(badUuid.status, 400);
    assert.equal(badUuid.json.error.code, "VALIDATION_ERROR");

    const badCreate = await apiJson(baseUrl, "/api/v1/projects", {
      method: "POST",
      cookie: alice.cookie,
      body: { title: "A" }, // too short + missing objective
    });
    assert.equal(badCreate.status, 400);
    assert.equal(badCreate.json.error.code, "VALIDATION_ERROR");

    // Alice creates Private Project P1 & Discoverable Project P2
    const p1Res = await apiJson(baseUrl, "/api/v1/projects", {
      method: "POST",
      cookie: alice.cookie,
      body: {
        title: "Private Catalyst Kinetics",
        description: "Private internal description",
        objective: "Secret objective text",
        visibility: "private",
      },
    });
    assert.equal(p1Res.status, 201);
    const P1 = p1Res.json.data.project;
    createdProjectIds.push(P1.id);

    const p2Res = await apiJson(baseUrl, "/api/v1/projects", {
      method: "POST",
      cookie: alice.cookie,
      body: {
        title: "Discoverable Solar Absorber Study",
        description: "Publicly discoverable metadata",
        research_domain: "Thermal Engineering",
        objective: "Confidential draft objective before membership approval",
        visibility: "discoverable",
      },
    });
    assert.equal(p2Res.status, 201);
    const P2 = p2Res.json.data.project;
    createdProjectIds.push(P2.id);

    // RBAC-01: Discoverability & isolation BEFORE approval
    const discoverRes = await apiJson(baseUrl, "/api/v1/projects/discover", { cookie: eve.cookie });
    assert.equal(discoverRes.status, 200);
    const idsVisible = discoverRes.json.data.items.map((p) => p.id);
    assert.equal(idsVisible.includes(P1.id), false, "Private project must never appear in discover");
    const p2Meta = discoverRes.json.data.items.find((p) => p.id === P2.id);
    assert.ok(p2Meta);
    assert.equal(p2Meta.objective, undefined, "Discover projection must NOT leak objective");

    const eveReadP1 = await apiJson(baseUrl, `/api/v1/projects/${P1.id}`, { cookie: eve.cookie });
    assert.equal(eveReadP1.status, 404);

    const eveReadP2 = await apiJson(baseUrl, `/api/v1/projects/${P2.id}`, { cookie: eve.cookie });
    assert.equal(eveReadP2.status, 403);

    const eveReqP1 = await apiJson(baseUrl, `/api/v1/projects/${P1.id}/access-requests`, {
      method: "POST",
      cookie: eve.cookie,
      body: { message: "Let me in private project" },
    });
    assert.equal(eveReqP1.status, 404);

    // Access request flow on discoverable P2
    const reqP2 = await apiJson(baseUrl, `/api/v1/projects/${P2.id}/access-requests`, {
      method: "POST",
      cookie: eve.cookie,
      body: { message: "Requesting viewer access" },
    });
    assert.equal(reqP2.status, 201);
    const reqId = reqP2.json.data.id;

    // Eve STILL cannot read P2 before approval
    assert.equal((await apiJson(baseUrl, `/api/v1/projects/${P2.id}`, { cookie: eve.cookie })).status, 403);

    // Non-member/non-manager cannot approve access request
    assert.equal(
      (
        await apiJson(baseUrl, `/api/v1/access-requests/${reqId}/decision`, {
          method: "POST",
          cookie: eve.cookie,
          body: { decision: "approve", assigned_role: "admin" },
        })
      ).status,
      403,
    );

    // Alice approves Eve as viewer
    const approveReq = await apiJson(baseUrl, `/api/v1/access-requests/${reqId}/decision`, {
      method: "POST",
      cookie: alice.cookie,
      body: { decision: "approve", assigned_role: "viewer" },
    });
    assert.equal(approveReq.status, 200);
    assert.equal((await apiJson(baseUrl, `/api/v1/projects/${P2.id}`, { cookie: eve.cookie })).status, 200);

    // Viewer Eve cannot edit P2
    const eveEditP2 = await apiJson(baseUrl, `/api/v1/projects/${P2.id}`, {
      method: "PATCH",
      cookie: eve.cookie,
      body: { title: "Tampered", expected_version: 1 },
    });
    assert.equal(eveEditP2.status, 403);

    // Invite Carol as Researcher into P1 & Bob as Admin into P1
    const invCarol = await apiJson(baseUrl, `/api/v1/projects/${P1.id}/invitations`, {
      method: "POST",
      cookie: alice.cookie,
      body: { invited_email: carol.email, invited_role: "researcher" },
    });
    assert.equal(invCarol.status, 201);
    const acceptCarol = await apiJson(baseUrl, "/api/v1/invitations/accept", {
      method: "POST",
      cookie: carol.cookie,
      body: { token: invCarol.json.data.inviteToken },
    });
    assert.equal(acceptCarol.status, 200);

    const invBob = await apiJson(baseUrl, `/api/v1/projects/${P1.id}/invitations`, {
      method: "POST",
      cookie: alice.cookie,
      body: { invited_email: bob.email, invited_role: "admin" },
    });
    await apiJson(baseUrl, "/api/v1/invitations/accept", {
      method: "POST",
      cookie: bob.cookie,
      body: { token: invBob.json.data.inviteToken },
    });

    // Test optimistic concurrency conflict (409) when Alice updates P1 twice with stale version
    const up1 = await apiJson(baseUrl, `/api/v1/projects/${P1.id}`, {
      method: "PATCH",
      cookie: alice.cookie,
      body: { title: "Private Catalyst Kinetics v2", expected_version: 1 },
    });
    assert.equal(up1.status, 200);
    const upStale = await apiJson(baseUrl, `/api/v1/projects/${P1.id}`, {
      method: "PATCH",
      cookie: alice.cookie,
      body: { title: "Stale write", expected_version: 1 },
    });
    assert.equal(upStale.status, 409);

    // Test explicit plan-approval override (grant then deny precedence!) on Carol
    const runRes = await apiJson(baseUrl, `/api/v1/projects/${P1.id}/runs`, {
      method: "POST",
      cookie: carol.cookie,
      body: { idempotency_key: "run-key-1" },
    });
    assert.equal(runRes.status, 201);
    const [interaction] = await runtime.db
      .insert(humanInteractions)
      .values({
        runId: runRes.json.data.id,
        researchId: P1.id,
        interactionType: "plan_approval",
        requiredPermission: "approve_research_plan",
        requestPayload: { plan_version: 1 },
        status: "pending",
      })
      .returning();

    // Without explicit grant, Researcher Carol gets 403 approving plan
    const carolDeniedApprove = await apiJson(baseUrl, `/api/v1/interactions/${interaction.id}/approve`, {
      method: "POST",
      cookie: carol.cookie,
      body: { rationale: "Trying without grant" },
    });
    assert.equal(carolDeniedApprove.status, 403);

    // Admin Bob cannot grant himself owner or remove Alice; Alice grants Carol approve_research_plan
    const bobDeleteOwner = await apiJson(baseUrl, `/api/v1/projects/${P1.id}/members/${alice.userId}`, {
      method: "DELETE",
      cookie: bob.cookie,
    });
    assert.equal(bobDeleteOwner.status, 403);

    const grantCarol = await apiJson(baseUrl, `/api/v1/projects/${P1.id}/members/${carol.userId}`, {
      method: "PATCH",
      cookie: alice.cookie,
      body: {
        overrides: [{ permission_key: "approve_research_plan", effect: "grant", reason: "Lead domain scientist" }],
      },
    });
    assert.equal(grantCarol.status, 200);

    const carolApproved = await apiJson(baseUrl, `/api/v1/interactions/${interaction.id}/approve`, {
      method: "POST",
      cookie: carol.cookie,
      body: { rationale: "Approved with explicit grant" },
    });
    assert.equal(carolApproved.status, 200);
    assert.equal(carolApproved.json.data.status, "approved");

    // Verify deny override overrides role permission (`edit_research_prompt`)
    await apiJson(baseUrl, `/api/v1/projects/${P1.id}/members/${carol.userId}`, {
      method: "PATCH",
      cookie: alice.cookie,
      body: {
        overrides: [{ permission_key: "edit_research_prompt", effect: "deny", reason: "Freeze prompt" }],
      },
    });
    const carolFrozen = await apiJson(baseUrl, `/api/v1/projects/${P1.id}`, {
      method: "PATCH",
      cookie: carol.cookie,
      body: { title: "Blocked by deny", expected_version: 2 },
    });
    assert.equal(carolFrozen.status, 403);

    // Revoke Carol's membership -> immediate lockout
    const revokeCarol = await apiJson(baseUrl, `/api/v1/projects/${P1.id}/members/${carol.userId}`, {
      method: "DELETE",
      cookie: alice.cookie,
    });
    assert.equal(revokeCarol.status, 200);
    assert.equal((await apiJson(baseUrl, `/api/v1/projects/${P1.id}`, { cookie: carol.cookie })).status, 404);

    // Ownership transfer: Admin Bob cannot delete P1; after Alice transfers ownership to Bob, Bob is owner & Alice is admin
    assert.equal((await apiJson(baseUrl, `/api/v1/projects/${P1.id}`, { method: "DELETE", cookie: bob.cookie })).status, 403);
    const xfer = await apiJson(baseUrl, `/api/v1/projects/${P1.id}/transfer-ownership`, {
      method: "POST",
      cookie: alice.cookie,
      body: { new_owner_user_id: bob.userId },
    });
    assert.equal(xfer.status, 200);
    assert.equal(xfer.json.data.ownerUserId, bob.userId);

    // Direct PostgreSQL Pooled RLS check (`genesis_runtime`): Eve sees 0 rows in P1; Bob sees P1 cleanly
    const eveRlsRows = await withTenantContext(runtime.db, { userId: eve.userId, projectId: P1.id }, async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE genesis_runtime`);
      return tx.select({ id: projects.id }).from(projects).where(eq(projects.id, P1.id));
    });
    assert.equal(eveRlsRows.length, 0, "RLS must isolate private project from Eve");

    const bobRlsRows = await withTenantContext(runtime.db, { userId: bob.userId, projectId: P1.id }, async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE genesis_runtime`);
      return tx.select({ id: projects.id }).from(projects).where(eq(projects.id, P1.id));
    });
    assert.equal(bobRlsRows.length, 1, "RLS allows active member Bob on pooled connection");

    // AUDIT-BASE-01: verify security, membership, approval, and ownership audit logs
    const audits = await runtime.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.projectId, P1.id));
    const actions = new Set(audits.map((a) => a.action));
    assert.ok(actions.has("project.created"));
    assert.ok(actions.has("membership.updated"));
    assert.ok(actions.has("membership.revoked"));
    assert.ok(actions.has("project.ownership_transferred"));
    assert.ok(actions.has("interaction.approved"));

    const approvalRows = await runtime.db
      .select()
      .from(approvalAuditRecords)
      .where(eq(approvalAuditRecords.projectId, P1.id));
    assert.equal(approvalRows.length, 1);
    assert.equal(approvalRows[0].actorUserId, carol.userId);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const pid of createdProjectIds) {
      await runtime.db.delete(projects).where(eq(projects.id, pid)).catch(() => undefined);
    }
    for (const uid of createdUserIds) {
      await runtime.db.delete(authUser).where(eq(authUser.id, uid)).catch(() => undefined);
    }
    await runtime.shutdown();
  }
});
