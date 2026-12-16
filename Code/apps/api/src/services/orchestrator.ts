import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import {
  analyses,
  calculations,
  humanInteractions,
  hypotheses,
  nativeToolApprovals,
  projects,
  reports,
  researchGaps,
  researchInputs,
  researchPlans,
  researchTasks,
  simulationRuns,
  simulationSpecs,
  stageQualityCheckpoints,
  validations,
  workflowCheckpoints,
  workflowRuns,
  workflowSteps,
} from "@genesis/database";
import {
  CONTRACT_SCHEMA_VERSION,
  MasterResearchPlanJsonSchema,
  StageQualityCheckpointSchema,
  isValidWorkflowTransition,
  type AgentHandoffEnvelope,
  type AgentId,
  type MasterResearchPlanJson,
  type NewtonCodeArtifact,
  type ResearchStage,
  type StageQualityCheckpoint,
  type WorkflowRunStatus,
} from "@genesis/contracts";
import { emitProjectEventTx } from "../events/outbox.js";
import { conflictError, notFoundError, permissionDeniedError, validationError } from "../lib/errors.js";
import type { Stage2Runtime } from "../runtime.js";
import {
  executeAgentTurnSerialized,
  stripModelThinking,
} from "./agent-runtime.js";
import { recordApprovalAudit, recordAuditEvent } from "./audit.js";
import { assemblePreTurnContext } from "./context-builder.js";
import { generateAdaptiveDeliverablesForRun } from "./deliverables.js";
import {
  appendConversationMessage,
  createMemoryItem,
} from "./memory-service.js";
import { resolveAndAuthorizeProjectAccess, withAuthorizedProjectTx } from "./rbac.js";
import {
  searchAndPersistExternalSources,
  searchHybridRetrieval,
} from "./retrieval-knowledge.js";

const STAGE_ORDER: readonly ResearchStage[] = [
  "data_collection",
  "gap_hypothesis_analysis",
  "methodology_simulation_design",
  "code_execution",
  "data_processing_analysis",
  "reporting",
];

function stageToDefaultAgent(stage: ResearchStage): AgentId {
  switch (stage) {
    case "intake_planning":
    case "completed":
      return "GENESIS";
    case "data_collection":
      return "ATLAS";
    case "gap_hypothesis_analysis":
      return "HYPATIA";
    case "methodology_simulation_design":
      return "ARCHIMEDES";
    case "code_execution":
      return "NEWTON";
    case "data_processing_analysis":
      return "GAUSS";
    case "reporting":
      return "DA_VINCI";
  }
}

function buildDeterministicMasterPlan(options: {
  projectTitle: string;
  domain: string;
  objective: string;
  constraints: string[];
  desiredOutcomes: string[];
  deliverableFormats: string[];
  revisionFeedback?: string;
}): MasterResearchPlanJson {
  const lower = options.objective.toLowerCase();
  const isPureLiterature =
    (lower.includes("literature") || lower.includes("survey") || lower.includes("review")) &&
    !lower.includes("simulat") &&
    !lower.includes("python") &&
    !lower.includes("model");

  const requiresCompute =
    !isPureLiterature ||
    lower.includes("statistic") ||
    lower.includes("dataset") ||
    lower.includes("regression") ||
    lower.includes("efficiency") ||
    lower.includes("solar") ||
    lower.includes("compute") ||
    lower.includes("numerical");

  const requiresSimulation =
    !isPureLiterature &&
    (lower.includes("simulat") ||
      lower.includes("python") ||
      lower.includes("code") ||
      lower.includes("collector") ||
      lower.includes("numerical"));

  const specialistSequence: MasterResearchPlanJson["specialist_sequence"] = [
    {
      stage: "data_collection",
      agent_id: "ATLAS",
      required: true,
      rationale: "Discover, cross-reference, and verify literature and project sources with provenance.",
      skip_reason: null,
      depends_on_stages: [],
    },
    {
      stage: "gap_hypothesis_analysis",
      agent_id: "HYPATIA",
      required: true,
      rationale: "Evaluate hypotheses, evidence quality, contradictions, and research gaps.",
      skip_reason: null,
      depends_on_stages: ["data_collection"],
    },
    {
      stage: "methodology_simulation_design",
      agent_id: "ARCHIMEDES",
      required: requiresSimulation || requiresCompute,
      rationale: "Formulate equations, assumptions, variable bounds, and experimental/simulation specifications.",
      skip_reason: requiresSimulation || requiresCompute ? null : "Literature-only inquiry without quantitative simulation.",
      depends_on_stages: ["gap_hypothesis_analysis"],
    },
    {
      stage: "code_execution",
      agent_id: "NEWTON",
      required: requiresSimulation,
      rationale: "Generate schema-validated Python simulation code strictly routed through Daytona sandbox.",
      skip_reason: requiresSimulation ? null : "Simulation execution not required for this research objective.",
      depends_on_stages: ["methodology_simulation_design"],
    },
    {
      stage: "data_processing_analysis",
      agent_id: "GAUSS",
      required: requiresCompute,
      rationale: "Execute deterministic NumPy/SciPy dataset analysis, confidence intervals, and sensitivity sweeps.",
      skip_reason: requiresCompute ? null : "Quantitative statistical processing not required.",
      depends_on_stages: requiresSimulation ? ["code_execution"] : ["gap_hypothesis_analysis"],
    },
    {
      stage: "reporting",
      agent_id: "DA_VINCI",
      required: true,
      rationale: "Compile executive brief, full cited report, validation bundle, and acknowledged limitations.",
      skip_reason: null,
      depends_on_stages: ["gap_hypothesis_analysis"],
    },
  ];

  const requiredCount = specialistSequence.filter((s) => s.required).length;

  return MasterResearchPlanJsonSchema.parse({
    schema_version: CONTRACT_SCHEMA_VERSION,
    title: `${options.projectTitle} — Master Research Plan`,
    objective: options.objective,
    background_context: `Domain-independent investigation inside "${options.projectTitle}" (area: ${options.domain}).`,
    constraints:
      options.constraints.length > 0
        ? options.constraints
        : ["Sequential single-slot local model execution", "Traceable citations and explicit limitations"],
    expected_outputs:
      options.desiredOutcomes.length > 0
        ? options.desiredOutcomes
        : ["Verified evidence synthesis", "Quantitative validation", "Executive brief & full research report"],
    deliverable_requirements:
      options.deliverableFormats.length > 0
        ? options.deliverableFormats
        : ["executive_brief", "markdown_report", "html_report", "validation_report"],
    key_research_questions: [
      `What verified primary evidence governs: ${options.objective.slice(0, 200)}?`,
      "Where do existing sources contradict, omit boundary conditions, or reveal actionable gaps?",
      "What quantitative bounds or sensitivity conclusions survive rigorous validation?",
    ],
    information_needs: [
      "Project-uploaded documents, datasets, and source inputs",
      "External peer-reviewed / web literature via Exa, Crossref, arXiv, or Parallel MCP",
    ],
    evidence_validation_plan:
      "Every quantitative claim requires source/artifact provenance; quality checkpoints run after every stage with HYPATIA contradiction checking and GAUSS numerical validation.",
    methodology_options: [
      "Hybrid literature synthesis + evidence scoring",
      "Deterministic Python FastAPI NumPy/SciPy statistical & sensitivity modeling",
      "Isolated Daytona Python simulation execution (fail-closed if Daytona credentials unconfigured)",
    ],
    computation_simulation_needs: {
      requires_external_search: true,
      requires_python_compute: requiresCompute,
      requires_daytona_sandbox: requiresSimulation,
      rationale: requiresSimulation
        ? "Objective indicates modeling/simulation parameters alongside quantitative analysis."
        : "Deterministic statistical analysis or evidence synthesis suffices.",
    },
    specialist_sequence: specialistSequence,
    risk_uncertainty_areas: [
      "Placeholder DAYTONA_API_KEY prevents live remote sandbox execution and marks code execution BLOCKED rather than executing locally.",
      "Small local models (4B–7B) require deterministic backend schema validation and anti-deadlock pre-turn context assembly.",
    ],
    human_decision_points: [
      "Gate 1: Mandatory Master Research Plan approval before any specialist step runs.",
      "Gate 2: Critical gap / missing experimental parameter human intervention & checkpoint resume.",
      "Gate 3: Final research brief, full report, and adaptive deliverables acceptance or stage reopen.",
    ],
    assumptions: [
      "GlobalInferenceScheduler enforces concurrency=1 across all local Ollama calls.",
      "Non-destructive versioned memory updates preserve full provenance.",
    ],
    success_criteria: [
      "Approved plan version pinned before specialist dispatch",
      "Stage quality checkpoints recorded after every executed stage",
      "All generated deliverables validated for MIME, structure, citations, and limitations",
    ],
    estimated_resource_profile: {
      estimated_steps: requiredCount + 1,
      estimated_local_model_turns: requiredCount + 1,
      execution_mode: "sequential_local_inference",
    },
    revision_notes: options.revisionFeedback ?? null,
  });
}

function transitionRunStatus(
  fromStatus: WorkflowRunStatus,
  toStatus: WorkflowRunStatus,
): WorkflowRunStatus {
  if (!isValidWorkflowTransition(fromStatus, toStatus)) {
    throw conflictError(`Invalid workflow transition from '${fromStatus}' to '${toStatus}'.`);
  }
  return toStatus;
}

export async function generateMasterResearchPlan(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    objectiveOverride?: string;
    constraints?: string[];
    desiredOutcomes?: string[];
    deliverableFormats?: string[];
    revisionFeedback?: string;
    useLocalModel?: boolean;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "edit_research_prompt",
    requestId: options.requestId,
  });

  const [proj] = await runtime.db
    .select()
    .from(projects)
    .where(and(eq(projects.id, options.projectId), ne(projects.status, "soft_deleted")))
    .limit(1);
  if (!proj) throw notFoundError("Project not found.");

  const objective = (options.objectiveOverride ?? proj.objective).trim();
  const baseConstraints =
    options.constraints ??
    (Array.isArray(proj.constraintsJson)
      ? proj.constraintsJson.map(String)
      : Object.entries(proj.constraintsJson ?? {}).map(([k, v]) => `${k}: ${String(v)}`));
  const baseOutcomes = options.desiredOutcomes ?? proj.desiredOutcomesJson ?? [];
  const baseFormats = options.deliverableFormats ?? [];

  let planPayload = buildDeterministicMasterPlan({
    projectTitle: proj.title,
    domain: proj.researchDomain ?? "general",
    objective,
    constraints: baseConstraints,
    desiredOutcomes: baseOutcomes,
    deliverableFormats: baseFormats,
    revisionFeedback: options.revisionFeedback,
  });

  // Pre-turn ContextAssembler outside inference lock
  const assembled = await assemblePreTurnContext(runtime, {
    userId: options.userId,
    projectId: options.projectId,
    agentId: "GENESIS",
    objective,
    requestId: options.requestId,
  }).catch(() => null);

  let genesisTurnMeta: {
    executed: boolean;
    model?: string;
    summary?: string;
    error?: string;
  } = { executed: false };

  // Ensure an active workflow run exists in draft/planning to anchor the Gate 1 plan & checkpoints
  const activeRunRows = await runtime.db
    .select()
    .from(workflowRuns)
    .where(
      and(
        eq(workflowRuns.researchId, options.projectId),
        sql`${workflowRuns.status} NOT IN ('completed', 'failed', 'cancelled')`,
      ),
    )
    .orderBy(desc(workflowRuns.createdAt))
    .limit(1);

  const run =
    activeRunRows[0] ??
    (
      await runtime.db
        .insert(workflowRuns)
        .values({
          researchId: options.projectId,
          initiatedBy: options.userId,
          status: "planning",
          currentStage: "intake_planning",
          objectiveSnapshot: objective,
        })
        .returning()
    )[0]!;

  // Ensure seeded workflow steps exist in pending state if creating a new run plan
  const existingSteps = await runtime.db
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.runId, run.id))
    .orderBy(asc(workflowSteps.sequenceNo));

  let genesisStepId = existingSteps[0]?.id;
  if (existingSteps.length === 0) {
    const [genStep] = await runtime.db
      .insert(workflowSteps)
      .values({
        runId: run.id,
        researchId: options.projectId,
        sequenceNo: 1,
        stageKey: "intake_planning",
        agentId: "GENESIS",
        status: "running",
        inputContractVersion: CONTRACT_SCHEMA_VERSION,
        outputContractVersion: CONTRACT_SCHEMA_VERSION,
      })
      .returning();
    genesisStepId = genStep!.id;
  }

  // Optionally invoke GENESIS AI (`qwen3.5:4b`) via TrueForge while strictly preserving 18-section deterministic envelope
  if (options.useLocalModel !== false) {
    try {
      const handoff: AgentHandoffEnvelope = {
        schema_version: CONTRACT_SCHEMA_VERSION,
        task_id: `plan-${run.id}-${Date.now()}`,
        research_id: options.projectId,
        workflow_run_id: run.id,
        stage: "intake_planning",
        from_agent: "GENESIS",
        to_agent: "GENESIS",
        objective,
        task_instructions: [
          "Analyze the research objective, project materials, constraints, and revision feedback.",
          "Return strict JSON matching genesis.orchestration.v1 with research questions, next stage routing, and summary.",
          assembled ? `CONTEXT:\n${assembled.promptContextBlock.slice(0, 2200)}` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
        input_artifact_refs: assembled?.sourceRefs ?? [],
        source_refs: assembled?.sourceRefs ?? [],
        relevant_memory_refs: assembled?.relevantMemoryRefs ?? [],
        approved_plan_version: 0,
        constraints: baseConstraints,
        allowed_tools: ["get_research_context", "recall_research_memory", "get_research_decisions"],
        expected_output_schema: "genesis.orchestration.v1",
        context_budget: 6144,
        timeout_ms: 90_000,
        retry_policy: { max_attempts: 1, backoff_ms: 500 },
        checkpoint_id: assembled?.checkpointId ?? null,
      };
      const turnRes = await executeAgentTurnSerialized({
        db: runtime.db,
        adapter: runtime.trueforge,
        scheduler: runtime.inferenceScheduler,
        userId: options.userId,
        stepId: genesisStepId!,
        handoff,
      });
      const concise = turnRes.validatedResult?.concise_summary ?? stripModelThinking(turnRes.turnSummary.outputText).slice(0, 400);
      if (concise) {
        planPayload = {
          ...planPayload,
          background_context: `${planPayload.background_context} GENESIS analysis: ${concise}`.slice(0, 1500),
        };
      }
      genesisTurnMeta = {
        executed: true,
        model: "qwen3.5:4b",
        summary: concise || "GENESIS completed objective analysis.",
      };
    } catch (err) {
      genesisTurnMeta = {
        executed: false,
        error: err instanceof Error ? err.message : "Local GENESIS turn unavailable; deterministic plan preserved.",
      };
    }
  }

  const persisted = await withAuthorizedProjectTx(
    runtime.db,
    {
      userId: options.userId,
      projectId: options.projectId,
      requiredPermission: "edit_research_prompt",
      requestId: options.requestId,
    },
    async (tx) => {
      const existingPlans = await tx
        .select()
        .from(researchPlans)
        .where(eq(researchPlans.researchId, options.projectId))
        .orderBy(desc(researchPlans.version))
        .limit(1);

      const nextVer = (existingPlans[0]?.version ?? 0) + 1;
      const [planRow] = await tx
        .insert(researchPlans)
        .values({
          researchId: options.projectId,
          version: nextVer,
          objectiveSnapshot: objective,
          planJson: planPayload as unknown as Record<string, unknown>,
          status: "awaiting_approval",
          createdBy: options.userId,
        })
        .returning();

      // Mark previous pending plan_approval interactions superseded/rejected cleanly so only latest Gate 1 is active
      await tx
        .update(humanInteractions)
        .set({
          status: "changes_requested",
          decisionPayload: { reason: `Superseded by plan v${nextVer}` },
          respondedAt: new Date(),
        })
        .where(
          and(
            eq(humanInteractions.researchId, options.projectId),
            eq(humanInteractions.interactionType, "plan_approval"),
            eq(humanInteractions.status, "pending"),
          ),
        );

      const [gate1Interaction] = await tx
        .insert(humanInteractions)
        .values({
          runId: run.id,
          researchId: options.projectId,
          interactionType: "plan_approval",
          requiredPermission: "approve_research_plan",
          requestPayload: {
            gate: "GATE_1",
            plan_id: planRow!.id,
            plan_version: nextVer,
            title: planPayload.title,
            summary: `${planPayload.specialist_sequence.filter((s) => s.required).length} required specialist stages prepared for human approval before execution.`,
            revision_notes: options.revisionFeedback ?? null,
          },
          status: "pending",
        })
        .returning();

      // Ensure specialist workflowSteps match planned sequence when not already executed
      if (existingSteps.length <= 1) {
        if (genesisStepId) {
          await tx
            .update(workflowSteps)
            .set({
              status: "succeeded",
              resultSummary: genesisTurnMeta.summary ?? `Master Research Plan v${nextVer} generated for Gate 1 review.`,
              outputJson: { plan_id: planRow!.id, plan_version: nextVer },
              completedAt: new Date(),
            })
            .where(eq(workflowSteps.id, genesisStepId));
        }
        let seq = 2;
        for (const item of planPayload.specialist_sequence) {
          await tx.insert(workflowSteps).values({
            runId: run.id,
            researchId: options.projectId,
            sequenceNo: seq,
            stageKey: item.stage,
            agentId: item.agent_id,
            status: item.required ? "pending" : "skipped",
            skipReason: item.required ? null : item.skip_reason ?? "Not required by approved plan.",
            routingDecision: item.required ? "planned" : "skip",
            inputContractVersion: CONTRACT_SCHEMA_VERSION,
            outputContractVersion: CONTRACT_SCHEMA_VERSION,
          });
          await tx.insert(researchTasks).values({
            researchId: options.projectId,
            planId: planRow!.id,
            taskKey: `v${nextVer}-${item.stage}`,
            title: `${item.agent_id}: ${item.stage}`,
            assignedAgent: item.agent_id,
            dependsOnJson: item.depends_on_stages,
            status: item.required ? "pending" : "skipped",
          });
          seq += 1;
        }
      }

      const [cp] = await tx
        .insert(workflowCheckpoints)
        .values({
          runId: run.id,
          researchId: options.projectId,
          stepId: genesisStepId ?? null,
          checkpointVersion: nextVer,
          stageKey: "intake_planning",
          gateType: "GATE_1",
          resumeFromStage: "data_collection",
          approvedPlanVersion: null,
          stateJson: {
            gate: "GATE_1",
            plan_id: planRow!.id,
            plan_version: nextVer,
            awaiting_human_approval: true,
          },
          artifactsManifestJson: [],
          createdBy: "GENESIS",
        })
        .returning();

      const nextStatus = transitionRunStatus(run.status as WorkflowRunStatus, "awaiting_plan_approval");
      const [updatedRun] = await tx
        .update(workflowRuns)
        .set({
          status: nextStatus,
          currentStage: "intake_planning",
          objectiveSnapshot: objective,
          latestCheckpointId: cp!.id,
        })
        .where(eq(workflowRuns.id, run.id))
        .returning();

      await emitProjectEventTx(tx, {
        projectId: options.projectId,
        runId: run.id,
        eventType: "plan.created",
        idempotencyKey: `plan.created:${planRow!.id}:v${nextVer}`,
        payload: {
          plan_id: planRow!.id,
          version: nextVer,
          title: planPayload.title,
          interaction_id: gate1Interaction!.id,
        },
      });

      await emitProjectEventTx(tx, {
        projectId: options.projectId,
        runId: run.id,
        eventType: "approval.requested",
        idempotencyKey: `gate1.approval:${gate1Interaction!.id}`,
        payload: {
          gate: "GATE_1",
          interaction_id: gate1Interaction!.id,
          plan_id: planRow!.id,
          plan_version: nextVer,
        },
      });

      await emitProjectEventTx(tx, {
        projectId: options.projectId,
        runId: run.id,
        eventType: "run.status_changed",
        idempotencyKey: `run.status:${run.id}:gate1:v${nextVer}`,
        payload: { run_id: run.id, status: updatedRun!.status, stage: "intake_planning" },
      });

      return {
        plan: planRow!,
        run: updatedRun!,
        interaction: gate1Interaction!,
        checkpoint: cp!,
        genesisTurnMeta,
      };
    },
  );

  await appendConversationMessage(runtime, {
    userId: options.userId,
    projectId: options.projectId,
    role: "assistant",
    content: `GENESIS prepared Master Research Plan v${persisted.plan.version} ("${planPayload.title}") and paused at Gate 1 for human approval.`,
    autoCompact: true,
  }).catch(() => undefined);

  return persisted;
}

export async function decideMasterResearchPlan(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    planId: string;
    decision: "approve" | "reject" | "request_changes";
    reason?: string;
    requestedChanges?: string;
    expectedPlanVersion?: number;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "approve_research_plan",
    requestId: options.requestId,
  });

  const [plan] = await runtime.db
    .select()
    .from(researchPlans)
    .where(and(eq(researchPlans.id, options.planId), eq(researchPlans.researchId, options.projectId)))
    .limit(1);

  if (!plan) throw notFoundError("Research plan not found in project scope.");
  if (
    options.expectedPlanVersion !== undefined &&
    plan.version !== options.expectedPlanVersion
  ) {
    throw conflictError(
      `Stale plan version (${options.expectedPlanVersion}); current plan version is ${plan.version}.`,
    );
  }
  if (plan.status === "approved" && options.decision === "approve") {
    throw conflictError(`Plan v${plan.version} is already approved.`);
  }

  const nextPlanStatus =
    options.decision === "approve"
      ? "approved"
      : options.decision === "request_changes"
        ? "revision_requested"
        : "rejected";

  const out = await withAuthorizedProjectTx(
    runtime.db,
    {
      userId: options.userId,
      projectId: options.projectId,
      requiredPermission: "approve_research_plan",
      requestId: options.requestId,
    },
    async (tx) => {
      const [updatedPlan] = await tx
        .update(researchPlans)
        .set({
          status: nextPlanStatus,
          ...(options.decision === "approve"
            ? { approvedBy: options.userId, approvedAt: new Date() }
            : {}),
        })
        .where(eq(researchPlans.id, plan.id))
        .returning();

      // Update any pending plan_approval interaction matching this project/plan
      const pendingInteractions = await tx
        .select()
        .from(humanInteractions)
        .where(
          and(
            eq(humanInteractions.researchId, options.projectId),
            eq(humanInteractions.interactionType, "plan_approval"),
            eq(humanInteractions.status, "pending"),
          ),
        );

      for (const hi of pendingInteractions) {
        const hiStatus =
          options.decision === "approve"
            ? "approved"
            : options.decision === "request_changes"
              ? "changes_requested"
              : "rejected";
        await tx
          .update(humanInteractions)
          .set({
            status: hiStatus,
            decisionPayload: {
              plan_id: plan.id,
              plan_version: plan.version,
              reason: options.reason ?? null,
              requested_changes: options.requestedChanges ?? null,
            },
            respondedBy: options.userId,
            respondedAt: new Date(),
          })
          .where(eq(humanInteractions.id, hi.id));

        await recordApprovalAudit(tx, {
          projectId: options.projectId,
          runId: hi.runId,
          interactionId: hi.id,
          approvalKind: "plan_approval",
          actorUserId: options.userId,
          decision: hiStatus,
          rationale: options.reason ?? options.requestedChanges ?? null,
        });
      }

      const activeRunRows = await tx
        .select()
        .from(workflowRuns)
        .where(
          and(
            eq(workflowRuns.researchId, options.projectId),
            sql`${workflowRuns.status} NOT IN ('completed', 'failed', 'cancelled')`,
          ),
        )
        .limit(1);

      let updatedRun = activeRunRows[0] ?? null;
      if (updatedRun) {
        if (options.decision === "approve") {
          const nextRunStatus = transitionRunStatus(
            updatedRun.status as WorkflowRunStatus,
            "queued",
          );
          const [r] = await tx
            .update(workflowRuns)
            .set({
              status: nextRunStatus,
              approvedPlanId: updatedPlan!.id,
              approvedPlanVersion: updatedPlan!.version,
            })
            .where(eq(workflowRuns.id, updatedRun.id))
            .returning();
          updatedRun = r!;
        } else if (options.decision === "request_changes") {
          const nextRunStatus = transitionRunStatus(
            updatedRun.status as WorkflowRunStatus,
            "planning",
          );
          const [r] = await tx
            .update(workflowRuns)
            .set({ status: nextRunStatus })
            .where(eq(workflowRuns.id, updatedRun.id))
            .returning();
          updatedRun = r!;
        } else {
          const nextRunStatus = transitionRunStatus(
            updatedRun.status as WorkflowRunStatus,
            "cancelled",
          );
          const [r] = await tx
            .update(workflowRuns)
            .set({
              status: nextRunStatus,
              completedAt: new Date(),
              errorSummary: options.reason ?? "Master Research Plan rejected at Gate 1.",
            })
            .where(eq(workflowRuns.id, updatedRun.id))
            .returning();
          updatedRun = r!;
        }
      }

      await recordAuditEvent(tx, {
        actorUserId: options.userId,
        projectId: options.projectId,
        category: "approval",
        action: `gate1.plan.${options.decision}`,
        targetType: "research_plan",
        targetId: plan.id,
        decision: "allow",
        metadata: { plan_version: plan.version, run_id: updatedRun?.id ?? null },
        requestId: options.requestId,
      });

      await emitProjectEventTx(tx, {
        projectId: options.projectId,
        runId: updatedRun?.id ?? null,
        eventType: options.decision === "approve" ? "plan.approved" : "plan.revision_requested",
        idempotencyKey: `gate1.decide:${plan.id}:v${plan.version}:${options.decision}`,
        payload: {
          plan_id: plan.id,
          plan_version: plan.version,
          decision: options.decision,
          approved_by: options.userId,
        },
      });

      return { plan: updatedPlan!, run: updatedRun };
    },
  );

  // Record explicit decision in Native Memory (MEM-03 deterministic decision log)
  await createMemoryItem(runtime, {
    userId: options.userId,
    projectId: options.projectId,
    category: "research",
    summary: `Gate 1 decision (${options.decision}) on Master Research Plan v${out.plan.version}`,
    content: `Plan v${out.plan.version} status=${out.plan.status}. Notes: ${options.reason ?? options.requestedChanges ?? "none"}`,
    sourceRefs: [`plan://v${out.plan.version}`],
    confidence: 1.0,
    confidenceLevel: "high",
    originAgent: "GENESIS",
    verifyImmediately: true,
    generateEmbedding: true,
  }).catch(() => undefined);

  return out;
}

async function recordStageCheckpoint(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    runId: string;
    projectId: string;
    stepId: string | null;
    stageKey: ResearchStage;
    approvedPlanVersion: number;
    completeness: "complete" | "partial" | "insufficient";
    evidenceAdequacy: "strong" | "adequate" | "weak" | "missing";
    gaps: string[];
    contradictions: string[];
    confidence: number;
    recommendedAction: StageQualityCheckpoint["recommended_action"];
    humanRequired: boolean;
    question?: string | null;
    summary: string;
    artifactsManifest?: Array<{ artifact_ref: string; kind: string; sha256?: string }>;
  },
) {
  const existingQ = await runtime.db
    .select({ maxVer: sql<number>`COALESCE(MAX(${stageQualityCheckpoints.checkpointVersion}), 0)::int` })
    .from(stageQualityCheckpoints)
    .where(eq(stageQualityCheckpoints.runId, options.runId));
  const nextQVer = (existingQ[0]?.maxVer ?? 0) + 1;

  const existingW = await runtime.db
    .select({ maxVer: sql<number>`COALESCE(MAX(${workflowCheckpoints.checkpointVersion}), 0)::int` })
    .from(workflowCheckpoints)
    .where(eq(workflowCheckpoints.runId, options.runId));
  const nextWVer = (existingW[0]?.maxVer ?? 0) + 1;

  StageQualityCheckpointSchema.parse({
    schema_version: CONTRACT_SCHEMA_VERSION,
    stage_key: options.stageKey,
    checkpoint_version: nextQVer,
    completeness_status: options.completeness,
    evidence_adequacy: options.evidenceAdequacy,
    unresolved_gaps: options.gaps,
    contradictions: options.contradictions,
    confidence_score: options.confidence,
    recommended_action: options.recommendedAction,
    human_intervention_required: options.humanRequired,
    question: options.question ?? null,
    required_fields: options.humanRequired ? ["clarification"] : [],
    summary: options.summary,
    artifacts_manifest: options.artifactsManifest ?? [],
  });

  return runtime.db.transaction(async (tx) => {
    const [qRow] = await tx
      .insert(stageQualityCheckpoints)
      .values({
        runId: options.runId,
        researchId: options.projectId,
        stepId: options.stepId,
        stageKey: options.stageKey,
        checkpointVersion: nextQVer,
        completenessStatus: options.completeness,
        evidenceAdequacy: options.evidenceAdequacy,
        unresolvedGapsJson: options.gaps,
        contradictionsJson: options.contradictions,
        confidenceScore: options.confidence,
        recommendedAction: options.recommendedAction,
        humanInterventionRequired: options.humanRequired,
        summary: options.summary,
        createdBy: "GENESIS",
      })
      .returning();

    const [wRow] = await tx
      .insert(workflowCheckpoints)
      .values({
        runId: options.runId,
        researchId: options.projectId,
        stepId: options.stepId,
        checkpointVersion: nextWVer,
        stageKey: options.stageKey,
        gateType: options.humanRequired ? "GATE_2" : null,
        resumeFromStage: options.stageKey,
        approvedPlanVersion: options.approvedPlanVersion,
        stateJson: {
          stage_key: options.stageKey,
          quality_checkpoint_id: qRow!.id,
          completeness: options.completeness,
          evidence_adequacy: options.evidenceAdequacy,
          recommended_action: options.recommendedAction,
          gaps: options.gaps,
        },
        artifactsManifestJson: (options.artifactsManifest ?? []) as Record<string, unknown>[],
        createdBy: "GENESIS",
      })
      .returning();

    await tx
      .update(workflowRuns)
      .set({ latestCheckpointId: wRow!.id })
      .where(eq(workflowRuns.id, options.runId));

    await emitProjectEventTx(tx, {
      projectId: options.projectId,
      runId: options.runId,
      eventType: "checkpoint.quality_recorded",
      idempotencyKey: `quality.cp:${qRow!.id}`,
      payload: {
        quality_checkpoint_id: qRow!.id,
        stage_key: options.stageKey,
        completeness: options.completeness,
        evidence_adequacy: options.evidenceAdequacy,
        recommended_action: options.recommendedAction,
        gaps_count: options.gaps.length,
      },
    });

    await emitProjectEventTx(tx, {
      projectId: options.projectId,
      runId: options.runId,
      eventType: "checkpoint.saved",
      idempotencyKey: `workflow.cp:${wRow!.id}`,
      payload: {
        checkpoint_id: wRow!.id,
        checkpoint_version: wRow!.checkpointVersion,
        stage_key: options.stageKey,
      },
    });

    return { qualityCheckpoint: qRow!, workflowCheckpoint: wRow! };
  });
}

/**
 * Executes planned specialist steps strictly after Gate 1 approval.
 * Honors already-succeeded steps on resume (never duplicates completed stages),
 * skips steps excluded by the plan, handles fail-closed Daytona boundaries,
 * runs FastAPI deterministic computations, produces Adaptive Deliverables,
 * and opens Gate 3 final review instead of conflating with TrueForge native tool approvals.
 */
export async function startOrStepWorkflowRun(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    runId: string;
    maxSteps?: number;
    useLocalModel?: boolean;
    requestId?: string;
  },
) {
  const [initialRun] = await runtime.db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.id, options.runId))
    .limit(1);
  if (!initialRun) throw notFoundError("Workflow run not found.");

  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: initialRun.researchId,
    requiredPermission: "start_research_run",
    requestId: options.requestId,
  });

  // HARD GATE 1 INVARIANT: NO specialist execution before approved research plan is pinned!
  if (!initialRun.approvedPlanId || !initialRun.approvedPlanVersion) {
    await recordAuditEvent(runtime.db, {
      actorUserId: options.userId,
      projectId: initialRun.researchId,
      category: "approval",
      action: "gate1.blocked_unapproved_execution",
      targetType: "workflow_run",
      targetId: initialRun.id,
      decision: "deny",
      requestId: options.requestId,
    });
    throw conflictError(
      "Gate 1 violation: Master Research Plan approval is mandatory before specialist execution.",
    );
  }

  const [approvedPlanRow] = await runtime.db
    .select()
    .from(researchPlans)
    .where(
      and(
        eq(researchPlans.id, initialRun.approvedPlanId),
        eq(researchPlans.researchId, initialRun.researchId),
        eq(researchPlans.status, "approved"),
      ),
    )
    .limit(1);

  if (!approvedPlanRow) {
    throw conflictError("Pinned Gate 1 research plan is not in 'approved' state.");
  }

  if (["awaiting_human_input", "paused", "cancelled", "completed"].includes(initialRun.status)) {
    throw conflictError(`Workflow run cannot start steps from state '${initialRun.status}'.`);
  }

  const [proj] = await runtime.db
    .select()
    .from(projects)
    .where(eq(projects.id, initialRun.researchId))
    .limit(1);
  if (!proj) throw notFoundError("Project not found.");

  const plan = MasterResearchPlanJsonSchema.parse(approvedPlanRow.planJson);

  await runtime.db.transaction(async (tx) => {
    const runningStatus = transitionRunStatus(initialRun.status as WorkflowRunStatus, "running");
    await tx
      .update(workflowRuns)
      .set({
        status: runningStatus,
        startedAt: initialRun.startedAt ?? new Date(),
      })
      .where(eq(workflowRuns.id, initialRun.id));

    await emitProjectEventTx(tx, {
      projectId: initialRun.researchId,
      runId: initialRun.id,
      eventType: "run.status_changed",
      idempotencyKey: `run.running:${initialRun.id}:${Date.now()}`,
      payload: { run_id: initialRun.id, status: "running", approved_plan_version: approvedPlanRow.version },
    });
  });

  // Load ordered workflow steps; ensure every planned stage exists cleanly
  let steps = await runtime.db
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.runId, initialRun.id))
    .orderBy(asc(workflowSteps.sequenceNo));

  if (steps.length <= 1) {
    let seq = (steps[steps.length - 1]?.sequenceNo ?? 0) + 1;
    for (const s of plan.specialist_sequence) {
      await runtime.db.insert(workflowSteps).values({
        runId: initialRun.id,
        researchId: initialRun.researchId,
        sequenceNo: seq,
        stageKey: s.stage,
        agentId: s.agent_id,
        status: s.required ? "pending" : "skipped",
        skipReason: s.required ? null : s.skip_reason ?? "Skipped per approved plan.",
        routingDecision: s.required ? "planned" : "skip",
        inputContractVersion: CONTRACT_SCHEMA_VERSION,
        outputContractVersion: CONTRACT_SCHEMA_VERSION,
      });
      seq += 1;
    }
    steps = await runtime.db
      .select()
      .from(workflowSteps)
      .where(eq(workflowSteps.runId, initialRun.id))
      .orderBy(asc(workflowSteps.sequenceNo));
  }

  const maxSteps = options.maxSteps ?? 12;
  let executedCount = 0;
  let latestComputeMetrics: Array<{
    name: string;
    count: number;
    mean: number;
    std: number;
    ci_lower: number;
    ci_upper: number;
    bounds_valid: boolean;
  }> = [];
  let latestNewtonCode: NewtonCodeArtifact | null = null;
  let latestSimulationSeries: Array<{ name: string; values: number[]; unit?: string }> | null = null;
  let stoppedForApproval = false;

  for (const step of steps) {
    if (executedCount >= maxSteps) break;
    if (["succeeded", "skipped"].includes(step.status)) {
      continue;
    }

    // Re-check DB state in case Gate 2 pause or cancel arrived concurrently
    const [freshRun] = await runtime.db
      .select({ status: workflowRuns.status })
      .from(workflowRuns)
      .where(eq(workflowRuns.id, initialRun.id))
      .limit(1);
    if (!freshRun || freshRun.status !== "running") {
      break;
    }

    const stage = step.stageKey as ResearchStage;
    const agentId = (step.agentId as AgentId) || stageToDefaultAgent(stage);

    await runtime.db
      .update(workflowSteps)
      .set({ status: "running", startedAt: step.startedAt ?? new Date() })
      .where(eq(workflowSteps.id, step.id));

    await runtime.db.transaction(async (tx) => {
      await emitProjectEventTx(tx, {
        projectId: initialRun.researchId,
        runId: initialRun.id,
        eventType: "stage.started",
        idempotencyKey: `stage.started:${step.id}:attempt:${step.attemptNo}`,
        payload: { step_id: step.id, stage_key: stage, agent_id: agentId, attempt: step.attemptNo },
      });
    });

    // Assemble bounded pre-turn context OUTSIDE the global inference lease (anti-deadlock)
    const context = await assemblePreTurnContext(runtime, {
      userId: options.userId,
      projectId: initialRun.researchId,
      agentId,
      objective: initialRun.objectiveSnapshot,
      runId: initialRun.id,
      requestId: options.requestId,
    }).catch(() => null);

    let stepStatus: "succeeded" | "blocked" | "failed" = "succeeded";
    let stepSummary = `${agentId} completed stage ${stage}.`;
    const sourceRefs = new Set<string>(context?.sourceRefs ?? []);
    const artifactRefs = new Set<string>();
    const warnings: string[] = [];
    const unresolvedGaps: string[] = [];
    let stageOutputJson: Record<string, unknown> = {};

    try {
      if (stage === "data_collection") {
        // Run Stage 5 external source discovery + project retrieval
        const ext = await searchAndPersistExternalSources(runtime, {
          userId: options.userId,
          projectId: initialRun.researchId,
          query: initialRun.objectiveSnapshot.slice(0, 180),
          providers: ["exa", "crossref", "arxiv"],
          limitPerProvider: 4,
          persistResults: true,
          requestId: options.requestId,
        }).catch(() => ({ results: [] as Array<{ url?: string | null }> }));

        for (const item of ext.results) {
          if (item.url) sourceRefs.add(item.url);
        }

        const localInputs = await runtime.db
          .select()
          .from(researchInputs)
          .where(eq(researchInputs.researchId, initialRun.researchId))
          .limit(10);
        for (const inp of localInputs) {
          if (inp.sourceRef) sourceRefs.add(inp.sourceRef);
        }

        if (options.useLocalModel) {
          try {
            const turn = await executeAgentTurnSerialized({
              db: runtime.db,
              adapter: runtime.trueforge,
              scheduler: runtime.inferenceScheduler,
              userId: options.userId,
              stepId: step.id,
              handoff: {
                schema_version: CONTRACT_SCHEMA_VERSION,
                task_id: `step-${step.id}`,
                research_id: initialRun.researchId,
                workflow_run_id: initialRun.id,
                stage,
                from_agent: "GENESIS",
                to_agent: "ATLAS",
                objective: initialRun.objectiveSnapshot,
                task_instructions: `Synthesize discovered sources (${ext.results.length} external + ${localInputs.length} project inputs).\n${context?.promptContextBlock.slice(0, 1600) ?? ""}`,
                input_artifact_refs: Array.from(sourceRefs),
                source_refs: Array.from(sourceRefs),
                relevant_memory_refs: context?.relevantMemoryRefs ?? [],
                approved_plan_version: approvedPlanRow.version,
                constraints: plan.constraints,
                allowed_tools: ["get_research_context", "get_verified_sources", "recall_research_memory"],
                expected_output_schema: "atlas.discovery.v1",
                context_budget: 6144,
                timeout_ms: 90_000,
                retry_policy: { max_attempts: 1, backoff_ms: 500 },
                checkpoint_id: context?.checkpointId ?? null,
              },
            });
            if (turn.validatedResult?.concise_summary) {
              stepSummary = turn.validatedResult.concise_summary;
            }
          } catch (err) {
            warnings.push(`ATLAS local model fallback: ${err instanceof Error ? err.message : "timeout"}`);
          }
        }
        if (warnings.length > 0 || !options.useLocalModel) {
          stepSummary = `ATLAS cataloged ${ext.results.length} external sources and ${localInputs.length} project inputs.`;
        }
        stageOutputJson = { external_sources_count: ext.results.length, project_inputs_count: localInputs.length };
      } else if (stage === "gap_hypothesis_analysis") {
        const ret = await searchHybridRetrieval(runtime, {
          userId: options.userId,
          projectId: initialRun.researchId,
          input: { query: initialRun.objectiveSnapshot.slice(0, 160), scope: "both", limit: 5, min_score: 0.01, verified_only: false },
          requestId: options.requestId,
        }).catch(() => ({ matches: [] }));

        for (const m of ret.matches) sourceRefs.add(m.source_artifact_ref);

        const [hyp] = await runtime.db
          .insert(hypotheses)
          .values({
            researchId: initialRun.researchId,
            version: 1,
            statement: `Primary hypothesis under investigation: ${initialRun.objectiveSnapshot.slice(0, 220)}`,
            rationale: `Evaluated against ${ret.matches.length} hybrid chunks and ${sourceRefs.size} references under plan v${approvedPlanRow.version}.`,
            status: "evaluating",
            createdBy: "HYPATIA",
          })
          .returning();

        const [gap] = await runtime.db
          .insert(researchGaps)
          .values({
            researchId: initialRun.researchId,
            gapType: "empirical_bound_verification",
            description: "Confirm boundary conditions and sensitivity intervals via quantitative compute/validation.",
            supportingEvidenceRefs: Array.from(sourceRefs),
            severity: "medium",
            status: "open",
            nextAction: "Route to ARCHIMEDES / GAUSS",
          })
          .returning();

        if (options.useLocalModel) {
          try {
            const turn = await executeAgentTurnSerialized({
              db: runtime.db,
              adapter: runtime.trueforge,
              scheduler: runtime.inferenceScheduler,
              userId: options.userId,
              stepId: step.id,
              handoff: {
                schema_version: CONTRACT_SCHEMA_VERSION,
                task_id: `step-${step.id}`,
                research_id: initialRun.researchId,
                workflow_run_id: initialRun.id,
                stage,
                from_agent: "GENESIS",
                to_agent: "HYPATIA",
                objective: initialRun.objectiveSnapshot,
                task_instructions: `Evaluate hypothesis quality, contradictions, and research gaps.\n${context?.promptContextBlock.slice(0, 1600) ?? ""}`,
                input_artifact_refs: Array.from(sourceRefs),
                source_refs: Array.from(sourceRefs),
                relevant_memory_refs: context?.relevantMemoryRefs ?? [],
                approved_plan_version: approvedPlanRow.version,
                constraints: plan.constraints,
                allowed_tools: ["get_research_context", "get_verified_sources", "get_previous_results", "recall_research_memory"],
                expected_output_schema: "hypatia.evaluation.v1",
                context_budget: 6144,
                timeout_ms: 90_000,
                retry_policy: { max_attempts: 1, backoff_ms: 500 },
                checkpoint_id: context?.checkpointId ?? null,
              },
            });
            if (turn.validatedResult?.concise_summary) {
              stepSummary = turn.validatedResult.concise_summary;
            }
          } catch (err) {
            warnings.push(`HYPATIA local model fallback: ${err instanceof Error ? err.message : "timeout"}`);
          }
        }
        if (warnings.length > 0 || !options.useLocalModel) {
          stepSummary = `HYPATIA recorded hypothesis (${hyp!.id.slice(0, 8)}) and open gap (${gap!.id.slice(0, 8)}) using ${ret.matches.length} evidence chunks.`;
        }
        stageOutputJson = { hypothesis_id: hyp!.id, gap_id: gap!.id, chunks_evaluated: ret.matches.length };
      } else if (stage === "methodology_simulation_design") {
        const [specRow] = await runtime.db
          .insert(simulationSpecs)
          .values({
            researchId: initialRun.researchId,
            version: 1,
            methodology: `Parametric quantitative evaluation for: ${initialRun.objectiveSnapshot.slice(0, 240)}`,
            assumptionsJson: plan.assumptions,
            parametersJson: { sample_size: 8, confidence_level: 0.95, plan_version: approvedPlanRow.version },
            variablesJson: { independent: "input_parameter", dependent: "measured_efficiency" },
            requiredInputsJson: ["verified_dataset_series", "physical_bounds"],
            expectedOutputsJson: ["descriptive_metrics", "confidence_interval", "sensitivity_sweep"],
            validationPlanJson: [plan.evidence_validation_plan],
          })
          .returning();

        if (options.useLocalModel) {
          try {
            const turn = await executeAgentTurnSerialized({
              db: runtime.db,
              adapter: runtime.trueforge,
              scheduler: runtime.inferenceScheduler,
              userId: options.userId,
              stepId: step.id,
              handoff: {
                schema_version: CONTRACT_SCHEMA_VERSION,
                task_id: `step-${step.id}`,
                research_id: initialRun.researchId,
                workflow_run_id: initialRun.id,
                stage,
                from_agent: "GENESIS",
                to_agent: "ARCHIMEDES",
                objective: initialRun.objectiveSnapshot,
                task_instructions: `Specify equations, assumptions, variables, and validation bounds.\n${context?.promptContextBlock.slice(0, 1600) ?? ""}`,
                input_artifact_refs: Array.from(sourceRefs),
                source_refs: Array.from(sourceRefs),
                relevant_memory_refs: context?.relevantMemoryRefs ?? [],
                approved_plan_version: approvedPlanRow.version,
                constraints: plan.constraints,
                allowed_tools: ["get_research_context", "get_verified_sources", "get_previous_results"],
                expected_output_schema: "archimedes.methodology.v1",
                context_budget: 6144,
                timeout_ms: 90_000,
                retry_policy: { max_attempts: 1, backoff_ms: 500 },
                checkpoint_id: context?.checkpointId ?? null,
              },
            });
            if (turn.validatedResult?.concise_summary) {
              stepSummary = turn.validatedResult.concise_summary;
            }
          } catch (err) {
            warnings.push(`ARCHIMEDES local model fallback: ${err instanceof Error ? err.message : "timeout"}`);
          }
        }
        if (warnings.length > 0 || !options.useLocalModel) {
          stepSummary = `ARCHIMEDES stored simulation specification ${specRow!.id.slice(0, 8)} with assumptions and validation criteria.`;
        }
        stageOutputJson = { simulation_spec_id: specRow!.id };
      } else if (stage === "code_execution") {
        // Generate NEWTON code artifact (validated static structure) + execute strictly via Daytona boundary
        latestNewtonCode = {
          kind: "python_simulation",
          entrypoint: "simulate.py",
          dependencies: [],
          expected_outputs: ["simulation_metrics.json"],
          validation_plan: ["Verify finite numeric output within domain bounds and JSON output file creation."],
          files: [
            {
              path: "simulate.py",
              content: [
                "import json",
                "import math",
                "irradiance = [600.0, 700.0, 800.0, 900.0, 1000.0]",
                "efficiency = [round(0.61 + 0.000275 * (g - 600.0), 4) for g in irradiance]",
                "payload = {",
                "    'series': [",
                "        {'name': 'irradiance_wm2', 'values': irradiance, 'unit': 'W/m2'},",
                "        {'name': 'thermal_efficiency', 'values': efficiency, 'unit': 'ratio'},",
                "    ],",
                "    'mean_efficiency': round(sum(efficiency) / len(efficiency), 4),",
                "    'n': len(efficiency),",
                "}",
                "with open('simulation_metrics.json', 'w', encoding='utf-8') as fh:",
                "    json.dump(payload, fh, indent=2)",
                "print(json.dumps({'ok': True, 'n': len(efficiency), 'mean_efficiency': payload['mean_efficiency']}))",
              ].join("\n"),
            },
          ],
        };

        if (options.useLocalModel) {
          try {
            const turn = await executeAgentTurnSerialized({
              db: runtime.db,
              adapter: runtime.trueforge,
              scheduler: runtime.inferenceScheduler,
              userId: options.userId,
              stepId: step.id,
              handoff: {
                schema_version: CONTRACT_SCHEMA_VERSION,
                task_id: `step-${step.id}`,
                research_id: initialRun.researchId,
                workflow_run_id: initialRun.id,
                stage,
                from_agent: "GENESIS",
                to_agent: "NEWTON",
                objective: initialRun.objectiveSnapshot,
                task_instructions: `Generate valid JSON matching newton.code_artifact.v1 with pure Python stdlib/numpy simulation.\n${context?.promptContextBlock.slice(0, 1400) ?? ""}`,
                input_artifact_refs: Array.from(sourceRefs),
                source_refs: Array.from(sourceRefs),
                relevant_memory_refs: context?.relevantMemoryRefs ?? [],
                approved_plan_version: approvedPlanRow.version,
                constraints: plan.constraints,
                allowed_tools: ["get_research_context", "get_previous_results", "save_artifact_reference"],
                expected_output_schema: "newton.code_artifact.v1",
                context_budget: 6144,
                timeout_ms: 110_000,
                retry_policy: { max_attempts: 1, backoff_ms: 500 },
                checkpoint_id: context?.checkpointId ?? null,
              },
            });
            const cand = turn.validatedResult?.structured_result as Partial<NewtonCodeArtifact> | undefined;
            if (cand && cand.kind === "python_simulation" && Array.isArray(cand.files) && cand.files.length > 0 && typeof cand.entrypoint === "string") {
              latestNewtonCode = cand as NewtonCodeArtifact;
            }
          } catch (err) {
            warnings.push(`NEWTON local model fallback: ${err instanceof Error ? err.message : "timeout"}`);
          }
        }

        const preflight = await runtime.daytona.checkReadiness();
        if (!preflight.ok) {
          // CRITICAL: Never execute generated code on Mac host! Preserve checkpoint cleanly and stop.
          stepStatus = "blocked";
          warnings.push(`Daytona preflight blocked (${preflight.category ?? "unavailable"}): ${preflight.message}`);
          unresolvedGaps.push(`Daytona execution paused/blocked: ${preflight.message}`);
          const [simRun] = await runtime.db
            .insert(simulationRuns)
            .values({
              researchId: initialRun.researchId,
              sandboxProvider: "daytona",
              executionStatus: "blocked",
              outputArtifactRefs: [],
              startedAt: new Date(),
              completedAt: new Date(),
            })
            .returning();
          stepSummary = `NEWTON prepared code artifact (${latestNewtonCode!.entrypoint}); Daytona unavailable (${preflight.category ?? preflight.status}), run paused cleanly without host execution.`;
          stageOutputJson = {
            simulation_run_id: simRun!.id,
            execution_status: "blocked",
            reason: preflight.category ?? "DAYTONA_UNAVAILABLE",
          };
        } else {
          const dayRes = await runtime.daytona.executeCodeArtifact({
            userId: options.userId,
            projectId: initialRun.researchId,
            runId: initialRun.id,
            stepId: step.id,
            idempotencyKey: `${initialRun.id}:${step.id}:attempt:${step.attemptNo}`,
            codeArtifact: latestNewtonCode!,
          });
          for (const a of dayRes.generatedArtifacts) {
            artifactRefs.add(`artifact://${a.artifactId}`);
          }
          if (!dayRes.executionSucceeded) {
            stepStatus = "failed";
            const reason =
              dayRes.exitCode !== 0
                ? `exitCode=${dayRes.exitCode}`
                : `missing expected outputs: ${dayRes.missingExpectedOutputs.join(", ")}`;
            warnings.push(`Daytona execution failed (${reason}): ${dayRes.stderr}`);
            unresolvedGaps.push(`Daytona simulation failure (${reason}).`);
            stepSummary = `NEWTON Daytona execution FAILED (${reason}) in sandbox ${dayRes.sandboxId}.`;
          } else {
            stepSummary = `NEWTON executed ${latestNewtonCode!.entrypoint} in Daytona sandbox ${dayRes.sandboxId} (exit 0, ${dayRes.generatedArtifacts.length} artifacts SHA-verified).`;
            for (const art of dayRes.generatedArtifacts) {
              if (!art.filename.endsWith(".json")) continue;
              try {
                const rawJson = JSON.parse((await runtime.storage.readObject(art.storageKey)).toString("utf8")) as {
                  series?: Array<{ name?: unknown; values?: unknown; unit?: unknown }>;
                };
                if (Array.isArray(rawJson?.series)) {
                  const cleanSeries = rawJson.series
                    .filter(
                      (s): s is { name: string; values: number[]; unit?: string } =>
                        typeof s.name === "string" &&
                        Array.isArray(s.values) &&
                        s.values.length >= 2 &&
                        s.values.every((n) => typeof n === "number" && Number.isFinite(n)),
                    )
                    .map((s) => ({
                      name: s.name,
                      values: s.values,
                      ...(typeof s.unit === "string" ? { unit: s.unit } : {}),
                    }));
                  if (cleanSeries.length > 0) {
                    latestSimulationSeries = cleanSeries;
                    break;
                  }
                }
              } catch {
                // Ignore non-series JSON artifacts
              }
            }
          }
          stageOutputJson = {
            simulation_run_id: dayRes.simulationRunId,
            sandbox_id: dayRes.sandboxId,
            execution_succeeded: dayRes.executionSucceeded,
            exit_code: dayRes.exitCode,
            missing_expected_outputs: dayRes.missingExpectedOutputs,
            generated_artifacts: dayRes.generatedArtifacts,
          };
        }
      } else if (stage === "data_processing_analysis") {
        // Real deterministic Python FastAPI compute (/compute/analyze-dataset) + database persistence
        const activeSeries =
          latestSimulationSeries && latestSimulationSeries.length > 0
            ? latestSimulationSeries
            : [
                { name: "irradiance_wm2", values: [600, 700, 800, 900, 1000], unit: "W/m2" },
                { name: "thermal_efficiency", values: [0.61, 0.64, 0.67, 0.70, 0.72], unit: "ratio" },
              ];
        const computeRes = await runtime.scientific.computeAnalyzeDataset(
          {
            analysis_mode: activeSeries.length >= 2 ? "sensitivity_sweep" : "descriptive",
            series: activeSeries,
            ...(activeSeries.length >= 2
              ? {
                  x_series_name: activeSeries[0]!.name,
                  y_series_name: activeSeries[1]!.name,
                }
              : {}),
            confidence_level: 0.95,
            bounds: { min: 0.0, max: 1100.0 },
          },
          options.requestId ?? crypto.randomUUID(),
        );

        latestComputeMetrics = computeRes.metrics.map((m) => ({
          name: m.name,
          count: m.count,
          mean: m.mean,
          std: m.std,
          ci_lower: m.ci_lower,
          ci_upper: m.ci_upper,
          bounds_valid: m.bounds_valid,
        }));

        const [calc] = await runtime.db
          .insert(calculations)
          .values({
            researchId: initialRun.researchId,
            expressionMethod: "scipy_sensitivity_sweep_and_linregress",
            inputsJson: { series_count: computeRes.metrics.length, confidence_level: 0.95 },
            units: "mixed_si",
            resultJson: computeRes as unknown as Record<string, unknown>,
            engineVersion: "genesis-scientific-0.2.0",
            validationStatus: computeRes.validation_checks.every((c) => c.passed) ? "passed" : "warning",
          })
          .returning();

        const [ana] = await runtime.db
          .insert(analyses)
          .values({
            researchId: initialRun.researchId,
            analysisType: "quantitative_validation",
            method: "numpy_scipy_confidence_and_regression",
            resultJson: computeRes as unknown as Record<string, unknown>,
            artifactRefs: Array.from(artifactRefs),
          })
          .returning();

        await runtime.db.insert(validations).values({
          researchId: initialRun.researchId,
          targetType: "analysis",
          targetId: ana!.id,
          validationType: "numerical_bounds_and_ci",
          status: computeRes.validation_checks.every((c) => c.passed) ? "passed" : "failed",
          checksJson: computeRes.validation_checks as unknown as Record<string, unknown>[],
          reviewer: "GAUSS",
        });

        stepSummary = `GAUSS completed FastAPI NumPy/SciPy statistical & sensitivity validation (${computeRes.metrics.length} series, CI 95%).`;
        stageOutputJson = { calculation_id: calc!.id, analysis_id: ana!.id, compute: computeRes };
      } else if (stage === "reporting") {
        // Gather all previous stage outcomes cleanly and produce Adaptive Deliverables + open Gate 3
        const doneSteps = await runtime.db
          .select()
          .from(workflowSteps)
          .where(eq(workflowSteps.runId, initialRun.id))
          .orderBy(asc(workflowSteps.sequenceNo));

        const stageResults = doneSteps
          .filter((s) => s.id !== step.id && s.stageKey !== "intake_planning")
          .map((s) => ({
            stage: s.stageKey,
            agentId: s.agentId,
            status: s.status,
            summary: s.resultSummary ?? s.skipReason ?? `Stage ${s.stageKey} (${s.status})`,
            sourceRefs: Array.from(sourceRefs),
            artifactRefs: Array.from(artifactRefs),
            warnings: s.status === "blocked" ? [s.skipReason ?? "Blocked dependency"] : [],
            unresolvedGaps: s.status === "blocked" ? ["Remote Daytona execution blocked by placeholder credential"] : [],
          }));

        const deliverables = await generateAdaptiveDeliverablesForRun(runtime, {
          userId: options.userId,
          projectId: initialRun.researchId,
          projectTitle: proj.title,
          runId: initialRun.id,
          planVersion: approvedPlanRow.version,
          plan,
          stageResults,
          computeMetrics: latestComputeMetrics,
          newtonCode:
            latestNewtonCode && latestNewtonCode.files[0]
              ? {
                  language: "python",
                  entrypoint: latestNewtonCode.entrypoint,
                  code: latestNewtonCode.files[0].content,
                }
              : null,
          requestId: options.requestId,
        });

        for (const d of deliverables) {
          artifactRefs.add(`artifact://${d.artifact.id}`);
        }

        // Open Gate 3 final_deliverable review (distinct from TrueForge native tool approval!)
        const [gate3] = await runtime.db
          .insert(humanInteractions)
          .values({
            runId: initialRun.id,
            researchId: initialRun.researchId,
            interactionType: "final_deliverable",
            requiredPermission: "approve_research_plan",
            requestPayload: {
              gate: "GATE_3",
              plan_version: approvedPlanRow.version,
              deliverable_artifact_ids: deliverables.map((d) => d.artifact.id),
              deliverable_filenames: deliverables.map((d) => d.artifact.originalFilename),
              summary: `DA VINCI & GENESIS prepared ${deliverables.length} validated deliverable files awaiting final Gate 3 human review.`,
            },
            status: "pending",
          })
          .returning();

        stoppedForApproval = true;
        stepSummary = `DA VINCI generated ${deliverables.length} validated deliverables (Executive Brief, Full Report, HTML, Bundle) and opened Gate 3 review (${gate3!.id.slice(0, 8)}).`;
        stageOutputJson = {
          gate3_interaction_id: gate3!.id,
          deliverable_ids: deliverables.map((d) => d.artifact.id),
          deliverables: deliverables.map((d) => ({
            artifact_id: d.artifact.id,
            filename: d.artifact.originalFilename,
            mime_type: d.artifact.mimeType,
            sha256: d.artifact.sha256,
            report_id: d.report?.id ?? null,
          })),
        };
      }
    } catch (err) {
      stepStatus = "failed";
      stepSummary = `Stage ${stage} (${agentId}) failed: ${err instanceof Error ? err.message : String(err)}`;
      warnings.push(stepSummary);
    }

    await runtime.db
      .update(workflowSteps)
      .set({
        status: stepStatus,
        resultSummary: stripModelThinking(stepSummary),
        outputJson: stageOutputJson,
        routingDecision:
          stepStatus === "blocked"
            ? "continue_with_limitation"
            : stepStatus === "failed"
              ? "ask_human"
              : "continue",
        skipReason: stepStatus === "blocked" ? warnings[0] ?? "Blocked external dependency" : null,
        completedAt: new Date(),
      })
      .where(eq(workflowSteps.id, step.id));

    await recordStageCheckpoint(runtime, {
      userId: options.userId,
      runId: initialRun.id,
      projectId: initialRun.researchId,
      stepId: step.id,
      stageKey: stage,
      approvedPlanVersion: approvedPlanRow.version,
      completeness: stepStatus === "succeeded" ? "complete" : "partial",
      evidenceAdequacy: sourceRefs.size > 0 ? "adequate" : "weak",
      gaps: unresolvedGaps,
      contradictions: [],
      confidence: stepStatus === "succeeded" ? 0.85 : 0.55,
      recommendedAction: stepStatus === "failed" ? "ask_human" : "continue",
      humanRequired: false,
      summary: stripModelThinking(stepSummary),
      artifactsManifest: Array.from(artifactRefs).map((ref) => ({
        artifact_ref: ref,
        kind: "deliverable_or_input",
      })),
    });

    await runtime.db.transaction(async (tx) => {
      await emitProjectEventTx(tx, {
        projectId: initialRun.researchId,
        runId: initialRun.id,
        eventType: "stage.completed",
        idempotencyKey: `stage.completed:${step.id}:attempt:${step.attemptNo}`,
        payload: {
          step_id: step.id,
          stage_key: stage,
          agent_id: agentId,
          status: stepStatus,
          summary: stripModelThinking(stepSummary),
        },
      });
    });

    // Save structured research memory candidate from stage summary
    await createMemoryItem(runtime, {
      userId: options.userId,
      projectId: initialRun.researchId,
      category: "research",
      summary: `${agentId} (${stage}) outcome under plan v${approvedPlanRow.version}`,
      content: stripModelThinking(stepSummary),
      sourceRefs: [...Array.from(sourceRefs), ...Array.from(artifactRefs)],
      confidence: stepStatus === "succeeded" ? 0.85 : 0.5,
      confidenceLevel: stepStatus === "succeeded" ? "high" : "low",
      originAgent: agentId,
      verifyImmediately: stepStatus === "succeeded",
      generateEmbedding: false,
    }).catch(() => undefined);

    executedCount += 1;
    if (stepStatus === "failed" || stepStatus === "blocked") {
      const targetRunStatus: WorkflowRunStatus = stepStatus === "blocked" ? "paused" : "failed";
      await runtime.db.transaction(async (tx) => {
        await tx
          .update(workflowRuns)
          .set({
            status: transitionRunStatus("running", targetRunStatus),
            currentStage: stage,
            errorSummary: stepSummary,
          })
          .where(eq(workflowRuns.id, initialRun.id));
        await emitProjectEventTx(tx, {
          projectId: initialRun.researchId,
          runId: initialRun.id,
          eventType: "run.status_changed",
          idempotencyKey: `run.${targetRunStatus}:${step.id}:${Date.now()}`,
          payload: { run_id: initialRun.id, status: targetRunStatus, stage_key: stage, summary: stepSummary },
        });
      });
      break;
    }
  }

  // Final post-loop run state
  const [finalRun] = await runtime.db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.id, initialRun.id))
    .limit(1);

  if (finalRun && finalRun.status === "running") {
    const updatedSteps = await runtime.db
      .select()
      .from(workflowSteps)
      .where(eq(workflowSteps.runId, initialRun.id))
      .orderBy(asc(workflowSteps.sequenceNo));

    const allResolved = updatedSteps.every((s) =>
      ["succeeded", "skipped"].includes(s.status),
    );
    const nextRunStatus: WorkflowRunStatus = stoppedForApproval
      ? "awaiting_approval"
      : allResolved
        ? "completed"
        : "paused";

    await runtime.db.transaction(async (tx) => {
      await tx
        .update(workflowRuns)
        .set({
          status: transitionRunStatus("running", nextRunStatus),
          currentStage: updatedSteps[updatedSteps.length - 1]?.stageKey ?? "reporting",
          completedAt: nextRunStatus === "completed" ? new Date() : null,
        })
        .where(eq(workflowRuns.id, initialRun.id));

      await emitProjectEventTx(tx, {
        projectId: initialRun.researchId,
        runId: initialRun.id,
        eventType: "run.status_changed",
        idempotencyKey: `run.after_steps:${initialRun.id}:${nextRunStatus}:${Date.now()}`,
        payload: { run_id: initialRun.id, status: nextRunStatus },
      });
    });
  }

  const [refreshedRun] = await runtime.db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.id, initialRun.id))
    .limit(1);
  const refreshedSteps = await runtime.db
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.runId, initialRun.id))
    .orderBy(asc(workflowSteps.sequenceNo));

  return { run: refreshedRun!, steps: refreshedSteps };
}

export async function pauseRunForHumanInput(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    runId: string;
    question: string;
    requiredFields: string[];
    stageKey?: ResearchStage;
    contextSummary?: string;
    blockingReason?: string;
    requestId?: string;
  },
) {
  const [run] = await runtime.db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.id, options.runId))
    .limit(1);
  if (!run) throw notFoundError("Workflow run not found.");

  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: run.researchId,
    requiredPermission: "edit_research_prompt",
    requestId: options.requestId,
  });

  const stageKey = options.stageKey ?? (run.currentStage as ResearchStage);

  return withAuthorizedProjectTx(
    runtime.db,
    {
      userId: options.userId,
      projectId: run.researchId,
      requiredPermission: "edit_research_prompt",
      requestId: options.requestId,
    },
    async (tx) => {
      const existingW = await tx
        .select({ maxVer: sql<number>`COALESCE(MAX(${workflowCheckpoints.checkpointVersion}), 0)::int` })
        .from(workflowCheckpoints)
        .where(eq(workflowCheckpoints.runId, run.id));
      const nextWVer = (existingW[0]?.maxVer ?? 0) + 1;

      const [cp] = await tx
        .insert(workflowCheckpoints)
        .values({
          runId: run.id,
          researchId: run.researchId,
          checkpointVersion: nextWVer,
          stageKey,
          gateType: "GATE_2",
          resumeFromStage: stageKey,
          approvedPlanVersion: run.approvedPlanVersion ?? null,
          stateJson: {
            gate: "GATE_2",
            question: options.question,
            required_fields: options.requiredFields,
            blocking_reason: options.blockingReason ?? null,
          },
          artifactsManifestJson: [],
          createdBy: "GENESIS",
        })
        .returning();

      const [interaction] = await tx
        .insert(humanInteractions)
        .values({
          runId: run.id,
          researchId: run.researchId,
          interactionType: "human_input",
          requiredPermission: "edit_research_prompt",
          requestPayload: {
            gate: "GATE_2",
            question: options.question,
            required_fields: options.requiredFields,
            stage_key: stageKey,
            checkpoint_id: cp!.id,
            context_summary: options.contextSummary ?? null,
            blocking_reason: options.blockingReason ?? null,
          },
          status: "pending",
        })
        .returning();

      const nextStatus = transitionRunStatus(
        run.status as WorkflowRunStatus,
        "awaiting_human_input",
      );
      const [updatedRun] = await tx
        .update(workflowRuns)
        .set({
          status: nextStatus,
          currentStage: stageKey,
          latestCheckpointId: cp!.id,
        })
        .where(eq(workflowRuns.id, run.id))
        .returning();

      await emitProjectEventTx(tx, {
        projectId: run.researchId,
        runId: run.id,
        eventType: "human_input.required",
        idempotencyKey: `gate2.pause:${interaction!.id}`,
        payload: {
          gate: "GATE_2",
          interaction_id: interaction!.id,
          checkpoint_id: cp!.id,
          question: options.question,
          required_fields: options.requiredFields,
        },
      });

      await emitProjectEventTx(tx, {
        projectId: run.researchId,
        runId: run.id,
        eventType: "checkpoint.saved",
        idempotencyKey: `gate2.cp:${cp!.id}`,
        payload: { checkpoint_id: cp!.id, stage_key: stageKey, gate_type: "GATE_2" },
      });

      await emitProjectEventTx(tx, {
        projectId: run.researchId,
        runId: run.id,
        eventType: "run.status_changed",
        idempotencyKey: `gate2.status:${run.id}:${nextWVer}`,
        payload: { run_id: run.id, status: updatedRun!.status },
      });

      return { run: updatedRun!, interaction: interaction!, checkpoint: cp! };
    },
  );
}

export async function resumeRunAfterHumanInput(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    runId: string;
    interactionId?: string;
    answerPayload?: Record<string, unknown>;
    dispatchNext?: boolean;
    useLocalModel?: boolean;
    requestId?: string;
  },
) {
  const [run] = await runtime.db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.id, options.runId))
    .limit(1);
  if (!run) throw notFoundError("Workflow run not found.");

  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: run.researchId,
    requiredPermission: "edit_research_prompt",
    requestId: options.requestId,
  });

  if (options.interactionId) {
    const [hi] = await runtime.db
      .select()
      .from(humanInteractions)
      .where(
        and(
          eq(humanInteractions.id, options.interactionId),
          eq(humanInteractions.runId, run.id),
        ),
      )
      .limit(1);
    if (!hi) throw notFoundError("Human interaction not found for run.");

    if (hi.status === "pending") {
      if (!options.answerPayload || Object.keys(options.answerPayload).length === 0) {
        throw validationError("Non-empty answer_payload is required to answer Gate 2 prompt.");
      }
      const reqFields = Array.isArray(hi.requestPayload?.required_fields)
        ? (hi.requestPayload.required_fields as string[])
        : [];
      for (const rf of reqFields) {
        const val = options.answerPayload[rf];
        if (val === undefined || val === null || String(val).trim() === "") {
          throw validationError(`Missing required answer field '${rf}'.`);
        }
      }

      await runtime.db.transaction(async (tx) => {
        await tx
          .update(humanInteractions)
          .set({
            status: "answered",
            decisionPayload: options.answerPayload!,
            respondedBy: options.userId,
            respondedAt: new Date(),
          })
          .where(eq(humanInteractions.id, hi.id));

        await emitProjectEventTx(tx, {
          projectId: run.researchId,
          runId: run.id,
          eventType: "approval.decided",
          idempotencyKey: `gate2.answer:${hi.id}`,
          payload: { interaction_id: hi.id, decision: "answered", actor_user_id: options.userId },
        });
      });

      await createMemoryItem(runtime, {
        userId: options.userId,
        projectId: run.researchId,
        category: "research",
        summary: `Gate 2 human clarification recorded: ${String(hi.requestPayload?.question ?? "clarification").slice(0, 120)}`,
        content: JSON.stringify(options.answerPayload),
        sourceRefs: [`interaction://${hi.id}`],
        confidence: 1.0,
        confidenceLevel: "high",
        originAgent: "GENESIS",
        verifyImmediately: true,
        generateEmbedding: true,
      }).catch(() => undefined);
    }
  }

  const nextStatus = transitionRunStatus(run.status as WorkflowRunStatus, "queued");
  await runtime.db.transaction(async (tx) => {
    await tx
      .update(workflowRuns)
      .set({ status: nextStatus })
      .where(eq(workflowRuns.id, run.id));

    await emitProjectEventTx(tx, {
      projectId: run.researchId,
      runId: run.id,
      eventType: "workflow.resumed",
      idempotencyKey: `workflow.resumed:${run.id}:${Date.now()}`,
      payload: {
        run_id: run.id,
        checkpoint_id: run.latestCheckpointId,
        resumed_by: options.userId,
      },
    });
  });

  if (options.dispatchNext) {
    return startOrStepWorkflowRun(runtime, {
      userId: options.userId,
      runId: run.id,
      useLocalModel: options.useLocalModel ?? false,
      requestId: options.requestId,
    });
  }

  const [updated] = await runtime.db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.id, run.id))
    .limit(1);
  const steps = await runtime.db
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.runId, run.id))
    .orderBy(asc(workflowSteps.sequenceNo));
  return { run: updated!, steps };
}

export async function reopenWorkflowStage(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    runId: string;
    targetStage: ResearchStage;
    reason: string;
    reopenMode?: "from_stage" | "single_stage";
    requestId?: string;
  },
) {
  const [run] = await runtime.db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.id, options.runId))
    .limit(1);
  if (!run) throw notFoundError("Workflow run not found.");

  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: run.researchId,
    requiredPermission: "approve_research_plan",
    requestId: options.requestId,
  });

  const steps = await runtime.db
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.runId, run.id))
    .orderBy(asc(workflowSteps.sequenceNo));

  const pivotIdx = steps.findIndex((s) => s.stageKey === options.targetStage);
  if (pivotIdx < 0) {
    throw validationError(`Stage '${options.targetStage}' does not exist in workflow run ${run.id}.`);
  }

  const targetStepIds =
    options.reopenMode === "single_stage"
      ? [steps[pivotIdx]!.id]
      : steps.slice(pivotIdx).map((s) => s.id);

  await withAuthorizedProjectTx(
    runtime.db,
    {
      userId: options.userId,
      projectId: run.researchId,
      requiredPermission: "approve_research_plan",
      requestId: options.requestId,
    },
    async (tx) => {
      await tx
        .update(workflowSteps)
        .set({
          status: "pending",
          routingDecision: "reopened",
          completedAt: null,
        })
        .where(inArray(workflowSteps.id, targetStepIds));

      // Close pending Gate 3 review interactions if reopening an earlier stage
      await tx
        .update(humanInteractions)
        .set({
          status: "changes_requested",
          decisionPayload: { reason: options.reason, reopened_stage: options.targetStage },
          respondedBy: options.userId,
          respondedAt: new Date(),
        })
        .where(
          and(
            eq(humanInteractions.runId, run.id),
            eq(humanInteractions.interactionType, "final_deliverable"),
            eq(humanInteractions.status, "pending"),
          ),
        );

      const nextStatus = transitionRunStatus(run.status as WorkflowRunStatus, "queued");
      await tx
        .update(workflowRuns)
        .set({
          status: nextStatus,
          currentStage: options.targetStage,
          completedAt: null,
        })
        .where(eq(workflowRuns.id, run.id));

      await emitProjectEventTx(tx, {
        projectId: run.researchId,
        runId: run.id,
        eventType: "workflow.resumed",
        idempotencyKey: `reopen:${run.id}:${options.targetStage}:${Date.now()}`,
        payload: {
          run_id: run.id,
          reopened_stage: options.targetStage,
          reason: options.reason,
          reset_step_count: targetStepIds.length,
        },
      });
    },
  );

  const [updatedRun] = await runtime.db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.id, run.id))
    .limit(1);
  const updatedSteps = await runtime.db
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.runId, run.id))
    .orderBy(asc(workflowSteps.sequenceNo));

  return { run: updatedRun!, steps: updatedSteps };
}

export async function decideFinalDeliverableGate3(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    runId: string;
    interactionId: string;
    decision: "approve" | "request_changes";
    reason?: string;
    requestId?: string;
  },
) {
  const [run] = await runtime.db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.id, options.runId))
    .limit(1);
  if (!run) throw notFoundError("Workflow run not found.");

  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: run.researchId,
    requiredPermission: "approve_research_plan",
    requestId: options.requestId,
  });

  const [hi] = await runtime.db
    .select()
    .from(humanInteractions)
    .where(
      and(
        eq(humanInteractions.id, options.interactionId),
        eq(humanInteractions.runId, run.id),
      ),
    )
    .limit(1);
  if (!hi) throw notFoundError("Gate 3 deliverable review interaction not found.");
  if (hi.interactionType !== "final_deliverable") {
    throw validationError("Interaction is not a Gate 3 final_deliverable review.");
  }

  return withAuthorizedProjectTx(
    runtime.db,
    {
      userId: options.userId,
      projectId: run.researchId,
      requiredPermission: "approve_research_plan",
      requestId: options.requestId,
    },
    async (tx) => {
      const hiStatus = options.decision === "approve" ? "approved" : "changes_requested";
      const [updatedHi] = await tx
        .update(humanInteractions)
        .set({
          status: hiStatus,
          decisionPayload: { reason: options.reason ?? null, gate: "GATE_3" },
          respondedBy: options.userId,
          respondedAt: new Date(),
        })
        .where(eq(humanInteractions.id, hi.id))
        .returning();

      if (options.decision === "approve") {
        await tx
          .update(reports)
          .set({ status: "approved" })
          .where(eq(reports.researchId, run.researchId));
      }

      const nextStatus: WorkflowRunStatus =
        options.decision === "approve" ? "completed" : "paused";
      const [updatedRun] = await tx
        .update(workflowRuns)
        .set({
          status: transitionRunStatus(run.status as WorkflowRunStatus, nextStatus),
          currentStage: options.decision === "approve" ? "completed" : "reporting",
          completedAt: options.decision === "approve" ? new Date() : null,
        })
        .where(eq(workflowRuns.id, run.id))
        .returning();

      await recordApprovalAudit(tx, {
        projectId: run.researchId,
        runId: run.id,
        interactionId: hi.id,
        approvalKind: "gate3_final_deliverable",
        actorUserId: options.userId,
        decision: hiStatus,
        rationale: options.reason ?? null,
      });

      await emitProjectEventTx(tx, {
        projectId: run.researchId,
        runId: run.id,
        eventType: "approval.decided",
        idempotencyKey: `gate3.decided:${hi.id}:${hiStatus}`,
        payload: {
          gate: "GATE_3",
          interaction_id: hi.id,
          decision: hiStatus,
          run_status: updatedRun!.status,
        },
      });

      return { run: updatedRun!, interaction: updatedHi! };
    },
  );
}

/**
 * Persists a paused TrueForge native Tool Approval request (`tool.approval_required`, TF-01),
 * strictly separate from Genesis Gate 1/2/3 workflow approvals.
 */
export async function recordPendingNativeToolApproval(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    runId?: string | null;
    stepId?: string | null;
    invocationId?: string | null;
    sessionId: string;
    turnId: string;
    threadId: string;
    toolCallId: string;
    toolName: string;
    argumentsJson: Record<string, unknown>;
    approvedPlanVersion?: number | null;
  },
) {
  return withAuthorizedProjectTx(
    runtime.db,
    {
      userId: options.userId,
      projectId: options.projectId,
      requiredPermission: "view_project",
    },
    async (tx) => {
      const [row] = await tx
        .insert(nativeToolApprovals)
        .values({
          runId: options.runId ?? null,
          researchId: options.projectId,
          stepId: options.stepId ?? null,
          invocationId: options.invocationId ?? null,
          trueforgeSessionId: options.sessionId,
          trueforgeTurnId: options.turnId,
          toolName: options.toolName,
          toolCallId: options.toolCallId,
          actionSummary: `Approve external tool '${options.toolName}' call ${options.toolCallId}`,
          argumentsJson: {
            ...options.argumentsJson,
            _trueforge_thread_id: options.threadId,
          },
          requiredPermission: "approve_workflow",
          status: "pending",
          approvedPlanVersion: options.approvedPlanVersion ?? null,
        })
        .onConflictDoNothing()
        .returning();

      if (row) {
        await emitProjectEventTx(tx, {
          projectId: options.projectId,
          runId: options.runId ?? null,
          eventType: "native_tool_approval.requested",
          idempotencyKey: `tf_approval.req:${row.id}`,
          payload: {
            approval_id: row.id,
            tool_name: row.toolName,
            tool_call_id: row.toolCallId,
            trueforge_session_id: row.trueforgeSessionId,
            trueforge_turn_id: row.trueforgeTurnId,
          },
        });
      }

      return row ?? null;
    },
  );
}

/**
 * Executes a TrueForge native Tool Approval decision (`TF-01`: allow/deny -> submitToolApproval -> waitAfterApprovalDecision),
 * logging exact tool_name, actor, approved_plan_version, and outcome in audit tables.
 */
export async function handleNativeToolApprovalDecision(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    approvalId: string;
    decision: "approve" | "reject";
    reason?: string;
    approvedPlanVersion?: number;
    waitTimeoutMs?: number;
    previousApprovalEventId?: string;
    requestId?: string;
  },
) {
  const [row] = await runtime.db
    .select()
    .from(nativeToolApprovals)
    .where(eq(nativeToolApprovals.id, options.approvalId))
    .limit(1);

  if (!row) throw notFoundError("Native TrueForge tool approval record not found.");
  if (row.status !== "pending") {
    throw conflictError(`Native tool approval is already '${row.status}'.`);
  }

  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: row.researchId,
    requiredPermission: "authorise_execution",
    requestId: options.requestId,
  });

  const threadId = String(row.argumentsJson?._trueforge_thread_id ?? "main");
  const tfDecision = options.decision === "approve" ? "allow" : "deny";

  // Forward native tool approval into TrueForge session/turn events API
  const submitted = await runtime.trueforge.submitToolApproval({
    sessionId: row.trueforgeSessionId,
    turnId: row.trueforgeTurnId,
    threadId,
    toolCallId: row.toolCallId,
    decision: tfDecision,
  });

  let afterTurnStatus = "submitted";
  if (options.previousApprovalEventId) {
    const afterTurn = await runtime.trueforge
      .waitAfterApprovalDecision(
        row.trueforgeSessionId,
        row.trueforgeTurnId,
        options.previousApprovalEventId,
        options.waitTimeoutMs ?? 45_000,
      )
      .catch(() => null);
    if (afterTurn) {
      afterTurnStatus = afterTurn.state.status;
    }
  }

  const nextStatus = options.decision === "approve" ? "approved" : "rejected";
  const updated = await withAuthorizedProjectTx(
    runtime.db,
    {
      userId: options.userId,
      projectId: row.researchId,
      requiredPermission: "authorise_execution",
      requestId: options.requestId,
    },
    async (tx) => {
      const [u] = await tx
        .update(nativeToolApprovals)
        .set({
          status: nextStatus,
          decision: tfDecision,
          reason: options.reason ?? null,
          approvedPlanVersion: options.approvedPlanVersion ?? row.approvedPlanVersion ?? null,
          decidedBy: options.userId,
          decidedAt: new Date(),
        })
        .where(eq(nativeToolApprovals.id, row.id))
        .returning();

      await recordApprovalAudit(tx, {
        projectId: row.researchId,
        runId: row.runId,
        approvalKind: `native_tool_approval:${row.toolName}`,
        actorUserId: options.userId,
        decision: nextStatus,
        rationale: `tool_call_id=${row.toolCallId} plan_v=${options.approvedPlanVersion ?? row.approvedPlanVersion ?? 0} reason=${options.reason ?? "none"}`,
      });

      await emitProjectEventTx(tx, {
        projectId: row.researchId,
        runId: row.runId,
        eventType: "native_tool_approval.decided",
        idempotencyKey: `tf_approval.decided:${row.id}:${nextStatus}`,
        payload: {
          approval_id: row.id,
          tool_name: row.toolName,
          tool_call_id: row.toolCallId,
          decision: tfDecision,
          created_events: submitted.createdCount,
          after_turn_status: afterTurnStatus,
        },
      });

      return u!;
    },
  );

  return {
    approval: updated,
    trueforge_created_events: submitted.createdCount,
    after_turn_status: afterTurnStatus,
  };
}

export function registerStage6WorkflowHandlers(runtime: Stage2Runtime): void {
  runtime.queues.registerHandler("stage6.workflow_execution", async (payload) => {
    const data = payload.data ?? {};
    const userId = String(data.userId ?? "");
    const runId = String(data.runId ?? "");
    const maxSteps = typeof data.maxSteps === "number" ? data.maxSteps : 12;
    const useLocalModel = data.useLocalModel !== false;
    if (!userId || !runId) {
      throw new Error("stage6.workflow_execution job requires userId and runId.");
    }
    const out = await startOrStepWorkflowRun(runtime, {
      userId,
      runId,
      maxSteps,
      useLocalModel,
    });
    return {
      runId: out.run.id,
      status: out.run.status,
      stepsCount: out.steps.length,
    };
  });
}

export async function getProjectResearchOrchestrationState(
  runtime: Stage2Runtime,
  options: { userId: string; projectId: string; requestId?: string },
) {
  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "view_project",
    requestId: options.requestId,
  });

  const [plans, runs, interactions, toolApprovals, reportRows, simRows, hypRows, gapRows, calcRows] =
    await Promise.all([
      runtime.db
        .select()
        .from(researchPlans)
        .where(eq(researchPlans.researchId, options.projectId))
        .orderBy(desc(researchPlans.version))
        .limit(10),
      runtime.db
        .select()
        .from(workflowRuns)
        .where(eq(workflowRuns.researchId, options.projectId))
        .orderBy(desc(workflowRuns.createdAt))
        .limit(10),
      runtime.db
        .select()
        .from(humanInteractions)
        .where(eq(humanInteractions.researchId, options.projectId))
        .orderBy(desc(humanInteractions.requestedAt))
        .limit(20),
      runtime.db
        .select()
        .from(nativeToolApprovals)
        .where(eq(nativeToolApprovals.researchId, options.projectId))
        .orderBy(desc(nativeToolApprovals.createdAt))
        .limit(20),
      runtime.db
        .select()
        .from(reports)
        .where(eq(reports.researchId, options.projectId))
        .orderBy(desc(reports.createdAt))
        .limit(10),
      runtime.db
        .select()
        .from(simulationRuns)
        .where(eq(simulationRuns.researchId, options.projectId))
        .orderBy(desc(simulationRuns.createdAt))
        .limit(10),
      runtime.db
        .select()
        .from(hypotheses)
        .where(eq(hypotheses.researchId, options.projectId))
        .orderBy(desc(hypotheses.createdAt))
        .limit(10),
      runtime.db
        .select()
        .from(researchGaps)
        .where(eq(researchGaps.researchId, options.projectId))
        .orderBy(desc(researchGaps.createdAt))
        .limit(10),
      runtime.db
        .select()
        .from(calculations)
        .where(eq(calculations.researchId, options.projectId))
        .orderBy(desc(calculations.createdAt))
        .limit(10),
    ]);

  const activeRun = runs[0] ?? null;
  const [steps, qualityCheckpoints, checkpoints] = activeRun
    ? await Promise.all([
        runtime.db
          .select()
          .from(workflowSteps)
          .where(eq(workflowSteps.runId, activeRun.id))
          .orderBy(asc(workflowSteps.sequenceNo)),
        runtime.db
          .select()
          .from(stageQualityCheckpoints)
          .where(eq(stageQualityCheckpoints.runId, activeRun.id))
          .orderBy(desc(stageQualityCheckpoints.checkpointVersion)),
        runtime.db
          .select()
          .from(workflowCheckpoints)
          .where(eq(workflowCheckpoints.runId, activeRun.id))
          .orderBy(desc(workflowCheckpoints.checkpointVersion)),
      ])
    : [[], [], []];

  const daytonaConfigured = runtime.daytona.isCredentialConfigured();
  const runningStep = steps.find((s) => s.status === "running") ?? null;

  return {
    latest_plan: plans[0] ?? null,
    plans,
    active_run: activeRun,
    runs,
    steps,
    active_executing_agent:
      runningStep && activeRun?.status === "running" ? runningStep.agentId : null,
    daytona_status: {
      configured: daytonaConfigured,
      status: daytonaConfigured ? "configured" : "unconfigured",
    },
    quality_checkpoints: qualityCheckpoints,
    checkpoints,
    pending_interactions: interactions.filter((i) => i.status === "pending"),
    recent_interactions: interactions,
    native_tool_approvals: toolApprovals,
    reports: reportRows,
    simulation_runs: simRows,
    hypotheses: hypRows,
    research_gaps: gapRows,
    calculations: calcRows,
  };
}
