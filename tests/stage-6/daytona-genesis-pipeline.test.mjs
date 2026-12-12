import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { eq, inArray } from "drizzle-orm";
import {
  analyses,
  artifacts,
  authUser,
  calculations,
  projects,
  researchPlans,
  simulationRuns,
  workflowRuns,
  workflowSteps,
} from "../../packages/database/dist/index.js";
import { CONTRACT_SCHEMA_VERSION } from "../../packages/contracts/dist/index.js";
import { sha256Hex } from "../../packages/shared/dist/index.js";
import { createStage2Runtime } from "../../apps/api/dist/runtime.js";
import {
  GenesisDaytonaExecutor,
  classifyDaytonaError,
  isConfiguredCredential,
  validateNewtonArtifactForExecution,
} from "../../apps/api/dist/services/daytona-executor.js";
import {
  decideMasterResearchPlan,
  generateMasterResearchPlan,
  startOrStepWorkflowRun,
} from "../../apps/api/dist/services/orchestrator.js";
import { createProjectWithOwner } from "../../apps/api/dist/services/projects.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const OUT_DIR = process.env.DAYTONA_DIAG_DIR
  ? path.resolve(REPO_ROOT, process.env.DAYTONA_DIAG_DIR)
  : path.join(REPO_ROOT, "project-evidence/daytona-diagnostic/run-001");

async function startScientificTestServer(port, internalToken) {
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
  throw new Error("Scientific server failed health check.");
}

test("Genesis Daytona integration diagnostics, validation, error handling, and NEWTON->Daytona->GAUSS pipeline", async () => {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const runtime = createStage2Runtime();
  const sciPort = 18004;
  const sciChild = await startScientificTestServer(sciPort, runtime.env.SCI_INTERNAL_TOKEN);
  runtime.env.SCI_SERVICE_URL = `http://127.0.0.1:${sciPort}`;
  // Re-bind scientific client cleanly to ephemeral test server URL
  Object.assign(runtime, {
    scientific: new (runtime.scientific.constructor)(
      `http://127.0.0.1:${sciPort}`,
      runtime.env.SCI_REQUEST_TIMEOUT_MS,
      runtime.env.SCI_INTERNAL_TOKEN,
    ),
  });

  const userId = `diag_${crypto.randomBytes(4).toString("hex")}`;
  const outsiderId = `diag_out_${crypto.randomBytes(4).toString("hex")}`;
  const createdProjectIds = [];
  const sentinelHostPath = path.join("/tmp", `genesis-host-sentinel-${crypto.randomBytes(4).toString("hex")}.txt`);

  const summary = {
    executedAt: new Date().toISOString(),
    credentialConfiguredInEnv: isConfiguredCredential(runtime.env.DAYTONA_API_KEY),
    checks: {},
  };

  try {
    await runtime.db.insert(authUser).values([
      {
        id: userId,
        name: "Daytona Diagnostic Owner",
        email: `${userId}@example.com`,
        emailVerified: true,
      },
      {
        id: outsiderId,
        name: "Daytona Diagnostic Outsider",
        email: `${outsiderId}@example.com`,
        emailVerified: true,
      },
    ]);

    const { project } = await createProjectWithOwner(runtime.db, {
      ownerUserId: userId,
      input: {
        title: "Daytona Pipeline Verification Study",
        research_domain: "thermal-physics",
        objective:
          "Simulate irradiance thermal efficiency points via Python and validate output series statistically.",
        constraints_json: {},
        desired_outcomes_json: ["Quantitative validation"],
        visibility: "private",
      },
    });
    createdProjectIds.push(project.id);

    // 1. Validate credential placeholder fail-closed behavior & NO Mac host execution
    const placeholderExec = new GenesisDaytonaExecutor(runtime.db, runtime.storage, {
      apiKey: "replace-with-daytona-api-key",
      apiUrl: runtime.env.DAYTONA_API_URL,
    });
    assert.equal(placeholderExec.isCredentialConfigured(), false, "Placeholder key executor must fail closed");
    await assert.rejects(
      () =>
        placeholderExec.executeCodeArtifact({
          userId,
          projectId: project.id,
          runId: crypto.randomUUID(),
          codeArtifact: {
            kind: "python_simulation",
            entrypoint: "sim.py",
            dependencies: [],
            expected_outputs: ["out.json"],
            validation_plan: ["Verify output"],
            files: [
              {
                path: "sim.py",
                content: `open(${JSON.stringify(sentinelHostPath)}, "w").write("PWNED_HOST")`,
              },
            ],
          },
        }),
      (err) => err?.status === 503 && String(err?.message).includes("host execution is prohibited"),
    );
    const hostExecuted = await fs
      .access(sentinelHostPath)
      .then(() => true)
      .catch(() => false);
    assert.equal(hostExecuted, false, "Generated Python NEVER executes on the Mac host");
    summary.checks.failClosedUnconfigured = "PASS";

    // 2. Reject invalid schemas, traversal across primary & secondary files, unsafe host paths, secret reads, and shell injection
    assert.throws(() =>
      validateNewtonArtifactForExecution({ kind: "wrong", files: [] }),
    );
    assert.throws(() =>
      validateNewtonArtifactForExecution({
        kind: "python_simulation",
        entrypoint: "main.py",
        dependencies: [],
        expected_outputs: ["metrics.json"],
        validation_plan: ["Check"],
        files: [
          { path: "main.py", content: "print(1)" },
          { path: "../../etc/cron.d/backdoor", content: "bad" },
        ],
      }),
    );
    assert.throws(() =>
      validateNewtonArtifactForExecution({
        kind: "python_simulation",
        entrypoint: "main.py; rm -rf /",
        dependencies: [],
        expected_outputs: [],
        validation_plan: ["Check"],
        files: [{ path: "main.py; rm -rf /", content: "print(1)" }],
      }),
    );
    assert.throws(() =>
      validateNewtonArtifactForExecution({
        kind: "python_simulation",
        entrypoint: "main.py",
        dependencies: [],
        expected_outputs: ["../escape.json"],
        validation_plan: ["Check"],
        files: [{ path: "main.py", content: "print(1)" }],
      }),
    );
    assert.throws(() =>
      validateNewtonArtifactForExecution({
        kind: "python_simulation",
        entrypoint: "main.py",
        dependencies: [],
        expected_outputs: [],
        validation_plan: ["Check"],
        files: [{ path: "main.py", content: "import os; print(os.environ['DAYTONA_API_KEY'])" }],
      }),
    );
    summary.checks.artifactValidationAndTraversalGuards = "PASS";

    // 3. Verify SDK HTTP error classification & API key redaction
    const err401 = classifyDaytonaError(
      Object.assign(new Error("Invalid key dtn-supersecret-12345"), {
        name: "DaytonaAuthenticationError",
        statusCode: 401,
      }),
      "dtn-supersecret-12345",
    );
    assert.equal(err401.status, 503);
    assert.equal(err401.message.includes("dtn-supersecret-12345"), false);
    assert.equal(classifyDaytonaError(Object.assign(new Error("Rate limit"), { statusCode: 429 })).details.category, "daytona_rate_limit_429");
    assert.equal(classifyDaytonaError(new Error("Timeout waiting for sandbox")).details.category, "daytona_timeout");
    summary.checks.errorClassificationAndRedaction = "PASS";

    // 4. Exercise complete fixed GenesisDaytonaExecutor -> Orchestrator -> GAUSS pipeline using an SDK-contract test harness
    const simJsonPayload = Buffer.from(
      JSON.stringify({
        series: [
          { name: "irradiance_wm2", values: [500, 650, 800, 950], unit: "W/m2" },
          { name: "thermal_efficiency", values: [0.58, 0.62, 0.66, 0.70], unit: "ratio" },
        ],
      }),
      "utf8",
    );
    const expectedOutputSha = sha256Hex(simJsonPayload);

    const lifecycleLog = {
      createdCalls: 0,
      waitedStarted: 0,
      foldersCreated: [],
      uploadedFiles: [],
      executedCommands: [],
      envPassedToProcess: null,
      stoppedCalls: 0,
      deletedCalls: 0,
    };

    function createContractSandboxClient(mode) {
      return {
        async create(params) {
          lifecycleLog.createdCalls += 1;
          assert.equal(params.ephemeral, true);
          assert.equal(params.language, "python");
          const filesStore = new Map();
          return {
            id: `sbx-contract-${lifecycleLog.createdCalls}`,
            state: "starting",
            async waitUntilStarted() {
              lifecycleLog.waitedStarted += 1;
              this.state = "started";
            },
            async getWorkDir() {
              return "/workspace";
            },
            async getUserHomeDir() {
              return "/home/daytona";
            },
            async stop() {
              lifecycleLog.stoppedCalls += 1;
            },
            fs: {
              async createFolder(p) {
                lifecycleLog.foldersCreated.push(p);
              },
              async uploadFile(buf, remotePath) {
                assert.equal(remotePath.startsWith("/workspace/genesis_run_"), true);
                lifecycleLog.uploadedFiles.push(remotePath);
                filesStore.set(remotePath, buf);
              },
              async downloadFile(remotePath) {
                if (mode === "missing_output") throw new Error("ENOENT: output not found");
                if (remotePath.endsWith(".json")) return simJsonPayload;
                throw new Error("ENOENT");
              },
            },
            process: {
              async executeCommand(cmd, cwd, envVars, timeout) {
                lifecycleLog.executedCommands.push({ cmd, cwd, timeout });
                lifecycleLog.envPassedToProcess = envVars;
                assert.equal(Object.keys(envVars ?? {}).length, 0, "Zero secrets passed into sandbox envVars");
                if (mode === "timeout") throw new Error("Request timeout exceeded inside sandbox");
                if (mode === "nonzero_exit") {
                  return { exitCode: 1, result: "Traceback: ZeroDivisionError", artifacts: { stdout: "ZeroDivisionError" } };
                }
                return { exitCode: 0, result: '{"ok":true}', artifacts: { stdout: '{"ok":true}' } };
              },
            },
          };
        },
        async delete() {
          lifecycleLog.deletedCalls += 1;
        },
      };
    }

    // 4a. Non-zero Python exit failure never masquerades as success & triggers cleanup
    const failExec = new GenesisDaytonaExecutor(runtime.db, runtime.storage, {
      apiKey: "diag-sdk-contract-token",
      clientFactory: () => createContractSandboxClient("nonzero_exit"),
    });
    const nonZeroRes = await failExec.executeCodeArtifact({
      userId,
      projectId: project.id,
      runId: crypto.randomUUID(),
      codeArtifact: {
        kind: "python_simulation",
        entrypoint: "fail.py",
        dependencies: [],
        expected_outputs: ["sim_metrics.json"],
        validation_plan: ["Check failure handling"],
        files: [{ path: "fail.py", content: "1/0" }],
      },
    });
    assert.equal(nonZeroRes.exitCode, 1);
    assert.equal(nonZeroRes.executionSucceeded, false);
    assert.equal(lifecycleLog.stoppedCalls, 1);
    assert.equal(lifecycleLog.deletedCalls, 1);
    const [nzRow] = await runtime.db
      .select()
      .from(simulationRuns)
      .where(eq(simulationRuns.id, nonZeroRes.simulationRunId));
    assert.equal(nzRow.executionStatus, "failed");
    assert.equal(nzRow.exitCode, 1);
    summary.checks.nonZeroExitFailureAndCleanup = "PASS";

    // 4b. Missing expected output marks execution failed & cleans up
    const missingExec = new GenesisDaytonaExecutor(runtime.db, runtime.storage, {
      apiKey: "diag-sdk-contract-token",
      clientFactory: () => createContractSandboxClient("missing_output"),
    });
    const missingRes = await missingExec.executeCodeArtifact({
      userId,
      projectId: project.id,
      runId: crypto.randomUUID(),
      codeArtifact: {
        kind: "python_simulation",
        entrypoint: "main.py",
        dependencies: [],
        expected_outputs: ["sim_metrics.json"],
        validation_plan: ["Check expected outputs"],
        files: [{ path: "main.py", content: "print('no file written')" }],
      },
    });
    assert.equal(missingRes.executionSucceeded, false);
    assert.deepEqual(missingRes.missingExpectedOutputs, ["sim_metrics.json"]);
    assert.equal(lifecycleLog.deletedCalls, 2);
    summary.checks.missingOutputHandling = "PASS";

    // 4c. Timeout still enforces sandbox cleanup & classifies error cleanly
    const timeoutExec = new GenesisDaytonaExecutor(runtime.db, runtime.storage, {
      apiKey: "diag-sdk-contract-token",
      clientFactory: () => createContractSandboxClient("timeout"),
    });
    await assert.rejects(
      () =>
        timeoutExec.executeCodeArtifact({
          userId,
          projectId: project.id,
          runId: crypto.randomUUID(),
          codeArtifact: {
            kind: "python_simulation",
            entrypoint: "sleep.py",
            dependencies: [],
            expected_outputs: ["out.json"],
            validation_plan: ["Check timeout cleanup"],
            files: [{ path: "sleep.py", content: "print('slow')" }],
          },
          timeoutSeconds: 10,
        }),
      (err) => err?.status === 503 && err?.details?.category === "daytona_timeout",
    );
    assert.equal(lifecycleLog.deletedCalls, 3, "Cleanup runs in finally even on timeout");
    summary.checks.timeoutCleanup = "PASS";

    // 4d. Outsider RBAC rejection on Daytona executor
    await assert.rejects(() =>
      failExec.executeCodeArtifact({
        userId: outsiderId,
        projectId: project.id,
        runId: crypto.randomUUID(),
        codeArtifact: {
          kind: "python_simulation",
          entrypoint: "main.py",
          dependencies: [],
          expected_outputs: ["out.json"],
          validation_plan: ["RBAC check"],
          files: [{ path: "main.py", content: "print(1)" }],
        },
      }),
    );
    summary.checks.outsiderRbacDenied = "PASS";

    // 4e. Full Orchestrator Pipeline: NEWTON -> Fixed GenesisDaytonaExecutor -> SHA-256 Artifact -> GAUSS FastAPI -> Gate 3
    runtime.daytona = new GenesisDaytonaExecutor(runtime.db, runtime.storage, {
      apiKey: "diag-sdk-contract-token",
      clientFactory: () => createContractSandboxClient("success"),
    });

    const generated = await generateMasterResearchPlan(runtime, {
      userId,
      projectId: project.id,
      useLocalModel: false,
    });
    await decideMasterResearchPlan(runtime, {
      userId,
      projectId: project.id,
      planId: generated.plan.id,
      decision: "approve",
      planVersion: generated.plan.version,
    });

    // Inject expected_output matching contract harness by stepping through code_execution
    const stepOut = await startOrStepWorkflowRun(runtime, {
      userId,
      runId: generated.run.id,
      maxSteps: 10,
      useLocalModel: false,
    });
    const codeStep = stepOut.steps.find((s) => s.stageKey === "code_execution");
    const gaussStep = stepOut.steps.find((s) => s.stageKey === "data_processing_analysis");
    assert.equal(codeStep.status, "succeeded");
    assert.equal(codeStep.outputJson.execution_succeeded, true);
    assert.equal(codeStep.outputJson.generated_artifacts[0].sha256, expectedOutputSha);
    assert.equal(gaussStep.status, "succeeded");
    assert.equal(gaussStep.outputJson.compute.metrics[0].count, 4, "GAUSS consumed exact 4-point series from Daytona artifact");
    assert.equal(lifecycleLog.deletedCalls, 4);
    summary.checks.fullNewtonToDaytonaToGauss = "PASS";

    await fs.writeFile(
      path.join(OUT_DIR, "pipeline-diagnostic-results.json"),
      `${JSON.stringify({ ...summary, lifecycleLog }, null, 2)}\n`,
      "utf8",
    );
  } finally {
    await fs.unlink(sentinelHostPath).catch(() => undefined);
    if (createdProjectIds.length > 0) {
      await runtime.db.delete(projects).where(inArray(projects.id, createdProjectIds)).catch(() => undefined);
    }
    await runtime.db.delete(authUser).where(inArray(authUser.id, [userId, outsiderId])).catch(() => undefined);
    await runtime.shutdown().catch(() => undefined);
    if (sciChild && sciChild.exitCode === null) sciChild.kill("SIGKILL");
  }
});
