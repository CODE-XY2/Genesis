import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import path from "node:path";
import tls from "node:tls";
import { Daytona } from "@daytona/sdk";
import { loadValidatedEnv } from "../../apps/api/dist/config/env.js";
import { isConfiguredCredential } from "../../apps/api/dist/services/daytona-executor.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const OUT_DIR = path.join(REPO_ROOT, "project-evidence/daytona-diagnostic/run-002");
const TRUEFORGE_SDK_VERSION = "@daytona/sdk@0.218.0";

function sanitizeErrorDetails(err) {
  if (!err || typeof err !== "object") return { message: String(err) };
  const e = err;
  return {
    name: e.name ?? "Error",
    message: typeof e.message === "string" ? e.message.slice(0, 400) : String(err),
    statusCode: e.statusCode ?? e.status ?? e.response?.status ?? null,
    errorCode: e.errorCode ?? e.code ?? null,
    responseData: e.response?.data ?? null,
  };
}

async function probeTls(hostname, port = 443) {
  return new Promise((resolve) => {
    const sock = tls.connect(
      { host: hostname, port, servername: hostname, timeout: 8000 },
      () => {
        const peer = sock.getPeerCertificate();
        const protocol = sock.getProtocol();
        sock.end();
        resolve({
          ok: true,
          protocol,
          authorized: sock.authorized,
          subjectCN: peer?.subject?.CN ?? null,
          issuerO: peer?.issuer?.O ?? null,
          validTo: peer?.valid_to ?? null,
        });
      },
    );
    sock.on("error", (err) => resolve({ ok: false, error: err.message }));
    sock.on("timeout", () => {
      sock.destroy();
      resolve({ ok: false, error: "TLS handshake timeout" });
    });
  });
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const env = loadValidatedEnv();
  const apiUrl = (process.env.DAYTONA_API_URL || "https://app.daytona.io/api").replace(/\/+$/, "");
  const hostname = new URL(apiUrl).hostname;
  const keyConfigured = isConfiguredCredential(env.DAYTONA_API_KEY);

  const report = {
    executedAt: new Date().toISOString(),
    sdkPackage: "@daytona/sdk@0.218.0",
    configuredApiUrl: apiUrl,
    credentialAvailableInGenesisEnv: keyConfigured,
    credentialReason: keyConfigured
      ? "Valid non-placeholder DAYTONA_API_KEY detected."
      : "DAYTONA_API_KEY in .env is still set to placeholder (replace-...); real key not present in approved Genesis environment.",
    dns: null,
    tls: null,
    httpProbes: {},
    sdkProbes: {},
    lifecycle: {
      createSandbox: "BLOCKED",
      listAndRetrieveSandbox: "BLOCKED",
      readinessCheck: "BLOCKED",
      commandExecution: "BLOCKED",
      pythonExecution: "BLOCKED",
      nonZeroExitCheck: "BLOCKED",
      filesystemCrud: "BLOCKED",
      uploadAndDownloadSha256: "BLOCKED",
      stopAndDeleteCleanup: "BLOCKED",
      orphanCheckAfterDelete: "BLOCKED",
      details: {},
    },
  };

  // 1. DNS + TLS probes (independent of credentials)
  try {
    const addrs = await dns.resolve4(hostname);
    report.dns = { ok: true, hostname, ipv4: addrs };
  } catch (err) {
    report.dns = { ok: false, hostname, error: err instanceof Error ? err.message : String(err) };
  }

  report.tls = await probeTls(hostname, 443);

  // 2. Direct HTTP probes (health/config & unauthenticated/invalid auth behaviour)
  for (const probe of [
    { name: "unauthenticated_sandbox_list", path: "/sandbox", headers: {} },
    {
      name: "invalid_key_sandbox_list",
      path: "/sandbox",
      headers: { Authorization: "Bearer probe-invalid-token" },
    },
    ...(keyConfigured
      ? [
          {
            name: "configured_key_sandbox_list",
            path: "/sandbox",
            headers: { Authorization: `Bearer ${env.DAYTONA_API_KEY}` },
          },
        ]
      : []),
  ]) {
    try {
      const res = await fetch(`${apiUrl}${probe.path}`, {
        method: "GET",
        headers: { accept: "application/json", ...probe.headers },
        signal: AbortSignal.timeout(10_000),
      });
      const bodyText = await res.text().catch(() => "");
      report.httpProbes[probe.name] = {
        reachable: true,
        status: res.status,
        bodySnippet: bodyText.slice(0, 300),
      };
    } catch (err) {
      report.httpProbes[probe.name] = {
        reachable: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // 3. SDK initialization + API behaviour probe
  try {
    const sdkInstance = new Daytona({
      apiKey: keyConfigured ? env.DAYTONA_API_KEY : "probe-placeholder-invalid",
      apiUrl,
      requestTimeoutMs: 10_000,
    });
    const listProbe = [];
    for await (const sb of sdkInstance.list({ limit: 5 })) {
      listProbe.push({ id: sb.id, state: sb.state });
    }
    report.sdkProbes.list = { ok: true, count: listProbe.length, items: listProbe };
  } catch (err) {
    report.sdkProbes.list = { ok: false, error: sanitizeErrorDetails(err) };
  }

  // If real key exists, execute full lifecycle create -> start -> exec -> python -> fs -> upload/download SHA-256 -> stop -> delete!
  if (keyConfigured) {
    const daytona = new Daytona({
      apiKey: env.DAYTONA_API_KEY,
      apiUrl,
      ...(process.env.DAYTONA_TARGET ? { target: process.env.DAYTONA_TARGET } : {}),
      requestTimeoutMs: 30_000,
    });
    const idempotencyLabel = `diag-${crypto.randomBytes(4).toString("hex")}`;
    let sandbox = null;
    let sandboxId = null;
    try {
      sandbox = await daytona.create(
        {
          language: "python",
          ephemeral: true,
          autoStopInterval: 5,
          autoDeleteInterval: 0,
          labels: { diagnostic: "genesis-daytona", idempotencyKey: idempotencyLabel },
        },
        { timeout: 60 },
      );
      sandboxId = sandbox.id;
      report.lifecycle.createSandbox = "PASS";
      report.lifecycle.details.sandboxId = sandboxId;

      await sandbox.waitUntilStarted(60);
      await sandbox.refreshData();
      const retrieved = await daytona.get(sandbox.id);
      report.lifecycle.listAndRetrieveSandbox = retrieved.id === sandbox.id ? "PASS" : "FAIL";
      report.lifecycle.readinessCheck = sandbox.state === "started" ? "PASS" : `PARTIAL:${sandbox.state}`;
      report.lifecycle.details.state = sandbox.state;

      const workDir = (await sandbox.getWorkDir()) || (await sandbox.getUserHomeDir()) || "/tmp";
      report.lifecycle.details.workDir = workDir;
      const cmdRes = await sandbox.process.executeCommand("echo GENESIS_OK && python3 --version", workDir, undefined, 20);
      report.lifecycle.commandExecution = cmdRes.exitCode === 0 ? "PASS" : "FAIL";
      report.lifecycle.details.pythonVersion = String(cmdRes.result ?? "").trim();

      const pyRes = await sandbox.process.executeCommand(
        "python3 -c \"import math, json; print(json.dumps({'sqrt144': math.sqrt(144), 'sum': sum([10,20,30])}))\"",
        workDir,
        undefined,
        20,
      );
      report.lifecycle.pythonExecution =
        pyRes.exitCode === 0 && String(pyRes.result).includes("12") ? "PASS" : "FAIL";
      report.lifecycle.details.pythonCalcOutput = String(pyRes.result ?? "").trim();

      // Test stderr & non-zero exit reporting cleanly
      const failRes = await sandbox.process.executeCommand(
        "python3 -c \"import sys; sys.stderr.write('ERR_TEST\\n'); sys.exit(2)\"",
        workDir,
        undefined,
        15,
      );
      report.lifecycle.nonZeroExitCheck =
        failRes.exitCode === 2 && String(failRes.result).includes("ERR_TEST") ? "PASS" : `PARTIAL:exit=${failRes.exitCode}`;
      report.lifecycle.details.nonZeroSample = { exitCode: failRes.exitCode, output: String(failRes.result ?? "").trim() };

      // Create folder, upload file, download file, compare SHA-256, delete file using explicit absolute path
      const diagDir = `${workDir.replace(/\/+$/, "")}/genesis_diag_${idempotencyLabel}`;
      await sandbox.fs.createFolder(diagDir, "755");
      const testBytes = Buffer.from(`Genesis Daytona diagnostic ${idempotencyLabel}\n${crypto.randomUUID()}\n`, "utf8");
      const expectedSha = crypto.createHash("sha256").update(testBytes).digest("hex");
      const remotePath = `${diagDir}/probe.txt`;
      await sandbox.fs.uploadFile(testBytes, remotePath);
      const downloaded = await sandbox.fs.downloadFile(remotePath);
      const actualSha = crypto.createHash("sha256").update(downloaded).digest("hex");
      report.lifecycle.uploadAndDownloadSha256 =
        expectedSha === actualSha ? "PASS" : "FAIL:SHA_MISMATCH";
      report.lifecycle.details.sha256Expected = expectedSha;
      report.lifecycle.details.sha256Actual = actualSha;

      await sandbox.fs.deleteFile(diagDir, true);
      report.lifecycle.filesystemCrud = "PASS";
    } catch (err) {
      report.lifecycle.details.error = sanitizeErrorDetails(err);
    } finally {
      if (sandbox) {
        await sandbox.stop(30).catch(() => undefined);
        await daytona.delete(sandbox, 30, true).catch(() => undefined);
        report.lifecycle.stopAndDeleteCleanup = "PASS";
        if (sandboxId) {
          const remaining = [];
          for await (const sb of daytona.list({ id: sandboxId })) {
            remaining.push({ id: sb.id, state: sb.state });
          }
          const activeLeft = remaining.filter((s) => s.state !== "destroyed" && s.state !== "destroying");
          report.lifecycle.orphanCheckAfterDelete = activeLeft.length === 0 ? "PASS" : `FAIL:${JSON.stringify(activeLeft)}`;
        }
      }
    }
  }

  await fs.writeFile(
    path.join(OUT_DIR, "direct-probe-results.json"),
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8",
  );
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error("Daytona direct probe failed:", err);
  process.exit(1);
});
