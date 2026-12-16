import test from "node:test";
import assert from "node:assert/strict";
import {
  AgentHandoffEnvelopeSchema,
  AgentResultEnvelopeSchema,
  ArchimedesDesignOutputSchema,
  AtlasDiscoveryOutputSchema,
  CONTRACT_SCHEMA_VERSION,
  DaVinciDeliverableOutputSchema,
  FeedbackReviewEnvelopeSchema,
  GaussAnalysisOutputSchema,
  GenesisOrchestrationOutputSchema,
  GENESIS_AGENT_LIST,
  HypatiaEvaluationOutputSchema,
  NewtonCodeArtifactSchema,
  parseAndValidateAgentStructuredOutput,
  VERIFIED_EMBEDDING_PROFILE,
} from "../../packages/contracts/dist/index.js";

const VALID_HANDOFF = {
  schema_version: CONTRACT_SCHEMA_VERSION,
  task_id: "11111111-1111-4111-8111-111111111111",
  research_id: "22222222-2222-4222-8222-222222222222",
  workflow_run_id: "33333333-3333-4333-8333-333333333333",
  stage: "data_collection",
  from_agent: "GENESIS",
  to_agent: "ATLAS",
  objective: "Verify literature baseline for flat-plate solar collector thermal efficiency.",
  task_instructions: "Search verified web sources and return structured citations only.",
  input_artifact_refs: ["projects/22222222-2222-4222-8222-222222222222/input/44444444/v1"],
  source_refs: ["source:initial-seed-1"],
  relevant_memory_refs: [],
  approved_plan_version: 1,
  constraints: ["Do not execute code", "Cite opaque refs only"],
  allowed_tools: ["get_research_context", "get_verified_sources", "web_search_exa"],
  expected_output_schema: "atlas.discovery.v1",
  context_budget: 6144,
  timeout_ms: 120000,
  retry_policy: { max_attempts: 2, backoff_ms: 1000 },
  checkpoint_id: null,
};

test("Stage 4 catalog defines exactly 7 conversational agents + separate 1024-dim embedding profile", () => {
  assert.equal(GENESIS_AGENT_LIST.length, 7);
  const keys = GENESIS_AGENT_LIST.map((a) => a.canonicalAgentKey);
  assert.deepEqual(keys, ["GENESIS", "ATLAS", "HYPATIA", "ARCHIMEDES", "NEWTON", "GAUSS", "DA_VINCI"]);
  for (const agent of GENESIS_AGENT_LIST) {
    assert.equal(agent.dynamicSubAgentsEnabled, false);
    assert.equal(agent.allowedSkillNames.length, 0);
    assert.ok(agent.contextBudgetTokens < agent.modelContextLength);
  }
  assert.equal(VERIFIED_EMBEDDING_PROFILE.dimension, 1024);
  assert.equal(VERIFIED_EMBEDDING_PROFILE.isConversationalAgent, false);
});

test("Handoff, Result, and Feedback contracts validate valid payloads and reject invalid/incompatible versions", () => {
  assert.equal(AgentHandoffEnvelopeSchema.safeParse(VALID_HANDOFF).success, true);

  // Incompatible version & missing required fields
  assert.equal(
    AgentHandoffEnvelopeSchema.safeParse({ ...VALID_HANDOFF, schema_version: "2.0.0" }).success,
    false,
  );
  const { task_id: _omitted, ...missingTask } = VALID_HANDOFF;
  assert.equal(AgentHandoffEnvelopeSchema.safeParse(missingTask).success, false);

  const validResult = {
    schema_version: CONTRACT_SCHEMA_VERSION,
    task_id: VALID_HANDOFF.task_id,
    agent_id: "ATLAS",
    status: "success",
    concise_summary: "Collected two primary solar thermal efficiency sources.",
    structured_result: { schema_id: "atlas.discovery.v1" },
    artifact_refs: ["projects/proj/input/art/v1"],
    source_refs: ["https://example.org/paper"],
    validation_checks: [{ name: "url_check", passed: true, detail: "HTTPS verified" }],
    warnings: [],
    unresolved_gaps: [],
    memory_candidates: [],
    execution_metadata: { model_id: "ollama-local/qwen-3-5-4b", duration_ms: 412, attempt: 1 },
    recommended_next_action: "continue",
  };
  assert.equal(AgentResultEnvelopeSchema.safeParse(validResult).success, true);
  assert.equal(
    AgentResultEnvelopeSchema.safeParse({ ...validResult, status: "invented_state" }).success,
    false,
  );

  const validFeedback = {
    schema_version: CONTRACT_SCHEMA_VERSION,
    feedback_id: "fb-001",
    reviewer_agent_id: "GENESIS",
    target_agent_id: "NEWTON",
    task_id: VALID_HANDOFF.task_id,
    result_ref: "result:11111111-1111-4111-8111-111111111111",
    findings: [
      {
        finding_id: "f-1",
        evidence_ref: "artifact:log-1",
        severity: "minor",
        description: "Missing boundary unit label in output JSON.",
        validation_status: "needs_revision",
      },
    ],
    overall_severity: "minor",
    validation_status: "needs_revision",
    required_corrections: ["Add explicit unit field 'W/m^2K'."],
    revision_attempt: 1,
    max_revisions: 3,
    disposition: "revise",
    reviewed_at: "2026-12-12T09:10:00.000Z",
  };
  assert.equal(FeedbackReviewEnvelopeSchema.safeParse(validFeedback).success, true);
  // Specialist-to-specialist feedback must fail schema validation
  assert.equal(
    FeedbackReviewEnvelopeSchema.safeParse({ ...validFeedback, reviewer_agent_id: "HYPATIA" }).success,
    false,
  );
});

test("All 7 per-agent structured output schemas validate valid examples and reject host paths", () => {
  const samples = {
    GENESIS: GenesisOrchestrationOutputSchema.parse({
      schema_id: "genesis.plan.v1",
      objective_summary: "Compare collector heat loss coefficients.",
      requires_human_gate: "gate_1_plan",
      planned_steps: [{ step_no: 1, target_agent: "ATLAS", bounded_goal: "Find baselines", depends_on: [] }],
      stop_conditions: ["All hypotheses tested"],
    }),
    ATLAS: AtlasDiscoveryOutputSchema.parse({
      schema_id: "atlas.discovery.v1",
      search_queries: ["solar thermal collector efficiency"],
      sources: [
        {
          source_id: "src-1",
          title: "Solar Collector Testing",
          url: "https://example.org/solar",
          provider: "exa",
          snippet: "Steady-state thermal efficiency curve.",
          verification_status: "verified",
        },
      ],
      coverage_gaps: [],
    }),
    HYPATIA: HypatiaEvaluationOutputSchema.parse({
      schema_id: "hypatia.evaluation.v1",
      hypotheses: [
        {
          hypothesis_id: "H1",
          statement: "Selective coating reduces radiative loss.",
          support_level: "supported",
          supporting_refs: ["src-1"],
          contradicting_refs: [],
        },
      ],
      identified_gaps: [{ gap_id: "G1", severity: "low", description: "Needs wind speed sensitivity." }],
    }),
    ARCHIMEDES: ArchimedesDesignOutputSchema.parse({
      schema_id: "archimedes.methodology.v1",
      methodology_summary: "Hottel-Whillier steady energy balance.",
      equations: ["eta = F_R * (tau * alpha - U_L * (T_i - T_a) / G)"],
      variables: [{ name: "G", unit: "W/m^2", role: "independent" }],
      assumptions: ["Steady state irradiance"],
      simulation_required: true,
      expected_outputs: ["outputs/summary.json"],
    }),
    NEWTON: NewtonCodeArtifactSchema.parse({
      kind: "python_simulation",
      files: [{ path: "sim.py", content: "print('ok')" }],
      entrypoint: "sim.py",
      dependencies: ["numpy"],
      expected_outputs: ["outputs/summary.json"],
      validation_plan: ["Verify eta within (0, 1)"],
    }),
    GAUSS: GaussAnalysisOutputSchema.parse({
      schema_id: "gauss.analysis.v1",
      metrics: [{ name: "mean_efficiency", value: 0.72, unit: "dimensionless", uncertainty: 0.02 }],
      statistical_checks: [{ check_name: "normality", passed: true, p_value: 0.41, detail: "Shapiro-Wilk passed" }],
      sensitivity_summary: "Wind loss sensitivity moderate (+/- 3%).",
      quantitatively_valid: true,
    }),
    DA_VINCI: DaVinciDeliverableOutputSchema.parse({
      schema_id: "da_vinci.deliverable.v1",
      deliverable_type: "executive_brief",
      title: "Solar Thermal Collector Brief",
      sections: [{ heading: "Key Findings", body_markdown: "Efficiency remained within validated bounds.", cited_refs: ["src-1"] }],
      acknowledged_limitations: ["Simulation used steady irradiance"],
    }),
  };

  for (const [agentKey, payload] of Object.entries(samples)) {
    assert.equal(parseAndValidateAgentStructuredOutput(agentKey, payload).success, true);
  }

  assert.equal(
    NewtonCodeArtifactSchema.safeParse({
      ...samples.NEWTON,
      files: [{ path: "/etc/passwd", content: "x" }],
    }).success,
    false,
  );
  assert.equal(
    NewtonCodeArtifactSchema.safeParse({
      ...samples.NEWTON,
      files: [{ path: "../escape.py", content: "x" }],
    }).success,
    false,
  );
});
