import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { authUser } from "./auth.js";

export const researchSchema = pgSchema("research");

export const projects = researchSchema.table(
  "projects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    title: text("title").notNull(),
    description: text("description"),
    researchDomain: text("research_domain"),
    objective: text("objective").default("").notNull(),
    constraintsJson: jsonb("constraints_json").$type<Record<string, unknown>>().default({}).notNull(),
    desiredOutcomesJson: jsonb("desired_outcomes_json").$type<string[]>().default([]).notNull(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    visibility: text("visibility").default("private").notNull(),
    status: text("status").default("draft").notNull(),
    version: integer("version").default(1).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("projects_owner_idx").on(table.ownerUserId),
    index("projects_visibility_status_idx").on(table.visibility, table.status),
  ],
);

export const artifacts = researchSchema.table(
  "artifacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    category: text("category").notNull(),
    originalFilename: text("original_filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    currentVersion: integer("current_version").default(1).notNull(),
    processingStatus: text("processing_status").default("uploaded").notNull(),
    processingError: text("processing_error"),
    quarantineReason: text("quarantine_reason"),
    parserVersion: text("parser_version"),
    provenanceJson: jsonb("provenance_json").$type<Record<string, unknown>>().default({}).notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("artifacts_research_idx").on(table.researchId, table.createdAt),
    index("artifacts_sha256_idx").on(table.sha256),
  ],
);

export const artifactVersions = researchSchema.table(
  "artifact_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    artifactId: uuid("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    originalFilename: text("original_filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("artifact_versions_artifact_ver_uidx").on(table.artifactId, table.versionNo),
    index("artifact_versions_research_idx").on(table.researchId),
  ],
);

export const researchInputs = researchSchema.table(
  "research_inputs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    artifactId: uuid("artifact_id").references(() => artifacts.id, { onDelete: "set null" }),
    inputType: text("input_type").notNull(),
    sourceRef: text("source_ref"),
    displayName: text("display_name").notNull(),
    processingStatus: text("processing_status").default("pending").notNull(),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().default({}).notNull(),
    addedBy: text("added_by")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("research_inputs_research_idx").on(table.researchId, table.createdAt)],
);

export const researchSources = researchSchema.table(
  "research_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    sourceType: text("source_type").notNull(),
    canonicalUrl: text("canonical_url"),
    doi: text("doi"),
    title: text("title").notNull(),
    authorsJson: jsonb("authors_json").$type<string[]>().default([]).notNull(),
    publisher: text("publisher"),
    publishedAt: text("published_at"),
    abstract: text("abstract"),
    venue: text("venue"),
    retrievedAt: timestamp("retrieved_at", { withTimezone: true }).defaultNow().notNull(),
    licenseMetadata: jsonb("license_metadata").$type<Record<string, unknown>>().default({}).notNull(),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("research_sources_research_idx").on(table.researchId)],
);

export const sourceVerifications = researchSchema.table(
  "source_verifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => researchSources.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    checker: text("checker").notNull(),
    status: text("status").notNull(),
    checksJson: jsonb("checks_json").$type<Record<string, unknown>>().default({}).notNull(),
    notes: text("notes"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("source_verifications_research_idx").on(table.researchId)],
);

export const contentChunks = researchSchema.table(
  "content_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id").references(() => researchSources.id, { onDelete: "set null" }),
    artifactId: uuid("artifact_id").references(() => artifacts.id, { onDelete: "cascade" }),
    artifactVersion: integer("artifact_version").default(1).notNull(),
    extractionVersion: integer("extraction_version").default(1).notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    contentText: text("content_text").notNull(),
    tokenCount: integer("token_count").default(0).notNull(),
    parserName: text("parser_name"),
    locatorLabel: text("locator_label"),
    locatorJson: jsonb("locator_json").$type<Record<string, unknown>>().default({}).notNull(),
    contentHash: text("content_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("content_chunks_research_idx").on(table.researchId)],
);

export const artifactExtractions = researchSchema.table(
  "artifact_extractions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    artifactId: uuid("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    extractionVersion: integer("extraction_version").notNull(),
    status: text("status").notNull(),
    parserName: text("parser_name").notNull(),
    parserVersion: text("parser_version").notNull(),
    extractedStorageKey: text("extracted_storage_key"),
    summaryJson: jsonb("summary_json").$type<Record<string, unknown>>().default({}).notNull(),
    warningsJson: jsonb("warnings_json").$type<string[]>().default([]).notNull(),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("artifact_extractions_ver_uidx").on(
      table.artifactId,
      table.versionNo,
      table.extractionVersion,
    ),
    index("artifact_extractions_proj_idx").on(table.researchId, table.createdAt),
  ],
);

export const contentChunkEmbeddings = researchSchema.table(
  "content_chunk_embeddings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    chunkId: uuid("chunk_id")
      .notNull()
      .references(() => contentChunks.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    embeddingProfileId: uuid("embedding_profile_id").notNull(),
    embedding: vector("embedding", { dimensions: 1024 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("content_chunk_embeddings_chunk_profile_uidx").on(
      table.chunkId,
      table.embeddingProfileId,
    ),
    index("content_chunk_embeddings_proj_idx").on(table.researchId),
  ],
);

export const audioTranscripts = researchSchema.table(
  "audio_transcripts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    artifactId: uuid("artifact_id").references(() => artifacts.id, { onDelete: "cascade" }),
    resourceInputId: uuid("resource_input_id").references(() => researchInputs.id, {
      onDelete: "set null",
    }),
    engine: text("engine").notNull(),
    modelVersion: text("model_version").notNull(),
    language: text("language").default("en").notNull(),
    transcriptText: text("transcript_text").notNull(),
    segmentsJson: jsonb("segments_json")
      .$type<Array<{ start_sec: number; end_sec: number; text: string; confidence?: number | null }>>()
      .default([])
      .notNull(),
    confidence: doublePrecision("confidence"),
    editedByUser: boolean("edited_by_user").default(false).notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("audio_transcripts_proj_idx").on(table.researchId, table.createdAt),
    index("audio_transcripts_artifact_idx").on(table.artifactId),
  ],
);

export const evidenceClaims = researchSchema.table(
  "evidence_claims",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    claimText: text("claim_text").notNull(),
    claimType: text("claim_type").notNull(),
    confidence: doublePrecision("confidence"),
    status: text("status").default("candidate").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("evidence_claims_research_idx").on(table.researchId)],
);

export const evidenceClaimSources = researchSchema.table(
  "evidence_claim_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => evidenceClaims.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id").references(() => researchSources.id, { onDelete: "cascade" }),
    chunkId: uuid("chunk_id").references(() => contentChunks.id, { onDelete: "cascade" }),
    relationship: text("relationship").notNull(),
    locator: text("locator"),
  },
  (table) => [index("evidence_claim_sources_claim_idx").on(table.claimId)],
);

export const researchPlans = researchSchema.table(
  "research_plans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    objectiveSnapshot: text("objective_snapshot").notNull(),
    planJson: jsonb("plan_json").$type<Record<string, unknown>>().notNull(),
    status: text("status").default("draft").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    approvedBy: text("approved_by").references(() => authUser.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("research_plans_research_ver_uidx").on(table.researchId, table.version)],
);

export const researchTasks = researchSchema.table(
  "research_tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    planId: uuid("plan_id").references(() => researchPlans.id, { onDelete: "set null" }),
    parentTaskId: uuid("parent_task_id"),
    taskKey: text("task_key").notNull(),
    title: text("title").notNull(),
    assignedAgent: text("assigned_agent"),
    dependsOnJson: jsonb("depends_on_json").$type<string[]>().default([]).notNull(),
    status: text("status").default("pending").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("research_tasks_research_idx").on(table.researchId)],
);

export const hypotheses = researchSchema.table(
  "hypotheses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    version: integer("version").default(1).notNull(),
    statement: text("statement").notNull(),
    rationale: text("rationale").notNull(),
    status: text("status").default("proposed").notNull(),
    supersedesId: uuid("supersedes_id"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("hypotheses_research_idx").on(table.researchId)],
);

export const researchGaps = researchSchema.table(
  "research_gaps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    gapType: text("gap_type").notNull(),
    description: text("description").notNull(),
    supportingEvidenceRefs: jsonb("supporting_evidence_refs").$type<string[]>().default([]).notNull(),
    severity: text("severity").default("medium").notNull(),
    status: text("status").default("open").notNull(),
    nextAction: text("next_action"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("research_gaps_research_idx").on(table.researchId)],
);

export const datasets = researchSchema.table(
  "datasets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    artifactId: uuid("artifact_id").references(() => artifacts.id, { onDelete: "set null" }),
    datasetType: text("dataset_type").notNull(),
    schemaJson: jsonb("schema_json").$type<Record<string, unknown>>().default({}).notNull(),
    rowCount: integer("row_count"),
    unitsMetadata: jsonb("units_metadata").$type<Record<string, unknown>>().default({}).notNull(),
    provenanceJson: jsonb("provenance_json").$type<Record<string, unknown>>().default({}).notNull(),
    qualityStatus: text("quality_status").default("unvalidated").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("datasets_research_idx").on(table.researchId)],
);

export const simulationSpecs = researchSchema.table(
  "simulation_specs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    version: integer("version").default(1).notNull(),
    methodology: text("methodology").notNull(),
    assumptionsJson: jsonb("assumptions_json").$type<string[]>().default([]).notNull(),
    parametersJson: jsonb("parameters_json").$type<Record<string, unknown>>().default({}).notNull(),
    variablesJson: jsonb("variables_json").$type<Record<string, unknown>>().default({}).notNull(),
    requiredInputsJson: jsonb("required_inputs_json").$type<string[]>().default([]).notNull(),
    expectedOutputsJson: jsonb("expected_outputs_json").$type<string[]>().default([]).notNull(),
    validationPlanJson: jsonb("validation_plan_json").$type<string[]>().default([]).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("simulation_specs_research_idx").on(table.researchId)],
);

export const simulationRuns = researchSchema.table(
  "simulation_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    specId: uuid("spec_id").references(() => simulationSpecs.id, { onDelete: "set null" }),
    sandboxProvider: text("sandbox_provider").default("daytona").notNull(),
    sandboxId: text("sandbox_id"),
    executionStatus: text("execution_status").default("pending").notNull(),
    exitCode: integer("exit_code"),
    stdoutRef: text("stdout_ref"),
    stderrRef: text("stderr_ref"),
    codeArtifactId: uuid("code_artifact_id").references(() => artifacts.id, { onDelete: "set null" }),
    outputArtifactRefs: jsonb("output_artifact_refs").$type<string[]>().default([]).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("simulation_runs_research_idx").on(table.researchId)],
);

export const calculations = researchSchema.table(
  "calculations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    expressionMethod: text("expression_method").notNull(),
    inputsJson: jsonb("inputs_json").$type<Record<string, unknown>>().default({}).notNull(),
    units: text("units"),
    resultJson: jsonb("result_json").$type<Record<string, unknown>>().default({}).notNull(),
    engineVersion: text("engine_version").notNull(),
    validationStatus: text("validation_status").default("pending").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("calculations_research_idx").on(table.researchId)],
);

export const analyses = researchSchema.table(
  "analyses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    datasetId: uuid("dataset_id").references(() => datasets.id, { onDelete: "set null" }),
    analysisType: text("analysis_type").notNull(),
    method: text("method").notNull(),
    resultJson: jsonb("result_json").$type<Record<string, unknown>>().default({}).notNull(),
    artifactRefs: jsonb("artifact_refs").$type<string[]>().default([]).notNull(),
    agentInvocationId: uuid("agent_invocation_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("analyses_research_idx").on(table.researchId)],
);

export const validations = researchSchema.table(
  "validations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    validationType: text("validation_type").notNull(),
    status: text("status").notNull(),
    checksJson: jsonb("checks_json").$type<Record<string, unknown>[]>().default([]).notNull(),
    reviewer: text("reviewer").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("validations_research_idx").on(table.researchId)],
);

export const reports = researchSchema.table(
  "reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    artifactId: uuid("artifact_id").references(() => artifacts.id, { onDelete: "set null" }),
    reportType: text("report_type").notNull(),
    version: integer("version").default(1).notNull(),
    executiveSummary: text("executive_summary").notNull(),
    status: text("status").default("draft").notNull(),
    generatedBy: text("generated_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("reports_research_idx").on(table.researchId)],
);
