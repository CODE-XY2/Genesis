import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { serve } from "@hono/node-server";
import { eq, inArray } from "drizzle-orm";
import { authUser, projects } from "../../packages/database/dist/index.js";
import { createStage2App } from "../../apps/api/dist/app.js";
import { loadValidatedEnv } from "../../apps/api/dist/config/env.js";
import { createStage2Runtime } from "../../apps/api/dist/runtime.js";
import {
  ASTRA_DISPLAY_NAME,
  ASTRA_EMAIL,
  DEMO_PROJECT_TITLE,
  provisionAstraAccount,
} from "../../scripts/astra-account.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

function extractCookie(setCookieHeaders) {
  return (setCookieHeaders ?? [])
    .map((h) => h.split(";")[0]?.trim())
    .filter(Boolean)
    .join("; ");
}

async function readLocalAstraPassword() {
  const raw = await fs.readFile(path.join(REPO_ROOT, ".genesis-astra.local"), "utf8");
  const line = raw.split(/\r?\n/).find((l) => l.startsWith("ASTRA_PASSWORD="));
  return line ? line.slice("ASTRA_PASSWORD=".length).trim() : "";
}

test("Astra demonstration account provisioning, login, isolation, and password reset", async () => {
  const provisioned = await provisionAstraAccount({ resetPassword: false });
  assert.equal(provisioned.email, ASTRA_EMAIL);
  assert.equal(provisioned.displayName, ASTRA_DISPLAY_NAME);
  assert.equal(provisioned.role, "Researcher");

  const initialPassword = await readLocalAstraPassword();
  assert.ok(initialPassword.length >= 16);

  const env = loadValidatedEnv();
  const port = 13102;
  const baseUrl = `http://127.0.0.1:${port}`;
  const runtime = createStage2Runtime({
    ...env,
    NODE_ENV: "production",
    BETTER_AUTH_URL: baseUrl,
    CORS_ORIGIN: "http://127.0.0.1:3000",
  });
  const app = createStage2App(runtime);
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port });

  const cleanupProjectIds = [];
  const cleanupUserIds = [];

  try {
    // 1. Real Better Auth login on NODE_ENV=production HTTP loopback
    const loginRes = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
        "x-forwarded-for": "127.0.0.1",
      },
      body: JSON.stringify({ email: ASTRA_EMAIL, password: initialPassword }),
    });
    assert.equal(loginRes.status, 200, "Astra should authenticate in production loopback mode");
    const astraCookie = extractCookie(loginRes.headers.getSetCookie());

    // 2. Astra sees profile & only her [Demo] project
    const meRes = await fetch(`${baseUrl}/api/v1/me`, { headers: { cookie: astraCookie } });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.data.user.name, "Astra");

    const projListRes = await fetch(`${baseUrl}/api/v1/projects`, { headers: { cookie: astraCookie } });
    assert.equal(projListRes.status, 200);
    const projList = (await projListRes.json()).data.items;
    assert.ok(projList.some((p) => p.title === DEMO_PROJECT_TITLE), "Demo project visible to Astra");

    // 3. Astra is blocked from admin routes (403)
    const adminRes = await fetch(`${baseUrl}/api/v1/system/admin/overview`, {
      headers: { cookie: astraCookie },
    });
    assert.equal(adminRes.status, 403, "Astra must never hold admin access");

    // 4. Astra cannot see another user's private project
    const otherEmail = `private_other_${crypto.randomBytes(4).toString("hex")}@example.com`;
    const otherSignup = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
        "x-forwarded-for": "127.0.0.1",
      },
      body: JSON.stringify({ name: "Private Researcher", email: otherEmail, password: "OtherStrong!2026Pass" }),
    });
    assert.equal(otherSignup.status, 200);
    const otherUser = (await otherSignup.json()).user;
    cleanupUserIds.push(otherUser.id);
    const otherCookie = extractCookie(otherSignup.headers.getSetCookie());

    const privateProj = await fetch(`${baseUrl}/api/v1/projects`, {
      method: "POST",
      headers: {
        cookie: otherCookie,
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
      },
      body: JSON.stringify({
        title: "Confidential Other Study",
        objective: "Private hypothesis verification",
        visibility: "private",
      }),
    });
    assert.equal(privateProj.status, 201);
    const privateProjId = (await privateProj.json()).data.project.id;
    cleanupProjectIds.push(privateProjId);

    const crossRead = await fetch(`${baseUrl}/api/v1/projects/${privateProjId}`, {
      headers: { cookie: astraCookie },
    });
    assert.ok([403, 404].includes(crossRead.status), "Astra cannot read private projects belonging to other users");

    const crossMem = await fetch(`${baseUrl}/api/v1/projects/${privateProjId}/memory`, {
      headers: { cookie: astraCookie },
    });
    assert.ok([403, 404].includes(crossMem.status), "Astra cannot read private memory belonging to other users");

    // 5. Password rotation invalidates old password and enables new password
    await provisionAstraAccount({ resetPassword: true });
    const rotatedPassword = await readLocalAstraPassword();
    assert.notEqual(rotatedPassword, initialPassword);

    const oldPassTry = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
        "x-forwarded-for": "127.0.0.1",
      },
      body: JSON.stringify({ email: ASTRA_EMAIL, password: initialPassword }),
    });
    assert.equal(oldPassTry.status, 401, "Old password rejected after rotation");

    const newPassTry = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
        "x-forwarded-for": "127.0.0.1",
      },
      body: JSON.stringify({ email: ASTRA_EMAIL, password: rotatedPassword }),
    });
    assert.equal(newPassTry.status, 200, "New rotated password authenticates cleanly");
  } finally {
    if (cleanupProjectIds.length > 0) {
      await runtime.db.delete(projects).where(inArray(projects.id, cleanupProjectIds)).catch(() => undefined);
    }
    if (cleanupUserIds.length > 0) {
      await runtime.db.delete(authUser).where(inArray(authUser.id, cleanupUserIds)).catch(() => undefined);
    }
    server?.closeAllConnections?.();
    server?.close();
    await runtime.shutdown().catch(() => undefined);
  }
});
