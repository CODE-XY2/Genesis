import { z } from "zod";
import {
  AgentIdSchema,
  CONTRACT_SCHEMA_VERSION,
  RecommendedNextActionSchema,
  ResearchStageSchema,
  type WorkflowRunStatus,
} from "./core.js";

/**
 * Deterministic backend state machine transitions for workflow_runs.
 * Both legacy Stage 2/3 statuses ("awaiting_approval", "recovering") and
 * Stage 6 explicit gate statuses ("awaiting_plan_approval", "queued",
 * "awaiting_human_input") are supported cleanly without breaking backward compatibility.
 */
export const WORKFLOW_RUN_TRANSITIONS: Record<WorkflowRunStatus, readonly WorkflowRunStatus[]> = {
  draft: ["planning", "awaiting_plan_approval", "awaiting_approval", "queued", "cancelled"],
  planning: [
    "awaiting_plan_approval",
    "awaiting_approval",
    "failed",
    "cancelled",
    "draft",
  ],
  awaiting_plan_approval: ["planning", "queued", "running", "cancelled", "failed"],
  awaiting_approval: ["planning", "queued", "running", "completed", "cancelled", "failed"],
  queued: ["running", "paused", "cancelled", "failed"],
  running: [
    "awaiting_plan_approval",
    "awaiting_approval",
    "awaiting_human_input",
    "paused",
    "recovering",
    "completed",
    "failed",
    "cancelled",
  ],
  awaiting_human_input: ["queued", "running", "paused", "recovering", "cancelled", "failed"],
  paused: ["queued", "running", "recovering", "awaiting_human_input", "cancelled", "failed"],
  recovering: [
    "queued",
    "running",
    "awaiting_plan_approval",
    "awaiting_human_input",
    "paused",
    "failed",
    "cancelled",
  ],
  completed: ["queued", "running", "recovering"],
  failed: ["recovering", "queued", "cancelled"],
  cancelled: [],
};

export function isValidWorkflowTransition(
  fromStatus: WorkflowRunStatus,
  toStatus: WorkflowRunStatus,
): boolean {
  if (fromStatus === toStatus) return true;
  return WORKFLOW_RUN_TRANSITIONS[fromStatus]?.includes(toStatus) ?? false;
}

export const PlanSpecialistAssignmentSchema = z.object({
  stage: ResearchStageSchema,
  agent_id: AgentIdSchema,
  required: z.boolean(),
  rationale: z.string().min(1),
  skip_reason: z.string().nullable().default(null),
  depends_on_stages: z.array(ResearchStageSchema).default([]),
});

export const MasterResearchPlanJsonSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  title: z.string().min(1),
  objective: z.string().min(1),
  background_context: z.string().min(1),
  constraints: z.array(z.string()),
  expected_outputs: z.array(z.string()),
  deliverable_requirements: z.array(z.string()),
  key_research_questions: z.array(z.string()).min(1),
  information_needs: z.array(z.string()),
  evidence_validation_plan: z.string().min(1),
  methodology_options: z.array(z.string()),
  computation_simulation_needs: z.object({
    requires_external_search: z.boolean(),
    requires_python_compute: z.boolean(),
    requires_daytona_sandbox: z.boolean(),
    rationale: z.string().min(1),
  }),
  specialist_sequence: z.array(PlanSpecialistAssignmentSchema).min(1),
  risk_uncertainty_areas: z.array(z.string()),
  human_decision_points: z.array(z.string()),
  assumptions: z.array(z.string()),
  success_criteria: z.array(z.string()).min(1),
  estimated_resource_profile: z.object({
    estimated_steps: z.number().int().positive(),
    estimated_local_model_turns: z.number().int().positive(),
    execution_mode: z.enum(["sequential_local_inference"]),
  }),
  revision_notes: z.string().nullable().default(null),
});
export type MasterResearchPlanJson = z.infer<typeof MasterResearchPlanJsonSchema>;

export const GeneratePlanRequestSchema = z.object({
  objective_override: z.string().trim().min(3).max(8000).optional(),
  constraints: z.array(z.string().trim().min(1).max(500)).optional(),
  desired_outcomes: z.array(z.string().trim().min(1).max(500)).optional(),
  deliverable_formats: z.array(z.string().trim().min(1).max(100)).optional(),
  revision_feedback: z.string().trim().min(1).max(4000).optional(),
  use_local_model: z.boolean().optional().default(true),
});
export type GeneratePlanRequest = z.infer<typeof GeneratePlanRequestSchema>;

export const PlanDecisionRequestSchema = z.object({
  decision: z.enum(["approve", "reject", "request_changes"]),
  reason: z.string().trim().max(4000).optional(),
  requested_changes: z.string().trim().max(4000).optional(),
  plan_version: z.number().int().positive().optional(),
});
export type PlanDecisionRequest = z.infer<typeof PlanDecisionRequestSchema>;

export const StageQualityCheckpointSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  stage_key: ResearchStageSchema,
  checkpoint_version: z.number().int().positive(),
  completeness_status: z.enum(["complete", "partial", "insufficient"]),
  evidence_adequacy: z.enum(["strong", "adequate", "weak", "missing"]),
  unresolved_gaps: z.array(z.string()),
  contradictions: z.array(z.string()),
  confidence_score: z.number().min(0).max(1),
  recommended_action: RecommendedNextActionSchema,
  human_intervention_required: z.boolean(),
  question: z.string().nullable().default(null),
  required_fields: z.array(z.string()).default([]),
  summary: z.string().min(1),
  artifacts_manifest: z.array(
    z.object({
      artifact_ref: z.string().min(1),
      kind: z.string().min(1),
      sha256: z.string().optional(),
    }),
  ),
});
export type StageQualityCheckpoint = z.infer<typeof StageQualityCheckpointSchema>;

export const StartWorkflowRunRequestSchema = z.object({
  dispatch_mode: z.enum(["sync", "async"]).optional().default("sync"),
  max_steps: z.number().int().min(1).max(16).optional().default(12),
  use_local_model: z.boolean().optional().default(true),
});

export const PauseForHumanInputRequestSchema = z.object({
  question: z.string().trim().min(3).max(4000),
  required_fields: z.array(z.string().trim().min(1)).default(["response"]),
  stage_key: ResearchStageSchema.optional(),
  context_summary: z.string().trim().max(4000).optional(),
  blocking_reason: z.string().trim().max(2000).optional(),
});

export const ReopenStageRequestSchema = z.object({
  target_stage: ResearchStageSchema,
  reason: z.string().trim().min(3).max(4000),
  reopen_mode: z.enum(["from_stage", "single_stage"]).optional().default("from_stage"),
});

export const NativeToolApprovalDecisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  reason: z.string().trim().max(2000).optional(),
  approved_plan_version: z.number().int().positive().optional(),
});

export const MemoryCategorySchema = z.enum(["working", "conversation", "research", "universal"]);
export type MemoryCategory = z.infer<typeof MemoryCategorySchema>;

export const MemoryVerificationStatusSchema = z.enum([
  "candidate",
  "verified",
  "superseded",
  "disputed",
  "rejected",
]);
export type MemoryVerificationStatus = z.infer<typeof MemoryVerificationStatusSchema>;

export const CreateMemoryCandidateRequestSchema = z.object({
  category: MemoryCategorySchema,
  summary: z.string().trim().min(3).max(1000),
  content: z.string().trim().min(3).max(16000),
  source_refs: z.array(z.string().trim().min(1)).default([]),
  confidence: z.number().min(0).max(1).optional().default(0.75),
  confidence_level: z.enum(["high", "medium", "low"]).optional().default("medium"),
  origin_agent: AgentIdSchema.optional(),
  verify_immediately: z.boolean().optional().default(false),
});

export const CorrectMemoryRequestSchema = z.object({
  feedback_type: z.enum([
    "factual_correction",
    "clarification",
    "superseded",
    "contradiction",
    "scope_refinement",
  ]),
  correction_reason: z.string().trim().min(3).max(2000),
  corrected_summary: z.string().trim().min(3).max(1000).optional(),
  corrected_content: z.string().trim().min(3).max(16000),
  source_refs: z.array(z.string().trim().min(1)).default([]),
});

export const AssembleContextRequestSchema = z.object({
  agent_id: AgentIdSchema,
  objective: z.string().trim().min(1).max(8000),
  query: z.string().trim().max(2000).optional(),
  run_id: z.string().uuid().optional(),
  thread_id: z.string().uuid().optional(),
});

export const AdaptiveDeliverableKindSchema = z.enum([
  "markdown_report",
  "executive_brief",
  "html_report",
  "docx_report",
  "csv_dataset",
  "json_bundle",
  "code_artifact",
  "validation_report",
]);
export type AdaptiveDeliverableKind = z.infer<typeof AdaptiveDeliverableKindSchema>;

export const ScientificComputeRequestSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  analysis_mode: z
    .enum(["descriptive", "linear_regression", "sensitivity_sweep"])
    .default("descriptive"),
  series: z
    .array(
      z.object({
        name: z.string().min(1),
        values: z.array(z.number().finite()).min(2),
        unit: z.string().optional(),
      }),
    )
    .min(1),
  x_series_name: z.string().optional(),
  y_series_name: z.string().optional(),
  confidence_level: z.number().gt(0.5).lt(0.9999).default(0.95),
  bounds: z
    .object({
      min: z.number().finite().optional(),
      max: z.number().finite().optional(),
    })
    .optional(),
});
export type ScientificComputeRequest = z.infer<typeof ScientificComputeRequestSchema>;

export const ScientificComputeResponseSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  analysis_mode: z.string().min(1),
  metrics: z.array(
    z.object({
      name: z.string().min(1),
      unit: z.string().nullable(),
      count: z.number().int().positive(),
      min: z.number().finite(),
      max: z.number().finite(),
      mean: z.number().finite(),
      median: z.number().finite(),
      std: z.number().finite(),
      standard_error: z.number().finite(),
      ci_lower: z.number().finite(),
      ci_upper: z.number().finite(),
      bounds_valid: z.boolean(),
    }),
  ),
  regression: z
    .object({
      x_name: z.string().min(1),
      y_name: z.string().min(1),
      slope: z.number().finite(),
      intercept: z.number().finite(),
      r_squared: z.number().finite(),
      p_value: z.number().finite(),
      std_err: z.number().finite(),
    })
    .nullable(),
  sensitivity_summary: z.record(z.string(), z.unknown()).nullable(),
  validation_checks: z.array(
    z.object({
      name: z.string().min(1),
      passed: z.boolean(),
      detail: z.string(),
    }),
  ),
});
export type ScientificComputeResponse = z.infer<typeof ScientificComputeResponseSchema>;
