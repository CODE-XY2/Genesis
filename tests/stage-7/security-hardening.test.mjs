import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import test from "node:test";
import { serve } from "@hono/node-server";
import { eq, inArray } from "drizzle-orm";
import { authUser, projects } from "../../packages/database/dist/index.js";
import { createStage2App } from "../../apps/api/dist/app.js";
import { loadValidatedEnv } from "../../apps/api/dist/config/env.js";
import { createStage2Runtime } from "../../apps/api/dist/runtime.js";

function extractCookie(setCookieHeaders) {
  return (setCookieHeaders ?? [])
    .map((h) => h.split(";")[0]?.trim())
    .filter(Boolean)
    .join("; ");
}

async function signup(baseUrl, tag, emailOverride) {
  const email = emailOverride ?? `${tag}_${crypto.randomBytes(4).toString("hex")}@example.com`;
  const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://127.0.0.1:3000",
      "x-forwarded-for": "127.0.0.1",
    },
    body: JSON.stringify({ name: `Sec ${tag}`, email, password: "SecPass!2026Strong" }),
  });
  assert.equal(res.status, 200, `Signup failed for ${email}: ${res.status}`);
  const body = await res.json();
  return { userId: body.user.id, email, cookie: extractCookie(res.headers.getSetCookie()) };
}

test("Stage 7 Step 2 Security Hardening Regression Suite", async () => {
  const env = loadValidatedEnv();
  const prevAdmins = process.env.GENESIS_ADMIN_EMAILS;
  const adminEmail = `sysadmin_${crypto.randomBytes(4).toString("hex")}@example.com`;
  process.env.GENESIS_ADMIN_EMAILS = adminEmail;

  const runtime = createStage2Runtime({
    ...env,
    NODE_ENV: "production",
    BETTER_AUTH_URL: "http://127.0.0.1:13101",
    CORS_ORIGIN: "http://127.0.0.1:3000",
  });
  const app = createStage2App(runtime);
  const port = 13101;
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port });

  const createdProjectIds = [];
  const createdUserIds = [];

  try {
    // 1. Security headers + CORS blocking untrusted origin
    const healthRes = await fetch(`${baseUrl}/health`, {
      headers: { origin: "https://evil.untrusted.example" },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get("access-control-allow-origin"), null);
    assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(healthRes.headers.get("x-frame-options"), "DENY");
    assert.equal(healthRes.headers.get("referrer-policy"), "no-referrer");
    assert.equal(healthRes.headers.get("content-security-policy"), "default-src 'none'; frame-ancestors 'none'");
    assert.ok(healthRes.headers.get("permissions-policy")?.includes("camera=()"));

    const trustedCors = await fetch(`${baseUrl}/health`, {
      headers: { origin: "http://127.0.0.1:3000" },
    });
    assert.equal(trustedCors.headers.get("access-control-allow-origin"), "http://127.0.0.1:3000");

    // 2. Unauthenticated rejection on protected routes
    const unauthProj = await fetch(`${baseUrl}/api/v1/projects`);
    assert.equal(unauthProj.status, 401);
    const unauthAdmin = await fetch(`${baseUrl}/api/v1/system/admin/overview`);
    assert.equal(unauthAdmin.status, 401);

    // 3. Signup Researcher A, Researcher B, and allowlisted Admin; verify admin isolation
    const userA = await signup(baseUrl, "resA");
    const userB = await signup(baseUrl, "resB");
    const adminUser = await signup(baseUrl, "admin", adminEmail);
    createdUserIds.push(userA.userId, userB.userId, adminUser.userId);

    const resAdminDenied = await fetch(`${baseUrl}/api/v1/system/admin/overview`, {
      headers: { cookie: userA.cookie },
    });
    assert.equal(resAdminDenied.status, 403, "Standard researcher must be denied admin overview");

    const resAdminAllowed = await fetch(`${baseUrl}/api/v1/system/admin/overview`, {
      headers: { cookie: adminUser.cookie },
    });
    assert.equal(resAdminAllowed.status, 200, "Allowlisted system admin accesses admin overview");

    // 4. Cross-user project & SSRF & traversal protection
    const projRes = await fetch(`${baseUrl}/api/v1/projects`, {
      method: "POST",
      headers: {
        cookie: userA.cookie,
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
      },
      body: JSON.stringify({
        title: "Security Isolation Test Project",
        objective: "Verify cross-user project, upload, and SSRF controls.",
        visibility: "private",
      }),
    });
    assert.equal(projRes.status, 201);
    const projectId = (await projRes.json()).data.project.id;
    createdProjectIds.push(projectId);

    const crossRead = await fetch(`${baseUrl}/api/v1/projects/${projectId}`, {
      headers: { cookie: userB.cookie },
    });
    assert.ok([403, 404].includes(crossRead.status), `User B cannot access User A's private project, got ${crossRead.status}`);

    // SSRF loopback & cloud metadata blocks
    for (const badUrl of [
      "http://127.0.0.1:5432/secret",
      "http://169.254.169.254/latest/meta-data/",
      "http://localhost:11434/api/tags",
    ]) {
      const ssrfRes = await fetch(`${baseUrl}/api/v1/projects/${projectId}/resources/url`, {
        method: "POST",
        headers: {
          cookie: userA.cookie,
          "content-type": "application/json",
          origin: "http://127.0.0.1:3000",
        },
        body: JSON.stringify({ url: badUrl, title: "SSRF Test", fetch_now: true }),
      });
      assert.equal(ssrfRes.status, 400, `SSRF URL ${badUrl} must be blocked with 400, got ${ssrfRes.status}`);
    }

    // Disallowed MIME type / executable upload rejected
    const form = new FormData();
    form.append("file", new File([Buffer.from("MZ\x90\x00")], "payload.exe", { type: "application/x-msdownload" }));
    const uploadRes = await fetch(`${baseUrl}/api/v1/projects/${projectId}/resources?ingest=none`, {
      method: "POST",
      headers: { cookie: userA.cookie, origin: "http://127.0.0.1:3000" },
      body: form,
    });
    assert.ok([400, 415, 422].includes(uploadRes.status), `Executable MIME upload must be rejected, got ${uploadRes.status}`);
  } finally {
    if (prevAdmins === undefined) delete process.env.GENESIS_ADMIN_EMAILS;
    else process.env.GENESIS_ADMIN_EMAILS = prevAdmins;
    if (createdProjectIds.length > 0) {
      await runtime.db.delete(projects).where(inArray(projects.id, createdProjectIds)).catch(() => undefined);
    }
    if (createdUserIds.length > 0) {
      await runtime.db.delete(authUser).where(inArray(authUser.id, createdUserIds)).catch(() => undefined);
    }
    server?.closeAllConnections?.();
    server?.close();
    await runtime.shutdown().catch(() => undefined);
  }
});
