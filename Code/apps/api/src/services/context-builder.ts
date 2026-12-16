import { and, desc, eq } from "drizzle-orm";
import {
  conversationMessages,
  conversationThreads,
  memorySummaries,
  projects,
  researchPlans,
  workflowCheckpoints,
  workflowRuns,
} from "@genesis/database";
import { GENESIS_AGENT_SPEC_CATALOG, type AgentId } from "@genesis/contracts";
import type { Stage2Runtime } from "../runtime.js";
import { recallResearchDecisions, searchProjectMemory } from "./memory-service.js";
import { resolveAndAuthorizeProjectAccess } from "./rbac.js";
import { searchHybridRetrieval } from "./retrieval-knowledge.js";

export interface AssembledAgentContext {
  agentId: AgentId;
  contextBudgetTokens: number;
  estimatedTokens: number;
  approvedPlanVersion: number;
  checkpointId: string | null;
  relevantMemoryRefs: string[];
  sourceRefs: string[];
  promptContextBlock: string;
  sections: {
    objective: string;
    planSummary: string | null;
    decisionsSummary: string;
    conversationSummary: string;
    memoryHits: Array<{ memory_ref: string; category: string; summary: string; verification_status: string }>;
    chunkHits: Array<{ source_artifact_ref: string; locator_label: string; snippet: string; score: number }>;
  };
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Pre-turn ContextAssembler: gathers bounded project state, rolling conversation summaries,
 * deterministic research decisions, semantic memory hits, and hybrid chunk references
 * BEFORE acquiring the TrueForge local-model turn lease (zero deadlock).
 */
export async function assemblePreTurnContext(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    agentId: AgentId;
    objective: string;
    query?: string;
    runId?: string;
    threadId?: string;
    requestId?: string;
  },
): Promise<AssembledAgentContext> {
  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "view_project",
    requestId: options.requestId,
  });

  const spec = GENESIS_AGENT_SPEC_CATALOG[options.agentId];
  // Cap working context strictly below the configured model context budget so output tokens fit cleanly
  const targetChars = Math.max(2000, Math.floor(spec.contextBudgetTokens * 0.55) * 4);

  const [projectRows, runRows, approvedPlans] = await Promise.all([
    runtime.db.select().from(projects).where(eq(projects.id, options.projectId)).limit(1),
    options.runId
      ? runtime.db
          .select()
          .from(workflowRuns)
          .where(and(eq(workflowRuns.id, options.runId), eq(workflowRuns.researchId, options.projectId)))
          .limit(1)
      : Promise.resolve([]),
    runtime.db
      .select()
      .from(researchPlans)
      .where(and(eq(researchPlans.researchId, options.projectId), eq(researchPlans.status, "approved")))
      .orderBy(desc(researchPlans.version))
      .limit(1),
  ]);

  const project = projectRows[0];
  const approvedPlan = approvedPlans[0] ?? null;
  const latestCheckpointRows = options.runId
    ? await runtime.db
        .select()
        .from(workflowCheckpoints)
        .where(
          and(
            eq(workflowCheckpoints.runId, options.runId),
            eq(workflowCheckpoints.researchId, options.projectId),
          ),
        )
        .orderBy(desc(workflowCheckpoints.checkpointVersion))
        .limit(1)
    : [];

  const decisions = await recallResearchDecisions(runtime.db, {
    userId: options.userId,
    projectId: options.projectId,
    limit: 6,
    requestId: options.requestId,
  });

  const threadRows = options.threadId
    ? await runtime.db
        .select()
        .from(conversationThreads)
        .where(
          and(
            eq(conversationThreads.id, options.threadId),
            eq(conversationThreads.researchId, options.projectId),
          ),
        )
        .limit(1)
    : await runtime.db
        .select()
        .from(conversationThreads)
        .where(eq(conversationThreads.researchId, options.projectId))
        .orderBy(desc(conversationThreads.updatedAt))
        .limit(1);

  const thread = threadRows[0] ?? null;
  const recentMsgs = thread
    ? await runtime.db
        .select()
        .from(conversationMessages)
        .where(
          and(
            eq(conversationMessages.threadId, thread.id),
            eq(conversationMessages.researchId, options.projectId),
          ),
        )
        .orderBy(desc(conversationMessages.sequenceNo))
        .limit(6)
    : [];

  const latestSummary = thread
    ? await runtime.db
        .select()
        .from(memorySummaries)
        .where(and(eq(memorySummaries.scopeType, "thread"), eq(memorySummaries.scopeId, thread.id)))
        .orderBy(desc(memorySummaries.version))
        .limit(1)
    : [];

  const searchQuery = (options.query ?? options.objective).trim().slice(0, 500);
  const memSearch = searchQuery
    ? await searchProjectMemory(runtime, {
        userId: options.userId,
        projectId: options.projectId,
        query: searchQuery,
        includeUniversal: true,
        limit: 5,
        requestId: options.requestId,
      }).catch(() => ({ matches: [] as Array<Record<string, unknown>> }))
    : { matches: [] as Array<Record<string, unknown>> };

  const chunkSearch = searchQuery
    ? await searchHybridRetrieval(runtime, {
        userId: options.userId,
        projectId: options.projectId,
        input: {
          query: searchQuery,
          scope: "both",
          limit: 4,
          min_score: 0.01,
          verified_only: false,
        },
        requestId: options.requestId,
      }).catch(() => ({ matches: [] }))
    : { matches: [] };

  const planSummary = approvedPlan
    ? `Approved Plan v${approvedPlan.version} (${(approvedPlan.planJson?.title as string | undefined) ?? approvedPlan.objectiveSnapshot.slice(0, 80)}): ${JSON.stringify(approvedPlan.planJson).slice(0, 900)}`
    : null;

  const decisionsSummary = [
    `Approved Plan Version: ${decisions.approved_plan_version ?? 0}`,
    decisions.human_decisions
      .slice(0, 3)
      .map((d) => `- Human [${d.interaction_type}:${d.status}]: ${String(d.question).slice(0, 140)}`)
      .join("\n"),
    decisions.quality_checkpoints
      .slice(0, 3)
      .map((c) => `- Quality[${c.stage_key}:${c.completeness_status}]: ${c.summary.slice(0, 140)}`)
      .join("\n"),
  ]
    .filter(Boolean)
    .join("\n");

  const conversationSummary = [
    latestSummary[0] ? `Rolling Summary (v${latestSummary[0].version}): ${latestSummary[0].content.slice(0, 600)}` : "",
    recentMsgs
      .slice()
      .reverse()
      .map((m) => `${m.role}: ${m.content.slice(0, 220)}`)
      .join("\n"),
  ]
    .filter(Boolean)
    .join("\n");

  const memoryHits = memSearch.matches.map((m) => ({
    memory_ref: String(m.memory_ref ?? `memory://${String(m.id)}`),
    category: String(m.category ?? "research"),
    summary: String(m.summary ?? "").slice(0, 260),
    verification_status: String(m.verification_status ?? "candidate"),
  }));

  const chunkHits = chunkSearch.matches.map((c) => ({
    source_artifact_ref: c.source_artifact_ref,
    locator_label: c.locator_label,
    snippet: c.content_text.slice(0, 350),
    score: c.score,
  }));

  const rawBlock = [
    `PROJECT: ${project?.title ?? options.projectId} (${project?.researchDomain ?? "general"})`,
    `OBJECTIVE: ${options.objective}`,
    runRows[0] ? `RUN_STATE: ${runRows[0].status} | STAGE: ${runRows[0].currentStage}` : "",
    planSummary ? `PLAN:\n${planSummary}` : "",
    decisionsSummary ? `DECISIONS & CHECKPOINTS:\n${decisionsSummary}` : "",
    conversationSummary ? `RECENT CONVERSATION:\n${conversationSummary}` : "",
    memoryHits.length > 0
      ? `MEMORY ITEMS:\n${memoryHits.map((m) => `- [${m.memory_ref}|${m.category}|${m.verification_status}] ${m.summary}`).join("\n")}`
      : "",
    chunkHits.length > 0
      ? `KNOWLEDGE RETRIEVAL:\n${chunkHits.map((c) => `- [${c.source_artifact_ref}#${c.locator_label}] ${c.snippet}`).join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const promptContextBlock =
    rawBlock.length > targetChars ? `${rawBlock.slice(0, targetChars)}\n...[context budgeted]` : rawBlock;

  return {
    agentId: options.agentId,
    contextBudgetTokens: spec.contextBudgetTokens,
    estimatedTokens: estimateTokens(promptContextBlock),
    approvedPlanVersion: approvedPlan?.version ?? runRows[0]?.approvedPlanVersion ?? 0,
    checkpointId: latestCheckpointRows[0]?.id ?? runRows[0]?.latestCheckpointId ?? null,
    relevantMemoryRefs: memoryHits.map((m) => m.memory_ref),
    sourceRefs: Array.from(new Set(chunkHits.map((c) => c.source_artifact_ref))),
    promptContextBlock,
    sections: {
      objective: options.objective,
      planSummary,
      decisionsSummary,
      conversationSummary,
      memoryHits,
      chunkHits,
    },
  };
}
