import { Hono } from "hono";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  nativeToolApprovals,
  stageQualityCheckpoints,
  workflowCheckpoints,
} from "@genesis/database";
import {
  AssembleContextRequestSchema,
  CorrectMemoryRequestSchema,
  CreateMemoryCandidateRequestSchema,
  CreateResearchPlanSchema,
  CreateWorkflowRunSchema,
  GeneratePlanRequestSchema,
  InteractionAnswerSchema,
  InteractionDecisionSchema,
  MemoryCategorySchema,
  NativeToolApprovalDecisionSchema,
  PaginationQuerySchema,
  PauseForHumanInputRequestSchema,
  PlanDecisionRequestSchema,
  ReopenStageRequestSchema,
  StartWorkflowRunRequestSchema,
} from "@genesis/contracts";
import { getRequestId, jsonSuccess } from "../lib/responses.js";
import { parseJsonBody, parseQueryParams, parseUuidParam } from "../lib/validate.js";
import { getAuthenticatedActor } from "../middleware/auth.js";
import type { Stage2Runtime } from "../runtime.js";
import { assemblePreTurnContext } from "../services/context-builder.js";
import {
  appendConversationMessage,
  correctMemoryItem,
  createMemoryItem,
  listConversationMessagesForProject,
  listProjectMemoryItems,
  recallResearchDecisions,
  searchProjectMemory,
} from "../services/memory-service.js";
import {
  decideFinalDeliverableGate3,
  decideMasterResearchPlan,
  generateMasterResearchPlan,
  getProjectResearchOrchestrationState,
  handleNativeToolApprovalDecision,
  pauseRunForHumanInput,
  reopenWorkflowStage,
  resumeRunAfterHumanInput,
  startOrStepWorkflowRun,
} from "../services/orchestrator.js";
import {
  answerHumanInteraction,
  cancelAuthorizedWorkflowRun,
  createResearchPlanDraft,
  createWorkflowRunFoundation,
  decideHumanInteraction,
  getAuthorizedWorkflowRun,
  listPendingProjectInteractions,
  listProjectResearchPlans,
  listProjectWorkflowRuns,
  listAuthorizedRunSteps,
  retryAuthorizedWorkflowRun,
} from "../services/research.js";

export function createResearchAndWorkflowRoutes(runtime: Stage2Runtime): Hono {
  const router = new Hono();

  router.post("/projects/:id/plans", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, CreateResearchPlanSchema);
    const created = await createResearchPlanDraft(runtime.db, {
      userId: actor.userId,
      projectId,
      objectiveSnapshot: input.objective_snapshot,
      planJson: input.plan_json,
      submitForApproval: input.submit_for_approval,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, created, 201);
  });

  router.get("/projects/:id/plans", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const items = await listProjectResearchPlans(runtime.db, {
      userId: actor.userId,
      projectId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, { items });
  });

  router.get("/projects/:id/runs", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const page = parseQueryParams(c, PaginationQuerySchema);
    const items = await listProjectWorkflowRuns(runtime.db, {
      userId: actor.userId,
      projectId,
      ...page,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, { items, ...page });
  });

  router.post("/projects/:id/runs", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, CreateWorkflowRunSchema);
    const created = await createWorkflowRunFoundation(runtime.db, {
      userId: actor.userId,
      projectId,
      objectiveSnapshot: input.objective_snapshot,
      idempotencyKey: input.idempotency_key,
      approvedPlanId: input.approved_plan_id,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, created, 201);
  });

  router.get("/runs/:id", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    const run = await getAuthorizedWorkflowRun(runtime.db, {
      userId: actor.userId,
      runId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, run);
  });

  router.get("/runs/:id/steps", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    const steps = await listAuthorizedRunSteps(runtime.db, {
      userId: actor.userId,
      runId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, { items: steps });
  });

  router.post("/runs/:id/cancel", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    const updated = await cancelAuthorizedWorkflowRun(runtime.db, {
      userId: actor.userId,
      runId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, updated);
  });

  router.post("/runs/:id/retry", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    const updated = await retryAuthorizedWorkflowRun(runtime.db, {
      userId: actor.userId,
      runId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, updated);
  });

  router.get("/projects/:id/pending-interactions", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const items = await listPendingProjectInteractions(runtime.db, {
      userId: actor.userId,
      projectId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, { items });
  });

  router.post("/interactions/:id/approve", async (c) => {
    const actor = getAuthenticatedActor(c);
    const interactionId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, InteractionDecisionSchema);
    const updated = await decideHumanInteraction(runtime.db, {
      userId: actor.userId,
      interactionId,
      action: "approved",
      rationale: input.rationale,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, updated);
  });

  router.post("/interactions/:id/reject", async (c) => {
    const actor = getAuthenticatedActor(c);
    const interactionId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, InteractionDecisionSchema);
    const updated = await decideHumanInteraction(runtime.db, {
      userId: actor.userId,
      interactionId,
      action: "rejected",
      rationale: input.rationale,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, updated);
  });

  router.post("/interactions/:id/request-changes", async (c) => {
    const actor = getAuthenticatedActor(c);
    const interactionId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, InteractionDecisionSchema);
    const updated = await decideHumanInteraction(runtime.db, {
      userId: actor.userId,
      interactionId,
      action: "changes_requested",
      rationale: input.rationale,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, updated);
  });

  router.post("/interactions/:id/answer", async (c) => {
    const actor = getAuthenticatedActor(c);
    const interactionId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, InteractionAnswerSchema);
    const updated = await answerHumanInteraction(runtime.db, {
      userId: actor.userId,
      interactionId,
      answerPayload: input.answer_payload,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, updated);
  });

  // ===========================================================================
  // Stage 6 — Master Research Plan Generation, Gates 1-3, Dynamic Orchestration,
  // Native TrueForge Tool Approvals & Genesis Native Memory Routes
  // ===========================================================================

  router.get("/projects/:id/research-state", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const state = await getProjectResearchOrchestrationState(runtime, {
      userId: actor.userId,
      projectId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, state);
  });

  router.post("/projects/:id/plans/generate", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const raw = await c.req.text();
    const input = raw.trim()
      ? GeneratePlanRequestSchema.parse(JSON.parse(raw))
      : GeneratePlanRequestSchema.parse({});
    const out = await generateMasterResearchPlan(runtime, {
      userId: actor.userId,
      projectId,
      objectiveOverride: input.objective_override,
      constraints: input.constraints,
      desiredOutcomes: input.desired_outcomes,
      deliverableFormats: input.deliverable_formats,
      revisionFeedback: input.revision_feedback,
      useLocalModel: input.use_local_model,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out, 201);
  });

  router.post("/projects/:id/plans/:planId/decide", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const planId = parseUuidParam(c, "planId");
    const input = await parseJsonBody(c, PlanDecisionRequestSchema);
    const out = await decideMasterResearchPlan(runtime, {
      userId: actor.userId,
      projectId,
      planId,
      decision: input.decision,
      reason: input.reason,
      requestedChanges: input.requested_changes,
      expectedPlanVersion: input.plan_version,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out);
  });

  router.post("/runs/:id/start", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    const raw = await c.req.text();
    const input = raw.trim()
      ? StartWorkflowRunRequestSchema.parse(JSON.parse(raw))
      : StartWorkflowRunRequestSchema.parse({});
    const run = await getAuthorizedWorkflowRun(runtime.db, {
      userId: actor.userId,
      runId,
      requestId: getRequestId(c),
    });
    if (input.dispatch_mode === "async") {
      const job = await runtime.queues.enqueueBackgroundJob({
        projectId: run.researchId,
        jobType: "stage6.workflow_execution",
        isModelJob: false,
        data: {
          runId,
          userId: actor.userId,
          maxSteps: input.max_steps,
          useLocalModel: input.use_local_model,
        },
      });
      return jsonSuccess(c, { run, dispatched: true, job }, 202);
    }
    const result = await startOrStepWorkflowRun(runtime, {
      userId: actor.userId,
      runId,
      maxSteps: input.max_steps,
      useLocalModel: input.use_local_model,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, result);
  });

  router.post("/runs/:id/step", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    const raw = await c.req.text();
    const input = raw.trim()
      ? StartWorkflowRunRequestSchema.parse(JSON.parse(raw))
      : StartWorkflowRunRequestSchema.parse({ max_steps: 1 });
    const result = await startOrStepWorkflowRun(runtime, {
      userId: actor.userId,
      runId,
      maxSteps: input.max_steps ?? 1,
      useLocalModel: input.use_local_model,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, result);
  });

  router.post("/runs/:id/pause-for-input", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, PauseForHumanInputRequestSchema);
    const out = await pauseRunForHumanInput(runtime, {
      userId: actor.userId,
      runId,
      question: input.question,
      requiredFields: input.required_fields,
      stageKey: input.stage_key,
      contextSummary: input.context_summary,
      blockingReason: input.blocking_reason,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out);
  });

  router.post("/runs/:id/resume", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    const ResumeBodySchema = z.object({
      interaction_id: z.string().uuid().optional(),
      answer_payload: z.record(z.string(), z.unknown()).optional(),
      dispatch_next: z.boolean().optional().default(true),
      use_local_model: z.boolean().optional().default(false),
    });
    const raw = await c.req.text();
    const input = raw.trim() ? ResumeBodySchema.parse(JSON.parse(raw)) : ResumeBodySchema.parse({});
    const out = await resumeRunAfterHumanInput(runtime, {
      userId: actor.userId,
      runId,
      interactionId: input.interaction_id,
      answerPayload: input.answer_payload,
      dispatchNext: input.dispatch_next,
      useLocalModel: input.use_local_model,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out);
  });

  router.post("/runs/:id/reopen-stage", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, ReopenStageRequestSchema);
    const out = await reopenWorkflowStage(runtime, {
      userId: actor.userId,
      runId,
      targetStage: input.target_stage,
      reason: input.reason,
      reopenMode: input.reopen_mode,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out);
  });

  router.post("/runs/:id/gate3/decide", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    const Gate3BodySchema = z.object({
      interaction_id: z.string().uuid(),
      decision: z.enum(["approve", "request_changes"]),
      reason: z.string().max(4000).optional(),
    });
    const input = await parseJsonBody(c, Gate3BodySchema);
    const out = await decideFinalDeliverableGate3(runtime, {
      userId: actor.userId,
      runId,
      interactionId: input.interaction_id,
      decision: input.decision,
      reason: input.reason,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out);
  });

  router.get("/runs/:id/checkpoints", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    await getAuthorizedWorkflowRun(runtime.db, {
      userId: actor.userId,
      runId,
      requestId: getRequestId(c),
    });
    const items = await runtime.db
      .select()
      .from(workflowCheckpoints)
      .where(eq(workflowCheckpoints.runId, runId))
      .orderBy(desc(workflowCheckpoints.checkpointVersion));
    return jsonSuccess(c, { items });
  });

  router.get("/runs/:id/quality-checkpoints", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    await getAuthorizedWorkflowRun(runtime.db, {
      userId: actor.userId,
      runId,
      requestId: getRequestId(c),
    });
    const items = await runtime.db
      .select()
      .from(stageQualityCheckpoints)
      .where(eq(stageQualityCheckpoints.runId, runId))
      .orderBy(desc(stageQualityCheckpoints.checkpointVersion));
    return jsonSuccess(c, { items });
  });

  router.get("/runs/:id/native-tool-approvals", async (c) => {
    const actor = getAuthenticatedActor(c);
    const runId = parseUuidParam(c, "id");
    await getAuthorizedWorkflowRun(runtime.db, {
      userId: actor.userId,
      runId,
      requestId: getRequestId(c),
    });
    const items = await runtime.db
      .select()
      .from(nativeToolApprovals)
      .where(eq(nativeToolApprovals.runId, runId))
      .orderBy(desc(nativeToolApprovals.createdAt));
    return jsonSuccess(c, { items });
  });

  router.post("/native-tool-approvals/:id/decide", async (c) => {
    const actor = getAuthenticatedActor(c);
    const approvalId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, NativeToolApprovalDecisionSchema);
    const out = await handleNativeToolApprovalDecision(runtime, {
      userId: actor.userId,
      approvalId,
      decision: input.decision,
      reason: input.reason,
      approvedPlanVersion: input.approved_plan_version,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out);
  });

  // Native Memory endpoints
  router.get("/projects/:id/memory", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const rawCat = c.req.query("category");
    const category = rawCat ? MemoryCategorySchema.parse(rawCat) : undefined;
    const includeSuperseded = c.req.query("include_superseded") === "true";
    const out = await listProjectMemoryItems(runtime.db, {
      userId: actor.userId,
      projectId,
      category,
      includeSuperseded,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out);
  });

  router.post("/projects/:id/memory", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, CreateMemoryCandidateRequestSchema);
    const created = await createMemoryItem(runtime, {
      userId: actor.userId,
      projectId,
      category: input.category,
      summary: input.summary,
      content: input.content,
      sourceRefs: input.source_refs,
      confidence: input.confidence,
      confidenceLevel: input.confidence_level,
      originAgent: input.origin_agent,
      verifyImmediately: input.verify_immediately,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, created, 201);
  });

  router.post("/projects/:id/memory/:memoryId/correct", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const memoryId = parseUuidParam(c, "memoryId");
    const input = await parseJsonBody(c, CorrectMemoryRequestSchema);
    const out = await correctMemoryItem(runtime, {
      userId: actor.userId,
      projectId,
      memoryId,
      feedbackType: input.feedback_type,
      correctionReason: input.correction_reason,
      correctedSummary: input.corrected_summary,
      correctedContent: input.corrected_content,
      sourceRefs: input.source_refs,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out);
  });

  router.post("/projects/:id/memory/search", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const SearchBodySchema = z.object({
      query: z.string().trim().min(1).max(1000),
      categories: z.array(MemoryCategorySchema).optional(),
      include_universal: z.boolean().optional().default(true),
      include_superseded: z.boolean().optional().default(false),
      limit: z.number().int().min(1).max(40).optional().default(10),
    });
    const input = await parseJsonBody(c, SearchBodySchema);
    const out = await searchProjectMemory(runtime, {
      userId: actor.userId,
      projectId,
      query: input.query,
      categories: input.categories,
      includeUniversal: input.include_universal,
      includeSuperseded: input.include_superseded,
      limit: input.limit,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out);
  });

  router.get("/projects/:id/memory/decisions", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const out = await recallResearchDecisions(runtime.db, {
      userId: actor.userId,
      projectId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out);
  });

  router.get("/projects/:id/memory/thread", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const out = await listConversationMessagesForProject(runtime.db, {
      userId: actor.userId,
      projectId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out);
  });

  router.post("/projects/:id/memory/thread/messages", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const MsgBodySchema = z.object({
      role: z.enum(["user", "assistant", "system", "tool"]).optional().default("user"),
      content: z.string().trim().min(1).max(16000),
      artifact_refs: z.array(z.string()).optional().default([]),
      auto_compact: z.boolean().optional().default(true),
      use_local_model_summary: z.boolean().optional().default(false),
    });
    const input = await parseJsonBody(c, MsgBodySchema);
    const out = await appendConversationMessage(runtime, {
      userId: actor.userId,
      projectId,
      role: input.role,
      content: input.content,
      artifactRefs: input.artifact_refs,
      autoCompact: input.auto_compact,
      useLocalModelSummary: input.use_local_model_summary,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out, 201);
  });

  router.post("/projects/:id/context-preview", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, AssembleContextRequestSchema);
    const out = await assemblePreTurnContext(runtime, {
      userId: actor.userId,
      projectId,
      agentId: input.agent_id,
      objective: input.objective,
      query: input.query,
      runId: input.run_id,
      threadId: input.thread_id,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, out);
  });

  return router;
}
