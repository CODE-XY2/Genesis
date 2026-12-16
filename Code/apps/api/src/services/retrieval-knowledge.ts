import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  auditEvents,
  contentChunks,
  knowledgePromotionEvents,
  memoryAccessLogs,
  researchSources,
  sourceVerifications,
  verifiedChunks,
  verifiedDocuments,
  verifiedSources,
  knowledgeEmbeddings,
  type GenesisDb,
} from "@genesis/database";
import {
  CONTRACT_SCHEMA_VERSION,
  type ExternalSourceProvider,
  type HybridRetrievalMatch,
  type HybridRetrievalQuery,
  type PromoteUniversalKnowledgeRequest,
  type VerifySourceRequest,
} from "@genesis/contracts";
import { sha256Hex } from "@genesis/shared";
import { emitProjectEventTx } from "../events/outbox.js";
import { conflictError, notFoundError, validationError } from "../lib/errors.js";
import type { Stage2Runtime } from "../runtime.js";
import { recordAuditEvent } from "./audit.js";
import { searchExternalSources } from "./external-sources.js";
import { ensureActiveEmbeddingProfile } from "./ingestion.js";
import { resolveAndAuthorizeProjectAccess, withAuthorizedProjectTx } from "./rbac.js";

const BLOCKED_PROMOTION_LICENSES = [
  "proprietary",
  "private",
  "confidential",
  "restricted",
  "all-rights-reserved",
  "internal-only",
];

function toPgVectorLiteral(vec: number[]): string {
  return `[${vec.map((v) => (Number.isFinite(v) ? v : 0)).join(",")}]`;
}

/**
 * Project-scoped + opt-in Universal Knowledge hybrid retrieval (lexical tsvector + 1024-dim pgvector).
 * Enforces RBAC permission & RLS project isolation BEFORE exposing any result.
 */
export async function searchHybridRetrieval(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    input: HybridRetrievalQuery;
    requestId?: string;
  },
): Promise<{
  query: string;
  embeddingModel: string;
  embeddingDimension: number;
  matches: HybridRetrievalMatch[];
}> {
  const q = options.input.query.trim();
  if (!q) throw validationError("Retrieval query must not be empty.");

  // Check project access first (never leak unauthorized research data)
  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "view_outputs",
    requestId: options.requestId,
  });

  // Always embed search query through GlobalInferenceScheduler (C-06, C-10)
  const profile = await ensureActiveEmbeddingProfile(runtime, options.projectId);
  const qEmb = await runtime.inferenceScheduler.embedTextSerialized({
    ollamaBaseUrl: runtime.env.OLLAMA_BASE_URL,
    modelTag: profile.modelTag,
    input: q,
    projectId: options.projectId,
  });
  const vecLit = toPgVectorLiteral(qEmb.vector);

  const matches: HybridRetrievalMatch[] = [];

  if (options.input.scope === "project" || options.input.scope === "both") {
    const rows = await withAuthorizedProjectTx(
      runtime.db,
      {
        userId: options.userId,
        projectId: options.projectId,
        requiredPermission: "view_outputs",
        requestId: options.requestId,
      },
      async (tx) => {
        const res = await tx.execute(sql`
          SELECT
            c.id AS chunk_id,
            c.research_id,
            c.source_id,
            c.artifact_id,
            c.content_text,
            c.locator_label,
            c.locator_json,
            c.extraction_version,
            COALESCE(rs.source_type, 'artifact') AS source_type,
            COALESCE(
              (SELECT sv.status FROM research.source_verifications sv
               WHERE sv.source_id = c.source_id ORDER BY sv.verified_at DESC LIMIT 1),
              'project_private'
            ) AS verification_status,
            GREATEST(
              COALESCE(ts_rank_cd(to_tsvector('english', c.content_text), plainto_tsquery('english', ${q})), 0),
              CASE WHEN c.content_text ILIKE ${`%${q}%`} THEN 0.25 ELSE 0 END
            ) AS lexical_score,
            COALESCE(1 - (e.embedding <=> ${vecLit}::vector), 0) AS vector_score,
            mep.model_tag AS model_profile
          FROM research.content_chunks c
          LEFT JOIN research.content_chunk_embeddings e ON e.chunk_id = c.id AND e.embedding_profile_id = ${profile.id}
          LEFT JOIN orchestration.memory_embedding_profiles mep ON mep.id = e.embedding_profile_id
          LEFT JOIN research.research_sources rs ON rs.id = c.source_id
          WHERE c.research_id = ${options.projectId}
          ORDER BY (
            0.35 * LEAST(1.0, GREATEST(
              COALESCE(ts_rank_cd(to_tsvector('english', c.content_text), plainto_tsquery('english', ${q})), 0),
              CASE WHEN c.content_text ILIKE ${`%${q}%`} THEN 0.25 ELSE 0 END
            )) +
            0.65 * GREATEST(0, COALESCE(1 - (e.embedding <=> ${vecLit}::vector), 0))
          ) DESC
          LIMIT ${options.input.limit * 2}
        `);
        return res.rows as Array<Record<string, unknown>>;
      },
    );

    for (const r of rows) {
      const sourceType = String(r.source_type ?? "artifact");
      const verStatus = String(r.verification_status ?? "project_private");
      if (options.input.source_types && options.input.source_types.length > 0) {
        if (!options.input.source_types.includes(sourceType)) continue;
      }
      if (options.input.verified_only && verStatus !== "verified") continue;

      const lex = Math.min(1, Math.max(0, Number(r.lexical_score ?? 0)));
      const vec = Math.max(0, Number(r.vector_score ?? 0));
      const score = Number((0.35 * lex + 0.65 * vec).toFixed(4));
      if (score < options.input.min_score) continue;

      const artifactId = typeof r.artifact_id === "string" ? r.artifact_id : null;
      const sourceId = typeof r.source_id === "string" ? r.source_id : null;
      matches.push({
        scope: "project",
        chunk_id: String(r.chunk_id),
        research_id: String(r.research_id),
        source_id: sourceId,
        artifact_id: artifactId,
        source_artifact_ref: artifactId ? `artifact://${artifactId}` : `source://${sourceId ?? r.chunk_id}`,
        locator_label: String(r.locator_label ?? "Section"),
        locator: (r.locator_json as Record<string, unknown>) ?? {},
        content_text: String(r.content_text),
        score,
        lexical_score: Number(lex.toFixed(4)),
        vector_score: Number(vec.toFixed(4)),
        verification_status: verStatus,
        model_profile: typeof r.model_profile === "string" ? r.model_profile : profile.modelTag,
        extraction_version: Number(r.extraction_version ?? 1),
      });
    }
  }

  if (options.input.scope === "universal" || options.input.scope === "both") {
    const uRows = await runtime.db.execute(sql`
      SELECT
        vc.id AS chunk_id,
        vs.id AS source_id,
        vs.source_type,
        vs.verification_status,
        vc.content_text,
        vc.locator_json,
        GREATEST(
          COALESCE(ts_rank_cd(to_tsvector('english', vc.content_text), plainto_tsquery('english', ${q})), 0),
          CASE WHEN vc.content_text ILIKE ${`%${q}%`} THEN 0.25 ELSE 0 END
        ) AS lexical_score,
        COALESCE(1 - (ke.embedding <=> ${vecLit}::vector), 0) AS vector_score,
        mep.model_tag AS model_profile
      FROM knowledge.verified_chunks vc
      INNER JOIN knowledge.verified_documents vd ON vd.id = vc.verified_document_id
      INNER JOIN knowledge.verified_sources vs ON vs.id = vd.verified_source_id
      LEFT JOIN knowledge.knowledge_embeddings ke ON ke.verified_chunk_id = vc.id AND ke.embedding_profile_id = ${profile.id}
      LEFT JOIN orchestration.memory_embedding_profiles mep ON mep.id = ke.embedding_profile_id
      WHERE vs.verification_status = 'verified'
      ORDER BY (
        0.35 * LEAST(1.0, GREATEST(
          COALESCE(ts_rank_cd(to_tsvector('english', vc.content_text), plainto_tsquery('english', ${q})), 0),
          CASE WHEN vc.content_text ILIKE ${`%${q}%`} THEN 0.25 ELSE 0 END
        )) +
        0.65 * GREATEST(0, COALESCE(1 - (ke.embedding <=> ${vecLit}::vector), 0))
      ) DESC
      LIMIT ${options.input.limit}
    `);

    for (const r of uRows.rows as Array<Record<string, unknown>>) {
      const lex = Math.min(1, Math.max(0, Number(r.lexical_score ?? 0)));
      const vec = Math.max(0, Number(r.vector_score ?? 0));
      const score = Number((0.35 * lex + 0.65 * vec).toFixed(4));
      if (score < options.input.min_score) continue;
      const loc = (r.locator_json as Record<string, unknown>) ?? {};
      matches.push({
        scope: "universal",
        chunk_id: String(r.chunk_id),
        research_id: null,
        source_id: String(r.source_id),
        artifact_id: null,
        source_artifact_ref: `knowledge://${r.source_id}`,
        locator_label: typeof loc.label === "string" ? loc.label : "Universal Knowledge",
        locator: loc,
        content_text: String(r.content_text),
        score,
        lexical_score: Number(lex.toFixed(4)),
        vector_score: Number(vec.toFixed(4)),
        verification_status: String(r.verification_status),
        model_profile: typeof r.model_profile === "string" ? r.model_profile : profile.modelTag,
        extraction_version: 1,
      });
    }
  }

  matches.sort((a, b) => b.score - a.score);
  const sliced = matches.slice(0, options.input.limit);

  await runtime.db.insert(memoryAccessLogs).values({
    actor: `user:${options.userId}`,
    userId: options.userId,
    researchId: options.projectId,
    queryRef: `${options.input.scope}:${q.slice(0, 80)}`,
    resultCount: sliced.length,
    accessDecision: "allow",
  });

  return {
    query: q,
    embeddingModel: profile.modelTag,
    embeddingDimension: profile.dimension,
    matches: sliced,
  };
}

export async function searchAndPersistExternalSources(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    query: string;
    providers: ExternalSourceProvider[];
    limitPerProvider: number;
    persistResults: boolean;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "upload_sources",
    requestId: options.requestId,
  });

  const searchOut = await searchExternalSources(
    options.query,
    options.providers,
    options.limitPerProvider,
    {
      parallelApiKey: runtime.env.PARALLEL_API_KEY,
      openAlexApiKey: runtime.env.OPENALEX_API_KEY,
      semanticScholarApiKey: runtime.env.SEMANTIC_SCHOLAR_API_KEY,
      crossrefMailto: runtime.env.CROSSREF_MAILTO,
    },
  );

  const persistedIds: string[] = [];
  if (options.persistResults && searchOut.results.length > 0) {
    await runtime.db.transaction(async (tx) => {
      for (const item of searchOut.results) {
        const [inserted] = await tx
          .insert(researchSources)
          .values({
            researchId: options.projectId,
            sourceType: item.provider,
            canonicalUrl: item.url ?? null,
            doi: item.doi ?? null,
            title: item.title,
            authorsJson: item.authors,
            publisher: item.venue ?? null,
            publishedAt: item.published_at ?? null,
            abstract: item.abstract ?? null,
            venue: item.venue ?? null,
            licenseMetadata: item.license_metadata,
            metadataJson: {
              citation_count: item.citation_count ?? null,
              is_open_access: item.is_open_access ?? null,
              access_availability: item.access_availability,
              provenance: item.provenance,
            },
          })
          .returning({ id: researchSources.id });
        if (inserted) persistedIds.push(inserted.id);
      }

      await recordAuditEvent(tx, {
        actorUserId: options.userId,
        projectId: options.projectId,
        category: "source_discovery",
        action: "sources.discovered",
        targetType: "project",
        targetId: options.projectId,
        decision: "allow",
        requestId: options.requestId,
        metadata: {
          providers: options.providers,
          persistedCount: persistedIds.length,
        },
      });
    });
  }

  return {
    ...searchOut,
    persistedSourceIds: persistedIds,
  };
}

export async function listProjectSources(
  db: GenesisDb,
  options: { userId: string; projectId: string; requestId?: string },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "view_outputs",
    requestId: options.requestId,
  });

  const rows = await db
    .select()
    .from(researchSources)
    .where(eq(researchSources.researchId, options.projectId))
    .orderBy(desc(researchSources.retrievedAt))
    .limit(100);

  if (rows.length === 0) return [];
  const sourceIds = rows.map((r) => r.id);
  const verifications = await db
    .select()
    .from(sourceVerifications)
    .where(inArray(sourceVerifications.sourceId, sourceIds))
    .orderBy(desc(sourceVerifications.verifiedAt));

  const latestBySource = new Map<string, (typeof verifications)[number]>();
  for (const v of verifications) {
    if (!latestBySource.has(v.sourceId)) latestBySource.set(v.sourceId, v);
  }

  return rows.map((r) => ({
    ...r,
    latestVerification: latestBySource.get(r.id) ?? null,
  }));
}

export async function verifyProjectSource(
  db: GenesisDb,
  options: {
    userId: string;
    projectId: string;
    sourceId: string;
    input: VerifySourceRequest;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "upload_sources",
    requestId: options.requestId,
  });

  const srcRows = await db
    .select()
    .from(researchSources)
    .where(and(eq(researchSources.id, options.sourceId), eq(researchSources.researchId, options.projectId)))
    .limit(1);
  const source = srcRows[0];
  if (!source) throw notFoundError("Research source not found in project.");

  return db.transaction(async (tx) => {
    const [ver] = await tx
      .insert(sourceVerifications)
      .values({
        sourceId: source.id,
        researchId: options.projectId,
        checker: `user:${options.userId}`,
        status: options.input.status,
        checksJson: {
          license_spdx: options.input.license_spdx ?? null,
          reusable_public: options.input.reusable_public,
          has_doi_or_url: Boolean(source.doi || source.canonicalUrl),
        },
        notes: options.input.notes ?? null,
      })
      .returning();

    if (options.input.license_spdx) {
      await tx
        .update(researchSources)
        .set({
          licenseMetadata: {
            ...source.licenseMetadata,
            spdx: options.input.license_spdx,
            reusable_public: options.input.reusable_public,
          },
        })
        .where(eq(researchSources.id, source.id));
    }

    await recordAuditEvent(tx, {
      actorUserId: options.userId,
      projectId: options.projectId,
      category: "knowledge",
      action: "source.verified",
      targetType: "research_source",
      targetId: source.id,
      decision: "allow",
      requestId: options.requestId,
      metadata: { status: options.input.status },
    });

    return ver!;
  });
}

/**
 * Stage 5.6 Universal Knowledge Promotion Gate:
 * Requires verified status, explicit reusable public license, permission, and logs audit/promotion events.
 * Explicitly blocks promotion of unverified claims, missing verification, or proprietary/private sources.
 */
export async function promoteSourceToUniversalKnowledge(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    projectId: string;
    input: PromoteUniversalKnowledgeRequest;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "approve_research_plan",
    requestId: options.requestId,
  });

  const srcRows = await runtime.db
    .select()
    .from(researchSources)
    .where(and(eq(researchSources.id, options.input.source_id), eq(researchSources.researchId, options.projectId)))
    .limit(1);
  const source = srcRows[0];
  if (!source) throw notFoundError("Research source not found in project.");

  if (source.sourceType === "note" || source.sourceType === "private_upload") {
    throw conflictError("Private researcher notes or unverified uploads cannot be promoted directly to Universal Knowledge.");
  }

  const normalizedLicense = options.input.license_spdx.trim().toLowerCase();
  if (BLOCKED_PROMOTION_LICENSES.some((b) => normalizedLicense.includes(b))) {
    throw validationError(`License '${options.input.license_spdx}' is not reusable for Universal Knowledge.`);
  }

  const latestVer = await runtime.db
    .select()
    .from(sourceVerifications)
    .where(and(eq(sourceVerifications.sourceId, source.id), eq(sourceVerifications.researchId, options.projectId)))
    .orderBy(desc(sourceVerifications.verifiedAt))
    .limit(1);

  if (!latestVer[0] || latestVer[0].status !== "verified") {
    throw conflictError("Source must pass human/verifier verification before Universal Knowledge promotion.");
  }

  const sourceChunks = await runtime.db
    .select()
    .from(contentChunks)
    .where(and(eq(contentChunks.sourceId, source.id), eq(contentChunks.researchId, options.projectId)))
    .orderBy(contentChunks.chunkIndex);

  const chunksToPromote =
    sourceChunks.length > 0
      ? sourceChunks.map((c) => ({
          text: c.contentText,
          locator: c.locatorJson,
          hash: c.contentHash,
        }))
      : [
          {
            text: `${source.title}\n${source.abstract ?? ""}`.trim(),
            locator: {
              url: source.canonicalUrl ?? undefined,
              label: source.doi ? `DOI:${source.doi}` : "Source Summary",
            },
            hash: sha256Hex(`${source.id}:${source.title}:${source.abstract ?? ""}`),
          },
        ];

  const docHash = sha256Hex(chunksToPromote.map((c) => c.hash).join(":"));
  const profile = await ensureActiveEmbeddingProfile(runtime, options.projectId);
  const emb = await runtime.inferenceScheduler.embedTextsBatchSerialized({
    ollamaBaseUrl: runtime.env.OLLAMA_BASE_URL,
    modelTag: profile.modelTag,
    inputs: chunksToPromote.map((c) => c.text),
    projectId: options.projectId,
  });

  return runtime.db.transaction(async (tx) => {
    const [vs] = await tx
      .insert(verifiedSources)
      .values({
        sourceType: source.sourceType,
        canonicalUrl: source.canonicalUrl,
        doi: source.doi,
        title: source.title,
        authorsJson: source.authorsJson,
        licenseMetadata: {
          ...source.licenseMetadata,
          spdx: options.input.license_spdx,
          reusable_public: true,
          promoted_from_project: options.projectId,
        },
        verificationStatus: "verified",
      })
      .returning();

    const [vd] = await tx
      .insert(verifiedDocuments)
      .values({
        verifiedSourceId: vs!.id,
        title: source.title,
        contentHash: docHash,
        metadataJson: {
          schema_version: CONTRACT_SCHEMA_VERSION,
          doi: source.doi,
          canonical_url: source.canonicalUrl,
          venue: source.venue,
          published_at: source.publishedAt,
          verifier: latestVer[0]!.checker,
        },
      })
      .returning();

    for (let i = 0; i < chunksToPromote.length; i += 1) {
      const c = chunksToPromote[i]!;
      const [vc] = await tx
        .insert(verifiedChunks)
        .values({
          verifiedDocumentId: vd!.id,
          chunkIndex: i,
          contentText: c.text,
          locatorJson: c.locator,
          contentHash: c.hash,
        })
        .returning();

      const vecLit = toPgVectorLiteral(emb.vectors[i]!);
      await tx.insert(knowledgeEmbeddings).values({
        verifiedChunkId: vc!.id,
        embeddingProfileId: profile.id,
        embedding: sql`${vecLit}::vector`,
      });
    }

    const [promo] = await tx
      .insert(knowledgePromotionEvents)
      .values({
        sourceProjectId: options.projectId,
        verifiedSourceId: vs!.id,
        promotedBy: options.userId,
        decisionNote: options.input.decision_note,
      })
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: options.userId,
      projectId: options.projectId,
      category: "knowledge",
      action: "knowledge.promoted",
      targetType: "verified_source",
      targetId: vs!.id,
      decision: "allow",
      requestId: options.requestId,
      metadata: {
        sourceId: source.id,
        licenseSpdx: options.input.license_spdx,
        docHash,
        chunkCount: chunksToPromote.length,
      },
    });

    await emitProjectEventTx(tx, {
      projectId: options.projectId,
      eventType: "knowledge.promoted",
      idempotencyKey: `knowledge-promoted-${promo!.id}`,
      payload: {
        verified_source_id: vs!.id,
        source_id: source.id,
        license_spdx: options.input.license_spdx,
      },
    });

    return {
      verifiedSource: vs!,
      verifiedDocument: vd!,
      promotionEvent: promo!,
      chunkCount: chunksToPromote.length,
      sourceHash: docHash,
    };
  });
}
