import crypto from "node:crypto";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import {
  conversationMessages,
  conversationThreads,
  humanInteractions,
  memoryAccessLogs,
  memoryEmbeddings,
  memoryFeedback,
  memoryItems,
  memoryLinks,
  memorySummaries,
  researchPlans,
  stageQualityCheckpoints,
  workflowCheckpoints,
  type GenesisDb,
} from "@genesis/database";
import type { AgentId, MemoryCategory } from "@genesis/contracts";
import { emitProjectEventTx } from "../events/outbox.js";
import { notFoundError, validationError } from "../lib/errors.js";
import type { Stage2Runtime } from "../runtime.js";
import { ensureActiveEmbeddingProfile } from "./ingestion.js";
import { resolveAndAuthorizeProjectAccess, withAuthorizedProjectTx } from "./rbac.js";

function toPgVectorLiteral(vec: number[]): string {
  return `[${vec.map((v) => (Number.isFinite(v) ? v : 0)).join(",")}]`;
}

export async function ensureProjectConversationThread(
  db: GenesisDb,
  options: { projectId: string; userId: string; title?: string },
) {
  const existing = await db
    .select()
    .from(conversationThreads)
    .where(and(eq(conversationThreads.researchId, options.projectId), eq(conversationThreads.status, "active")))
    .orderBy(desc(conversationThreads.createdAt))
    .limit(1);
  if (existing[0]) return existing[0];

  const [created] = await db
    .insert(conversationThreads)
    .values({
      userId: options.userId,
      researchId: options.projectId,
      title: options.title ?? "Genesis Primary Research Thread",
      status: "active",
    })
    .returning();
  return created!;
}

export async function listConversationMessagesForProject(
  db: GenesisDb,
  options: { userId: string; projectId: string; limit?: number; requestId?: string },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "view_project",
    requestId: options.requestId,
  });

  const threads = await db
    .select()
    .from(conversationThreads)
    .where(eq(conversationThreads.researchId, options.projectId))
    .orderBy(desc(conversationThreads.updatedAt))
    .limit(5);

  const thread = threads[0] ?? null;
  if (!thread) {
    return { thread: null, messages: [], summaries: [] };
  }

  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const messages = await db
    .select()
    .from(conversationMessages)
    .where(
      and(
        eq(conversationMessages.threadId, thread.id),
        eq(conversationMessages.researchId, options.projectId),
      ),
    )
    .orderBy(desc(conversationMessages.sequenceNo))
    .limit(limit);

  const summaries = await db
    .select()
    .from(memorySummaries)
    .where(and(eq(memorySummaries.scopeType, "thread"), eq(memorySummaries.scopeId, thread.id)))
    .orderBy(desc(memorySummaries.version))
    .limit(5);

  return {
    thread,
    messages: messages.reverse(),
    summaries,
  };
}

export async function appendConversationMessage(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    role: "user" | "assistant" | "system" | "tool";
    content: string;
    contentType?: string;
    artifactRefs?: string[];
    autoCompact?: boolean;
    useLocalModelSummary?: boolean;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "edit_research_prompt",
    requestId: options.requestId,
  });

  const cleanContent = options.content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!cleanContent) {
    throw validationError("Conversation message content cannot be empty.");
  }

  const inserted = await withAuthorizedProjectTx(
    runtime.db,
    {
      userId: options.userId,
      projectId: options.projectId,
      requiredPermission: "edit_research_prompt",
      requestId: options.requestId,
    },
    async (tx) => {
      const threadRows = await tx
        .select()
        .from(conversationThreads)
        .where(
          and(
            eq(conversationThreads.researchId, options.projectId),
            eq(conversationThreads.status, "active"),
          ),
        )
        .orderBy(desc(conversationThreads.createdAt))
        .limit(1);

      const thread =
        threadRows[0] ??
        (
          await tx
            .insert(conversationThreads)
            .values({
              userId: options.userId,
              researchId: options.projectId,
              title: "Genesis Primary Research Thread",
              status: "active",
            })
            .returning()
        )[0]!;

      const maxSeqRow = await tx
        .select({ maxSeq: sql<number>`COALESCE(MAX(${conversationMessages.sequenceNo}), 0)::int` })
        .from(conversationMessages)
        .where(eq(conversationMessages.threadId, thread.id));

      const nextSeq = (maxSeqRow[0]?.maxSeq ?? 0) + 1;
      const [msg] = await tx
        .insert(conversationMessages)
        .values({
          threadId: thread.id,
          researchId: options.projectId,
          sequenceNo: nextSeq,
          role: options.role,
          content: cleanContent,
          contentType: options.contentType ?? "text",
          artifactRefs: options.artifactRefs ?? [],
        })
        .returning();

      return { thread, message: msg! };
    },
  );

  // Trigger rolling conversation summary compaction every 10 messages (or when requested)
  if (
    options.autoCompact !== false &&
    inserted.message.sequenceNo % 10 === 0
  ) {
    await compactConversationThreadSummary(runtime, {
      userId: options.userId,
      projectId: options.projectId,
      threadId: inserted.thread.id,
      useLocalModel: options.useLocalModelSummary ?? false,
    }).catch(() => undefined);
  }

  return inserted;
}

export async function compactConversationThreadSummary(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    threadId: string;
    useLocalModel?: boolean;
  },
) {
  const msgs = await runtime.db
    .select()
    .from(conversationMessages)
    .where(
      and(
        eq(conversationMessages.threadId, options.threadId),
        eq(conversationMessages.researchId, options.projectId),
      ),
    )
    .orderBy(conversationMessages.sequenceNo)
    .limit(50);

  if (msgs.length === 0) return null;
  const minSeq = msgs[0]!.sequenceNo;
  const maxSeq = msgs[msgs.length - 1]!.sequenceNo;
  const rangeLabel = `${minSeq}-${maxSeq}`;

  let summaryText = msgs
    .slice(-10)
    .map((m) => `[${m.sequenceNo}:${m.role}] ${m.content.slice(0, 220)}`)
    .join("\n");

  if (options.useLocalModel && !runtime.inferenceScheduler.isInActiveInferenceLease()) {
    try {
      const llm = await runtime.inferenceScheduler.summarizeTextSerialized({
        ollamaBaseUrl: runtime.env.OLLAMA_BASE_URL,
        modelTag: "qwen3.5:4b",
        projectId: options.projectId,
        prompt: `Summarize the following project conversation messages cleanly (key questions, constraints, decisions, open items):\n\n${summaryText}`,
      });
      summaryText = llm.summary;
    } catch {
      // Deterministic fallback above remains intact
    }
  }

  const prev = await runtime.db
    .select({ maxVer: sql<number>`COALESCE(MAX(${memorySummaries.version}), 0)::int` })
    .from(memorySummaries)
    .where(and(eq(memorySummaries.scopeType, "thread"), eq(memorySummaries.scopeId, options.threadId)));

  const nextVer = (prev[0]?.maxVer ?? 0) + 1;
  const [created] = await runtime.db
    .insert(memorySummaries)
    .values({
      scopeType: "thread",
      scopeId: options.threadId,
      summaryType: "rolling_conversation",
      content: summaryText,
      sourceSequenceRange: rangeLabel,
      version: nextVer,
    })
    .returning();

  return created!;
}

export async function createMemoryItem(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string | null;
    category: MemoryCategory;
    summary: string;
    content: string;
    sourceRefs?: string[];
    confidence?: number;
    confidenceLevel?: "high" | "medium" | "low";
    originAgent?: AgentId;
    verifyImmediately?: boolean;
    generateEmbedding?: boolean;
    supersedesId?: string | null;
    version?: number;
    requestId?: string;
  },
) {
  if (options.projectId) {
    await resolveAndAuthorizeProjectAccess(runtime.db, {
      userId: options.userId,
      projectId: options.projectId,
      requiredPermission: "edit_research_prompt",
      requestId: options.requestId,
    });
  } else if (options.category !== "universal") {
    throw validationError("Non-universal memory items must be scoped to a research project.");
  }

  const verificationStatus = options.verifyImmediately ? "verified" : "candidate";

  const [item] = await runtime.db
    .insert(memoryItems)
    .values({
      ownerUserId: options.userId,
      researchId: options.category === "universal" ? null : options.projectId,
      category: options.category,
      summary: options.summary.trim(),
      content: options.content.trim(),
      sourceRefs: options.sourceRefs ?? [],
      confidence: options.confidence ?? 0.75,
      confidenceLevel: options.confidenceLevel ?? "medium",
      originAgent: options.originAgent ?? null,
      updatedBy: options.userId,
      verificationStatus,
      status: "active",
      version: options.version ?? 1,
      supersedesId: options.supersedesId ?? null,
    })
    .returning();

  // Embed outside active turn lease to guarantee zero deadlock
  if (
    options.generateEmbedding !== false &&
    !runtime.inferenceScheduler.isInActiveInferenceLease()
  ) {
    await embedSingleMemoryItem(runtime, item!.id, options.projectId, `${item!.summary}\n${item!.content}`).catch(
      () => undefined,
    );
  }

  if (options.projectId) {
    await runtime.db.transaction(async (tx) => {
      await emitProjectEventTx(tx, {
        projectId: options.projectId!,
        eventType: "memory.updated",
        idempotencyKey: `memory.created:${item!.id}`,
        payload: {
          memory_id: item!.id,
          category: item!.category,
          verification_status: item!.verificationStatus,
          version: item!.version,
        },
      });
    });
  }

  return item!;
}

export async function embedSingleMemoryItem(
  runtime: Stage2Runtime,
  memoryId: string,
  projectId: string | null,
  text: string,
) {
  if (runtime.inferenceScheduler.isInActiveInferenceLease()) {
    return null;
  }
  const profile = await ensureActiveEmbeddingProfile(runtime, projectId);
  const emb = await runtime.inferenceScheduler.embedTextSerialized({
    ollamaBaseUrl: runtime.env.OLLAMA_BASE_URL,
    modelTag: profile.modelTag,
    input: text.slice(0, 6000),
    projectId,
  });
  const vecLit = toPgVectorLiteral(emb.vector);
  await runtime.db.execute(sql`
    INSERT INTO orchestration.memory_embeddings (memory_id, embedding_profile_id, embedding)
    VALUES (${memoryId}, ${profile.id}, ${vecLit}::vector)
    ON CONFLICT (memory_id, embedding_profile_id)
    DO UPDATE SET embedding = EXCLUDED.embedding
  `);
  return { profileId: profile.id, dimension: emb.dimension };
}

export async function backfillMissingMemoryEmbeddings(
  runtime: Stage2Runtime,
  projectId: string,
) {
  if (runtime.inferenceScheduler.isInActiveInferenceLease()) return 0;
  const rows = await runtime.db.execute(sql`
    SELECT m.id, m.summary, m.content
    FROM orchestration.memory_items m
    LEFT JOIN orchestration.memory_embeddings e ON e.memory_id = m.id
    WHERE m.research_id = ${projectId}
      AND m.status = 'active'
      AND e.id IS NULL
    LIMIT 12
  `);
  const items = rows.rows as Array<{ id: string; summary: string; content: string }>;
  for (const r of items) {
    await embedSingleMemoryItem(runtime, r.id, projectId, `${r.summary}\n${r.content}`).catch(
      () => undefined,
    );
  }
  return items.length;
}

export async function correctMemoryItem(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    memoryId: string;
    feedbackType:
      | "factual_correction"
      | "clarification"
      | "superseded"
      | "contradiction"
      | "scope_refinement";
    correctionReason: string;
    correctedSummary?: string;
    correctedContent: string;
    sourceRefs?: string[];
    generateEmbedding?: boolean;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "edit_research_prompt",
    requestId: options.requestId,
  });

  const existing = await runtime.db
    .select()
    .from(memoryItems)
    .where(and(eq(memoryItems.id, options.memoryId), eq(memoryItems.researchId, options.projectId)))
    .limit(1);

  const prev = existing[0];
  if (!prev) {
    throw notFoundError("Target memory item not found in project scope.");
  }

  const nextVersion = prev.version + 1;
  const result = await withAuthorizedProjectTx(
    runtime.db,
    {
      userId: options.userId,
      projectId: options.projectId,
      requiredPermission: "edit_research_prompt",
      requestId: options.requestId,
    },
    async (tx) => {
      const [updatedPrev] = await tx
        .update(memoryItems)
        .set({
          status: "superseded",
          verificationStatus:
            options.feedbackType === "contradiction" ? "disputed" : "superseded",
          updatedBy: options.userId,
        })
        .where(eq(memoryItems.id, prev.id))
        .returning();

      const [nextItem] = await tx
        .insert(memoryItems)
        .values({
          ownerUserId: prev.ownerUserId ?? options.userId,
          researchId: prev.researchId,
          category: prev.category,
          summary: (options.correctedSummary ?? prev.summary).trim(),
          content: options.correctedContent.trim(),
          sourceRefs:
            options.sourceRefs && options.sourceRefs.length > 0
              ? options.sourceRefs
              : prev.sourceRefs,
          confidence: prev.confidence ?? 0.85,
          confidenceLevel: "high",
          originAgent: prev.originAgent,
          updatedBy: options.userId,
          verificationStatus:
            prev.verificationStatus === "verified" ? "verified" : "candidate",
          status: "active",
          version: nextVersion,
          supersedesId: prev.id,
        })
        .returning();

      await tx.insert(memoryLinks).values({
        fromMemoryId: nextItem!.id,
        toMemoryId: prev.id,
        relationshipType: "supersedes",
        provenanceJson: {
          feedback_type: options.feedbackType,
          reason: options.correctionReason,
          actor_user_id: options.userId,
        },
      });

      const [fb] = await tx
        .insert(memoryFeedback)
        .values({
          memoryId: prev.id,
          actorUserId: options.userId,
          feedbackType: options.feedbackType,
          correction: options.correctionReason,
          resultingAction: `superseded_by:${nextItem!.id}:v${nextVersion}`,
        })
        .returning();

      await emitProjectEventTx(tx, {
        projectId: options.projectId,
        eventType: "memory.updated",
        idempotencyKey: `memory.corrected:${prev.id}:v${nextVersion}`,
        payload: {
          previous_memory_id: prev.id,
          new_memory_id: nextItem!.id,
          version: nextVersion,
          feedback_type: options.feedbackType,
        },
      });

      return { previous: updatedPrev ?? prev, current: nextItem!, feedback: fb! };
    },
  );

  if (
    options.generateEmbedding !== false &&
    !runtime.inferenceScheduler.isInActiveInferenceLease()
  ) {
    await embedSingleMemoryItem(
      runtime,
      result.current.id,
      options.projectId,
      `${result.current.summary}\n${result.current.content}`,
    ).catch(() => undefined);
  }

  return result;
}

export async function recallResearchDecisions(
  db: GenesisDb,
  options: { userId: string; projectId: string; limit?: number; requestId?: string },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "view_project",
    requestId: options.requestId,
  });

  const limit = Math.min(Math.max(options.limit ?? 12, 1), 50);

  const [plans, qualityCps, interactions, decisions] = await Promise.all([
    db
      .select()
      .from(researchPlans)
      .where(eq(researchPlans.researchId, options.projectId))
      .orderBy(desc(researchPlans.version))
      .limit(5),
    db
      .select()
      .from(stageQualityCheckpoints)
      .where(eq(stageQualityCheckpoints.researchId, options.projectId))
      .orderBy(desc(stageQualityCheckpoints.createdAt))
      .limit(limit),
    db
      .select()
      .from(humanInteractions)
      .where(eq(humanInteractions.researchId, options.projectId))
      .orderBy(desc(humanInteractions.requestedAt))
      .limit(limit),
    db
      .select()
      .from(memoryItems)
      .where(
        and(
          eq(memoryItems.researchId, options.projectId),
          eq(memoryItems.status, "active"),
          inArray(memoryItems.category, ["research", "working"]),
        ),
      )
      .orderBy(desc(memoryItems.updatedAt))
      .limit(limit),
  ]);

  const approvedPlan = plans.find((p) => p.status === "approved") ?? null;

  return {
    approved_plan_version: approvedPlan?.version ?? null,
    plans: plans.map((p) => ({
      id: p.id,
      version: p.version,
      title: (p.planJson?.title as string | undefined) ?? p.objectiveSnapshot.slice(0, 120),
      status: p.status,
      approved_at: p.approvedAt?.toISOString() ?? null,
    })),
    quality_checkpoints: qualityCps.map((cp) => ({
      id: cp.id,
      run_id: cp.runId,
      stage_key: cp.stageKey,
      checkpoint_version: cp.checkpointVersion,
      completeness_status: cp.completenessStatus,
      evidence_adequacy: cp.evidenceAdequacy,
      recommended_action: cp.recommendedAction,
      confidence_score: cp.confidenceScore,
      summary: cp.summary,
    })),
    human_decisions: interactions.map((hi) => ({
      id: hi.id,
      interaction_type: hi.interactionType,
      status: hi.status,
      question:
        (hi.requestPayload?.question as string | undefined) ??
        (hi.requestPayload?.summary as string | undefined) ??
        hi.interactionType,
      decision_payload: hi.decisionPayload,
      responded_at: hi.respondedAt?.toISOString() ?? null,
    })),
    memory_decisions: decisions.map((m) => ({
      id: m.id,
      category: m.category,
      summary: m.summary,
      verification_status: m.verificationStatus,
      version: m.version,
      source_refs: m.sourceRefs,
    })),
  };
}

export async function searchProjectMemory(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    query: string;
    categories?: MemoryCategory[];
    includeUniversal?: boolean;
    includeSuperseded?: boolean;
    limit?: number;
    requestId?: string;
    skipEmbeddingIfActiveLease?: boolean;
  },
) {
  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "view_project",
    requestId: options.requestId,
  });

  const q = options.query.trim();
  const limit = Math.min(Math.max(options.limit ?? 10, 1), 40);
  const categories =
    options.categories && options.categories.length > 0
      ? options.categories
      : (["working", "conversation", "research"] as MemoryCategory[]);

  let vecLit: string | null = null;
  let searchMode: "hybrid_pgvector" | "lexical_active_lease" = "lexical_active_lease";

  const leaseActive = runtime.inferenceScheduler.isInActiveInferenceLease();
  if (q && !(options.skipEmbeddingIfActiveLease !== false && leaseActive)) {
    try {
      const profile = await ensureActiveEmbeddingProfile(runtime, options.projectId);
      const qEmb = await runtime.inferenceScheduler.embedTextSerialized({
        ollamaBaseUrl: runtime.env.OLLAMA_BASE_URL,
        modelTag: profile.modelTag,
        input: q,
        projectId: options.projectId,
      });
      vecLit = toPgVectorLiteral(qEmb.vector);
      searchMode = "hybrid_pgvector";
    } catch {
      searchMode = "lexical_active_lease";
    }
  }

  const scopeClause = options.includeUniversal
    ? sql`(m.research_id = ${options.projectId} OR (m.research_id IS NULL AND m.category = 'universal'))`
    : sql`m.research_id = ${options.projectId}`;

  const statusClause = options.includeSuperseded
    ? sql`1=1`
    : sql`m.status = 'active'`;

  const catList = categories.map((c) => `'${c}'`).join(",");
  const catSql = sql.raw(`m.category IN (${catList})`);

  const rows = vecLit
    ? await runtime.db.execute(sql`
        SELECT
          m.id,
          m.research_id,
          m.category,
          m.summary,
          m.content,
          m.source_refs,
          m.confidence,
          m.confidence_level,
          m.verification_status,
          m.status,
          m.version,
          m.supersedes_id,
          m.created_at,
          GREATEST(
            COALESCE(ts_rank_cd(to_tsvector('english', coalesce(m.summary, '') || ' ' || coalesce(m.content, '')), plainto_tsquery('english', ${q})), 0),
            CASE WHEN (m.summary || ' ' || m.content) ILIKE ${`%${q}%`} THEN 0.25 ELSE 0 END
          ) AS lexical_score,
          COALESCE(1 - (me.embedding <=> ${vecLit}::vector), 0) AS vector_score
        FROM orchestration.memory_items m
        LEFT JOIN orchestration.memory_embeddings me ON me.memory_id = m.id
        WHERE ${scopeClause}
          AND ${statusClause}
          AND ${catSql}
        ORDER BY (
          0.35 * LEAST(1.0, GREATEST(
            COALESCE(ts_rank_cd(to_tsvector('english', coalesce(m.summary, '') || ' ' || coalesce(m.content, '')), plainto_tsquery('english', ${q})), 0),
            CASE WHEN (m.summary || ' ' || m.content) ILIKE ${`%${q}%`} THEN 0.25 ELSE 0 END
          )) +
          0.65 * GREATEST(0, COALESCE(1 - (me.embedding <=> ${vecLit}::vector), 0))
        ) DESC,
        m.updated_at DESC
        LIMIT ${limit}
      `)
    : await runtime.db.execute(sql`
        SELECT
          m.id,
          m.research_id,
          m.category,
          m.summary,
          m.content,
          m.source_refs,
          m.confidence,
          m.confidence_level,
          m.verification_status,
          m.status,
          m.version,
          m.supersedes_id,
          m.created_at,
          GREATEST(
            COALESCE(ts_rank_cd(to_tsvector('english', coalesce(m.summary, '') || ' ' || coalesce(m.content, '')), plainto_tsquery('english', ${q})), 0),
            CASE WHEN (m.summary || ' ' || m.content) ILIKE ${`%${q}%`} THEN 0.35 ELSE 0 END
          ) AS lexical_score,
          0.0 AS vector_score
        FROM orchestration.memory_items m
        WHERE ${scopeClause}
          AND ${statusClause}
          AND ${catSql}
        ORDER BY lexical_score DESC, m.updated_at DESC
        LIMIT ${limit}
      `);

  const matches = (rows.rows as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    memory_ref: `memory://${String(r.id)}`,
    research_id: r.research_id ? String(r.research_id) : null,
    category: String(r.category),
    summary: String(r.summary),
    content: String(r.content),
    source_refs: (Array.isArray(r.source_refs) ? r.source_refs : []) as string[],
    confidence: r.confidence !== null && r.confidence !== undefined ? Number(r.confidence) : null,
    confidence_level: String(r.confidence_level ?? "medium"),
    verification_status: String(r.verification_status),
    status: String(r.status),
    version: Number(r.version ?? 1),
    supersedes_id: r.supersedes_id ? String(r.supersedes_id) : null,
    lexical_score: Number(Number(r.lexical_score ?? 0).toFixed(4)),
    vector_score: Number(Number(r.vector_score ?? 0).toFixed(4)),
  }));

  await runtime.db
    .insert(memoryAccessLogs)
    .values({
      actor: `user:${options.userId}`,
      userId: options.userId,
      researchId: options.projectId,
      queryRef: q.slice(0, 120) || "project_memory_search",
      resultCount: matches.length,
      accessDecision: `allow:${searchMode}`,
    })
    .catch(() => undefined);

  return {
    query: q,
    search_mode: searchMode,
    matches,
  };
}

export async function listProjectMemoryItems(
  db: GenesisDb,
  options: {
    userId: string;
    projectId: string;
    category?: MemoryCategory;
    includeSuperseded?: boolean;
    limit?: number;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "view_project",
    requestId: options.requestId,
  });

  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const filters = [
    or(
      eq(memoryItems.researchId, options.projectId),
      options.category === "universal" ? sql`${memoryItems.researchId} IS NULL AND ${memoryItems.category} = 'universal'` : sql`false`,
    ),
  ];
  if (options.category) {
    filters.push(eq(memoryItems.category, options.category));
  }
  if (!options.includeSuperseded) {
    filters.push(eq(memoryItems.status, "active"));
  }

  const items = await db
    .select()
    .from(memoryItems)
    .where(and(...filters))
    .orderBy(desc(memoryItems.updatedAt))
    .limit(limit);

  const itemIds = items.map((i) => i.id);
  const feedbacks =
    itemIds.length > 0
      ? await db
          .select()
          .from(memoryFeedback)
          .where(inArray(memoryFeedback.memoryId, itemIds))
          .orderBy(desc(memoryFeedback.createdAt))
      : [];

  return { items, feedbacks };
}

export function newMemoryRunId(): string {
  return crypto.randomUUID();
}
