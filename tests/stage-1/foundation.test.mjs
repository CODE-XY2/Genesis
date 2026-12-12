import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { app } from "../../apps/api/dist/app.js";
import {
  AgentHandoffEnvelopeSchema,
  AgentResultEnvelopeSchema,
  CANONICAL_CONNECTION_IDS,
  CONTRACT_SCHEMA_VERSION,
  NewtonCodeArtifactSchema,
  ScientificAnalyzeRequestSchema,
  ScientificAnalyzeResponseSchema,
  WorkflowSseEventSchema,
} from "../../packages/contracts/dist/index.js";
import {
  DATABASE_BOUNDARY,
  GENESIS_APPLICATION_DATABASE,
  GENESIS_LOGICAL_SCHEMAS,
  TRUEFORGE_INTERNAL_DATABASE,
} from "../../packages/database/dist/index.js";
import {
  GLOBAL_INFERENCE_CONCURRENCY,
  MAX_UPLOAD_FILE_BYTES,
  buildOpaqueArtifactKey,
  redactSecrets,
  sha256Hex,
} from "../../packages/shared/dist/index.js";

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");

test("isolated git repository root matches genesis-research-lab", () => {
  const repoRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: ROOT_DIR,
    encoding: "utf8",
  }).trim();
  const parentRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: path.resolve(ROOT_DIR, ".."),
    encoding: "utf8",
  }).trim();

  assert.equal(repoRoot, ROOT_DIR);
  assert.notEqual(parentRoot, repoRoot);
});

test(".gitignore excludes secrets, virtualenvs, and build artifacts while keeping templates", () => {
  const ignoredSamples = [
    ".env",
    ".env.local",
    "data/temp-blob.bin",
    "node_modules/fake-pkg/index.js",
    "apps/web/.next/BUILD_ID",
    "services/scientific/.venv/bin/python",
    "packages/shared/dist/index.js",
  ];

  for (const relPath of ignoredSamples) {
    const out = execFileSync("git", ["check-ignore", relPath], {
      cwd: ROOT_DIR,
      encoding: "utf8",
    }).trim();
    assert.equal(out, relPath);
  }

  for (const trackedTemplate of [".env.example", "infra/trueforge/hosted.env.example"]) {
    assert.throws(() => {
      execFileSync("git", ["check-ignore", trackedTemplate], {
        cwd: ROOT_DIR,
        stdio: "ignore",
      });
    });
  }
});

test(".env.example preserves mandatory invariants and contains no live secret patterns", () => {
  const envContent = fs.readFileSync(path.join(ROOT_DIR, ".env.example"), "utf8");
  assert.match(envContent, /^GLOBAL_INFERENCE_CONCURRENCY=1$/m);
  assert.match(envContent, /^MAX_UPLOAD_FILE_BYTES=52428800$/m);
  assert.doesNotMatch(envContent, /\b(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|pk_live_[A-Za-z0-9]{10,})\b/);
});

test("@genesis/database enforces strictly 6 logical schemas and separates trueforge DB", () => {
  assert.deepEqual([...GENESIS_LOGICAL_SCHEMAS], [
    "auth",
    "research",
    "collaboration",
    "knowledge",
    "orchestration",
    "audit",
  ]);
  assert.equal(GENESIS_LOGICAL_SCHEMAS.includes("app"), false);
  assert.equal(GENESIS_APPLICATION_DATABASE, "genesis_app");
  assert.equal(TRUEFORGE_INTERNAL_DATABASE, "trueforge");
  assert.equal(DATABASE_BOUNDARY.databaseName, "genesis_app");
  assert.equal(DATABASE_BOUNDARY.isolatedFromTrueForgeDb, "trueforge");
  assert.equal(DATABASE_BOUNDARY.connectionStringEnvKey, "DATABASE_URL");
});

test("@genesis/shared helpers enforce constants, hashing, opaque keys, and redaction", () => {
  assert.equal(GLOBAL_INFERENCE_CONCURRENCY, 1);
  assert.equal(MAX_UPLOAD_FILE_BYTES, 52_428_800);
  assert.equal(
    sha256Hex("genesis-stage-1"),
    "e5129d22f51cc6a9aadc12c6b5f4781e5551b0adfc089168dba25736d92281f7",
  );
  assert.equal(
    buildOpaqueArtifactKey("res_123", "art_456", 2),
    "research/res_123/artifacts/art_456/v2",
  );

  const redacted = redactSecrets({
    apiKey: "super-secret",
    nested: { db_password: "pw", publicLabel: "ok" },
  });
  assert.equal(redacted.apiKey, "[REDACTED]");
  assert.equal(redacted.nested.db_password, "[REDACTED]");
  assert.equal(redacted.nested.publicLabel, "ok");
});

test("@genesis/contracts validates core envelopes and rejects unsafe NEWTON artifact paths", () => {
  const validHandoff = AgentHandoffEnvelopeSchema.parse({
    schema_version: CONTRACT_SCHEMA_VERSION,
    task_id: "task-001",
    research_id: "res-001",
    workflow_run_id: "run-001",
    stage: "code_execution",
    from_agent: "GENESIS",
    to_agent: "NEWTON",
    objective: "Run deterministic thermal probe",
    task_instructions: "Generate simulation script",
    input_artifact_refs: ["art-001"],
    source_refs: ["src-001"],
    relevant_memory_refs: [],
    approved_plan_version: 1,
    constraints: ["No host execution"],
    allowed_tools: ["daytona"],
    expected_output_schema: "NewtonCodeArtifact",
    context_budget: 4096,
    timeout_ms: 30000,
    retry_policy: { max_attempts: 3, backoff_ms: 1000 },
    checkpoint_id: null,
  });
  assert.equal(validHandoff.to_agent, "NEWTON");

  const validResult = AgentResultEnvelopeSchema.parse({
    schema_version: CONTRACT_SCHEMA_VERSION,
    task_id: "task-001",
    agent_id: "NEWTON",
    status: "success",
    concise_summary: "Simulation artifact generated",
    structured_result: { kind: "python_simulation" },
    artifact_refs: ["art-002"],
    source_refs: [],
    validation_checks: [{ name: "schema", passed: true, detail: "ok" }],
    warnings: [],
    unresolved_gaps: [],
    memory_candidates: [],
    execution_metadata: {
      model_id: "ollama-local/qwen-2-5-coder-7b",
      duration_ms: 120,
      attempt: 1,
    },
    recommended_next_action: "continue",
  });
  assert.equal(validResult.status, "success");

  const validNewton = NewtonCodeArtifactSchema.parse({
    kind: "python_simulation",
    files: [{ path: "src/sim.py", content: "print('ok')" }],
    entrypoint: "src/sim.py",
    dependencies: ["numpy"],
    expected_outputs: ["result.json"],
    validation_plan: ["verify exit code 0"],
  });
  assert.equal(validNewton.kind, "python_simulation");

  assert.throws(() => {
    NewtonCodeArtifactSchema.parse({
      kind: "python_simulation",
      files: [{ path: "../outside.py", content: "print('bad')" }],
      entrypoint: "outside.py",
      dependencies: [],
      expected_outputs: ["result.json"],
      validation_plan: ["fail"],
    });
  });

  WorkflowSseEventSchema.parse({
    schema_version: CONTRACT_SCHEMA_VERSION,
    event_id: "evt-1",
    seq: 1,
    run_id: "run-1",
    research_id: "res-1",
    event_type: "workflow.state",
    workflow_state: "planning",
    timestamp: new Date().toISOString(),
    payload: {},
  });

  ScientificAnalyzeRequestSchema.parse({
    schema_version: CONTRACT_SCHEMA_VERSION,
    values: [1.5, 2.5, 3.5],
  });
  ScientificAnalyzeResponseSchema.parse({
    schema_version: CONTRACT_SCHEMA_VERSION,
    count: 3,
    mean: 2.5,
    std: 1.0,
    p_value_vs_zero: 0.049,
  });
});

test("Hono @genesis/api exposes /health and /api/v1/meta/boundaries consistently", async () => {
  const healthRes = await app.request("/health");
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.status, "ok");
  assert.equal(healthJson.service, "@genesis/api");
  assert.equal(healthJson.contractVersion, CONTRACT_SCHEMA_VERSION);
  assert.equal(healthJson.globalInferenceConcurrency, 1);

  const metaRes = await app.request("/api/v1/meta/boundaries");
  assert.equal(metaRes.status, 200);
  const metaJson = await metaRes.json();
  assert.deepEqual(metaJson.connectionIds, [...CANONICAL_CONNECTION_IDS]);
  assert.equal(metaJson.connectionIds.length, 13);
  assert.equal(metaJson.databaseBoundary.logicalSchemas.length, 6);
});

test("Stage 1 build outputs, JSON schema exports, and reference PDFs exist", () => {
  assert.equal(
    fs.existsSync(path.join(ROOT_DIR, "apps/web/.next/BUILD_ID")),
    true,
    "apps/web must have completed next build",
  );
  assert.equal(
    fs.existsSync(path.join(ROOT_DIR, "packages/contracts/dist/schemas/ScientificAnalyzeRequest.schema.json")),
    true,
    "exported JSON schemas must exist",
  );
  assert.equal(
    fs.existsSync(path.join(ROOT_DIR, "docs/reference-pdfs/Genesis_Research_Lab_Architecture_Memory_Handover.pdf")),
    true,
  );
  assert.equal(
    fs.existsSync(path.join(ROOT_DIR, "docs/reference-pdfs/Genesis_Research_Lab_Frontend_Specification.pdf")),
    true,
  );
});
