import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { serve } from "@hono/node-server";
import { eq } from "drizzle-orm";
import { chromium } from "playwright-core";
import { authUser, projects } from "../../packages/database/dist/index.js";
import { createStage2App } from "../../apps/api/dist/app.js";
import { loadValidatedEnv } from "../../apps/api/dist/config/env.js";
import { createStage2Runtime } from "../../apps/api/dist/runtime.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const EVIDENCE_DIR = process.env.STAGE6_EVIDENCE_DIR
  ? path.resolve(REPO_ROOT, process.env.STAGE6_EVIDENCE_DIR)
  : path.join(REPO_ROOT, "project-evidence/stage-06/run-001");
const SHOTS_DIR = path.join(EVIDENCE_DIR, "screenshots");
const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

async function startScientificServer(port, internalToken) {
  const pythonBin = path.join(REPO_ROOT, "services/scientific/.venv/bin/python");
  const child = spawn(
    pythonBin,
    ["-m", "uvicorn", "genesis_scientific.app:app", "--host", "127.0.0.1", "--port", String(port)],
    {
      cwd: path.join(REPO_ROOT, "services/scientific"),
      env: {
        ...process.env,
        PYTHONPATH: path.join(REPO_ROOT, "services/scientific/src"),
        SCI_INTERNAL_TOKEN: internalToken ?? "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  for (let i = 0; i < 60; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`);
      if (r.ok) return child;
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  child.kill("SIGKILL");
  throw new Error("Python scientific server failed to start for Stage 6 UI verification.");
}

async function startNextServer(apiPort, webPort) {
  const child = spawn("npm", ["run", "start", "-w", "@genesis/web", "--", "-p", String(webPort), "-H", "127.0.0.1"], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      NODE_ENV: "production",
      NEXT_PUBLIC_API_URL: `http://127.0.0.1:${apiPort}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (let i = 0; i < 60; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${webPort}/login`);
      if (r.ok) return child;
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill("SIGKILL");
  throw new Error("Next.js server failed to start for Stage 6 UI verification.");
}

async function run() {
  await fs.mkdir(SHOTS_DIR, { recursive: true });
  const baseEnv = loadValidatedEnv();
  const sciPort = 18003;
  const webPort = 3000;
  const apiPort = 3001;

  const sciChild = await startScientificServer(sciPort, baseEnv.SCI_INTERNAL_TOKEN);
  const env = {
    ...baseEnv,
    NODE_ENV: "test",
    SCI_SERVICE_URL: `http://127.0.0.1:${sciPort}`,
    CORS_ALLOWED_ORIGINS: `http://127.0.0.1:${webPort},http://localhost:${webPort}`,
  };
  const runtime = createStage2Runtime(env);
  const app = createStage2App(runtime);
  let apiServer;
  await new Promise((resolve, reject) => {
    apiServer = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: apiPort }, () => resolve());
    apiServer.on("error", reject);
  });
  runtime.outbox.startPolling(100);

  const nextChild = await startNextServer(apiPort, webPort);
  const webBase = `http://127.0.0.1:${webPort}`;

  const consoleErrors = [];
  const pageErrors = [];
  const failed5xx = [];
  let userId = null;
  let projectId = null;

  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const http4xx5xx = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 400) http4xx5xx.push(`${res.status()} ${res.url()}`);
      if (res.status() >= 500) failed5xx.push(`${res.status()} ${res.url()}`);
    });

    const email = `s6ui_${crypto.randomBytes(4).toString("hex")}@example.com`;
    const pass = "Stage6UiPass!2026";
    const signup = await fetch(`http://127.0.0.1:${apiPort}/api/auth/sign-up/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: webBase,
        "x-forwarded-for": "127.0.0.1",
      },
      body: JSON.stringify({ name: "Stage6 UI Verifier", email, password: pass }),
    });
    assert.equal(signup.status, 200);
    const sJson = await signup.json();
    userId = sJson.user.id;

    // Login through real UI
    await page.goto(`${webBase}/login`, { waitUntil: "networkidle" });
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', pass);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/app/, { timeout: 15_000 });

    // Create project via authenticated browser request + open workspace
    const projCreate = await page.evaluate(async (apiUrl) => {
      const r = await fetch(`${apiUrl}/api/v1/projects`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "Stage 6 UI Live Orchestration",
          research_domain: "thermal-engineering",
          objective: "Evaluate solar collector thermal efficiency curve across irradiance points.",
          constraints_json: { budget: "local" },
          desired_outcomes_json: ["Executive Brief", "Full Report"],
          visibility: "private",
        }),
      });
      return r.json();
    }, `http://127.0.0.1:${apiPort}`);
    projectId = projCreate.data.project.id;

    await page.goto(`${webBase}/app/research/${projectId}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('button:has-text("Generate Master Plan")', { timeout: 15_000 });

    // Verify 1:2 split + honest Configured stage model label
    const topCardBox = await page.locator('[data-testid="workspace-top-status-card"]').boundingBox();
    const bottomBox = await page.locator('[data-testid="workspace-bottom-terminal"]').boundingBox();
    assert.ok(topCardBox && bottomBox);
    assert.ok(bottomBox.height > topCardBox.height, "1:2 vertical split bottom > top maintained");
    const statusText = await page.locator('[data-testid="workspace-top-status-card"]').innerText();
    assert.ok(statusText.includes("Configured stage model"), "Honest configured stage model shown before active execution");
    assert.equal(statusText.includes("11434") || statusText.includes("ollama-local/"), false, "Never expose internal ports/provider IDs");

    // 1. Verify Daytona readiness badge & click "Generate Master Plan" -> Gate 1 card appears
    await page.waitForSelector('[data-testid="daytona-status-pill"]:has-text("Sandbox: Daytona Ready")', { timeout: 15_000 });
    await page.click('button:has-text("Generate Master Plan")');
    await page.waitForSelector('[data-testid="inline-approval-card"]:has-text("Gate 1")', { timeout: 15_000 });
    await page.screenshot({ path: path.join(SHOTS_DIR, "01-gate1-plan-approval.png"), fullPage: true });

    // 2. Click Approve on Gate 1 -> "Execute Approved Run" button becomes active
    await page.click('[data-testid="inline-approval-card"] button:has-text("Approve")');
    await page.waitForSelector('button:has-text("Execute Approved Run")', { timeout: 15_000 });

    // 3. Click Execute Approved Run -> runs specialist pipeline (including live Daytona sandbox) -> opens Gate 3 Review & populates Outputs
    await page.click('button:has-text("Execute Approved Run")');
    await page.waitForSelector('[data-testid="inline-approval-card"]:has-text("Gate 3")', { timeout: 60_000 });
    await page.screenshot({ path: path.join(SHOTS_DIR, "02-gate3-deliverables.png"), fullPage: true });

    // 4. Open Details tab -> verify Quality Checkpoints + Memory render cleanly without <think> leaks
    await page.click('button[role="tab"]:has-text("details")');
    await page.waitForTimeout(400);
    const detailsText = await page.locator('[data-testid="workspace-bottom-terminal"]').innerText();
    assert.ok(detailsText.includes("Quality Checkpoints"));
    assert.equal(detailsText.includes("<think>"), false, "Zero raw chain-of-thought tags leaked");
    await page.screenshot({ path: path.join(SHOTS_DIR, "03-details-checkpoints-memory.png"), fullPage: true });

    // 5. Approve Gate 3 -> run transitions to completed
    await page.click('[data-testid="inline-approval-card"] button:has-text("Approve")');
    await page.waitForSelector('[data-testid="workspace-top-status-card"]:has-text("completed")', { timeout: 15_000 });
    await page.screenshot({ path: path.join(SHOTS_DIR, "04-completed-workspace.png"), fullPage: true });

    console.log("HTTP >= 400 observed:", http4xx5xx);
    const unexpectedErrors = http4xx5xx.filter(
      (entry) =>
        !entry.includes("/favicon.ico") &&
        !(entry.startsWith("401 ") && entry.includes("/api/v1/me")),
    );
    assert.equal(unexpectedErrors.length, 0, `Unexpected HTTP errors: ${unexpectedErrors.join(" | ")}`);
    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join(" | ")}`);
    assert.equal(failed5xx.length, 0, `5xx errors: ${failed5xx.join(" | ")}`);

    await fs.mkdir(path.join(EVIDENCE_DIR, "artifacts"), { recursive: true });
    await fs.writeFile(
      path.join(EVIDENCE_DIR, "artifacts/stage6-ui-results.json"),
      JSON.stringify(
        {
          status: "PASS",
          consoleErrors,
          pageErrors,
          failed5xx,
          screenshots: [
            "01-gate1-plan-approval.png",
            "02-gate3-deliverables.png",
            "03-details-checkpoints-memory.png",
            "04-completed-workspace.png",
          ],
        },
        null,
        2,
      ),
      "utf8",
    );
    console.log("Stage 6 Playwright UI verification PASS.");
  } finally {
    await browser.close().catch(() => undefined);
    if (projectId) await runtime.db.delete(projects).where(eq(projects.id, projectId)).catch(() => undefined);
    if (userId) await runtime.db.delete(authUser).where(eq(authUser.id, userId)).catch(() => undefined);
    apiServer?.closeAllConnections?.();
    apiServer?.close();
    await runtime.shutdown().catch(() => undefined);
    nextChild.kill("SIGKILL");
    sciChild.kill("SIGKILL");
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Stage 6 UI verification FAILED:", err);
    process.exit(1);
  });
