import { z } from "zod";
import { CONTRACT_SCHEMA_VERSION } from "./core.js";

export const ArtifactProcessingStatusSchema = z.enum([
  "uploaded",
  "queued",
  "processing",
  "partially_processed",
  "ready",
  "failed",
  "unsupported",
  "quarantined",
]);
export type ArtifactProcessingStatus = z.infer<typeof ArtifactProcessingStatusSchema>;

export const IngestLocatorSchema = z.object({
  label: z.string().min(1),
  page: z.number().int().positive().nullish(),
  sheet: z.string().min(1).nullish(),
  row: z.number().int().positive().nullish(),
  col: z.string().min(1).nullish(),
  cell_range: z.string().min(1).nullish(),
  slide: z.number().int().positive().nullish(),
  start_sec: z.number().nonnegative().nullish(),
  end_sec: z.number().nonnegative().nullish(),
  url: z.string().min(1).nullish(),
  line_start: z.number().int().positive().nullish(),
  line_end: z.number().int().positive().nullish(),
  section: z.string().min(1).nullish(),
});
export type IngestLocator = z.infer<typeof IngestLocatorSchema>;

export const ExtractedTextBlockSchema = z.object({
  block_type: z.enum([
    "text",
    "table",
    "heading",
    "slide",
    "code",
    "notebook_cell",
    "ocr",
    "transcript",
    "metadata",
    "schema",
  ]),
  content: z.string().min(1),
  locator: IngestLocatorSchema,
  uncertainty: z.string().nullish(),
});
export type ExtractedTextBlock = z.infer<typeof ExtractedTextBlockSchema>;

export const ScientificExtractRequestSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  filename: z.string().min(1),
  mime_type: z.string().min(1),
  content_base64: z.string().min(1),
  source_url: z.string().url().nullish(),
});
export type ScientificExtractRequest = z.infer<typeof ScientificExtractRequestSchema>;

export const ScientificExtractResponseSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  status: z.enum(["ready", "partially_processed", "failed", "unsupported", "quarantined"]),
  parser_name: z.string().min(1),
  parser_version: z.string().min(1),
  text_blocks: z.array(ExtractedTextBlockSchema),
  metadata_json: z.record(z.string(), z.unknown()),
  warnings: z.array(z.string()),
  error_message: z.string().nullish(),
});
export type ScientificExtractResponse = z.infer<typeof ScientificExtractResponseSchema>;

export const HybridRetrievalQuerySchema = z.object({
  query: z.string().trim().min(1).max(2000),
  scope: z.enum(["project", "universal", "both"]).optional().default("project"),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
  min_score: z.coerce.number().min(0).max(1).optional().default(0),
  source_types: z.array(z.string().min(1)).optional(),
  verified_only: z.boolean().optional().default(false),
});
export type HybridRetrievalQuery = z.infer<typeof HybridRetrievalQuerySchema>;

export const HybridRetrievalMatchSchema = z.object({
  scope: z.enum(["project", "universal"]),
  chunk_id: z.string().uuid(),
  research_id: z.string().uuid().nullable().optional(),
  source_id: z.string().uuid().nullable().optional(),
  artifact_id: z.string().uuid().nullable().optional(),
  source_artifact_ref: z.string().min(1),
  locator_label: z.string().min(1),
  locator: z.record(z.string(), z.unknown()),
  content_text: z.string().min(1),
  score: z.number().finite(),
  lexical_score: z.number().finite(),
  vector_score: z.number().finite(),
  verification_status: z.string().min(1),
  model_profile: z.string().nullable().optional(),
  extraction_version: z.number().int().positive(),
});
export type HybridRetrievalMatch = z.infer<typeof HybridRetrievalMatchSchema>;

export const ExternalSourceProviderSchema = z.enum([
  "parallel",
  "exa",
  "deepwiki",
  "openalex",
  "crossref",
  "semantic_scholar",
  "arxiv",
  "youtube",
]);
export type ExternalSourceProvider = z.infer<typeof ExternalSourceProviderSchema>;

export const SourceSearchRequestSchema = z.object({
  query: z.string().trim().min(2).max(1000),
  providers: z.array(ExternalSourceProviderSchema).min(1).max(7).optional().default([
    "parallel",
    "exa",
    "openalex",
    "crossref",
    "arxiv",
  ]),
  limit_per_provider: z.coerce.number().int().min(1).max(20).optional().default(5),
  persist_results: z.boolean().optional().default(true),
  verified_lookup: z.boolean().optional().default(false),
});
export type SourceSearchRequest = z.infer<typeof SourceSearchRequestSchema>;

export const NormalizedExternalSourceSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  provider: ExternalSourceProviderSchema,
  title: z.string().min(1),
  url: z.string().url().nullable().optional(),
  doi: z.string().nullable().optional(),
  authors: z.array(z.string()),
  venue: z.string().nullable().optional(),
  published_at: z.string().nullable().optional(),
  abstract: z.string().nullable().optional(),
  citation_count: z.number().int().nonnegative().nullable().optional(),
  is_open_access: z.boolean().nullable().optional(),
  access_availability: z.string().min(1),
  license_metadata: z.record(z.string(), z.unknown()),
  provenance: z.record(z.string(), z.unknown()),
});
export type NormalizedExternalSource = z.infer<typeof NormalizedExternalSourceSchema>;

export const VerifySourceRequestSchema = z.object({
  status: z.enum(["verified", "unverified", "disputed", "retracted"]),
  notes: z.string().trim().max(2000).optional(),
  license_spdx: z.string().trim().max(120).optional(),
  reusable_public: z.boolean().optional().default(false),
});
export type VerifySourceRequest = z.infer<typeof VerifySourceRequestSchema>;

export const PromoteUniversalKnowledgeRequestSchema = z.object({
  source_id: z.string().uuid(),
  license_spdx: z.string().trim().min(2).max(120),
  reusable_confirmed: z.literal(true),
  decision_note: z.string().trim().min(3).max(2000),
});
export type PromoteUniversalKnowledgeRequest = z.infer<typeof PromoteUniversalKnowledgeRequestSchema>;

export const ScientificTranscribeRequestSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  filename: z.string().min(1),
  mime_type: z.string().min(1),
  audio_base64: z.string().min(1),
  language: z.string().min(2).max(12).optional().default("en"),
  preferred_engine: z.enum(["auto", "whisper.cpp", "faster-whisper"]).optional().default("auto"),
});
export type ScientificTranscribeRequest = z.infer<typeof ScientificTranscribeRequestSchema>;

export const TranscriptSegmentSchema = z.object({
  start_sec: z.number().nonnegative(),
  end_sec: z.number().nonnegative(),
  text: z.string(),
  confidence: z.number().min(0).max(1).nullable().optional(),
});
export type TranscriptSegment = z.infer<typeof TranscriptSegmentSchema>;

export const ScientificTranscribeResponseSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  engine: z.string().min(1),
  model_version: z.string().min(1),
  language: z.string().min(1),
  transcript_text: z.string(),
  segments: z.array(TranscriptSegmentSchema),
  duration_sec: z.number().nonnegative(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  elapsed_ms: z.number().nonnegative(),
});
export type ScientificTranscribeResponse = z.infer<typeof ScientificTranscribeResponseSchema>;

export const UpdateAudioTranscriptRequestSchema = z.object({
  transcript_text: z.string().trim().min(1).max(200_000),
  save_as_note: z.boolean().optional().default(false),
  note_title: z.string().trim().min(1).max(255).optional(),
});
export type UpdateAudioTranscriptRequest = z.infer<typeof UpdateAudioTranscriptRequestSchema>;
