import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { and, eq, inArray } from "drizzle-orm";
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
  isConfiguredCredential,
  validateNewtonArtifactForExecution,
} from "../../apps/api/dist/services/daytona-executor.js";
import { executeAgentTurnSerialized } from "../../apps/api/dist/services/agent-runtime.js";
import {
  decideMasterResearchPlan,
  generateMasterResearchPlan,
  startOrStepWorkflowRun,
} from "../../apps/api/dist/services/orchestrator.js";
import { createProjectWithOwner } from "../../apps/api/dist/services/projects.js";
import { retryAuthorizedWorkflowRun } from "../../apps/api/dist/services/research.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const OUT_DIR = path.join(REPO_ROOT, "project-evidence/daytona-diagnostic/run-002");
const TRUEFORGE_CLI = "/opt/homebrew/lib/node_modules/@truefoundry/trueforge/dist/cli.js";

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
    if (child.exitCode !== null) {
      throw new Error(`Scientific service exited prematurely (${child.exitCode}).`);
    }
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`);
      if (r.ok) return child;
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  child.kill("SIGKILL");
  throw new Error("Scientific service failed health check.");
}

async function isTrueforgeHealthy(baseUrl) {
  try {
    const r = await fetch(`${baseUrl}/healthz`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

async function startHostedTrueForgeIfNeeded(env) {
  if (await isTrueforgeHealthy(env.TRUEFORGE_BASE_URL)) {
    return { alreadyRunning: true, stop: async () => undefined };
  }
  const port = new URL(env.TRUEFORGE_BASE_URL).port || "8791";
  const dbUrl = new URL(env.DATABASE_URL);
  const pgUser = decodeURIComponent(dbUrl.username);
  const pgPassword = decodeURIComponent(dbUrl.password);
  const pgHost = dbUrl.hostname;
  const pgPort = dbUrl.port || "5432";
  const tfDb = process.env.TRUEFORGE_POSTGRES_DB || "trueforge";
  const tfSchema = process.env.TRUEFORGE_POSTGRES_SCHEMA || "trueforge";
  const tfRedis = process.env.TRUEFORGE_REDIS_URL || "redis://127.0.0.1:6379/1";

  const childEnv = { ...process.env };
  delete childEnv.REDIS_HOST;
  delete childEnv.REDIS_PORT;
  delete childEnv.DATABASE_URL;

  const child = spawn(process.execPath, [TRUEFORGE_CLI, "--port", port], {
    env: {
      ...childEnv,
      NODE_ENV: "production",
      STANDALONE: "false",
      PORT: port,
      HOST: "127.0.0.1",
      PUBLIC_BASE_URL: env.TRUEFORGE_BASE_URL,
      SERVER_URL: env.TRUEFORGE_BASE_URL,
      TRUEFORGE_API_KEY: env.TRUEFORGE_API_KEY || "tf-stage4-local-service-key",
      POSTGRES_HOST: pgHost,
      POSTGRES_PORT: pgPort,
      POSTGRES_USER: pgUser,
      POSTGRES_PASSWORD: pgPassword,
      POSTGRES_DB: tfDb,
      POSTGRES_SCHEMA: tfSchema,
      REDIS_URL: tfRedis,
      NETWORK_POLICY_ENABLED: "true",
      OUTBOUND_URL_ALLOWED_HOSTS: JSON.stringify(["localhost", "127.0.0.1", "mcp.exa.ai", "mcp.deepwiki.com"]),
      OAUTH_REDIRECT_ALLOWED_HOSTS: JSON.stringify(["127.0.0.1", "localhost"]),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  for (let i = 0; i < 80; i += 1) {
    if (child.exitCode !== null) {
      throw new Error(`Hosted TrueForge exited prematurely (${child.exitCode}).`);
    }
    if (await isTrueforgeHealthy(env.TRUEFORGE_BASE_URL)) {
      return {
        alreadyRunning: false,
        stop: async () => {
          child.kill("SIGTERM");
          await new Promise((r) => setTimeout(r, 300));
          if (child.exitCode === null) child.kill("SIGKILL");
        },
      };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill("SIGKILL");
  throw new Error("Hosted TrueForge failed health check.");
}

test(
  "Live Daytona + Genesis end-to-end pipeline, idempotency, failure handling, and checkpoint recovery",
  { timeout: 300_000 },
  async () => {
    await fs.mkdir(OUT_DIR, { recursive: true });
    const runtime = createStage2Runtime();
    const sciPort = 18005;
    const sciChild = await startScientificTestServer(sciPort, runtime.env.SCI_INTERNAL_TOKEN);
    const tfHandle = await startHostedTrueForgeIfNeeded(runtime.env);

    runtime.env.SCI_SERVICE_URL = `http://127.0.0.1:${sciPort}`;
    Object.assign(runtime, {
      scientific: new (runtime.scientific.constructor)(
        `http://127.0.0.1:${sciPort}`,
        runtime.env.SCI_REQUEST_TIMEOUT_MS,
        runtime.env.SCI_INTERNAL_TOKEN,
      ),
    });

    const userId = `day_live_${crypto.randomBytes(4).toString("hex")}`;
    const createdProjectIds = [];
    const results = {
      executedAt: new Date().toISOString(),
      daytonaApiUrl: runtime.env.DAYTONA_API_URL,
      credentialConfigured: isConfiguredCredential(runtime.env.DAYTONA_API_KEY),
      cases: {},
    };

    try {
      assert.equal(results.credentialConfigured, true, "Real DAYTONA_API_KEY must be configured in .env");

      await runtime.db.insert(authUser).values({
        id: userId,
        name: "Daytona Live Tester",
        email: `${userId}@example.com`,
        emailVerified: true,
        role: "researcher",
        status: "active",
      });

      // -----------------------------------------------------------------------
      // Case 0: Live Daytona Readiness Preflight
      // -----------------------------------------------------------------------
      const preflightStart = Date.now();
      const preflight = await runtime.daytona.checkReadiness(8_000);
      assert.equal(preflight.ok, true, `Daytona readiness preflight failed: ${preflight.message}`);
      assert.equal(preflight.status, "ready");
      assert.equal(runtime.daytona.isCredentialConfigured(), true);
      results.cases.preflight = {
        status: "PASS",
        ready: preflight.ok,
        latencyMs: Date.now() - preflightStart,
      };

      // -----------------------------------------------------------------------
      // Case A: Full Live Pipeline:
      // GENESIS -> NEWTON (live local model) -> Validation -> Live Daytona -> SHA-256 -> GAUSS FastAPI
      // -----------------------------------------------------------------------
      const createdA = await createProjectWithOwner(runtime.db, {
        ownerUserId: userId,
        input: {
          title: "Synthetic Solar Collector Live Daytona Verification",
          research_domain: "solar-thermal-engineering",
          objective:
            "Simulate flat-plate solar thermal collector efficiency across solar irradiance 600..1000 W/m2 in Python and perform regression validation.",
          constraints_json: { ambient_temp_c: 25, wind_speed_ms: 1.5 },
          desired_outcomes_json: ["Validated simulation metrics JSON", "Sensitivity sweep report"],
          visibility: "private",
        },
      });
      const projectA = createdA.project;
      createdProjectIds.push(projectA.id);

      const genPlan = await generateMasterResearchPlan(runtime, {
        userId,
        projectId: projectA.id,
        useLocalModel: false,
      });
      const dec1 = await decideMasterResearchPlan(runtime, {
        userId,
        projectId: projectA.id,
        planId: genPlan.plan.id,
        decision: "approve",
        reason: "Approve Gate 1 for live Daytona pipeline verification",
      });
      assert.equal(dec1.plan.status, "approved");

      const planSteps = await runtime.db
        .select()
        .from(workflowSteps)
        .where(eq(workflowSteps.runId, genPlan.run.id));
      const intakeStep = planSteps.find((s) => s.stageKey === "intake_planning") ?? planSteps[0];
      const codeStepPre = planSteps.find((s) => s.stageKey === "code_execution") ?? planSteps[0];
      assert.ok(intakeStep && codeStepPre, "Gate 1 approval should instantiate workflow steps");

      // Verify GENESIS & NEWTON produce real local-model turns on hosted TrueForge + Ollama
      const genesisTurn = await executeAgentTurnSerialized({
        db: runtime.db,
        adapter: runtime.trueforge,
        scheduler: runtime.inferenceScheduler,
        userId,
        stepId: intakeStep.id,
        handoff: {
          schema_version: CONTRACT_SCHEMA_VERSION,
          task_id: `daytona-live-genesis-${crypto.randomBytes(3).toString("hex")}`,
          research_id: projectA.id,
          workflow_run_id: genPlan.run.id,
          stage: "intake_planning",
          from_agent: "GENESIS",
          to_agent: "GENESIS",
          objective: projectA.objective,
          task_instructions:
            "Produce a concise master.research_plan.v1 JSON plan with requires_simulation=true for flat-plate solar thermal collector verification.",
          input_artifact_refs: [],
          source_refs: [],
          relevant_memory_refs: [],
          approved_plan_version: 1,
          constraints: ["ambient_temp_c=25C", "wind_speed_ms=1.5m/s"],
          allowed_tools: ["get_research_context"],
          expected_output_schema: "master.research_plan.v1",
          context_budget: 4096,
          timeout_ms: 90_000,
          retry_policy: { max_attempts: 1, backoff_ms: 500 },
          checkpoint_id: null,
        },
      });
      assert.ok(genesisTurn.turnId, "GENESIS live TrueForge turn completed");

      const newtonTurn = await executeAgentTurnSerialized({
        db: runtime.db,
        adapter: runtime.trueforge,
        scheduler: runtime.inferenceScheduler,
        userId,
        stepId: codeStepPre.id,
        handoff: {
          schema_version: CONTRACT_SCHEMA_VERSION,
          task_id: `daytona-live-newton-${crypto.randomBytes(3).toString("hex")}`,
          research_id: projectA.id,
          workflow_run_id: genPlan.run.id,
          stage: "code_execution",
          from_agent: "GENESIS",
          to_agent: "NEWTON",
          objective: projectA.objective,
          task_instructions:
            "Return valid JSON matching newton.code_artifact.v1 with pure Python standard library (json, math) writing simulation_metrics.json containing a series list for irradiance_wm2 and thermal_efficiency.",
          input_artifact_refs: [],
          source_refs: [],
          relevant_memory_refs: [],
          approved_plan_version: 1,
          constraints: ["ambient_temp_c=25C", "wind_speed_ms=1.5m/s"],
          allowed_tools: ["get_research_context", "get_previous_results", "save_artifact_reference"],
          expected_output_schema: "newton.code_artifact.v1",
          context_budget: 6144,
          timeout_ms: 110_000,
          retry_policy: { max_attempts: 1, backoff_ms: 500 },
          checkpoint_id: null,
        },
      });
      assert.ok(newtonTurn.turnId, "NEWTON live TrueForge turn completed");

      const execA = await startOrStepWorkflowRun(runtime, {
        userId,
        runId: genPlan.run.id,
        maxSteps: 12,
        useLocalModel: false,
      });

      const codeStepA = execA.steps.find((s) => s.stageKey === "code_execution");
      const gaussStepA = execA.steps.find((s) => s.stageKey === "data_processing_analysis");
      assert.ok(codeStepA, "code_execution step present");
      assert.equal(codeStepA.status, "succeeded", `Expected live code_execution to succeed, got ${codeStepA.status}: ${codeStepA.resultSummary}`);
      assert.ok(gaussStepA, "data_processing_analysis step present");
      assert.equal(gaussStepA.status, "succeeded");
      assert.equal(execA.run.status, "awaiting_approval", "Run should reach Gate 3 final review cleanly");

      const simRowsA = await runtime.db
        .select()
        .from(simulationRuns)
        .where(eq(simulationRuns.researchId, projectA.id));
      const completedSim = simRowsA.find((r) => r.executionStatus === "completed");
      assert.ok(completedSim && completedSim.sandboxId, "Real Daytona sandbox ID persisted");
      assert.ok(completedSim.stdoutRef && completedSim.stdoutRef.startsWith("artifact://"), "Stdout artifact ref persisted");
      assert.ok(Array.isArray(completedSim.outputArtifactRefs) && completedSim.outputArtifactRefs.length >= 1);

      const calcRowsA = await runtime.db
        .select()
        .from(calculations)
        .where(eq(calculations.researchId, projectA.id));
      const analysisRowsA = await runtime.db
        .select()
        .from(analyses)
        .where(eq(analyses.researchId, projectA.id));
      assert.ok(calcRowsA.length >= 1, "GAUSS FastAPI calculations persisted");
      assert.ok(analysisRowsA.length >= 1, "GAUSS quantitative analyses persisted");

      // Verify retrieved simulation_metrics.json artifact matches exact SHA-256 on disk
      const simArtifacts = await runtime.db
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.researchId, projectA.id), eq(artifacts.originalFilename, "simulation_metrics.json")));
      assert.equal(simArtifacts.length, 1, "simulation_metrics.json artifact downloaded from Daytona");
      const metricsBuf = await runtime.storage.readObject(simArtifacts[0].storageKey);
      assert.equal(sha256Hex(metricsBuf), simArtifacts[0].sha256, "Downloaded file SHA-256 matches DB record");
      const parsedMetrics = JSON.parse(metricsBuf.toString("utf8"));
      assert.ok(Array.isArray(parsedMetrics.series) && parsedMetrics.series.length === 2);

      results.cases.endToEndPipeline = {
        status: "PASS",
        genesisTurnId: genesisTurn.turnId,
        newtonTurnId: newtonTurn.turnId,
        newtonSchemaValidated: Boolean(newtonTurn.validatedResult?.structured_result),
        sandboxId: completedSim.sandboxId,
        exitCode: completedSim.exitCode,
        downloadedSha256: simArtifacts[0].sha256,
        gaussSeriesCount: parsedMetrics.series.length,
        finalRunStatus: execA.run.status,
      };

      // -----------------------------------------------------------------------
      // Case B: Idempotency Deduplication (No duplicate sandbox created)
      // -----------------------------------------------------------------------
      const dupKey = `idemp-live-${crypto.randomBytes(6).toString("hex")}`;
      const idempArtifact = validateNewtonArtifactForExecution({
        kind: "python_simulation",
        entrypoint: "calc.py",
        dependencies: [],
        files: [
          {
            path: "calc.py",
            content: "import json\nwith open('idemp_out.json','w') as f: json.dump({'ok': True, 'v': 42}, f)\nprint('IDEMP_DONE')",
          },
        ],
        expected_outputs: ["idemp_out.json"],
        validation_plan: ["Verify idemp_out.json contains ok=True and v=42."],
      });
      const exec1 = await runtime.daytona.executeCodeArtifact({
        userId,
        projectId: projectA.id,
        runId: genPlan.run.id,
        idempotencyKey: dupKey,
        codeArtifact: idempArtifact,
      });
      assert.equal(exec1.executionSucceeded, true);
      assert.equal(exec1.deduplicated ?? false, false);

      const exec2 = await runtime.daytona.executeCodeArtifact({
        userId,
        projectId: projectA.id,
        runId: genPlan.run.id,
        idempotencyKey: dupKey,
        codeArtifact: idempArtifact,
      });
      assert.equal(exec2.deduplicated, true, "Duplicate retry with same idempotencyKey must NOT create second sandbox");
      assert.equal(exec2.sandboxId, exec1.sandboxId);

      results.cases.idempotencyDeduplication = {
        status: "PASS",
        firstSandboxId: exec1.sandboxId,
        secondSandboxId: exec2.sandboxId,
        deduplicated: exec2.deduplicated,
      };

      // -----------------------------------------------------------------------
      // Case C: Real Non-Zero Exit on Live Daytona + Cleanup + Workflow Failure
      // -----------------------------------------------------------------------
      const badExitArtifact = validateNewtonArtifactForExecution({
        kind: "python_simulation",
        entrypoint: "fail.py",
        dependencies: [],
        files: [
          {
            path: "fail.py",
            content: "import sys\nprint('BEFORE_FAIL')\nsys.stderr.write('SYNTHETIC_FAILURE\\n')\nsys.exit(2)\n",
          },
        ],
        expected_outputs: ["never_written.json"],
        validation_plan: ["Verify non-zero exit fails closed cleanly."],
      });
      const badExitRes = await runtime.daytona.executeCodeArtifact({
        userId,
        projectId: projectA.id,
        runId: genPlan.run.id,
        idempotencyKey: `bad-exit-${crypto.randomBytes(4).toString("hex")}`,
        codeArtifact: badExitArtifact,
      });
      assert.equal(badExitRes.executionSucceeded, false);
      assert.equal(badExitRes.exitCode, 2);
      assert.equal(badExitRes.cleanupVerified, true);

      results.cases.nonZeroExitHandling = {
        status: "PASS",
        exitCode: badExitRes.exitCode,
        executionSucceeded: badExitRes.executionSucceeded,
        cleanupVerified: badExitRes.cleanupVerified,
      };

      // -----------------------------------------------------------------------
      // Case D: Missing Expected Output on Live Daytona (Exit 0, missing file)
      // -----------------------------------------------------------------------
      const missingOutArtifact = validateNewtonArtifactForExecution({
        kind: "python_simulation",
        entrypoint: "noop.py",
        dependencies: [],
        files: [{ path: "noop.py", content: "print('RAN_NO_OUTPUT')" }],
        expected_outputs: ["missing_report.json"],
        validation_plan: ["Verify missing declared output is flagged as failure."],
      });
      const missingOutRes = await runtime.daytona.executeCodeArtifact({
        userId,
        projectId: projectA.id,
        runId: genPlan.run.id,
        idempotencyKey: `missing-out-${crypto.randomBytes(4).toString("hex")}`,
        codeArtifact: missingOutArtifact,
      });
      assert.equal(missingOutRes.executionSucceeded, false);
      assert.equal(missingOutRes.exitCode, 0);
      assert.deepEqual(missingOutRes.missingExpectedOutputs, ["missing_report.json"]);
      assert.equal(missingOutRes.cleanupVerified, true);

      results.cases.missingOutputHandling = {
        status: "PASS",
        exitCode: missingOutRes.exitCode,
        executionSucceeded: missingOutRes.executionSucceeded,
        missingExpectedOutputs: missingOutRes.missingExpectedOutputs,
        cleanupVerified: missingOutRes.cleanupVerified,
      };

      // -----------------------------------------------------------------------
      // Case E: Preflight Unavailable Pause + Checkpoint Preservation + Recover Run Resume
      // -----------------------------------------------------------------------
      const createdE = await createProjectWithOwner(runtime.db, {
        ownerUserId: userId,
        input: {
          title: "Daytona Preflight Recovery Verification",
          research_domain: "solar-thermal-engineering",
          objective: "Simulate solar thermal efficiency curves and validate recovery after temporary Daytona unavailability.",
          constraints_json: { ambient_temp_c: 25, wind_speed_ms: 1.5 },
          desired_outcomes_json: ["Recovered simulation run"],
          visibility: "private",
        },
      });
      const projectE = createdE.project;
      createdProjectIds.push(projectE.id);

      const genE = await generateMasterResearchPlan(runtime, {
        userId,
        projectId: projectE.id,
        useLocalModel: false,
      });
      await decideMasterResearchPlan(runtime, {
        userId,
        projectId: projectE.id,
        planId: genE.plan.id,
        decision: "approve",
        reason: "Approve Gate 1 for recovery test",
      });

      const originalExecutor = runtime.daytona;
      // Swap temporary placeholder executor to simulate Daytona credential/network unavailability
      runtime.daytona = new GenesisDaytonaExecutor(runtime.db, runtime.storage, {
        apiKey: "replace-with-daytona-api-key",
        apiUrl: runtime.env.DAYTONA_API_URL,
      });

      const blockedExec = await startOrStepWorkflowRun(runtime, {
        userId,
        runId: genE.run.id,
        maxSteps: 10,
        useLocalModel: false,
      });
      assert.equal(blockedExec.run.status, "paused", "Unavailable Daytona must pause run cleanly, NEVER complete");
      const blockedCodeStep = blockedExec.steps.find((s) => s.stageKey === "code_execution");
      assert.equal(blockedCodeStep?.status, "blocked");
      assert.equal(blockedExec.steps.find((s) => s.stageKey === "data_collection")?.status, "succeeded");

      // Restore real live Daytona executor, call Recover Run, and resume from saved checkpoint
      runtime.daytona = originalExecutor;
      const recovered = await retryAuthorizedWorkflowRun(runtime.db, {
        userId,
        runId: genE.run.id,
      });
      assert.equal(recovered.status, "recovering");

      const resumedExec = await startOrStepWorkflowRun(runtime, {
        userId,
        runId: genE.run.id,
        maxSteps: 10,
        useLocalModel: false,
      });
      assert.equal(resumedExec.run.status, "awaiting_approval");
      const recoveredCodeStep = resumedExec.steps.find((s) => s.stageKey === "code_execution");
      assert.equal(recoveredCodeStep?.status, "succeeded");
      assert.ok((recoveredCodeStep?.attemptNo ?? 1) >= 2, "Recovered step incremented attemptNo cleanly");

      results.cases.checkpointRecovery = {
        status: "PASS",
        pausedRunStatus: blockedExec.run.status,
        blockedStepStatus: blockedCodeStep?.status,
        recoveredStepAttemptNo: recoveredCodeStep?.attemptNo,
        resumedRunStatus: resumedExec.run.status,
      };

      await fs.writeFile(
        path.join(OUT_DIR, "genesis-live-pipeline-results.json"),
        JSON.stringify(results, null, 2),
        "utf8",
      );
    } catch (err) {
      console.error("[daytona-genesis-live] FAILURE:", err);
      throw err;
    } finally {
      if (createdProjectIds.length > 0) {
        await runtime.db.delete(projects).where(inArray(projects.id, createdProjectIds)).catch(() => undefined);
      }
      await runtime.db.delete(authUser).where(eq(authUser.id, userId)).catch(() => undefined);
      await runtime.shutdown().catch(() => undefined);
      await tfHandle.stop().catch(() => undefined);
      if (sciChild && sciChild.exitCode === null) {
        sciChild.kill("SIGKILL");
      }
      sciChild?.unref?.();
    }
  },
);
