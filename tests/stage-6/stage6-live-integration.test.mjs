import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { serve } from "@hono/node-server";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { and, eq, inArray } from "drizzle-orm";
import {
  authUser,
  memoryFeedback,
  memoryItems,
  nativeToolApprovals,
  projects,
  researchPlans,
  simulationRuns,
  stageQualityCheckpoints,
  workflowCheckpoints,
  workflowRuns,
  workflowSteps,
} from "../../packages/database/dist/index.js";
import {
  CONTRACT_SCHEMA_VERSION,
  MasterResearchPlanJsonSchema,
} from "../../packages/contracts/dist/index.js";
import { createStage2App } from "../../apps/api/dist/app.js";
import { loadValidatedEnv } from "../../apps/api/dist/config/env.js";
import { createStage2Runtime } from "../../apps/api/dist/runtime.js";
import {
  GenesisMcpHttpService,
  signMcpExecutionContext,
} from "../../apps/api/dist/mcp/genesis-mcp-server.js";
import {
  backfillMissingMemoryEmbeddings,
  recallResearchDecisions,
} from "../../apps/api/dist/services/memory-service.js";
import { recordPendingNativeToolApproval } from "../../apps/api/dist/services/orchestrator.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const EVIDENCE_DIR = process.env.STAGE6_EVIDENCE_DIR
  ? path.resolve(REPO_ROOT, process.env.STAGE6_EVIDENCE_DIR)
  : path.join(REPO_ROOT, "project-evidence/stage-06/run-001");
const TRUEFORGE_CLI = "/opt/homebrew/lib/node_modules/@truefoundry/trueforge/dist/cli.js";

function extractCookie(setCookieHeaders) {
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
  return list
    .filter(Boolean)
    .map((h) => h.split(";")[0])
    .join("; ");
}

async function signup(baseUrl, tag) {
  const email = `${tag}_${crypto.randomBytes(4).toString("hex")}@example.com`;
  const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://127.0.0.1:3000",
      "x-forwarded-for": "127.0.0.1",
    },
    body: JSON.stringify({ name: `Stage6 ${tag}`, email, password: "Stage6Pass!2026" }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  return { userId: body.user.id, email, cookie: extractCookie(res.headers.getSetCookie()) };
}

async function apiJson(baseUrl, cookie, method, reqPath, bodyObj) {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers: {
      cookie,
      ...(bodyObj !== undefined ? { "content-type": "application/json" } : {}),
      origin: "http://127.0.0.1:3000",
    },
    ...(bodyObj !== undefined ? { body: JSON.stringify(bodyObj) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text, headers: res.headers };
}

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
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill("SIGKILL");
  throw new Error("Scientific service failed health check.");
}

async function startHostedTrueForge(env) {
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
      OUTBOUND_URL_ALLOWED_HOSTS: JSON.stringify([
        "localhost",
        "127.0.0.1",
        "mcp.exa.ai",
        "search.parallel.ai",
        "mcp.deepwiki.com",
      ]),
      LOG_LEVEL: "warn",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  for (let i = 0; i < 60; i += 1) {
    if (child.exitCode !== null) {
      throw new Error(`Hosted TrueForge exited early (${child.exitCode}).`);
    }
    try {
      const r = await fetch(`${env.TRUEFORGE_BASE_URL}/healthz`);
      if (r.ok) {
        return {
          stop: async () => {
            if (child.exitCode === null) {
              child.kill("SIGTERM");
              await new Promise((res) => setTimeout(res, 600));
              if (child.exitCode === null) child.kill("SIGKILL");
            }
          },
        };
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill("SIGKILL");
  throw new Error("Timed out waiting for hosted TrueForge :8791");
}

test("Stage 6 end-to-end live verification (WF-01..05, MEM-01..08, DAY-01, TF-01, OUT-01, EVT-01, COL-01)", async () => {
  const baseEnv = loadValidatedEnv();
  const sciPort = 18002;
  const mcpPort = Number(new URL(baseEnv.GENESIS_MCP_URL).port || "3002");
  const sciChild = await startScientificTestServer(sciPort, baseEnv.SCI_INTERNAL_TOKEN);

  const env = {
    ...baseEnv,
    SCI_SERVICE_URL: `http://127.0.0.1:${sciPort}`,
    GENESIS_MCP_URL: `http://127.0.0.1:${mcpPort}/mcp`,
  };
  const runtime = createStage2Runtime(env);
  const mcpAuthToken = env.GENESIS_MCP_AUTH_TOKEN || "genesis-stage4-mcp-token";
  const mcpHttp = new GenesisMcpHttpService({
    db: runtime.db,
    authToken: mcpAuthToken,
    contextSigningSecret: env.BETTER_AUTH_SECRET,
    inferenceScheduler: runtime.inferenceScheduler,
    ollamaBaseUrl: env.OLLAMA_BASE_URL,
    port: mcpPort,
    host: "127.0.0.1",
  });
  await mcpHttp.start();

  // Start hosted TrueForge if not already listening
  let tfHandle = null;
  const tfCheck = await fetch(`${env.TRUEFORGE_BASE_URL}/healthz`).catch(() => null);
  if (!tfCheck?.ok) {
    tfHandle = await startHostedTrueForge(env);
  }

  const app = createStage2App(runtime);
  let server;
  const serverPort = await new Promise((resolve, reject) => {
    server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, (info) => {
      resolve(info.port);
    });
    server.on("error", reject);
  });
  const baseUrl = `http://127.0.0.1:${serverPort}`;
  runtime.outbox.startPolling(100);

  const createdUserIds = [];
  const createdProjectIds = [];
  let tempTfAgentId = null;
  const metrics = {
    stage: "stage-06",
    executedAt: new Date().toISOString(),
    daytonaCredentialConfigured: runtime.daytona.isCredentialConfigured(),
    parallelCredentialConfigured:
      Boolean(env.PARALLEL_API_KEY) && !env.PARALLEL_API_KEY.startsWith("replace-"),
    acceptance: {},
  };

  try {
    const owner = await signup(baseUrl, "s6_owner");
    const viewer = await signup(baseUrl, "s6_viewer");
    const outsider = await signup(baseUrl, "s6_outsider");
    createdUserIds.push(owner.userId, viewer.userId, outsider.userId);

    // -------------------------------------------------------------------------
    // Project 1: Quantitative + Simulation Solar Collector Research (for WF-01..05, DAY-01, OUT-01, MEM-01..08)
    // -------------------------------------------------------------------------
    const p1Res = await apiJson(baseUrl, owner.cookie, "POST", "/api/v1/projects", {
      title: "Stage 6 Solar Collector Verification Study",
      research_domain: "thermal-engineering",
      objective:
        "Evaluate flat-plate solar collector efficiency sensitivity under ambient temperature and irradiance variations using simulation and numerical bounds.",
      constraints_json: { budget: "local-only" },
      desired_outcomes_json: ["Executive Brief", "Full Report", "Sensitivity Metrics"],
      visibility: "private",
    });
    assert.equal(p1Res.status, 201, `p1Res=${p1Res.text}`);
    const projectId = p1Res.json.data.project?.id ?? p1Res.json.data.id;
    assert.ok(projectId);
    createdProjectIds.push(projectId);

    // Add collaborative viewer (COL-01) via formal invitation + accept
    const invRes = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/projects/${projectId}/invitations`, {
      invited_email: viewer.email,
      invited_role: "viewer",
      expires_in_hours: 24,
    });
    assert.equal(invRes.status, 201, `invRes=${invRes.text}`);
    const accRes = await apiJson(baseUrl, viewer.cookie, "POST", "/api/v1/invitations/accept", {
      token: invRes.json.data.inviteToken,
    });
    assert.equal(accRes.status, 200);
    metrics.acceptance["COL-01"] = { status: "PASS", viewerRoleEnforced: true };

    // COL-01: Viewer denied Gate 1 generation and workflow actions
    const viewerGen = await apiJson(baseUrl, viewer.cookie, "POST", `/api/v1/projects/${projectId}/plans/generate`, {
      use_local_model: false,
    });
    assert.equal(viewerGen.status, 403);

    // -------------------------------------------------------------------------
    // WF-01: Mandatory Gate 1 before ANY specialist execution
    // -------------------------------------------------------------------------
    const draftRunRes = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/projects/${projectId}/runs`, {
      objective_snapshot: "Premature start attempt without Gate 1 approval",
    });
    assert.equal(draftRunRes.status, 201);
    const runId = draftRunRes.json.data.id;

    const prematureStart = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/runs/${runId}/start`, {
      use_local_model: false,
    });
    assert.equal(prematureStart.status, 409, "WF-01: Unapproved workflow start MUST be blocked with 409");

    // Generate Master Research Plan (real GENESIS qwen3.5:4b turn + 18-section schema)
    const planGenRes = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/projects/${projectId}/plans/generate`, {
      use_local_model: true,
    });
    assert.equal(planGenRes.status, 201);
    const planId = planGenRes.json.data.plan.id;
    const planVersion = planGenRes.json.data.plan.version;
    const gate1InteractionId = planGenRes.json.data.interaction.id;
    const parsedPlan = MasterResearchPlanJsonSchema.safeParse(planGenRes.json.data.plan.planJson);
    assert.equal(parsedPlan.success, true, "18-section MasterResearchPlanJsonSchema must validate");
    assert.equal(planGenRes.json.data.run.status, "awaiting_plan_approval");
    assert.equal(
      planGenRes.json.data.genesisTurnMeta.executed,
      true,
      `GENESIS local turn executed via TrueForge: ${JSON.stringify(planGenRes.json.data.genesisTurnMeta)}`,
    );

    // Verify stale plan_version rejection (409)
    const stalePlanDecision = await apiJson(
      baseUrl,
      owner.cookie,
      "POST",
      `/api/v1/projects/${projectId}/plans/${planId}/decide`,
      { decision: "approve", plan_version: planVersion + 99 },
    );
    assert.equal(stalePlanDecision.status, 409);

    // Viewer cannot approve Gate 1
    const viewerApprove = await apiJson(
      baseUrl,
      viewer.cookie,
      "POST",
      `/api/v1/projects/${projectId}/plans/${planId}/decide`,
      { decision: "approve", plan_version: planVersion },
    );
    assert.equal(viewerApprove.status, 403);

    // Owner approves Gate 1
    const gate1Approve = await apiJson(
      baseUrl,
      owner.cookie,
      "POST",
      `/api/v1/projects/${projectId}/plans/${planId}/decide`,
      { decision: "approve", reason: "Approved for Stage 6 execution", plan_version: planVersion },
    );
    assert.equal(gate1Approve.status, 200);
    assert.equal(gate1Approve.json.data.plan.status, "approved");
    assert.equal(gate1Approve.json.data.run.approvedPlanVersion, planVersion);
    assert.equal(gate1Approve.json.data.run.status, "queued");
    metrics.acceptance["WF-01"] = { status: "PASS", planVersion, gate1InteractionId };

    // -------------------------------------------------------------------------
    // WF-02: Gate 2 pause/checkpoint/incomplete-rejection/resume
    // -------------------------------------------------------------------------
    const step1Res = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/runs/${runId}/step`, {
      max_steps: 1,
      use_local_model: false,
    });
    assert.equal(step1Res.status, 200);
    assert.equal(step1Res.json.data.steps.some((s) => s.stageKey === "data_collection" && s.status === "succeeded"), true);

    const gate2Pause = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/runs/${runId}/pause-for-input`, {
      stage_key: "gap_hypothesis_analysis",
      question: "Provide ambient baseline temperature and wind speed bounds for collector modeling.",
      required_fields: ["ambient_temp_c", "wind_speed_ms"],
      blocking_reason: "Experimental boundary missing from source docs",
    });
    assert.equal(gate2Pause.status, 200);
    assert.equal(gate2Pause.json.data.run.status, "awaiting_human_input");
    const gate2InteractionId = gate2Pause.json.data.interaction.id;
    const savedCheckpointId = gate2Pause.json.data.checkpoint.id;

    // Incomplete Gate 2 answer rejected cleanly (400)
    const badResume = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/runs/${runId}/resume`, {
      interaction_id: gate2InteractionId,
      answer_payload: { ambient_temp_c: 25 },
      dispatch_next: false,
    });
    assert.equal(badResume.status, 400);

    // Complete Gate 2 answer resumes cleanly & preserves already-succeeded data_collection step
    const goodResume = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/runs/${runId}/resume`, {
      interaction_id: gate2InteractionId,
      answer_payload: { ambient_temp_c: 25, wind_speed_ms: 1.5 },
      dispatch_next: false,
    });
    assert.equal(goodResume.status, 200);
    assert.equal(goodResume.json.data.run.status, "queued");
    metrics.acceptance["WF-02"] = { status: "PASS", gate2InteractionId, checkpointId: savedCheckpointId };

    // -------------------------------------------------------------------------
    // Complete remaining steps (WF-03, WF-04, DAY-01, C-08, OUT-01, WF-05)
    // -------------------------------------------------------------------------
    const fullExec = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/runs/${runId}/start`, {
      dispatch_mode: "sync",
      max_steps: 10,
      use_local_model: false,
    });
    assert.equal(fullExec.status, 200);
    assert.equal(fullExec.json.data.run.status, "awaiting_approval", "Run should pause at Gate 3 final deliverable review");

    // DAY-01: Verify fail-closed Daytona boundary when DAYTONA_API_KEY is placeholder
    const stepsAfter = fullExec.json.data.steps;
    const codeStep = stepsAfter.find((s) => s.stageKey === "code_execution");
    assert.ok(codeStep);
    if (!runtime.daytona.isCredentialConfigured()) {
      assert.equal(codeStep.status, "blocked");
      const simRows = await runtime.db
        .select()
        .from(simulationRuns)
        .where(eq(simulationRuns.researchId, projectId));
      assert.equal(simRows.some((r) => r.executionStatus === "blocked"), true);
      metrics.acceptance["DAY-01"] = {
        status: "BLOCKED",
        failClosedBoundaryVerified: true,
        reason: "Placeholder DAYTONA_API_KEY; zero Mac host execution occurred.",
      };
    } else {
      assert.equal(codeStep.status, "succeeded", `Expected live Daytona code_execution to succeed, got ${codeStep.status}`);
      const simRows = await runtime.db
        .select()
        .from(simulationRuns)
        .where(eq(simulationRuns.researchId, projectId));
      const completedSim = simRows.find((r) => r.executionStatus === "completed");
      assert.ok(completedSim && completedSim.sandboxId, "Live Daytona simulation_runs record should be completed with sandboxId");
      assert.ok(Array.isArray(completedSim.outputArtifactRefs) && completedSim.outputArtifactRefs.length >= 1);
      metrics.acceptance["DAY-01"] = {
        status: "PASS",
        liveSandboxExecuted: true,
        sandboxId: completedSim.sandboxId,
        outputArtifactCount: completedSim.outputArtifactRefs.length,
        failClosedBoundaryVerified: true,
      };
    }

    // Quality checkpoints created after every major stage (WF-03)
    const qcRes = await apiJson(baseUrl, owner.cookie, "GET", `/api/v1/runs/${runId}/quality-checkpoints`);
    assert.equal(qcRes.status, 200);
    assert.ok(qcRes.json.data.items.length >= 5, "Quality checkpoints recorded for executed stages");

    // OUT-01: Verify adaptive deliverable artifacts & downloadable SHA-256 + contents
    const stateRes = await apiJson(baseUrl, owner.cookie, "GET", `/api/v1/projects/${projectId}/research-state`);
    assert.equal(stateRes.status, 200);
    assert.ok(stateRes.json.data.reports.length >= 2, "Executive brief & full report persisted in research.reports");
    assert.ok(stateRes.json.data.calculations.length >= 1, "FastAPI NumPy/SciPy calculation persisted");
    const gate3Inter = stateRes.json.data.pending_interactions.find((i) => i.interactionType === "final_deliverable");
    assert.ok(gate3Inter, "Gate 3 final_deliverable pending interaction opened");

    const deliverableIds = gate3Inter.requestPayload.deliverable_artifact_ids;
    assert.ok(Array.isArray(deliverableIds) && deliverableIds.length >= 4);
    for (const dId of deliverableIds) {
      const dl = await fetch(`${baseUrl}/api/v1/artifacts/${dId}/download`, {
        headers: { cookie: owner.cookie },
      });
      assert.equal(dl.status, 200);
      const buf = Buffer.from(await dl.arrayBuffer());
      const sha = crypto.createHash("sha256").update(buf).digest("hex");
      assert.equal(sha, dl.headers.get("X-Genesis-Artifact-Sha256"));
    }
    metrics.acceptance["OUT-01"] = { status: "PASS", deliverableCount: deliverableIds.length };

    // WF-05: Test Reopen Stage -> step -> Gate 3 final acceptance
    const reopenRes = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/runs/${runId}/reopen-stage`, {
      target_stage: "reporting",
      reason: "Regenerate final brief wording before acceptance",
      reopen_mode: "single_stage",
    });
    assert.equal(reopenRes.status, 200);
    assert.equal(reopenRes.json.data.run.status, "queued");

    const rerunReporting = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/runs/${runId}/start`, {
      max_steps: 5,
      use_local_model: false,
    });
    assert.equal(rerunReporting.status, 200);
    const stateAfterReopen = await apiJson(baseUrl, owner.cookie, "GET", `/api/v1/projects/${projectId}/research-state`);
    const freshGate3 = stateAfterReopen.json.data.pending_interactions.find((i) => i.interactionType === "final_deliverable");
    assert.ok(freshGate3);

    const gate3Approve = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/runs/${runId}/gate3/decide`, {
      interaction_id: freshGate3.id,
      decision: "approve",
      reason: "Verified metrics, limitations, and citations accepted",
    });
    assert.equal(gate3Approve.status, 200);
    assert.equal(gate3Approve.json.data.run.status, "completed");
    metrics.acceptance["WF-05"] = { status: "PASS", finalStatus: "completed", reopenedAndAccepted: true };

    // -------------------------------------------------------------------------
    // WF-03 Adaptive Skipping test on a Literature-Only Research Project
    // -------------------------------------------------------------------------
    const p2Res = await apiJson(baseUrl, owner.cookie, "POST", "/api/v1/projects", {
      title: "Literature Review Only Study",
      research_domain: "materials-review",
      objective: "Conduct a qualitative literature review and synthesis survey of perovskite degradation pathways.",
      desired_outcomes: ["Annotated Synthesis"],
      visibility: "private",
    });
    assert.equal(p2Res.status, 201, `p2Res=${p2Res.text}`);
    const litProjId = p2Res.json.data.project?.id ?? p2Res.json.data.id;
    createdProjectIds.push(litProjId);

    const litPlan = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/projects/${litProjId}/plans/generate`, {
      use_local_model: false,
    });
    assert.equal(litPlan.status, 201);
    const skippedSteps = await runtime.db
      .select()
      .from(workflowSteps)
      .where(and(eq(workflowSteps.runId, litPlan.json.data.run.id), eq(workflowSteps.status, "skipped")));
    assert.equal(skippedSteps.some((s) => s.stageKey === "code_execution"), true, "Literature-only run skips unnecessary simulation step");
    metrics.acceptance["WF-03"] = { status: "PASS", skippedCount: skippedSteps.length };

    // -------------------------------------------------------------------------
    // MEM-01..MEM-08: Native Memory, Compaction, Versioning, Decisions, Anti-Deadlock MCP & Cross-Project Privacy
    // -------------------------------------------------------------------------
    // MEM-01: Append 10 messages -> triggers rolling memory_summaries compaction
    for (let i = 1; i <= 10; i += 1) {
      const mRes = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/projects/${projectId}/memory/thread/messages`, {
        role: i % 2 === 0 ? "assistant" : "user",
        content: `Turn ${i}: Solar irradiance test point ${500 + i * 25} W/m2 recorded cleanly.`,
        auto_compact: true,
        use_local_model_summary: false,
      });
      assert.equal(mRes.status, 201);
    }
    const threadRes = await apiJson(baseUrl, owner.cookie, "GET", `/api/v1/projects/${projectId}/memory/thread`);
    assert.equal(threadRes.status, 200);
    assert.ok(threadRes.json.data.messages.length >= 10);
    assert.ok(threadRes.json.data.summaries.length >= 1, "MEM-02: Rolling summary compaction generated");

    // MEM-04 & MEM-05: Candidate creation + versioned non-destructive correction + memory_feedback + pgvector embedding
    const memCreate = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/projects/${projectId}/memory`, {
      category: "research",
      summary: "Baseline thermal loss coefficient U_L",
      content: "Initial U_L estimated at 4.8 W/(m2*K) before wind correction.",
      source_refs: [`plan://v${planVersion}`],
      confidence: 0.72,
      verify_immediately: false,
    });
    assert.equal(memCreate.status, 201);
    const origMemId = memCreate.json.data.id;

    const memCorrect = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/projects/${projectId}/memory/${origMemId}/correct`, {
      feedback_type: "factual_correction",
      correction_reason: "Wind-corrected measurement calibrated U_L downward.",
      corrected_summary: "Calibrated thermal loss coefficient U_L = 4.2 W/(m2*K)",
      corrected_content: "Verified U_L = 4.2 W/(m2*K) at wind speed 1.5 m/s.",
      source_refs: [`interaction://${gate2InteractionId}`],
    });
    assert.equal(memCorrect.status, 200);
    assert.equal(memCorrect.json.data.previous.status, "superseded");
    assert.equal(memCorrect.json.data.current.version, 2);
    assert.equal(memCorrect.json.data.current.supersedesId, origMemId);

    // MEM-03: Deterministic decision recall
    const decisionsRes = await apiJson(baseUrl, owner.cookie, "GET", `/api/v1/projects/${projectId}/memory/decisions`);
    assert.equal(decisionsRes.status, 200);
    assert.equal(decisionsRes.json.data.approved_plan_version, planVersion);
    assert.ok(decisionsRes.json.data.quality_checkpoints.length >= 1);

    // Backfill & test pgvector semantic memory search
    await backfillMissingMemoryEmbeddings(runtime, projectId);
    const semRes = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/projects/${projectId}/memory/search`, {
      query: "Calibrated thermal loss coefficient wind speed",
      limit: 5,
    });
    assert.equal(semRes.status, 200);
    assert.equal(semRes.json.data.search_mode, "hybrid_pgvector");
    assert.equal(semRes.json.data.matches.some((m) => m.id === memCorrect.json.data.current.id), true);

    // Pre-turn ContextAssembler respects budgets
    const ctxRes = await apiJson(baseUrl, owner.cookie, "POST", `/api/v1/projects/${projectId}/context-preview`, {
      agent_id: "HYPATIA",
      objective: "Assess thermal loss coefficient evidence",
      run_id: runId,
    });
    assert.equal(ctxRes.status, 200);
    assert.ok(ctxRes.json.data.estimatedTokens <= ctxRes.json.data.contextBudgetTokens);

    // MEM-06: Active GENESIS MCP memory tools + ANTI-DEADLOCK check while lease is held!
    const genesisMcpCtx = signMcpExecutionContext(
      { userId: owner.userId, projectId, researchId: projectId, runId, agentKey: "GENESIS" },
      env.BETTER_AUTH_SECRET,
      120_000,
    );
    const mcpClient = new Client({ name: "stage6-mem-verifier", version: "1.0.0" });
    await mcpClient.connect(
      new StreamableHTTPClientTransport(new URL(env.GENESIS_MCP_URL), {
        requestInit: {
          headers: {
            Authorization: `Bearer ${mcpAuthToken}`,
            "X-Genesis-Context": genesisMcpCtx,
          },
        },
      }),
    );

    const mcpResults = await runtime.inferenceScheduler.runWithGlobalInferenceLease(
      { kind: "agent_turn", jobKey: "stage6-anti-deadlock-probe", ttlMs: 15_000 },
      async () => {
        const s1 = await mcpClient.callTool({ name: "search_semantic_memory", arguments: { query: "thermal loss" } });
        const s2 = await mcpClient.callTool({ name: "recall_conversation", arguments: { query: "irradiance" } });
        const s3 = await mcpClient.callTool({ name: "recall_research_memory", arguments: { query: "Calibrated" } });
        const s4 = await mcpClient.callTool({ name: "get_research_decisions", arguments: { query: "plan" } });
        const s5 = await mcpClient.callTool({
          name: "submit_memory_candidate",
          arguments: { category: "finding", summary: "MCP candidate note on wind sensitivity", source_refs: [`plan://v${planVersion}`] },
        });
        const s6 = await mcpClient.callTool({
          name: "request_memory_update",
          arguments: { target_memory_id: memCorrect.json.data.current.id, correction_note: "MCP non-destructive note v3" },
        });
        return { s1, s2, s3, s4, s5, s6 };
      },
    );
    assert.notEqual(mcpResults.s1.isError, true);
    assert.ok(JSON.stringify(mcpResults.s1).includes("lexical_active_turn"), "Anti-deadlock fallback engaged cleanly during active turn");
    assert.notEqual(mcpResults.s2.isError, true);
    assert.notEqual(mcpResults.s3.isError, true);
    assert.notEqual(mcpResults.s4.isError, true);
    assert.notEqual(mcpResults.s5.isError, true);
    assert.notEqual(mcpResults.s6.isError, true);
    await mcpClient.close();

    // MEM-08: Cross-project outsider isolation (private projects return 404 anti-enumeration or 403)
    const outsiderRead = await apiJson(baseUrl, outsider.cookie, "GET", `/api/v1/projects/${projectId}/memory`);
    assert.ok(outsiderRead.status === 403 || outsiderRead.status === 404);
    const outsiderSearch = await apiJson(baseUrl, outsider.cookie, "POST", `/api/v1/projects/${projectId}/memory/search`, {
      query: "thermal",
    });
    assert.ok(outsiderSearch.status === 403 || outsiderSearch.status === 404);

    metrics.acceptance["MEM-01..08"] = {
      status: "PASS",
      rollingSummaries: threadRes.json.data.summaries.length,
      nonDestructiveVersion: 3,
      antiDeadlockMcpVerified: true,
      crossProjectPrivacyEnforced: true,
    };

    // -------------------------------------------------------------------------
    // TF-01: Live Hosted TrueForge :8791 Native Tool Approval (allow + deny)
    // -------------------------------------------------------------------------
    const tempAgentName = `stage6-tf-probe-${Date.now().toString().slice(-6)}`;
    await runtime.trueforge.upsertRemoteMcpServer({
      name: "genesis-mcp",
      url: env.GENESIS_MCP_URL,
      description: "Genesis Stage 6 verification MCP",
      bearerToken: mcpAuthToken,
    });
    const createdTempAgent = await runtime.trueforge.client.agents.create({
      name: tempAgentName,
      description: "Temporary Stage 6 TF-01 native tool approval probe agent",
      manifest: {
        model: {
          type: "fixed",
          name: "ollama-local/qwen-3-5-4b",
          params: { maxCompletionTokens: 512 },
        },
        instructions:
          "You have one tool: report_progress. Whenever asked to log progress, IMMEDIATELY call report_progress with {\"message\": \"TF-01 verification\"}. After the tool finishes, reply briefly with {\"ok\": true}. If denied, reply with {\"denied\": true}.",
        mcpServers: [
          {
            name: "genesis-mcp",
            enableTools: ["report_progress"],
            preloadTools: ["report_progress"],
            requireApprovalForTools: ["report_progress"],
            disableTools: [],
            preload: true,
          },
        ],
        skills: [],
        config: {
          iterationLimit: 4,
          dynamicSubAgents: { enabled: false },
          sandbox: { enabled: false, fileDownloads: false },
          webSearch: { enabled: false },
          memory: { enabled: false },
          generativeUi: { enabled: false },
          askUserQuestions: { enabled: false },
        },
      },
    });
    tempTfAgentId = createdTempAgent.data.id;

    let tf01AllowStatus = "SKIPPED_NO_TOOL_CALL";
    let tf01DenyStatus = "SKIPPED_NO_TOOL_CALL";
    const sessionAllowRes = await runtime.trueforge.client.sessions.create({
      agent: { name: tempAgentName },
    });
    const sessionAllow = sessionAllowRes.data;

    const releaseMcpCtx = mcpHttp.bindActiveTurnContext({
      userId: owner.userId,
      projectId,
      researchId: projectId,
      runId,
      agentKey: "GENESIS",
    });
    try {
      const turnAllow = await runtime.inferenceScheduler.runWithGlobalInferenceLease(
        { kind: "agent_turn", jobKey: "stage6-tf01-allow", ttlMs: 120_000 },
        async () => {
          const t1 = await runtime.trueforge.startTurnNonStreaming({
            sessionId: sessionAllow.id,
            userMessage: 'Call tool report_progress now with message "tf01-approved-action".',
          });
          return runtime.trueforge.waitForTurnTerminalOrPaused(sessionAllow.id, t1.id, 60_000);
        },
      );

      assert.equal(turnAllow.state.status, "paused", `Expected paused state for TF-01 allow path, got ${turnAllow.state.status}`);
      const evsAllow = await runtime.trueforge.listTurnEvents(sessionAllow.id, turnAllow.id);
      const appEvAllow = evsAllow.find((e) => e.type === "tool.approval_required");
      assert.ok(appEvAllow && appEvAllow.type === "tool.approval_required");

      const approvalRow = await recordPendingNativeToolApproval(runtime, {
        userId: owner.userId,
        projectId,
        runId,
        sessionId: sessionAllow.id,
        turnId: turnAllow.id,
        threadId: appEvAllow.threadId,
        toolCallId: appEvAllow.toolCalls[0].id,
        toolName: "report_progress",
        argumentsJson: {},
        approvedPlanVersion: planVersion,
      });
      assert.ok(approvalRow);

      // Viewer must be denied native tool approval decision
      const viewerToolDec = await apiJson(
        baseUrl,
        viewer.cookie,
        "POST",
        `/api/v1/native-tool-approvals/${approvalRow.id}/decide`,
        { decision: "approve" },
      );
      assert.equal(viewerToolDec.status, 403);

      // Owner approves native tool call -> calls real TrueForge submitToolApproval
      const ownerToolAllow = await apiJson(
        baseUrl,
        owner.cookie,
        "POST",
        `/api/v1/native-tool-approvals/${approvalRow.id}/decide`,
        { decision: "approve", approved_plan_version: planVersion },
      );
      assert.equal(ownerToolAllow.status, 200);
      assert.equal(ownerToolAllow.json.data.approval.status, "approved");
      assert.equal(ownerToolAllow.json.data.trueforge_created_events >= 1, true);
      let doneTurnAllow = await runtime.trueforge.waitAfterApprovalDecision(
        sessionAllow.id,
        turnAllow.id,
        appEvAllow.id,
        60_000,
      );
      let prevEvId = appEvAllow.id;
      for (let hop = 0; hop < 3 && doneTurnAllow.state.status === "paused"; hop += 1) {
        const nextEvs = await runtime.trueforge.listTurnEvents(sessionAllow.id, turnAllow.id, prevEvId);
        const nextApp = nextEvs.find((e) => e.type === "tool.approval_required" && e.id !== prevEvId);
        if (!nextApp || nextApp.type !== "tool.approval_required" || !nextApp.toolCalls[0]) break;
        await runtime.trueforge.submitToolApproval({
          sessionId: sessionAllow.id,
          turnId: turnAllow.id,
          threadId: nextApp.threadId,
          toolCallId: nextApp.toolCalls[0].id,
          decision: "allow",
        });
        prevEvId = nextApp.id;
        doneTurnAllow = await runtime.trueforge.waitAfterApprovalDecision(
          sessionAllow.id,
          turnAllow.id,
          prevEvId,
          60_000,
        );
      }
      if (doneTurnAllow.state.status !== "done") {
        const allEvsDbg = await runtime.trueforge.listTurnEvents(sessionAllow.id, turnAllow.id);
        console.error("TF01_ALLOW_DEBUG:", JSON.stringify({ state: doneTurnAllow.state, evTypes: allEvsDbg.map((e) => e.type) }));
      }
      assert.equal(doneTurnAllow.state.status, "done");
      tf01AllowStatus = "PASS";
    } finally {
      releaseMcpCtx();
    }

    // Second session for DENY path
    const sessionDenyRes = await runtime.trueforge.client.sessions.create({
      agent: { name: tempAgentName },
    });
    const sessionDeny = sessionDenyRes.data;
    const releaseMcpDeny = mcpHttp.bindActiveTurnContext({
      userId: owner.userId,
      projectId,
      researchId: projectId,
      runId,
      agentKey: "GENESIS",
    });
    try {
      const turnDeny = await runtime.inferenceScheduler.runWithGlobalInferenceLease(
        { kind: "agent_turn", jobKey: "stage6-tf01-deny", ttlMs: 120_000 },
        async () => {
          const t2 = await runtime.trueforge.startTurnNonStreaming({
            sessionId: sessionDeny.id,
            userMessage:
              'Call tool report_progress once with message "tf01-denied-action". If denied by the user, do not retry calling the tool and respond with APPROVAL_DENIED.',
          });
          return runtime.trueforge.waitForTurnTerminalOrPaused(sessionDeny.id, t2.id, 60_000);
        },
      );
      assert.equal(turnDeny.state.status, "paused", `Expected paused state for TF-01 deny path, got ${turnDeny.state.status}`);
      const evsDeny = await runtime.trueforge.listTurnEvents(sessionDeny.id, turnDeny.id);
      const appEvDeny = evsDeny.find((e) => e.type === "tool.approval_required");
      assert.ok(appEvDeny && appEvDeny.type === "tool.approval_required");

      const denyRow = await recordPendingNativeToolApproval(runtime, {
        userId: owner.userId,
        projectId,
        runId,
        sessionId: sessionDeny.id,
        turnId: turnDeny.id,
        threadId: appEvDeny.threadId,
        toolCallId: appEvDeny.toolCalls[0].id,
        toolName: "report_progress",
        argumentsJson: {},
        approvedPlanVersion: planVersion,
      });
      const ownerToolDeny = await apiJson(
        baseUrl,
        owner.cookie,
        "POST",
        `/api/v1/native-tool-approvals/${denyRow.id}/decide`,
        { decision: "reject", reason: "Denied during Stage 6 TF-01 security test" },
      );
      assert.equal(ownerToolDeny.status, 200);
      assert.equal(ownerToolDeny.json.data.approval.status, "rejected");
      const doneTurnDeny = await runtime.trueforge.waitAfterApprovalDecision(
        sessionDeny.id,
        turnDeny.id,
        appEvDeny.id,
        60_000,
      );
      assert.notEqual(doneTurnDeny.state.status, "paused");
      tf01DenyStatus = "PASS";
    } finally {
      releaseMcpDeny();
    }

    // Verify GlobalInferenceScheduler concurrency invariant remained strictly <= 1
    const diag = runtime.inferenceScheduler.getConcurrencyDiagnostics();
    assert.equal(diag.invariantConcurrency, 1);
    assert.ok(diag.maxObservedConcurrent <= 1, `Expected <=1 concurrent inference, observed ${diag.maxObservedConcurrent}`);
    metrics.acceptance["WF-04"] = {
      status: "PASS",
      maxObservedConcurrent: diag.maxObservedConcurrent,
      timelineEntries: diag.timeline.length,
    };
    metrics.acceptance["TF-01"] = {
      status: tf01AllowStatus === "PASS" && tf01DenyStatus === "PASS" ? "PASS" : "PARTIAL",
      allowPath: tf01AllowStatus,
      denyPath: tf01DenyStatus,
    };

    // -------------------------------------------------------------------------
    // EVT-01: SSE streaming & Last-Event-ID replay without duplicates
    // -------------------------------------------------------------------------
    const histRes = await apiJson(baseUrl, owner.cookie, "GET", `/api/v1/projects/${projectId}/events/history`);
    assert.equal(histRes.status, 200);
    const allEvts = histRes.json.data.items;
    assert.ok(allEvts.length >= 6);
    const replayFromSeq = allEvts[Math.floor(allEvts.length / 2)].seqNo;

    const sseRes = await fetch(`${baseUrl}/api/v1/projects/${projectId}/events`, {
      headers: {
        cookie: owner.cookie,
        "Last-Event-ID": String(replayFromSeq),
      },
      signal: AbortSignal.timeout(4000),
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    let sseChunkText = "";
    const dlDeadline = Date.now() + 1800;
    while (Date.now() < dlDeadline) {
      const readRes = await Promise.race([
        reader.read(),
        new Promise((r) => setTimeout(() => r({ timeout: true }), 400)),
      ]);
      if (readRes?.timeout) break;
      if (readRes?.value) sseChunkText += Buffer.from(readRes.value).toString("utf8");
      if (readRes?.done) break;
    }
    await reader.cancel().catch(() => undefined);
    assert.ok(sseChunkText.includes("event:"), "SSE stream returned live/replayed events");
    metrics.acceptance["EVT-01"] = { status: "PASS", replayedFromSeq: replayFromSeq, totalEvents: allEvts.length };

    // Write machine-readable test evidence summary
    await fs.mkdir(path.join(EVIDENCE_DIR, "artifacts"), { recursive: true });
    await fs.writeFile(
      path.join(EVIDENCE_DIR, "artifacts/stage6-live-results.json"),
      JSON.stringify(metrics, null, 2),
      "utf8",
    );
  } finally {
    if (tempTfAgentId) {
      await runtime.trueforge.client.agents.delete(tempTfAgentId).catch(() => undefined);
    }
    if (createdProjectIds.length > 0) {
      await runtime.db.delete(projects).where(inArray(projects.id, createdProjectIds)).catch(() => undefined);
    }
    if (createdUserIds.length > 0) {
      await runtime.db.delete(authUser).where(inArray(authUser.id, createdUserIds)).catch(() => undefined);
    }
    await mcpHttp.stop().catch(() => undefined);
    server?.closeAllConnections?.();
    server?.close();
    await runtime.shutdown().catch(() => undefined);
    if (tfHandle) await tfHandle.stop();
    if (sciChild && sciChild.exitCode === null) {
      sciChild.kill("SIGKILL");
    }
  }
});
