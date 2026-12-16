import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { serve } from "@hono/node-server";
import { chromium } from "playwright-core";
import { inArray } from "drizzle-orm";
import { authUser, projects, runGenesisMigrations } from "../../packages/database/dist/index.js";
import { createStage2App } from "../../apps/api/dist/app.js";
import { loadValidatedEnv } from "../../apps/api/dist/config/env.js";
import { createStage2Runtime } from "../../apps/api/dist/runtime.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const SHOTS_DIR = path.join(REPO_ROOT, "project-evidence/stage-05/run-001/screenshots");
const LOGS_DIR = path.join(REPO_ROOT, "project-evidence/stage-05/run-001/logs");
const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

async function waitReady(url, ms = 20_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.ok || r.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

await fs.mkdir(SHOTS_DIR, { recursive: true });
await fs.mkdir(LOGS_DIR, { recursive: true });

const baseEnv = loadValidatedEnv();
const tmpStorageRoot = await fs.mkdtemp(path.join(os.tmpdir(), "genesis-s5-ui-storage-"));
const tmpFixtureDir = await fs.mkdtemp(path.join(os.tmpdir(), "genesis-s5-ui-fix-"));
const internalToken = `sci_ui_${crypto.randomBytes(8).toString("hex")}`;
const pyPort = 39514;
const webPort = 39515;

// Build small test files
const csvPath = path.join(tmpFixtureDir, "solar_metrics.csv");
await fs.writeFile(csvPath, "run,flux,eta\nR1,850,0.74\nR2,920,0.76\n", "utf8");
const xssSvgPath = path.join(tmpFixtureDir, "bad.svg");
await fs.writeFile(xssSvgPath, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "utf8");
const wavPath = path.join(tmpFixtureDir, "spoken_ui.wav");
const aiffPath = path.join(tmpFixtureDir, "spoken_ui.aiff");
execFileSync("say", ["-v", "Samantha", "-o", aiffPath, "Collector plate efficiency test complete."]);
execFileSync("ffmpeg", ["-y", "-i", aiffPath, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wavPath], { stdio: "ignore" });

const pyProc = spawn(
  path.join(REPO_ROOT, "services/scientific/.venv/bin/uvicorn"),
  ["genesis_scientific.app:app", "--host", "127.0.0.1", "--port", String(pyPort)],
  {
    cwd: path.join(REPO_ROOT, "services/scientific"),
    env: { ...process.env, PYTHONPATH: "src", SCI_INTERNAL_TOKEN: internalToken },
    stdio: "ignore",
  },
);

const apiPort = 39516;
const runtime = createStage2Runtime({
  ...baseEnv,
  NODE_ENV: "development",
  APP_API_PORT: apiPort,
  CORS_ORIGIN: `http://127.0.0.1:${webPort}`,
  BETTER_AUTH_URL: `http://127.0.0.1:${apiPort}`,
  FILE_STORAGE_ROOT: tmpStorageRoot,
  SCI_SERVICE_URL: `http://127.0.0.1:${pyPort}`,
  SCI_INTERNAL_TOKEN: internalToken,
});
await runGenesisMigrations(runtime.pool);
runtime.outbox.startPolling(100);

const app = createStage2App(runtime);
const server = await new Promise((resolve) => {
  const s = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: apiPort }, () => resolve(s));
});
const apiUrl = `http://127.0.0.1:${apiPort}`;

// Rebuild web with matching local API origin? No, Next.js uses NEXT_PUBLIC_API_BASE_URL at dev/runtime if started via next start on custom build or dev server!
// Wait: apps/web defaults NEXT_PUBLIC_API_URL to http://127.0.0.1:3001. So let's use standard next start/dev with NEXT_PUBLIC_API_URL OR start `next dev` / test on 3000 -> 3001?
// Let's check ports 3000 & 3001 cleanly or run `next dev --port 39515` with NEXT_PUBLIC_API_URL=http://127.0.0.1:39516!
const webProc = spawn("npx", ["next", "dev", "-H", "127.0.0.1", "-p", String(webPort)], {
  cwd: path.join(REPO_ROOT, "apps/web"),
  env: {
    ...process.env,
    NEXT_PUBLIC_API_BASE_URL: apiUrl,
    NEXT_PUBLIC_API_URL: apiUrl,
  },
  stdio: "ignore",
});

const consoleErrors = [];
let browser;
const createdUsers = [];
const createdProjects = [];

try {
  await waitReady(`http://127.0.0.1:${pyPort}/health`);
  await waitReady(`http://127.0.0.1:${webPort}/login`);

  browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu-sandbox"],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const failedApiResponses = [];
  page.on("response", (res) => {
    const url = res.url();
    if (res.status() >= 400 && !url.endsWith("/favicon.ico")) {
      failedApiResponses.push(`${res.status()} ${url}`);
    }
  });
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("404 (Not Found)")) {
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => consoleErrors.push(err.message));

  const email = `s5ui_${crypto.randomBytes(4).toString("hex")}@example.test`;
  const signupRes = await fetch(`${apiUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: `http://127.0.0.1:${webPort}` },
    body: JSON.stringify({ name: "Stage5 UI", email, password: "Stage5UiPass!2026" }),
  });
  assert.equal(signupRes.status, 200);
  const signupJson = await signupRes.json();
  createdUsers.push(signupJson.user.id);
  const cookieHeader = signupRes.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

  const projRes = await fetch(`${apiUrl}/api/v1/projects`, {
    method: "POST",
    headers: { cookie: cookieHeader, "content-type": "application/json" },
    body: JSON.stringify({
      title: "Stage 5 Browser Workspace Verification",
      research_domain: "Physics",
      objective: "Verify ResourcesPanel ingestion states and AudioRecorderModal transcription flow",
    }),
  });
  const proj = (await projRes.json()).data.project;
  createdProjects.push(proj.id);

  // Also upload WAV & spoofed SVG via API first to verify all pills, plus upload CSV via real browser input!
  const wavForm = new FormData();
  wavForm.set("file", new File([await fs.readFile(wavPath)], "spoken_ui.wav", { type: "audio/wav" }));
  const wavUp = await fetch(`${apiUrl}/api/v1/projects/${proj.id}/resources?ingest=none`, {
    method: "POST",
    headers: { cookie: cookieHeader },
    body: wavForm,
  }).then((r) => r.json());

  // Attach authentic signed Better Auth session cookie obtained from signup directly to browser context
  const setCookies = signupRes.headers.getSetCookie();
  const browserCookies = setCookies.map((raw) => {
    const [pair] = raw.split(";");
    const eqIdx = pair.indexOf("=");
    return {
      name: pair.slice(0, eqIdx).trim(),
      value: pair.slice(eqIdx + 1).trim(),
      url: `http://127.0.0.1:${webPort}`,
    };
  });
  await ctx.addCookies(browserCookies);
  consoleErrors.length = 0;
  failedApiResponses.length = 0;

  await page.goto(`http://127.0.0.1:${webPort}/app/research/${proj.id}`, { waitUntil: "domcontentloaded" });
  const resPanel = page.locator('[aria-label="Project Resources Panel"]');
  await resPanel.waitFor({ state: "visible", timeout: 20_000 });

  // Upload real CSV + XSS SVG through browser file input!
  const fileInput = resPanel.locator('input[type="file"]');
  await fileInput.setInputFiles([csvPath, xssSvgPath]);

  // Wait for CSV to transition through async queue to `ready` and xss.svg to `quarantined`
  await resPanel.getByText("solar_metrics.csv").waitFor({ state: "visible", timeout: 10_000 });
  await resPanel.getByText("bad.svg").waitFor({ state: "visible", timeout: 10_000 });

  for (let i = 0; i < 30; i += 1) {
    const text = await resPanel.innerText();
    if (text.includes("ready") && text.includes("quarantined")) break;
    await page.waitForTimeout(400);
  }
  const panelText = await resPanel.innerText();
  assert.ok(panelText.toLowerCase().includes("ready"), `Expected 'ready' badge in ResourcesPanel: ${panelText}`);
  assert.ok(panelText.toLowerCase().includes("quarantined"), `Expected 'quarantined' badge in ResourcesPanel: ${panelText}`);
  assert.ok(panelText.includes("chunks"), `Expected extracted chunk count indicator in ResourcesPanel: ${panelText}`);

  await page.screenshot({ path: path.join(SHOTS_DIR, "stage5-resources-lifecycle.png") });

  // Open Audio modal and confirm Stage 5 Auto-transcribe UI renders cleanly
  await resPanel.getByRole("button", { name: "Audio" }).click();
  await page.getByText("Auto-transcribe (English)").waitFor({ state: "visible" });
  await page.screenshot({ path: path.join(SHOTS_DIR, "stage5-audio-modal.png") });

  assert.equal(failedApiResponses.length, 0, `Unexpected API/page >=400 responses: ${failedApiResponses.join("; ")}`);
  assert.equal(consoleErrors.length, 0, `Unexpected browser console errors: ${consoleErrors.join("; ")}`);

  const summary = {
    checkedAt: new Date().toISOString(),
    uiReadyBadgeObserved: true,
    uiQuarantinedBadgeObserved: true,
    uiChunksCountObserved: true,
    uiAutoTranscribeButtonRendered: true,
    browserConsoleErrors: consoleErrors.length,
    uploadedWavArtifactId: wavUp.data.artifact.id,
  };
  await fs.writeFile(path.join(LOGS_DIR, "stage5-ui-verify.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
} finally {
  if (browser) await browser.close().catch(() => undefined);
  webProc.kill("SIGTERM");
  await new Promise((r) => server.close(r));
  if (createdProjects.length > 0) {
    await runtime.db.delete(projects).where(inArray(projects.id, createdProjects)).catch(() => undefined);
  }
  if (createdUsers.length > 0) {
    await runtime.db.delete(authUser).where(inArray(authUser.id, createdUsers)).catch(() => undefined);
  }
  await runtime.shutdown();
  pyProc.kill("SIGTERM");
  await fs.rm(tmpStorageRoot, { recursive: true, force: true }).catch(() => undefined);
  await fs.rm(tmpFixtureDir, { recursive: true, force: true }).catch(() => undefined);
}
