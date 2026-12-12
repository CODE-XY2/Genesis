import { z } from "zod";
import {
  CONTRACT_SCHEMA_VERSION,
  ResearchStageSchema,
  WorkflowRunStatusSchema,
} from "./core.js";

export * from "./core.js";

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
export * from "./agent-prompts.js";
export * from "./stage4.js";
export * from "./stage5.js";
export * from "./stage6.js";
