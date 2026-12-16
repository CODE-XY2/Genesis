import { and, desc, eq, isNull, sql } from "drizzle-orm";
import {
  artifactExtractions,
  artifacts,
  audioTranscripts,
  contentChunkEmbeddings,
  contentChunks,
  memoryEmbeddingProfiles,
  researchInputs,
  researchSources,
  type GenesisDb,
} from "@genesis/database";
import type { ExtractedTextBlock, UpdateAudioTranscriptRequest } from "@genesis/contracts";
import { buildProjectScopedStorageKey } from "@genesis/shared";
import { emitProjectEventTx } from "../events/outbox.js";
import { notFoundError, validationError } from "../lib/errors.js";
import type { Stage2Runtime } from "../runtime.js";
import { recordAuditEvent } from "./audit.js";
import { buildStructuralChunks } from "./chunker.js";
import { resolveAndAuthorizeProjectAccess } from "./rbac.js";
import { safePublicFetch } from "./ssrf-fetch.js";

const EXTRACTION_VERSION = 1;
const EXPECTED_EMBEDDING_DIMENSION = 1024;

export async function ensureActiveEmbeddingProfile(
  runtime: Stage2Runtime,
  projectId?: string | null,
): Promise<{ id: string; modelTag: string; dimension: number }> {
  const modelTag = runtime.env.OLLAMA_EMBEDDING_MODEL;
  const existing = await runtime.db
    .select()
    .from(memoryEmbeddingProfiles)
    .where(and(eq(memoryEmbeddingProfiles.modelTag, modelTag), eq(memoryEmbeddingProfiles.active, true)))
    .limit(1);

  if (existing[0]) {
    if (existing[0].dimension !== EXPECTED_EMBEDDING_DIMENSION) {
      throw new Error(
        `Configured embedding profile dimension (${existing[0].dimension}) mismatches pgvector schema (${EXPECTED_EMBEDDING_DIMENSION}).`,
      );
    }
    return {
      id: existing[0].id,
      modelTag: existing[0].modelTag,
      dimension: existing[0].dimension,
    };
  }

  // Probe live Ollama model inside global single-inference scheduler to verify exact output dimension
  const probe = await runtime.inferenceScheduler.embedTextSerialized({
    ollamaBaseUrl: runtime.env.OLLAMA_BASE_URL,
    modelTag,
    input: "Genesis Research Lab 1024-dimension embedding verification probe.",
    projectId: projectId ?? null,
  });

  if (probe.dimension !== EXPECTED_EMBEDDING_DIMENSION) {
    throw new Error(
      `Live Ollama model ${modelTag} returned ${probe.dimension} dims, expected ${EXPECTED_EMBEDDING_DIMENSION}.`,
    );
  }

  const [created] = await runtime.db
    .insert(memoryEmbeddingProfiles)
    .values({
      provider: "ollama-local",
      modelTag,
      dimension: probe.dimension,
      distanceMetric: "cosine",
      modelRevision: probe.model,
      active: true,
    })
    .returning();

  return {
    id: created!.id,
    modelTag: created!.modelTag,
    dimension: created!.dimension,
  };
}

function toPgVectorLiteral(vec: number[]): string {
  return `[${vec.map((v) => (Number.isFinite(v) ? v : 0)).join(",")}]`;
}

async function indexBlocksForArtifactOrSource(
  runtime: Stage2Runtime,
  options: {
    projectId: string;
    artifactId?: string | null;
    sourceId?: string | null;
    artifactVersion: number;
    extractionVersion: number;
    parserName: string;
    blocks: ExtractedTextBlock[];
  },
): Promise<{ chunkCount: number; embeddedCount: number; profileModel: string | null }> {
  const chunks = buildStructuralChunks(options.blocks);
  if (chunks.length === 0) {
    return { chunkCount: 0, embeddedCount: 0, profileModel: null };
  }

  const profile = await ensureActiveEmbeddingProfile(runtime, options.projectId);
  const embedded = await runtime.inferenceScheduler.embedTextsBatchSerialized({
    ollamaBaseUrl: runtime.env.OLLAMA_BASE_URL,
    modelTag: profile.modelTag,
    inputs: chunks.map((c) => c.contentText),
    projectId: options.projectId,
  });

  if (embedded.dimension !== EXPECTED_EMBEDDING_DIMENSION) {
    throw new Error(`Batch embedding dimension mismatch: got ${embedded.dimension}`);
  }

  await runtime.db.transaction(async (tx) => {
    for (let i = 0; i < chunks.length; i += 1) {
      const c = chunks[i]!;
      const [insertedChunk] = await tx
        .insert(contentChunks)
        .values({
          researchId: options.projectId,
          artifactId: options.artifactId ?? null,
          sourceId: options.sourceId ?? null,
          artifactVersion: options.artifactVersion,
          extractionVersion: options.extractionVersion,
          chunkIndex: c.chunkIndex,
          contentText: c.contentText,
          tokenCount: c.tokenCount,
          parserName: options.parserName,
          locatorLabel: c.locatorLabel,
          locatorJson: c.locatorJson,
          contentHash: c.contentHash,
        })
        .onConflictDoNothing()
        .returning({ id: contentChunks.id });

      const chunkId = insertedChunk?.id;
      if (chunkId) {
        const vecLiteral = toPgVectorLiteral(embedded.vectors[i]!);
        await tx
          .insert(contentChunkEmbeddings)
          .values({
            chunkId,
            researchId: options.projectId,
            embeddingProfileId: profile.id,
            embedding: sql`${vecLiteral}::vector`,
          })
          .onConflictDoNothing();
      }
    }
  });

  return {
    chunkCount: chunks.length,
    embeddedCount: embedded.vectors.length,
    profileModel: profile.modelTag,
  };
}

export async function processArtifactIngestion(
  runtime: Stage2Runtime,
  options: { projectId: string; artifactId: string; userId?: string; forceReprocess?: boolean; requestId?: string },
) {
  const artifactRows = await runtime.db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, options.artifactId), eq(artifacts.researchId, options.projectId), isNull(artifacts.deletedAt)))
    .limit(1);

  const artifact = artifactRows[0];
  if (!artifact) throw notFoundError("Artifact not found for ingestion.");

  if (artifact.processingStatus === "quarantined" || artifact.processingStatus === "unsupported") {
    return {
      artifactId: artifact.id,
      status: artifact.processingStatus,
      chunkCount: 0,
      skipped: true,
    };
  }

  // Idempotency guard per (artifactId, versionNo, extractionVersion)
  const existingExtraction = await runtime.db
    .select()
    .from(artifactExtractions)
    .where(
      and(
        eq(artifactExtractions.artifactId, artifact.id),
        eq(artifactExtractions.versionNo, artifact.currentVersion),
        eq(artifactExtractions.extractionVersion, EXTRACTION_VERSION),
      ),
    )
    .limit(1);

  if (existingExtraction[0] && !options.forceReprocess && existingExtraction[0].status === "ready") {
    return {
      artifactId: artifact.id,
      status: existingExtraction[0].status,
      extractionId: existingExtraction[0].id,
      chunkCount: Number(existingExtraction[0].summaryJson?.chunk_count ?? 0),
      skipped: true,
    };
  }

  await runtime.db.transaction(async (tx) => {
    await tx
      .update(artifacts)
      .set({ processingStatus: "processing", processingError: null, updatedAt: new Date() })
      .where(eq(artifacts.id, artifact.id));
    await tx
      .update(researchInputs)
      .set({ processingStatus: "processing", updatedAt: new Date() })
      .where(eq(researchInputs.artifactId, artifact.id));
  });

  const reqId = options.requestId ?? `ingest-${artifact.id}`;
  try {
    const rawBytes = await runtime.storage.readObject(artifact.storageKey);
    const extracted = await runtime.scientific.extractDocument(
      {
        filename: artifact.originalFilename,
        mimeType: artifact.mimeType,
        data: rawBytes,
      },
      reqId,
    );

    const extractedStorageKey = buildProjectScopedStorageKey(
      options.projectId,
      "extracted",
      `${artifact.id}-ext${EXTRACTION_VERSION}`,
      artifact.currentVersion,
    );
    const derivativePayload = Buffer.from(
      JSON.stringify(
        {
          artifact_id: artifact.id,
          version_no: artifact.currentVersion,
          extraction_version: EXTRACTION_VERSION,
          original_sha256: artifact.sha256,
          extracted,
        },
        null,
        2,
      ),
      "utf8",
    );
    await runtime.storage.putObject(extractedStorageKey, derivativePayload);

    let indexed = { chunkCount: 0, embeddedCount: 0, profileModel: null as string | null };
    if (
      extracted.text_blocks.length > 0 &&
      (extracted.status === "ready" || extracted.status === "partially_processed")
    ) {
      indexed = await indexBlocksForArtifactOrSource(runtime, {
        projectId: options.projectId,
        artifactId: artifact.id,
        artifactVersion: artifact.currentVersion,
        extractionVersion: EXTRACTION_VERSION,
        parserName: extracted.parser_name,
        blocks: extracted.text_blocks,
      });
    }

    const summary = {
      ...extracted.metadata_json,
      block_count: extracted.text_blocks.length,
      chunk_count: indexed.chunkCount,
      embedded_count: indexed.embeddedCount,
      embedding_model: indexed.profileModel,
      extracted_storage_key: `opaque://${extractedStorageKey}`,
    };

    await runtime.db.transaction(async (tx) => {
      await tx
        .insert(artifactExtractions)
        .values({
          artifactId: artifact.id,
          researchId: options.projectId,
          versionNo: artifact.currentVersion,
          extractionVersion: EXTRACTION_VERSION,
          status: extracted.status,
          parserName: extracted.parser_name,
          parserVersion: extracted.parser_version,
          extractedStorageKey,
          summaryJson: summary,
          warningsJson: extracted.warnings,
          errorMessage: extracted.error_message ?? null,
        })
        .onConflictDoUpdate({
          target: [
            artifactExtractions.artifactId,
            artifactExtractions.versionNo,
            artifactExtractions.extractionVersion,
          ],
          set: {
            status: extracted.status,
            parserName: extracted.parser_name,
            parserVersion: extracted.parser_version,
            extractedStorageKey,
            summaryJson: summary,
            warningsJson: extracted.warnings,
            errorMessage: extracted.error_message ?? null,
          },
        });

      await tx
        .update(artifacts)
        .set({
          processingStatus: extracted.status,
          parserVersion: extracted.parser_version,
          processingError: extracted.error_message ?? (extracted.warnings[0] ?? null),
          updatedAt: new Date(),
        })
        .where(eq(artifacts.id, artifact.id));

      await tx
        .update(researchInputs)
        .set({
          processingStatus: extracted.status,
          metadataJson: {
            mime_type: artifact.mimeType,
            size_bytes: artifact.sizeBytes,
            parser_name: extracted.parser_name,
            parser_version: extracted.parser_version,
            chunk_count: indexed.chunkCount,
            warnings: extracted.warnings,
            error_message: extracted.error_message ?? null,
          },
          updatedAt: new Date(),
        })
        .where(eq(researchInputs.artifactId, artifact.id));

      await emitProjectEventTx(tx, {
        projectId: options.projectId,
        eventType: "artifact.processed",
        idempotencyKey: `artifact-processed-${artifact.id}-v${artifact.currentVersion}-${Date.now()}`,
        payload: {
          artifact_id: artifact.id,
          version: artifact.currentVersion,
          status: extracted.status,
          parser_name: extracted.parser_name,
          chunk_count: indexed.chunkCount,
        },
      });
    });

    return {
      artifactId: artifact.id,
      status: extracted.status,
      parserName: extracted.parser_name,
      parserVersion: extracted.parser_version,
      chunkCount: indexed.chunkCount,
      embeddedCount: indexed.embeddedCount,
      warnings: extracted.warnings,
      extractedStorageKey: `opaque://${extractedStorageKey}`,
      skipped: false,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await runtime.db.transaction(async (tx) => {
      await tx
        .update(artifacts)
        .set({ processingStatus: "failed", processingError: errMsg, updatedAt: new Date() })
        .where(eq(artifacts.id, artifact.id));
      await tx
        .update(researchInputs)
        .set({
          processingStatus: "failed",
          metadataJson: { error_message: errMsg },
          updatedAt: new Date(),
        })
        .where(eq(researchInputs.artifactId, artifact.id));
    });
    throw err;
  }
}

export async function enqueueArtifactIngestion(
  runtime: Stage2Runtime,
  options: { projectId: string; artifactId: string; userId: string; forceReprocess?: boolean },
) {
  const rows = await runtime.db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, options.artifactId), eq(artifacts.researchId, options.projectId), isNull(artifacts.deletedAt)))
    .limit(1);
  const artifact = rows[0];
  if (!artifact) throw notFoundError("Artifact not found.");

  if (artifact.processingStatus === "quarantined" || artifact.processingStatus === "unsupported") {
    return { queued: false, status: artifact.processingStatus, jobId: null };
  }

  await runtime.db.transaction(async (tx) => {
    await tx
      .update(artifacts)
      .set({ processingStatus: "queued", updatedAt: new Date() })
      .where(eq(artifacts.id, artifact.id));
    await tx
      .update(researchInputs)
      .set({ processingStatus: "queued", updatedAt: new Date() })
      .where(eq(researchInputs.artifactId, artifact.id));
  });

  const job = await runtime.queues.enqueueBackgroundJob({
    projectId: options.projectId,
    jobType: "ingestion.process_artifact",
    isModelJob: false,
    data: {
      projectId: options.projectId,
      artifactId: options.artifactId,
      userId: options.userId,
      forceReprocess: Boolean(options.forceReprocess),
    },
  });

  return { queued: true, status: "queued" as const, job };
}

export async function processUrlOrYoutubeOrNoteResource(
  runtime: Stage2Runtime,
  options: { resourceId: string; userId: string; requestId?: string },
) {
  const rows = await runtime.db
    .select()
    .from(researchInputs)
    .where(eq(researchInputs.id, options.resourceId))
    .limit(1);
  const row = rows[0];
  if (!row) throw notFoundError("Resource not found.");

  if (row.inputType === "note") {
    const content = String(row.metadataJson?.content ?? "").trim();
    if (!content) {
      await runtime.db
        .update(researchInputs)
        .set({ processingStatus: "partially_processed", updatedAt: new Date() })
        .where(eq(researchInputs.id, row.id));
      return { resourceId: row.id, status: "partially_processed", chunkCount: 0 };
    }
    const [src] = await runtime.db
      .insert(researchSources)
      .values({
        researchId: row.researchId,
        sourceType: "note",
        title: row.displayName,
        authorsJson: [options.userId],
        licenseMetadata: { scope: "project_private", origin: "researcher_note" },
      })
      .returning();

    const indexed = await indexBlocksForArtifactOrSource(runtime, {
      projectId: row.researchId,
      sourceId: src!.id,
      artifactVersion: 1,
      extractionVersion: 1,
      parserName: "researcher-note",
      blocks: [
        {
          block_type: "text",
          content,
          locator: { section: row.displayName, label: `Note: ${row.displayName}` },
        },
      ],
    });

    await runtime.db
      .update(researchInputs)
      .set({
        processingStatus: "ready",
        metadataJson: {
          ...row.metadataJson,
          source_id: src!.id,
          chunk_count: indexed.chunkCount,
        },
        updatedAt: new Date(),
      })
      .where(eq(researchInputs.id, row.id));

    return { resourceId: row.id, sourceId: src!.id, status: "ready", chunkCount: indexed.chunkCount };
  }

  if (row.inputType === "youtube" && row.sourceRef) {
    const yt = await runtime.scientific.inspectYoutube(row.sourceRef, options.requestId ?? `yt-${row.id}`);
    const [src] = await runtime.db
      .insert(researchSources)
      .values({
        researchId: row.researchId,
        sourceType: "youtube",
        canonicalUrl: `https://www.youtube.com/watch?v=${yt.video_id}`,
        title: yt.title,
        authorsJson: yt.author ? [yt.author] : [],
        publisher: "YouTube",
        licenseMetadata: { transcript_status: yt.transcript_status, language: yt.language ?? null },
        metadataJson: { video_id: yt.video_id, warnings: yt.warnings },
      })
      .returning();

    let chunkCount = 0;
    if (yt.segments.length > 0) {
      const blocks: ExtractedTextBlock[] = yt.segments.map((seg) => ({
        block_type: "transcript",
        content: seg.text,
        locator: {
          start_sec: seg.start_sec,
          end_sec: seg.end_sec,
          url: `https://www.youtube.com/watch?v=${yt.video_id}&t=${Math.floor(seg.start_sec)}`,
          label: `${Math.floor(seg.start_sec)}s-${Math.floor(seg.end_sec)}s`,
        },
      }));
      const indexed = await indexBlocksForArtifactOrSource(runtime, {
        projectId: row.researchId,
        sourceId: src!.id,
        artifactVersion: 1,
        extractionVersion: 1,
        parserName: "youtube-transcript-api",
        blocks,
      });
      chunkCount = indexed.chunkCount;
    }

    const finalStatus = yt.transcript_available ? "ready" : "partially_processed";
    await runtime.db
      .update(researchInputs)
      .set({
        displayName: yt.title || row.displayName,
        processingStatus: finalStatus,
        metadataJson: {
          ...row.metadataJson,
          source_id: src!.id,
          video_id: yt.video_id,
          transcript_status: yt.transcript_status,
          chunk_count: chunkCount,
          warnings: yt.warnings,
        },
        updatedAt: new Date(),
      })
      .where(eq(researchInputs.id, row.id));

    return {
      resourceId: row.id,
      sourceId: src!.id,
      status: finalStatus,
      transcriptStatus: yt.transcript_status,
      chunkCount,
    };
  }

  if (row.inputType === "url" && row.sourceRef) {
    try {
      const fetched = await safePublicFetch(row.sourceRef);
      if (fetched.status < 200 || fetched.status >= 300) {
        await runtime.db
          .update(researchInputs)
          .set({
            processingStatus: "failed",
            metadataJson: { ...row.metadataJson, http_status: fetched.status },
            updatedAt: new Date(),
          })
          .where(eq(researchInputs.id, row.id));
        return { resourceId: row.id, status: "failed", httpStatus: fetched.status, chunkCount: 0 };
      }

      const mime = fetched.contentType.split(";")[0]?.trim().toLowerCase() || "text/html";
      const extName = mime.includes("pdf") ? "fetched.pdf" : mime.includes("json") ? "fetched.json" : "fetched.html";
      const extracted = await runtime.scientific.extractDocument(
        {
          filename: extName,
          mimeType: mime,
          data: fetched.body,
          sourceUrl: fetched.finalUrl,
        },
        options.requestId ?? `url-${row.id}`,
      );

      const pageTitle =
        typeof extracted.metadata_json?.title === "string" && extracted.metadata_json.title.trim()
          ? extracted.metadata_json.title.trim()
          : row.displayName;

      const [src] = await runtime.db
        .insert(researchSources)
        .values({
          researchId: row.researchId,
          sourceType: "web",
          canonicalUrl: fetched.finalUrl,
          title: pageTitle,
          licenseMetadata: { fetched_http_status: fetched.status, content_type: mime },
          metadataJson: {
            parser_name: extracted.parser_name,
            parser_version: extracted.parser_version,
          },
        })
        .returning();

      const indexed =
        extracted.text_blocks.length > 0
          ? await indexBlocksForArtifactOrSource(runtime, {
              projectId: row.researchId,
              sourceId: src!.id,
              artifactVersion: 1,
              extractionVersion: 1,
              parserName: extracted.parser_name,
              blocks: extracted.text_blocks,
            })
          : { chunkCount: 0, embeddedCount: 0, profileModel: null };

      await runtime.db
        .update(researchInputs)
        .set({
          displayName: pageTitle,
          processingStatus: extracted.status,
          metadataJson: {
            ...row.metadataJson,
            source_id: src!.id,
            final_url: fetched.finalUrl,
            chunk_count: indexed.chunkCount,
            warnings: extracted.warnings,
          },
          updatedAt: new Date(),
        })
        .where(eq(researchInputs.id, row.id));

      return {
        resourceId: row.id,
        sourceId: src!.id,
        status: extracted.status,
        chunkCount: indexed.chunkCount,
      };
    } catch (err) {
      await runtime.db
        .update(researchInputs)
        .set({
          processingStatus: "failed",
          metadataJson: {
            ...row.metadataJson,
            error_message: err instanceof Error ? err.message : String(err),
          },
          updatedAt: new Date(),
        })
        .where(eq(researchInputs.id, row.id));
      throw err;
    }
  }

  return { resourceId: row.id, status: row.processingStatus, chunkCount: 0 };
}

/**
 * Stage 5 Audio Transcription (C-06 serialized through GlobalInferenceScheduler).
 * Produces editable draft transcript for user review before final indexing/submission.
 */
export async function transcribeAudioArtifactSerialized(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    artifactId: string;
    language?: string;
    preferredEngine?: "auto" | "whisper.cpp" | "faster-whisper";
    requestId?: string;
  },
) {
  const artifactRows = await runtime.db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, options.artifactId), isNull(artifacts.deletedAt)))
    .limit(1);
  const artifact = artifactRows[0];
  if (!artifact) throw notFoundError("Audio artifact not found.");

  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: artifact.researchId,
    requiredPermission: "upload_sources",
    requestId: options.requestId,
  });

  if (!artifact.mimeType.startsWith("audio/")) {
    throw validationError(`Artifact MIME type '${artifact.mimeType}' is not supported audio.`);
  }

  const audioBytes = await runtime.storage.readObject(artifact.storageKey);

  // Strict C-06 global concurrency-one lock spanning local speech-to-text inference
  const transcription = await runtime.inferenceScheduler.runWithGlobalInferenceLease(
    {
      kind: "transcription",
      jobKey: `transcribe:${artifact.id}`,
      ttlMs: 120_000,
    },
    async () =>
      runtime.scientific.transcribeAudio(
        {
          filename: artifact.originalFilename,
          mimeType: artifact.mimeType,
          data: audioBytes,
          language: options.language ?? "en",
          preferredEngine: options.preferredEngine ?? runtime.env.WHISPER_ENGINE,
        },
        options.requestId ?? `transcribe-${artifact.id}`,
      ),
  );

  const inputRows = await runtime.db
    .select()
    .from(researchInputs)
    .where(eq(researchInputs.artifactId, artifact.id))
    .limit(1);

  const [saved] = await runtime.db
    .insert(audioTranscripts)
    .values({
      researchId: artifact.researchId,
      artifactId: artifact.id,
      resourceInputId: inputRows[0]?.id ?? null,
      engine: transcription.engine,
      modelVersion: transcription.model_version,
      language: transcription.language,
      transcriptText: transcription.transcript_text,
      segmentsJson: transcription.segments,
      confidence: transcription.confidence ?? null,
      editedByUser: false,
      createdBy: options.userId,
    })
    .returning();

  await runtime.db
    .update(artifacts)
    .set({
      processingStatus: "partially_processed",
      parserVersion: transcription.model_version,
      updatedAt: new Date(),
    })
    .where(eq(artifacts.id, artifact.id));

  if (inputRows[0]) {
    await runtime.db
      .update(researchInputs)
      .set({
        processingStatus: "partially_processed",
        metadataJson: {
          ...inputRows[0].metadataJson,
          transcript_id: saved!.id,
          engine: transcription.engine,
          model_version: transcription.model_version,
          duration_sec: transcription.duration_sec,
          requires_human_review: true,
        },
        updatedAt: new Date(),
      })
      .where(eq(researchInputs.id, inputRows[0].id));
  }

  return saved!;
}

export async function updateAndFinalizeAudioTranscript(
  runtime: Stage2Runtime,
  options: {
    userId: string;
    transcriptId: string;
    input: UpdateAudioTranscriptRequest;
    requestId?: string;
  },
) {
  const rows = await runtime.db
    .select()
    .from(audioTranscripts)
    .where(eq(audioTranscripts.id, options.transcriptId))
    .limit(1);
  const existing = rows[0];
  if (!existing) throw notFoundError("Audio transcript not found.");

  await resolveAndAuthorizeProjectAccess(runtime.db, {
    userId: options.userId,
    projectId: existing.researchId,
    requiredPermission: "upload_sources",
    requestId: options.requestId,
  });

  const [updated] = await runtime.db
    .update(audioTranscripts)
    .set({
      transcriptText: options.input.transcript_text,
      editedByUser: true,
      updatedAt: new Date(),
    })
    .where(eq(audioTranscripts.id, existing.id))
    .returning();

  let indexedChunks = 0;
  if (existing.artifactId) {
    const blocks: ExtractedTextBlock[] =
      existing.segmentsJson.length > 0 && options.input.transcript_text === existing.transcriptText
        ? existing.segmentsJson.map((s) => ({
            block_type: "transcript",
            content: s.text,
            locator: {
              start_sec: s.start_sec,
              end_sec: s.end_sec,
              label: `Audio ${s.start_sec.toFixed(1)}s-${s.end_sec.toFixed(1)}s`,
            },
          }))
        : [
            {
              block_type: "transcript",
              content: options.input.transcript_text,
              locator: { start_sec: 0, label: "Edited Audio Transcript" },
            },
          ];

    const res = await indexBlocksForArtifactOrSource(runtime, {
      projectId: existing.researchId,
      artifactId: existing.artifactId,
      artifactVersion: 1,
      extractionVersion: 2,
      parserName: `${existing.engine}:user-reviewed`,
      blocks,
    });
    indexedChunks = res.chunkCount;

    await runtime.db
      .update(artifacts)
      .set({ processingStatus: "ready", updatedAt: new Date() })
      .where(eq(artifacts.id, existing.artifactId));

    if (existing.resourceInputId) {
      await runtime.db
        .update(researchInputs)
        .set({ processingStatus: "ready", updatedAt: new Date() })
        .where(eq(researchInputs.id, existing.resourceInputId));
    }
  }

  let createdNote: unknown = null;
  if (options.input.save_as_note) {
    const [noteRow] = await runtime.db
      .insert(researchInputs)
      .values({
        researchId: existing.researchId,
        inputType: "note",
        displayName: options.input.note_title ?? `Transcript (${new Date().toISOString().slice(0, 10)})`,
        processingStatus: "ready",
        metadataJson: { content: options.input.transcript_text, transcript_id: existing.id },
        addedBy: options.userId,
      })
      .returning();
    createdNote = noteRow;
  }

  await recordAuditEvent(runtime.db, {
    actorUserId: options.userId,
    projectId: existing.researchId,
    category: "artifact",
    action: "audio_transcript.reviewed",
    targetType: "audio_transcript",
    targetId: existing.id,
    decision: "allow",
    requestId: options.requestId,
    metadata: { indexedChunks },
  });

  return { transcript: updated!, indexedChunks, createdNote };
}

export async function listArtifactExtractions(
  db: GenesisDb,
  options: { userId: string; artifactId: string; requestId?: string },
) {
  const art = await db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, options.artifactId), isNull(artifacts.deletedAt)))
    .limit(1);
  if (!art[0]) throw notFoundError("Artifact not found.");

  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: art[0].researchId,
    requiredPermission: "view_outputs",
    requestId: options.requestId,
  });

  const extractions = await db
    .select()
    .from(artifactExtractions)
    .where(eq(artifactExtractions.artifactId, options.artifactId))
    .orderBy(desc(artifactExtractions.versionNo), desc(artifactExtractions.extractionVersion));

  const chunks = await db
    .select({
      id: contentChunks.id,
      chunkIndex: contentChunks.chunkIndex,
      tokenCount: contentChunks.tokenCount,
      locatorLabel: contentChunks.locatorLabel,
      locatorJson: contentChunks.locatorJson,
      contentHash: contentChunks.contentHash,
      parserName: contentChunks.parserName,
      extractionVersion: contentChunks.extractionVersion,
      contentPreview: sql<string>`LEFT(${contentChunks.contentText}, 220)`,
    })
    .from(contentChunks)
    .where(eq(contentChunks.artifactId, options.artifactId))
    .orderBy(contentChunks.extractionVersion, contentChunks.chunkIndex);

  return {
    artifact: {
      id: art[0].id,
      processingStatus: art[0].processingStatus,
      processingError: art[0].processingError,
      quarantineReason: art[0].quarantineReason,
      parserVersion: art[0].parserVersion,
    },
    extractions: extractions.map((e) => ({
      ...e,
      extractedStorageKey: e.extractedStorageKey ? `opaque://${e.extractedStorageKey}` : null,
    })),
    chunks,
  };
}

export function registerStage5IngestionHandlers(runtime: Stage2Runtime): void {
  runtime.queues.registerHandler("ingestion.process_artifact", async (payload) => {
    const projectId = String(payload.data?.projectId ?? payload.projectId ?? "");
    const artifactId = String(payload.data?.artifactId ?? "");
    const forceReprocess = Boolean(payload.data?.forceReprocess);
    return processArtifactIngestion(runtime, { projectId, artifactId, forceReprocess });
  });

  runtime.queues.registerHandler("ingestion.process_resource", async (payload) => {
    const resourceId = String(payload.data?.resourceId ?? "");
    const userId = String(payload.data?.userId ?? "system");
    return processUrlOrYoutubeOrNoteResource(runtime, { resourceId, userId });
  });
}
