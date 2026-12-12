import { z } from "zod";
import {
  CONTRACT_SCHEMA_VERSION,
  ProjectRoleSchema,
  ResearchStageSchema,
  WorkflowRunStatusSchema,
} from "./core.js";

export const ApiErrorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "UNAUTHENTICATED",
  "PROJECT_PERMISSION_DENIED",
  "RESOURCE_NOT_FOUND",
  "CONFLICT",
  "PAYLOAD_TOO_LARGE",
  "UNPROCESSABLE_ENTITY",
  "RATE_LIMITED",
  "SERVICE_UNAVAILABLE",
  "INTERNAL_ERROR",
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string().min(1),
    details: z.unknown().nullable().optional(),
  }),
  request_id: z.string().min(1),
});
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;

export const PermissionKeySchema = z.enum([
  "view_project",
  "upload_sources",
  "edit_research_prompt",
  "start_research_run",
  "view_outputs",
  "export_outputs",
  "manage_members",
  "approve_research_plan",
  "approve_methodology_change",
  "authorise_execution",
  "transfer_ownership",
  "delete_project",
]);
export type PermissionKey = z.infer<typeof PermissionKeySchema>;

export const ProjectVisibilitySchema = z.enum(["private", "discoverable"]);
export type ProjectVisibility = z.infer<typeof ProjectVisibilitySchema>;

export const ProjectStatusSchema = z.enum([
  "draft",
  "active",
  "archived",
  "soft_deleted",
]);
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;

export const UpdateProfileSchema = z.object({
  display_name: z.string().trim().min(1).max(120).optional(),
  avatar_url: z.string().url().max(500).nullable().optional(),
  bio: z.string().trim().max(2000).nullable().optional(),
});

export const UpdatePreferencesSchema = z.object({
  theme: z.enum(["dark", "light", "system"]).optional(),
  reduce_motion: z.boolean().optional(),
  workspace_density: z.enum(["compact", "comfortable"]).optional(),
  saved_layout_json: z.record(z.string(), z.unknown()).optional(),
  notification_settings_json: z.record(z.string(), z.unknown()).optional(),
});

export const CreateProjectSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).nullable().optional(),
  research_domain: z.string().trim().max(160).nullable().optional(),
  objective: z.string().trim().min(3).max(8000),
  constraints_json: z.record(z.string(), z.unknown()).optional().default({}),
  desired_outcomes_json: z.array(z.string().min(1)).optional().default([]),
  visibility: ProjectVisibilitySchema.optional().default("private"),
});

export const UpdateProjectSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  research_domain: z.string().trim().max(160).nullable().optional(),
  objective: z.string().trim().min(3).max(8000).optional(),
  constraints_json: z.record(z.string(), z.unknown()).optional(),
  desired_outcomes_json: z.array(z.string().min(1)).optional(),
  visibility: ProjectVisibilitySchema.optional(),
  expected_version: z.number().int().positive(),
});

export const CreateAccessRequestSchema = z.object({
  message: z.string().trim().max(1000).optional(),
});

export const AccessRequestDecisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  assigned_role: ProjectRoleSchema.exclude(["owner"]).optional().default("researcher"),
  decision_note: z.string().trim().max(1000).optional(),
});

export const CreateInvitationSchema = z.object({
  invited_email: z.string().trim().email().max(255),
  invited_role: ProjectRoleSchema.exclude(["owner"]),
  expires_in_hours: z.number().int().min(1).max(720).optional().default(168),
});

export const PermissionOverrideInputSchema = z.object({
  permission_key: PermissionKeySchema,
  effect: z.enum(["grant", "deny"]),
  reason: z.string().trim().max(500).optional(),
});

export const UpdateMembershipSchema = z.object({
  role: ProjectRoleSchema.exclude(["owner"]).optional(),
  overrides: z.array(PermissionOverrideInputSchema).optional(),
});

export const TransferOwnershipSchema = z.object({
  new_owner_user_id: z.string().min(1),
});

export const CreateResearchPlanSchema = z.object({
  objective_snapshot: z.string().trim().min(3).max(8000),
  plan_json: z.record(z.string(), z.unknown()),
  submit_for_approval: z.boolean().optional().default(false),
});

export const CreateWorkflowRunSchema = z.object({
  objective_snapshot: z.string().trim().min(3).max(8000).optional(),
  idempotency_key: z.string().trim().min(4).max(128).optional(),
  approved_plan_id: z.string().uuid().optional(),
});

export const InteractionDecisionSchema = z.object({
  rationale: z.string().trim().max(2000).optional(),
});

export const InteractionAnswerSchema = z.object({
  answer_payload: z.record(z.string(), z.unknown()),
});

export const ArtifactCategorySchema = z.enum([
  "input",
  "extracted",
  "dataset",
  "simulation",
  "report",
  "export",
  "preview",
]);
export type ArtifactCategory = z.infer<typeof ArtifactCategorySchema>;

export const RegisterArtifactMetadataSchema = z.object({
  category: ArtifactCategorySchema.optional().default("input"),
  display_name: z.string().trim().min(1).max(255).optional(),
  provenance_json: z.record(z.string(), z.unknown()).optional().default({}),
});

export const CreateUrlResourceSchema = z.object({
  url: z.string().url().max(2000),
  display_name: z.string().trim().min(1).max(255).optional(),
  input_type: z.enum(["url", "youtube"]).optional().default("url"),
});

export const CreateNoteResourceSchema = z.object({
  display_name: z.string().trim().min(1).max(255),
  content: z.string().trim().min(1).max(50000),
});

export const ProjectEventTypeSchema = z.enum([
  "run.created",
  "run.status_changed",
  "plan.created",
  "plan.approved",
  "plan.revision_requested",
  "stage.started",
  "stage.completed",
  "agent.started",
  "agent.completed",
  "agent.failed",
  "tool.started",
  "tool.completed",
  "tool.failed",
  "human_input.required",
  "approval.requested",
  "approval.decided",
  "native_tool_approval.requested",
  "native_tool_approval.decided",
  "artifact.created",
  "artifact.updated",
  "artifact.processed",
  "deliverable.generated",
  "knowledge.promoted",
  "memory.updated",
  "validation.completed",
  "checkpoint.saved",
  "checkpoint.quality_recorded",
  "workflow.resumed",
  "system.connection_status",
  "project.created",
  "project.updated",
  "membership.changed",
  "access_request.decided",
]);
export type ProjectEventType = z.infer<typeof ProjectEventTypeSchema>;

export const ProjectEventRecordSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  id: z.string().uuid(),
  project_id: z.string().uuid(),
  run_id: z.string().uuid().nullable(),
  seq_no: z.number().int().positive(),
  event_version: z.number().int().positive(),
  event_type: ProjectEventTypeSchema,
  payload_json: z.record(z.string(), z.unknown()),
  created_at: z.string(),
});

export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export const ScientificServiceHealthSchema = z.object({
  status: z.literal("ok"),
  service: z.string().min(1),
  stage: z.string().min(1),
  contract_version: z.literal(CONTRACT_SCHEMA_VERSION),
  python_version: z.string().min(1),
});

export const ScientificServiceStatusSchema = z.object({
  contract_version: z.literal(CONTRACT_SCHEMA_VERSION),
  python_version: z.string().min(1),
  packages: z.record(z.string(), z.string()),
});

export const Stage2MetaSummarySchema = z.object({
  contract_version: z.literal(CONTRACT_SCHEMA_VERSION),
  workflow_statuses: WorkflowRunStatusSchema.options,
  research_stages: ResearchStageSchema.options,
});
