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
  "awaiting_plan_approval",
  "awaiting_approval",
  "queued",
  "running",
  "awaiting_human_input",
  "paused",
  "recovering",
  "completed",
  "failed",
  "cancelled",
]);
export type WorkflowRunStatus = z.infer<typeof WorkflowRunStatusSchema>;

export const WorkflowStepStatusSchema = z.enum([
  "pending",
  "running",
  "retry_waiting",
  "succeeded",
  "failed",
  "skipped",
  "blocked",
]);
export type WorkflowStepStatus = z.infer<typeof WorkflowStepStatusSchema>;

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
