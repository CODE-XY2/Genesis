import { z } from "zod";
import { GENESIS_SYSTEM_INSTRUCTIONS } from "./agent-prompts.js";
import {
  AgentHandoffEnvelopeSchema,
  AgentResultEnvelopeSchema,
  CONTRACT_SCHEMA_VERSION,
  NewtonCodeArtifactSchema,
  type AgentId,
} from "./core.js";

export const TrueForgeAgentSlugSchema = z.enum([
  "genesis",
  "atlas",
  "hypatia",
  "archimedes",
  "newton",
  "gauss",
  "da-vinci",
]);
export type TrueForgeAgentSlug = z.infer<typeof TrueForgeAgentSlugSchema>;

export const VerifiedOllamaTagSchema = z.enum([
  "qwen3.5:4b",
  "qwen2.5-coder:7b",
  "gemma4:e4b",
]);
export type VerifiedOllamaTag = z.infer<typeof VerifiedOllamaTagSchema>;

export const VerifiedTrueForgeModelIdSchema = z.enum([
  "ollama-local/qwen-3-5-4b",
  "ollama-local/qwen-2-5-coder-7b",
  "ollama-local/gemma-4-e-4b",
]);
export type VerifiedTrueForgeModelId = z.infer<typeof VerifiedTrueForgeModelIdSchema>;

export const VERIFIED_EMBEDDING_PROFILE = {
  provider: "ollama-local",
  modelIdentifier: "ollama-local/qwen-3-embedding-0-6b",
  ollamaTag: "qwen3-embedding:0.6b",
  dimension: 1024,
  isConversationalAgent: false,
} as const;

export const GENESIS_MCP_WORKFLOW_TOOLS = [
  "get_research_context",
  "get_current_task",
  "get_verified_sources",
  "report_progress",
  "submit_agent_result",
  "save_artifact_reference",
  "request_human_input",
  "request_approval",
  "get_previous_results",
] as const;

export const GENESIS_MCP_MEMORY_CONTRACT_TOOLS = [
  "recall_conversation",
  "recall_research_memory",
  "search_semantic_memory",
  "get_research_decisions",
  "get_workflow_checkpoint",
  "submit_memory_candidate",
  "request_memory_update",
] as const;

// Stage 6 activates all memory contract tools on Genesis MCP.
export const DEFERRED_STAGE_5_6_MEMORY_TOOLS = [] as const;

export const GenesisMcpWorkflowToolSchema = z.enum(GENESIS_MCP_WORKFLOW_TOOLS);
export type GenesisMcpWorkflowTool = z.infer<typeof GenesisMcpWorkflowToolSchema>;

export const GenesisMcpMemoryToolSchema = z.enum(GENESIS_MCP_MEMORY_CONTRACT_TOOLS);
export type GenesisMcpMemoryTool = z.infer<typeof GenesisMcpMemoryToolSchema>;

export const GenesisMcpToolNameSchema = z.enum([
  ...GENESIS_MCP_WORKFLOW_TOOLS,
  ...GENESIS_MCP_MEMORY_CONTRACT_TOOLS,
]);
export type GenesisMcpToolName = z.infer<typeof GenesisMcpToolNameSchema>;

export interface AgentMcpPermissionEntry {
  name: string;
  enableTools: string[];
  disableTools: string[];
  preloadTools: string[];
  requireApprovalForTools: string[];
  preload: boolean;
}

export interface GenesisSavedAgentSpec {
  canonicalAgentKey: AgentId;
  trueforgeAgentName: TrueForgeAgentSlug;
  displayName: string;
  roleDescription: string;
  modelProviderId: "ollama-local";
  modelIdentifier: VerifiedTrueForgeModelId;
  ollamaTag: VerifiedOllamaTag;
  modelContextLength: number;
  contextBudgetTokens: number;
  maxOutputTokens: number;
  timeoutMs: number;
  retryPolicy: {
    maxAttempts: number;
    backoffMs: number;
  };
  configVersion: number;
  inputContractVersion: typeof CONTRACT_SCHEMA_VERSION;
  outputSchemaId: string;
  dynamicSubAgentsEnabled: false;
  webSearchEnabled: boolean;
  sandboxEnabled: boolean;
  allowedSkillNames: readonly string[];
  excludedDevSkills: readonly string[];
  allowedGenesisMcpTools: readonly GenesisMcpToolName[];
  externalMcpServers: readonly AgentMcpPermissionEntry[];
  systemInstructions: string;
}

const EXCLUDED_DEV_SKILLS = [
  "mcp-builder",
  "skill-creator",
  "web-artifacts-builder",
  "jupyter-notebook",
  "wiki-architect",
  "wiki-qa",
] as const;

export const GENESIS_AGENT_SPEC_CATALOG: Record<AgentId, GenesisSavedAgentSpec> = {
  GENESIS: {
    canonicalAgentKey: "GENESIS",
    trueforgeAgentName: "genesis",
    displayName: "GENESIS",
    roleDescription:
      "Central controller, objective analysis, plan preparation, routing decisions, validation coordination and human-control awareness",
    modelProviderId: "ollama-local",
    modelIdentifier: "ollama-local/qwen-3-5-4b",
    ollamaTag: "qwen3.5:4b",
    modelContextLength: 8129,
    contextBudgetTokens: 6144,
    maxOutputTokens: 2048,
    timeoutMs: 120_000,
    retryPolicy: { maxAttempts: 2, backoffMs: 1000 },
    configVersion: 1,
    inputContractVersion: CONTRACT_SCHEMA_VERSION,
    outputSchemaId: "genesis.plan.v1",
    dynamicSubAgentsEnabled: false,
    webSearchEnabled: true,
    sandboxEnabled: false,
    allowedSkillNames: [],
    excludedDevSkills: EXCLUDED_DEV_SKILLS,
    allowedGenesisMcpTools: [
      "get_research_context",
      "get_current_task",
      "get_verified_sources",
      "report_progress",
      "submit_agent_result",
      "save_artifact_reference",
      "request_human_input",
      "request_approval",
      "get_previous_results",
      "get_workflow_checkpoint",
      "recall_conversation",
      "recall_research_memory",
      "search_semantic_memory",
      "get_research_decisions",
      "submit_memory_candidate",
      "request_memory_update",
    ],
    externalMcpServers: [],
    systemInstructions: GENESIS_SYSTEM_INSTRUCTIONS.GENESIS,
  },
  ATLAS: {
    canonicalAgentKey: "ATLAS",
    trueforgeAgentName: "atlas",
    displayName: "ATLAS",
    roleDescription:
      "Literature/web discovery, source verification, citation and provenance",
    modelProviderId: "ollama-local",
    modelIdentifier: "ollama-local/qwen-3-5-4b",
    ollamaTag: "qwen3.5:4b",
    modelContextLength: 8129,
    contextBudgetTokens: 6144,
    maxOutputTokens: 2048,
    timeoutMs: 120_000,
    retryPolicy: { maxAttempts: 2, backoffMs: 1000 },
    configVersion: 1,
    inputContractVersion: CONTRACT_SCHEMA_VERSION,
    outputSchemaId: "atlas.discovery.v1",
    dynamicSubAgentsEnabled: false,
    webSearchEnabled: true,
    sandboxEnabled: false,
    allowedSkillNames: [],
    excludedDevSkills: EXCLUDED_DEV_SKILLS,
    allowedGenesisMcpTools: [
      "get_research_context",
      "get_current_task",
      "get_verified_sources",
      "report_progress",
      "submit_agent_result",
      "recall_research_memory",
      "search_semantic_memory",
      "get_research_decisions",
      "submit_memory_candidate",
    ],
    externalMcpServers: [
      {
        name: "parallel-web",
        enableTools: ["web_search", "web_fetch"],
        disableTools: ["send_feedback"],
        preloadTools: ["web_search"],
        requireApprovalForTools: [],
        preload: false,
      },
      {
        name: "exa",
        enableTools: ["web_search_exa", "web_fetch_exa"],
        disableTools: [],
        preloadTools: ["web_search_exa"],
        requireApprovalForTools: [],
        preload: false,
      },
    ],
    systemInstructions: GENESIS_SYSTEM_INSTRUCTIONS.ATLAS,
  },
  HYPATIA: {
    canonicalAgentKey: "HYPATIA",
    trueforgeAgentName: "hypatia",
    displayName: "HYPATIA",
    roleDescription:
      "Hypothesis evaluation, evidence assessment, contradiction detection and research gaps",
    modelProviderId: "ollama-local",
    modelIdentifier: "ollama-local/qwen-3-5-4b",
    ollamaTag: "qwen3.5:4b",
    modelContextLength: 8129,
    contextBudgetTokens: 6144,
    maxOutputTokens: 2048,
    timeoutMs: 120_000,
    retryPolicy: { maxAttempts: 2, backoffMs: 1000 },
    configVersion: 1,
    inputContractVersion: CONTRACT_SCHEMA_VERSION,
    outputSchemaId: "hypatia.evaluation.v1",
    dynamicSubAgentsEnabled: false,
    webSearchEnabled: false,
    sandboxEnabled: false,
    allowedSkillNames: [],
    excludedDevSkills: EXCLUDED_DEV_SKILLS,
    allowedGenesisMcpTools: [
      "get_research_context",
      "get_current_task",
      "get_verified_sources",
      "get_previous_results",
      "report_progress",
      "submit_agent_result",
      "get_workflow_checkpoint",
      "recall_research_memory",
      "search_semantic_memory",
      "get_research_decisions",
      "submit_memory_candidate",
      "request_memory_update",
    ],
    externalMcpServers: [],
    systemInstructions: GENESIS_SYSTEM_INSTRUCTIONS.HYPATIA,
  },
  ARCHIMEDES: {
    canonicalAgentKey: "ARCHIMEDES",
    trueforgeAgentName: "archimedes",
    displayName: "ARCHIMEDES",
    roleDescription:
      "Experimental methodology, equations, assumptions, variables and simulation specifications; no code execution",
    modelProviderId: "ollama-local",
    modelIdentifier: "ollama-local/qwen-3-5-4b",
    ollamaTag: "qwen3.5:4b",
    modelContextLength: 8129,
    contextBudgetTokens: 6144,
    maxOutputTokens: 2048,
    timeoutMs: 120_000,
    retryPolicy: { maxAttempts: 2, backoffMs: 1000 },
    configVersion: 1,
    inputContractVersion: CONTRACT_SCHEMA_VERSION,
    outputSchemaId: "archimedes.methodology.v1",
    dynamicSubAgentsEnabled: false,
    webSearchEnabled: false,
    sandboxEnabled: false,
    allowedSkillNames: [],
    excludedDevSkills: EXCLUDED_DEV_SKILLS,
    allowedGenesisMcpTools: [
      "get_research_context",
      "get_current_task",
      "get_verified_sources",
      "get_previous_results",
      "report_progress",
      "submit_agent_result",
      "get_workflow_checkpoint",
      "recall_research_memory",
      "search_semantic_memory",
      "get_research_decisions",
      "submit_memory_candidate",
    ],
    externalMcpServers: [],
    systemInstructions: GENESIS_SYSTEM_INSTRUCTIONS.ARCHIMEDES,
  },
  NEWTON: {
    canonicalAgentKey: "NEWTON",
    trueforgeAgentName: "newton",
    displayName: "NEWTON",
    roleDescription:
      "Structured code generation, debugging and recovery for backend-controlled Daytona execution",
    modelProviderId: "ollama-local",
    modelIdentifier: "ollama-local/qwen-2-5-coder-7b",
    ollamaTag: "qwen2.5-coder:7b",
    modelContextLength: 8192,
    contextBudgetTokens: 6144,
    maxOutputTokens: 2048,
    timeoutMs: 150_000,
    retryPolicy: { maxAttempts: 2, backoffMs: 1000 },
    configVersion: 1,
    inputContractVersion: CONTRACT_SCHEMA_VERSION,
    outputSchemaId: "newton.code_artifact.v1",
    dynamicSubAgentsEnabled: false,
    webSearchEnabled: false,
    sandboxEnabled: false,
    allowedSkillNames: [],
    excludedDevSkills: EXCLUDED_DEV_SKILLS,
    allowedGenesisMcpTools: [
      "get_research_context",
      "get_current_task",
      "get_previous_results",
      "report_progress",
      "submit_agent_result",
      "save_artifact_reference",
    ],
    externalMcpServers: [],
    systemInstructions: GENESIS_SYSTEM_INSTRUCTIONS.NEWTON,
  },
  GAUSS: {
    canonicalAgentKey: "GAUSS",
    trueforgeAgentName: "gauss",
    displayName: "GAUSS",
    roleDescription:
      "Numerical/statistical analysis, sensitivity analysis and quantitative validation",
    modelProviderId: "ollama-local",
    modelIdentifier: "ollama-local/gemma-4-e-4b",
    ollamaTag: "gemma4:e4b",
    modelContextLength: 8192,
    contextBudgetTokens: 6144,
    maxOutputTokens: 2048,
    timeoutMs: 120_000,
    retryPolicy: { maxAttempts: 2, backoffMs: 1000 },
    configVersion: 1,
    inputContractVersion: CONTRACT_SCHEMA_VERSION,
    outputSchemaId: "gauss.analysis.v1",
    dynamicSubAgentsEnabled: false,
    webSearchEnabled: false,
    sandboxEnabled: false,
    allowedSkillNames: [],
    excludedDevSkills: EXCLUDED_DEV_SKILLS,
    allowedGenesisMcpTools: [
      "get_research_context",
      "get_current_task",
      "get_previous_results",
      "report_progress",
      "submit_agent_result",
      "save_artifact_reference",
      "get_research_decisions",
      "submit_memory_candidate",
    ],
    externalMcpServers: [],
    systemInstructions: GENESIS_SYSTEM_INSTRUCTIONS.GAUSS,
  },
  DA_VINCI: {
    canonicalAgentKey: "DA_VINCI",
    trueforgeAgentName: "da-vinci",
    displayName: "DA VINCI",
    roleDescription:
      "Scientific writing, citations and deliverable preparation from validated results",
    modelProviderId: "ollama-local",
    modelIdentifier: "ollama-local/qwen-3-5-4b",
    ollamaTag: "qwen3.5:4b",
    modelContextLength: 8129,
    contextBudgetTokens: 6144,
    maxOutputTokens: 2048,
    timeoutMs: 120_000,
    retryPolicy: { maxAttempts: 2, backoffMs: 1000 },
    configVersion: 1,
    inputContractVersion: CONTRACT_SCHEMA_VERSION,
    outputSchemaId: "da_vinci.deliverable.v1",
    dynamicSubAgentsEnabled: false,
    webSearchEnabled: false,
    sandboxEnabled: false,
    allowedSkillNames: [],
    excludedDevSkills: EXCLUDED_DEV_SKILLS,
    allowedGenesisMcpTools: [
      "get_research_context",
      "get_current_task",
      "get_verified_sources",
      "get_previous_results",
      "report_progress",
      "submit_agent_result",
      "save_artifact_reference",
      "get_workflow_checkpoint",
      "recall_conversation",
      "recall_research_memory",
      "search_semantic_memory",
      "get_research_decisions",
      "submit_memory_candidate",
    ],
    externalMcpServers: [],
    systemInstructions: GENESIS_SYSTEM_INSTRUCTIONS.DA_VINCI,
  },
};

export const GENESIS_AGENT_LIST = Object.values(GENESIS_AGENT_SPEC_CATALOG);

/**
 * Feedback & review protocol contract flowing strictly through GENESIS.
 */
export const FeedbackFindingSchema = z.object({
  finding_id: z.string().min(1),
  evidence_ref: z.string().min(1).nullable(),
  severity: z.enum(["info", "minor", "major", "critical"]),
  description: z.string().min(3),
  validation_status: z.enum(["passed", "failed", "needs_revision"]),
});

export const FeedbackReviewEnvelopeSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  feedback_id: z.string().min(1),
  reviewer_agent_id: z.literal("GENESIS"),
  target_agent_id: z.enum(["ATLAS", "HYPATIA", "ARCHIMEDES", "NEWTON", "GAUSS", "DA_VINCI"]),
  task_id: z.string().min(1),
  result_ref: z.string().min(1),
  findings: z.array(FeedbackFindingSchema).min(1),
  overall_severity: z.enum(["info", "minor", "major", "critical"]),
  validation_status: z.enum(["passed", "failed", "needs_revision"]),
  required_corrections: z.array(z.string().min(1)),
  revision_attempt: z.number().int().min(1),
  max_revisions: z.number().int().min(1).max(5),
  disposition: z.enum(["accept", "revise", "blocked", "escalate"]),
  reviewed_at: z.string().datetime(),
});
export type FeedbackReviewEnvelope = z.infer<typeof FeedbackReviewEnvelopeSchema>;

/**
 * Per-agent structured output contracts.
 */
export const GenesisOrchestrationOutputSchema = z.object({
  schema_id: z.literal("genesis.plan.v1"),
  objective_summary: z.string().min(3),
  requires_human_gate: z.enum(["none", "gate_1_plan", "gate_2_intervention", "gate_3_final"]),
  planned_steps: z
    .array(
      z.object({
        step_no: z.number().int().min(1),
        target_agent: z.enum(["ATLAS", "HYPATIA", "ARCHIMEDES", "NEWTON", "GAUSS", "DA_VINCI"]),
        bounded_goal: z.string().min(3),
        depends_on: z.array(z.number().int().min(1)).default([]),
      }),
    )
    .min(1),
  stop_conditions: z.array(z.string().min(1)).min(1),
});

export const AtlasDiscoveryOutputSchema = z.object({
  schema_id: z.literal("atlas.discovery.v1"),
  search_queries: z.array(z.string().min(1)).min(1),
  sources: z
    .array(
      z.object({
        source_id: z.string().min(1),
        title: z.string().min(1),
        url: z.string().url(),
        provider: z.string().min(1),
        snippet: z.string().min(1),
        verification_status: z.enum(["verified", "provisional", "unverified"]),
      }),
    )
    .min(1),
  coverage_gaps: z.array(
    z.union([
      z.string().min(1),
      z.object({
        gap_id: z.string().min(1).optional(),
        description: z.string().min(1),
        severity: z.string().min(1).optional(),
      }),
    ]),
  ),
});

export const HypatiaEvaluationOutputSchema = z.object({
  schema_id: z.literal("hypatia.evaluation.v1"),
  hypotheses: z
    .array(
      z.object({
        hypothesis_id: z.string().min(1),
        statement: z.string().min(3),
        support_level: z.enum(["supported", "inconclusive", "contradicted", "untested"]),
        supporting_refs: z.array(z.string().min(1)),
        contradicting_refs: z.array(z.string().min(1)),
      }),
    )
    .min(1),
  identified_gaps: z.array(
    z.object({
      gap_id: z.string().min(1),
      severity: z.enum(["low", "medium", "high", "critical"]),
      description: z.string().min(3),
    }),
  ),
});

export const ArchimedesDesignOutputSchema = z.object({
  schema_id: z.literal("archimedes.methodology.v1"),
  methodology_summary: z.string().min(3),
  equations: z.array(z.string().min(1)),
  variables: z
    .array(
      z.object({
        name: z.string().min(1),
        unit: z.string().min(1),
        role: z.enum(["independent", "dependent", "parameter", "constraint"]),
      }),
    )
    .min(1),
  assumptions: z.array(z.string().min(1)).min(1),
  simulation_required: z.boolean(),
  expected_outputs: z.array(z.string().min(1)).min(1),
});

export const GaussAnalysisOutputSchema = z.object({
  schema_id: z.literal("gauss.analysis.v1"),
  metrics: z
    .array(
      z.object({
        name: z.string().min(1),
        value: z.number().finite(),
        unit: z.string().optional(),
        uncertainty: z.number().finite().nonnegative().optional(),
      }),
    )
    .min(1),
  statistical_checks: z.array(
    z.object({
      check_name: z.string().min(1),
      passed: z.boolean(),
      p_value: z.number().min(0).max(1).optional(),
      detail: z.string().min(1),
    }),
  ),
  sensitivity_summary: z.string().min(3),
  quantitatively_valid: z.boolean(),
});

export const DaVinciDeliverableOutputSchema = z.object({
  schema_id: z.literal("da_vinci.deliverable.v1"),
  deliverable_type: z.enum(["executive_brief", "full_report", "summary_note"]),
  title: z.string().min(3),
  sections: z
    .array(
      z.object({
        heading: z.string().min(1),
        body_markdown: z.string().min(3),
        cited_refs: z.array(z.string().min(1)).min(1),
      }),
    )
    .min(1),
  acknowledged_limitations: z.array(z.string()),
});

export const AGENT_STRUCTURED_OUTPUT_SCHEMAS = {
  GENESIS: GenesisOrchestrationOutputSchema,
  ATLAS: AtlasDiscoveryOutputSchema,
  HYPATIA: HypatiaEvaluationOutputSchema,
  ARCHIMEDES: ArchimedesDesignOutputSchema,
  NEWTON: NewtonCodeArtifactSchema,
  GAUSS: GaussAnalysisOutputSchema,
  DA_VINCI: DaVinciDeliverableOutputSchema,
} as const;

export function parseAndValidateAgentStructuredOutput(agentId: AgentId, payload: unknown) {
  const schema = AGENT_STRUCTURED_OUTPUT_SCHEMAS[agentId];
  return schema.safeParse(payload);
}

/**
 * Authenticated Genesis MCP tool input schemas (server ignores caller spoofed user/research scope).
 */
export const OpaqueRefSchema = z
  .string()
  .min(1)
  .max(255)
  .refine((s) => !s.startsWith("/") && !s.includes(".."), "Opaque non-path reference required");

export const GenesisMcpGetResearchContextInputSchema = z.object({});

export const GenesisMcpGetCurrentTaskInputSchema = z.object({
  step_id: z.string().uuid().optional(),
});

export const GenesisMcpGetVerifiedSourcesInputSchema = z.object({
  limit: z.number().int().min(1).max(100).default(25),
});

export const GenesisMcpReportProgressInputSchema = z.object({
  message: z.string().trim().min(1).max(1000),
  percent_complete: z.number().min(0).max(100).optional(),
  stage_note: z.string().trim().max(500).optional(),
});

export const GenesisMcpSubmitAgentResultInputSchema = z.object({
  result: AgentResultEnvelopeSchema,
});

export const GenesisMcpSaveArtifactReferenceInputSchema = z.object({
  artifact_ref: OpaqueRefSchema,
  category: z.enum(["extracted", "dataset", "simulation", "report", "export", "preview"]),
  display_name: z.string().trim().min(1).max(255),
  mime_type: z.string().min(3).max(120),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
});

export const GenesisMcpRequestHumanInputInputSchema = z.object({
  question: z.string().trim().min(5).max(2000),
  required_fields: z.array(z.string().min(1)).default([]),
});

export const GenesisMcpRequestApprovalInputSchema = z.object({
  gate_type: z.enum(["plan_approval", "methodology_change", "final_deliverable"]),
  summary: z.string().trim().min(5).max(2000),
  plan_version: z.number().int().positive().optional(),
});

export const GenesisMcpGetPreviousResultsInputSchema = z.object({
  limit: z.number().int().min(1).max(50).default(10),
});

export const GenesisMcpMemoryQueryInputSchema = z.object({
  query: z.string().trim().min(1).max(1000),
  limit: z.number().int().min(1).max(50).default(10),
});

export const GenesisMcpGetCheckpointInputSchema = z.object({
  checkpoint_id: z.string().uuid().optional(),
});

export const GenesisMcpSubmitMemoryCandidateInputSchema = z.object({
  category: z.enum(["fact", "decision", "finding", "assumption", "gap"]),
  summary: z.string().trim().min(3).max(2000),
  source_refs: z.array(OpaqueRefSchema).min(1),
});

export const GenesisMcpRequestMemoryUpdateInputSchema = z.object({
  target_memory_id: z.string().uuid(),
  correction_note: z.string().trim().min(3).max(2000),
});

export const GENESIS_MCP_INPUT_SCHEMAS: Record<GenesisMcpToolName, z.ZodTypeAny> = {
  get_research_context: GenesisMcpGetResearchContextInputSchema,
  get_current_task: GenesisMcpGetCurrentTaskInputSchema,
  get_verified_sources: GenesisMcpGetVerifiedSourcesInputSchema,
  report_progress: GenesisMcpReportProgressInputSchema,
  submit_agent_result: GenesisMcpSubmitAgentResultInputSchema,
  save_artifact_reference: GenesisMcpSaveArtifactReferenceInputSchema,
  request_human_input: GenesisMcpRequestHumanInputInputSchema,
  request_approval: GenesisMcpRequestApprovalInputSchema,
  get_previous_results: GenesisMcpGetPreviousResultsInputSchema,
  recall_conversation: GenesisMcpMemoryQueryInputSchema,
  recall_research_memory: GenesisMcpMemoryQueryInputSchema,
  search_semantic_memory: GenesisMcpMemoryQueryInputSchema,
  get_research_decisions: GenesisMcpMemoryQueryInputSchema,
  get_workflow_checkpoint: GenesisMcpGetCheckpointInputSchema,
  submit_memory_candidate: GenesisMcpSubmitMemoryCandidateInputSchema,
  request_memory_update: GenesisMcpRequestMemoryUpdateInputSchema,
};

export { AgentHandoffEnvelopeSchema, AgentResultEnvelopeSchema, NewtonCodeArtifactSchema };
