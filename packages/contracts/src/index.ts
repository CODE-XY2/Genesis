import { z } from "zod";

export const CONTRACT_SCHEMA_VERSION = "1.0.0" as const;

export const AgentIdSchema = z.enum([
  "GENESIS",
  "ATLAS",
  "HYPATIA",
  "ARCHIMEDES",
  "NEWTON",
  "GAUSS",
  "DA_VINCI",
]);
export type AgentId = z.infer<typeof AgentIdSchema>;

export const ResearchStageSchema = z.enum([
  "intake_planning",
  "data_collection",
  "gap_hypothesis_analysis",
  "methodology_simulation_design",
  "code_execution",
  "data_processing_analysis",
  "reporting",
  "completed",
]);
export type ResearchStage = z.infer<typeof ResearchStageSchema>;

export const WorkflowRunStatusSchema = z.enum([
  "draft",
  "planning",
  "awaiting_approval",
  "running",
  "paused",
  "recovering",
  "completed",
  "failed",
  "cancelled",
]);
export type WorkflowRunStatus = z.infer<typeof WorkflowRunStatusSchema>;

export const ProjectRoleSchema = z.enum(["owner", "admin", "researcher", "viewer"]);
export type ProjectRole = z.infer<typeof ProjectRoleSchema>;

export const AgentHandoffEnvelopeSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  task_id: z.string().min(1),
  research_id: z.string().min(1),
  workflow_run_id: z.string().min(1),
  stage: ResearchStageSchema,
  from_agent: AgentIdSchema,
  to_agent: AgentIdSchema,
  objective: z.string().min(1),
  task_instructions: z.string().min(1),
  input_artifact_refs: z.array(z.string().min(1)),
  source_refs: z.array(z.string().min(1)),
  relevant_memory_refs: z.array(z.string().min(1)),
  approved_plan_version: z.number().int().nonnegative(),
  constraints: z.array(z.string()),
  allowed_tools: z.array(z.string()),
  expected_output_schema: z.string().min(1),
  context_budget: z.number().int().positive(),
  timeout_ms: z.number().int().positive(),
  retry_policy: z.object({
    max_attempts: z.number().int().min(1).max(10),
    backoff_ms: z.number().int().nonnegative(),
  }),
  checkpoint_id: z.string().min(1).nullable(),
});
export type AgentHandoffEnvelope = z.infer<typeof AgentHandoffEnvelopeSchema>;

export const RecommendedNextActionSchema = z.enum([
  "continue",
  "retry",
  "reassign",
  "return",
  "skip",
  "ask_human",
  "complete",
]);
export type RecommendedNextAction = z.infer<typeof RecommendedNextActionSchema>;

export const AgentResultEnvelopeSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  task_id: z.string().min(1),
  agent_id: AgentIdSchema,
  status: z.enum(["success", "partial", "blocked", "failed"]),
  concise_summary: z.string().min(1),
  structured_result: z.record(z.string(), z.unknown()),
  artifact_refs: z.array(z.string().min(1)),
  source_refs: z.array(z.string().min(1)),
  validation_checks: z.array(
    z.object({
      name: z.string().min(1),
      passed: z.boolean(),
      detail: z.string(),
    }),
  ),
  warnings: z.array(z.string()),
  unresolved_gaps: z.array(z.string()),
  memory_candidates: z.array(z.record(z.string(), z.unknown())),
  execution_metadata: z.object({
    model_id: z.string().min(1),
    duration_ms: z.number().nonnegative(),
    attempt: z.number().int().min(1),
  }),
  recommended_next_action: RecommendedNextActionSchema,
});
export type AgentResultEnvelope = z.infer<typeof AgentResultEnvelopeSchema>;

export const NewtonCodeArtifactSchema = z.object({
  kind: z.literal("python_simulation"),
  files: z
    .array(
      z.object({
        path: z
          .string()
          .min(1)
          .refine((p) => !p.startsWith("/") && !p.includes(".."), "Relative safe path required"),
        content: z.string().min(1),
      }),
    )
    .min(1),
  entrypoint: z.string().min(1),
  dependencies: z.array(z.string()),
  expected_outputs: z.array(z.string().min(1)).min(1),
  validation_plan: z.array(z.string().min(1)).min(1),
});
export type NewtonCodeArtifact = z.infer<typeof NewtonCodeArtifactSchema>;

export const WorkflowSseEventSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  event_id: z.string().min(1),
  seq: z.number().int().nonnegative(),
  run_id: z.string().min(1),
  research_id: z.string().min(1),
  event_type: z.enum([
    "workflow.state",
    "stage.started",
    "stage.checkpoint",
    "approval.required",
    "human.question",
    "artifact.created",
    "workflow.completed",
    "workflow.failed",
  ]),
  workflow_state: WorkflowRunStatusSchema,
  timestamp: z.string().datetime(),
  payload: z.record(z.string(), z.unknown()),
});
export type WorkflowSseEvent = z.infer<typeof WorkflowSseEventSchema>;

export const ScientificAnalyzeRequestSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  values: z.array(z.number().finite()).min(2),
  alpha: z.number().gt(0).lt(1).default(0.05),
});
export type ScientificAnalyzeRequest = z.infer<typeof ScientificAnalyzeRequestSchema>;

export const ScientificAnalyzeResponseSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  count: z.number().int().positive(),
  mean: z.number().finite(),
  std: z.number().finite(),
  p_value_vs_zero: z.number().finite(),
});
export type ScientificAnalyzeResponse = z.infer<typeof ScientificAnalyzeResponseSchema>;

export const CANONICAL_CONNECTION_IDS = [
  "C-01",
  "C-02",
  "C-03",
  "C-04",
  "C-05",
  "C-06",
  "C-07",
  "C-08",
  "C-09",
  "C-10",
  "C-11",
  "C-12",
  "C-13",
] as const;
export type CanonicalConnectionId = (typeof CANONICAL_CONNECTION_IDS)[number];

export interface HealthBoundaryResponse {
  status: "ok";
  service: string;
  stage: "stage-1-foundation" | "stage-2-backend";
  contractVersion: typeof CONTRACT_SCHEMA_VERSION;
  globalInferenceConcurrency: number;
}

export * from "./stage2.js";
