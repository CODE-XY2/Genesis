import {
  humanInteractions,
  projects,
  researchPlans,
  workflowRuns,
  workflowSteps,
  type GenesisDb,
} from "@genesis/database";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { emitProjectEventTx } from "../events/outbox.js";
import { conflictError, notFoundError } from "../lib/errors.js";
import { recordApprovalAudit, recordAuditEvent } from "./audit.js";
import { resolveAndAuthorizeProjectAccess, withAuthorizedProjectTx } from "./rbac.js";

export async function createResearchPlanDraft(
  db: GenesisDb,
  options: {
    userId: string;
    projectId: string;
    objectiveSnapshot: string;
    planJson: Record<string, unknown>;
    submitForApproval: boolean;
    requestId?: string;
  },
) {
  return withAuthorizedProjectTx(
    db,
    { userId: options.userId, projectId: options.projectId, requiredPermission: "edit_research_prompt", requestId: options.requestId },
    async (tx) => {
      const maxRows = await tx
        .select({ maxVer: sql<string>`COALESCE(MAX(${researchPlans.version}), 0)::text` })
        .from(researchPlans)
        .where(eq(researchPlans.researchId, options.projectId));

      const nextVer = Number(maxRows[0]?.maxVer ?? "0") + 1;
      const [plan] = await tx
        .insert(researchPlans)
        .values({
          researchId: options.projectId,
          version: nextVer,
          objectiveSnapshot: options.objectiveSnapshot,
          planJson: options.planJson,
          status: options.submitForApproval ? "awaiting_approval" : "draft",
          createdBy: options.userId,
        })
        .returning();

      return plan!;
    },
  );
}

export async function listProjectResearchPlans(
  db: GenesisDb,
  options: { userId: string; projectId: string; requestId?: string },
) {
  return withAuthorizedProjectTx(
    db,
    { userId: options.userId, projectId: options.projectId, requiredPermission: "view_project", requestId: options.requestId },
    async (tx) =>
      tx
        .select()
        .from(researchPlans)
        .where(eq(researchPlans.researchId, options.projectId))
        .orderBy(desc(researchPlans.version)),
  );
}

export async function createWorkflowRunFoundation(
  db: GenesisDb,
  options: {
    userId: string;
    projectId: string;
    objectiveSnapshot?: string;
    idempotencyKey?: string;
    approvedPlanId?: string;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "start_research_run",
    requestId: options.requestId,
  });

  if (options.idempotencyKey) {
    const existing = await db
      .select()
      .from(workflowRuns)
      .where(
        and(
          eq(workflowRuns.researchId, options.projectId),
          eq(workflowRuns.idempotencyKey, options.idempotencyKey),
        ),
      )
      .limit(1);
    if (existing[0]) {
      return existing[0];
    }
  }

  try {
    return await db.transaction(async (tx) => {
      const [proj] = await tx
        .select({ objective: projects.objective })
        .from(projects)
        .where(and(eq(projects.id, options.projectId), ne(projects.status, "soft_deleted")))
        .limit(1);
      if (!proj) throw notFoundError("Project not found.");

      const [run] = await tx
        .insert(workflowRuns)
        .values({
          researchId: options.projectId,
          initiatedBy: options.userId,
          idempotencyKey: options.idempotencyKey ?? null,
          status: "draft",
          currentStage: "intake_planning",
          objectiveSnapshot: options.objectiveSnapshot ?? proj.objective,
          approvedPlanId: options.approvedPlanId ?? null,
        })
        .returning();

      await emitProjectEventTx(tx, {
        projectId: options.projectId,
        runId: run!.id,
        eventType: "run.created",
        idempotencyKey: `run-created-${run!.id}`,
        payload: {
          run_id: run!.id,
          project_id: options.projectId,
          initiated_by: options.userId,
          status: run!.status,
        },
      });

      return run!;
    });
  } catch (err) {
    const directCode =
      err && typeof err === "object" && "code" in err
        ? (err as { code?: unknown }).code
        : undefined;
    const causeCode =
      err &&
      typeof err === "object" &&
      "cause" in err &&
      err.cause &&
      typeof err.cause === "object" &&
      "code" in err.cause
        ? (err.cause as { code?: unknown }).code
        : undefined;
    if (directCode === "23505" || causeCode === "23505") {
      throw conflictError("This project already has an active workflow run.");
    }
    throw err;
  }
}

export async function listProjectWorkflowRuns(
  db: GenesisDb,
  options: { userId: string; projectId: string; limit: number; offset: number; requestId?: string },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "view_project",
    requestId: options.requestId,
  });

  return db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.researchId, options.projectId))
    .orderBy(desc(workflowRuns.createdAt))
    .limit(options.limit)
    .offset(options.offset);
}

export async function getAuthorizedWorkflowRun(
  db: GenesisDb,
  options: { userId: string; runId: string; requestId?: string },
) {
  const rows = await db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.id, options.runId))
    .limit(1);

  const run = rows[0];
  if (!run) throw notFoundError("Workflow run not found.");

  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: run.researchId,
    requiredPermission: "view_project",
    requestId: options.requestId,
  });

  return run;
}

export async function listAuthorizedRunSteps(
  db: GenesisDb,
  options: { userId: string; runId: string; requestId?: string },
) {
  const run = await getAuthorizedWorkflowRun(db, options);
  return db
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.runId, run.id))
    .orderBy(asc(workflowSteps.sequenceNo));
}

export async function cancelAuthorizedWorkflowRun(
  db: GenesisDb,
  options: { userId: string; runId: string; requestId?: string },
) {
  const run = await getAuthorizedWorkflowRun(db, options);
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: run.researchId,
    requiredPermission: "start_research_run",
    requestId: options.requestId,
  });

  if (["completed", "cancelled"].includes(run.status)) {
    throw conflictError(`Cannot cancel run in state ${run.status}.`);
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(workflowRuns)
      .set({ status: "cancelled", completedAt: new Date(), updatedAt: new Date() })
      .where(eq(workflowRuns.id, run.id))
      .returning();

    await emitProjectEventTx(tx, {
      projectId: run.researchId,
      runId: run.id,
      eventType: "run.status_changed",
      idempotencyKey: `run-cancel-${run.id}-${Date.now()}`,
      payload: {
        run_id: run.id,
        previous_status: run.status,
        new_status: "cancelled",
        stage: run.currentStage,
      },
    });

    return updated!;
  });
}

export async function retryAuthorizedWorkflowRun(
  db: GenesisDb,
  options: { userId: string; runId: string; requestId?: string },
) {
  const run = await getAuthorizedWorkflowRun(db, options);
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: run.researchId,
    requiredPermission: "start_research_run",
    requestId: options.requestId,
  });

  if (!["failed", "paused"].includes(run.status)) {
    throw conflictError(`Run in state ${run.status} cannot be retried.`);
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(workflowRuns)
      .set({ status: "recovering", errorSummary: null, updatedAt: new Date() })
      .where(eq(workflowRuns.id, run.id))
      .returning();

    await tx
      .update(workflowSteps)
      .set({
        status: "pending",
        attemptNo: sql`${workflowSteps.attemptNo} + 1`,
        retryCount: sql`${workflowSteps.retryCount} + 1`,
        completedAt: null,
      })
      .where(
        and(
          eq(workflowSteps.runId, run.id),
          inArray(workflowSteps.status, ["failed", "blocked", "retry_waiting"]),
        ),
      );

    await emitProjectEventTx(tx, {
      projectId: run.researchId,
      runId: run.id,
      eventType: "run.status_changed",
      idempotencyKey: `run-retry-${run.id}-${Date.now()}`,
      payload: {
        run_id: run.id,
        previous_status: run.status,
        new_status: "recovering",
        stage: run.currentStage,
      },
    });

    return updated!;
  });
}

export async function listPendingProjectInteractions(
  db: GenesisDb,
  options: { userId: string; projectId: string; requestId?: string },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "view_project",
    requestId: options.requestId,
  });

  return db
    .select()
    .from(humanInteractions)
    .where(
      and(
        eq(humanInteractions.researchId, options.projectId),
        eq(humanInteractions.status, "pending"),
      ),
    )
    .orderBy(asc(humanInteractions.requestedAt));
}

export async function decideHumanInteraction(
  db: GenesisDb,
  options: {
    userId: string;
    interactionId: string;
    action: "approved" | "rejected" | "changes_requested";
    rationale?: string;
    requestId?: string;
  },
) {
  const rows = await db
    .select()
    .from(humanInteractions)
    .where(eq(humanInteractions.id, options.interactionId))
    .limit(1);

  const interaction = rows[0];
  if (!interaction) throw notFoundError("Interaction not found.");
  if (interaction.status !== "pending") {
    throw conflictError(`Interaction is already ${interaction.status}.`);
  }

  const requiredPerm =
    interaction.requiredPermission === "approve_methodology_change"
      ? "approve_methodology_change"
      : interaction.requiredPermission === "authorise_execution"
        ? "authorise_execution"
        : "approve_research_plan";

  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: interaction.researchId,
    requiredPermission: requiredPerm,
    requestId: options.requestId,
  });

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(humanInteractions)
      .set({
        status: options.action,
        decisionPayload: { rationale: options.rationale ?? null },
        respondedBy: options.userId,
        respondedAt: new Date(),
      })
      .where(and(eq(humanInteractions.id, interaction.id), eq(humanInteractions.status, "pending")))
      .returning();

    if (!updated) throw conflictError("Interaction already decided.");

    await recordApprovalAudit(tx, {
      projectId: interaction.researchId,
      runId: interaction.runId,
      interactionId: interaction.id,
      approvalKind: interaction.interactionType,
      actorUserId: options.userId,
      decision: options.action,
      rationale: options.rationale,
    });

    await recordAuditEvent(tx, {
      actorUserId: options.userId,
      projectId: interaction.researchId,
      category: "approval",
      action: `interaction.${options.action}`,
      targetType: "human_interaction",
      targetId: interaction.id,
      decision: "allow",
      requestId: options.requestId,
    });

    await emitProjectEventTx(tx, {
      projectId: interaction.researchId,
      runId: interaction.runId,
      eventType: "approval.decided",
      idempotencyKey: `interaction-${interaction.id}-${options.action}`,
      payload: {
        interaction_id: interaction.id,
        decision: options.action,
        actor_user_id: options.userId,
      },
    });

    return updated;
  });
}

export async function answerHumanInteraction(
  db: GenesisDb,
  options: {
    userId: string;
    interactionId: string;
    answerPayload: Record<string, unknown>;
    requestId?: string;
  },
) {
  const rows = await db
    .select()
    .from(humanInteractions)
    .where(eq(humanInteractions.id, options.interactionId))
    .limit(1);

  const interaction = rows[0];
  if (!interaction) throw notFoundError("Interaction not found.");
  if (interaction.status !== "pending") {
    throw conflictError(`Interaction is already ${interaction.status}.`);
  }

  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: interaction.researchId,
    requiredPermission: "edit_research_prompt",
    requestId: options.requestId,
  });

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(humanInteractions)
      .set({
        status: "answered",
        decisionPayload: options.answerPayload,
        respondedBy: options.userId,
        respondedAt: new Date(),
      })
      .where(and(eq(humanInteractions.id, interaction.id), eq(humanInteractions.status, "pending")))
      .returning();

    if (!updated) throw conflictError("Interaction already answered.");

    await emitProjectEventTx(tx, {
      projectId: interaction.researchId,
      runId: interaction.runId,
      eventType: "approval.decided",
      idempotencyKey: `interaction-answer-${interaction.id}`,
      payload: {
        interaction_id: interaction.id,
        decision: "answered",
        actor_user_id: options.userId,
      },
    });

    return updated;
  });
}
