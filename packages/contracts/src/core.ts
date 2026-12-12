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
