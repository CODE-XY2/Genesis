import { Hono } from "hono";
import {
  CreateResearchPlanSchema,
  CreateWorkflowRunSchema,
  InteractionAnswerSchema,
  InteractionDecisionSchema,
  PaginationQuerySchema,
} from "@genesis/contracts";
import { getRequestId, jsonSuccess } from "../lib/responses.js";
import { parseJsonBody, parseQueryParams, parseUuidParam } from "../lib/validate.js";
import { getAuthenticatedActor } from "../middleware/auth.js";
import type { Stage2Runtime } from "../runtime.js";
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

  return router;
}
