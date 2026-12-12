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
import { sql } from "drizzle-orm";
import { authUser } from "./auth.js";
import { projects } from "./research.js";

export const orchestrationSchema = pgSchema("orchestration");

export const agentRegistry = orchestrationSchema.table("agent_registry", {
  id: uuid("id").defaultRandom().primaryKey(),
  canonicalAgentKey: text("canonical_agent_key").notNull().unique(),
  displayName: text("display_name").notNull(),
  trueforgeAgentId: text("trueforge_agent_id"),
  modelProviderId: text("model_provider_id").notNull(),
  modelIdentifier: text("model_identifier").notNull(),
  roleDescription: text("role_description").notNull(),
  configVersion: integer("config_version").default(1).notNull(),
  enabled: boolean("enabled").default(true).notNull(),
  metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const workflowRuns = orchestrationSchema.table(
  "workflow_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    initiatedBy: text("initiated_by")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    idempotencyKey: text("idempotency_key"),
    status: text("status").default("draft").notNull(),
    currentStage: text("current_stage").default("intake_planning").notNull(),
    objectiveSnapshot: text("objective_snapshot").notNull(),
    approvedPlanId: uuid("approved_plan_id"),
    approvedPlanVersion: integer("approved_plan_version"),
    latestCheckpointId: uuid("latest_checkpoint_id"),
    errorSummary: text("error_summary"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("workflow_runs_research_idx").on(table.researchId, table.createdAt),
    uniqueIndex("workflow_runs_idempotency_uidx")
      .on(table.researchId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    uniqueIndex("workflow_runs_single_active_per_project_uidx")
      .on(table.researchId)
      .where(sql`${table.status} NOT IN ('completed', 'failed', 'cancelled')`),
  ],
);

export const workflowSteps = orchestrationSchema.table(
  "workflow_steps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => workflowRuns.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    sequenceNo: integer("sequence_no").notNull(),
    stageKey: text("stage_key").notNull(),
    agentId: text("agent_id").notNull(),
    status: text("status").default("pending").notNull(),
    inputContractVersion: text("input_contract_version").notNull(),
    outputContractVersion: text("output_contract_version").notNull(),
    attemptNo: integer("attempt_no").default(1).notNull(),
    resultSummary: text("result_summary"),
    outputJson: jsonb("output_json").$type<Record<string, unknown>>(),
    routingDecision: text("routing_decision"),
    skipReason: text("skip_reason"),
    retryCount: integer("retry_count").default(0).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("workflow_steps_run_idx").on(table.runId, table.sequenceNo)],
);

export const agentInvocations = orchestrationSchema.table(
  "agent_invocations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    stepId: uuid("step_id")
      .notNull()
      .references(() => workflowSteps.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    trueforgeSessionId: text("trueforge_session_id"),
    turnId: text("turn_id"),
    agentKey: text("agent_key").notNull(),
    inputRef: text("input_ref"),
    outputRef: text("output_ref"),
    status: text("status").default("queued").notNull(),
    eventCursor: text("event_cursor"),
    errorCode: text("error_code"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("agent_invocations_step_idx").on(table.stepId)],
);

export const workflowCheckpoints = orchestrationSchema.table(
  "workflow_checkpoints",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => workflowRuns.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    stepId: uuid("step_id").references(() => workflowSteps.id, { onDelete: "set null" }),
    checkpointVersion: integer("checkpoint_version").notNull(),
    stateJson: jsonb("state_json").$type<Record<string, unknown>>().notNull(),
    artifactsManifestJson: jsonb("artifacts_manifest_json")
      .$type<Record<string, unknown>[]>()
      .default([])
      .notNull(),
    stageKey: text("stage_key"),
    gateType: text("gate_type"),
    resumeFromStage: text("resume_from_stage"),
    approvedPlanVersion: integer("approved_plan_version"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("workflow_checkpoints_run_idx").on(table.runId, table.checkpointVersion)],
);

export const humanInteractions = orchestrationSchema.table(
  "human_interactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => workflowRuns.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    interactionType: text("interaction_type").notNull(),
    requiredPermission: text("required_permission").notNull(),
    requestPayload: jsonb("request_payload").$type<Record<string, unknown>>().notNull(),
    status: text("status").default("pending").notNull(),
    decisionPayload: jsonb("decision_payload").$type<Record<string, unknown>>(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).defaultNow().notNull(),
    respondedBy: text("responded_by").references(() => authUser.id, { onDelete: "set null" }),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (table) => [
    index("human_interactions_proj_status_idx").on(table.researchId, table.status),
  ],
);

export const projectEvents = orchestrationSchema.table(
  "project_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    runId: uuid("run_id").references(() => workflowRuns.id, { onDelete: "set null" }),
    seqNo: bigint("seq_no", { mode: "number" }).notNull(),
    eventVersion: integer("event_version").default(1).notNull(),
    eventType: text("event_type").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("project_events_proj_seq_uidx").on(table.projectId, table.seqNo),
    uniqueIndex("project_events_proj_idem_uidx").on(table.projectId, table.idempotencyKey),
  ],
);

export const outboxRecords = orchestrationSchema.table(
  "outbox_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .unique()
      .references(() => projectEvents.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    status: text("status").default("pending").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    lastError: text("last_error"),
    availableAt: timestamp("available_at", { withTimezone: true }).defaultNow().notNull(),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("outbox_records_status_idx").on(table.status, table.availableAt)],
);

export const backgroundJobs = orchestrationSchema.table(
  "background_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    queueName: text("queue_name").notNull(),
    bullmqJobId: text("bullmq_job_id").notNull(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    jobType: text("job_type").notNull(),
    isModelJob: boolean("is_model_job").default(false).notNull(),
    status: text("status").default("queued").notNull(),
    attemptsMade: integer("attempts_made").default(0).notNull(),
    payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().default({}).notNull(),
    resultJson: jsonb("result_json").$type<Record<string, unknown>>(),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [uniqueIndex("background_jobs_queue_job_uidx").on(table.queueName, table.bullmqJobId)],
);

export const runtimeLeases = orchestrationSchema.table("runtime_leases", {
  resourceKey: text("resource_key").primaryKey(),
  holder: text("holder").notNull(),
  fencingToken: bigint("fencing_token", { mode: "number" }).notNull(),
  acquiredAt: timestamp("acquired_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

// Memory & conversation table foundations (retrieval policy deferred to Stage 6)
export const conversationThreads = orchestrationSchema.table(
  "conversation_threads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    status: text("status").default("active").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("conversation_threads_proj_idx").on(table.researchId)],
);

export const conversationMessages = orchestrationSchema.table(
  "conversation_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => conversationThreads.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    sequenceNo: integer("sequence_no").notNull(),
    role: text("role").notNull(),
    content: text("content").notNull(),
    contentType: text("content_type").default("text").notNull(),
    artifactRefs: jsonb("artifact_refs").$type<string[]>().default([]).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("conversation_messages_thread_seq_uidx").on(table.threadId, table.sequenceNo)],
);

export const memoryEmbeddingProfiles = orchestrationSchema.table("memory_embedding_profiles", {
  id: uuid("id").defaultRandom().primaryKey(),
  provider: text("provider").notNull(),
  modelTag: text("model_tag").notNull(),
  dimension: integer("dimension").notNull(),
  distanceMetric: text("distance_metric").default("cosine").notNull(),
  modelRevision: text("model_revision").notNull(),
  active: boolean("active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const memoryItems = orchestrationSchema.table(
  "memory_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerUserId: text("owner_user_id").references(() => authUser.id, { onDelete: "set null" }),
    researchId: uuid("research_id").references(() => projects.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    content: text("content").notNull(),
    summary: text("summary").notNull(),
    sourceRefs: jsonb("source_refs").$type<string[]>().default([]).notNull(),
    confidence: doublePrecision("confidence"),
    verificationStatus: text("verification_status").default("candidate").notNull(),
    status: text("status").default("active").notNull(),
    confidenceLevel: text("confidence_level").default("medium"),
    originAgent: text("origin_agent"),
    updatedBy: text("updated_by").references(() => authUser.id, { onDelete: "set null" }),
    version: integer("version").default(1).notNull(),
    supersedesId: uuid("supersedes_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("memory_items_research_idx").on(table.researchId, table.category)],
);

export const memoryEmbeddings = orchestrationSchema.table(
  "memory_embeddings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    memoryId: uuid("memory_id")
      .notNull()
      .references(() => memoryItems.id, { onDelete: "cascade" }),
    embeddingProfileId: uuid("embedding_profile_id")
      .notNull()
      .references(() => memoryEmbeddingProfiles.id, { onDelete: "restrict" }),
    embedding: vector("embedding", { dimensions: 1024 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("memory_embeddings_mem_profile_uidx").on(table.memoryId, table.embeddingProfileId),
  ],
);

export const memoryLinks = orchestrationSchema.table("memory_links", {
  id: uuid("id").defaultRandom().primaryKey(),
  fromMemoryId: uuid("from_memory_id")
    .notNull()
    .references(() => memoryItems.id, { onDelete: "cascade" }),
  toMemoryId: uuid("to_memory_id")
    .notNull()
    .references(() => memoryItems.id, { onDelete: "cascade" }),
  relationshipType: text("relationship_type").notNull(),
  provenanceJson: jsonb("provenance_json").$type<Record<string, unknown>>().default({}).notNull(),
});

export const memorySummaries = orchestrationSchema.table("memory_summaries", {
  id: uuid("id").defaultRandom().primaryKey(),
  scopeType: text("scope_type").notNull(),
  scopeId: text("scope_id").notNull(),
  summaryType: text("summary_type").notNull(),
  content: text("content").notNull(),
  sourceSequenceRange: text("source_sequence_range").notNull(),
  version: integer("version").default(1).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const memoryFeedback = orchestrationSchema.table("memory_feedback", {
  id: uuid("id").defaultRandom().primaryKey(),
  memoryId: uuid("memory_id")
    .notNull()
    .references(() => memoryItems.id, { onDelete: "cascade" }),
  actorUserId: text("actor_user_id")
    .notNull()
    .references(() => authUser.id, { onDelete: "restrict" }),
  feedbackType: text("feedback_type").notNull(),
  correction: text("correction").notNull(),
  resultingAction: text("resulting_action").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const stageQualityCheckpoints = orchestrationSchema.table(
  "stage_quality_checkpoints",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => workflowRuns.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    stepId: uuid("step_id").references(() => workflowSteps.id, { onDelete: "set null" }),
    stageKey: text("stage_key").notNull(),
    checkpointVersion: integer("checkpoint_version").notNull(),
    completenessStatus: text("completeness_status").notNull(),
    evidenceAdequacy: text("evidence_adequacy").notNull(),
    unresolvedGapsJson: jsonb("unresolved_gaps_json").$type<string[]>().default([]).notNull(),
    contradictionsJson: jsonb("contradictions_json").$type<string[]>().default([]).notNull(),
    confidenceScore: doublePrecision("confidence_score").notNull(),
    recommendedAction: text("recommended_action").notNull(),
    humanInterventionRequired: boolean("human_intervention_required").default(false).notNull(),
    summary: text("summary").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("stage_quality_checkpoints_run_idx").on(table.runId, table.checkpointVersion),
    index("stage_quality_checkpoints_proj_idx").on(table.researchId, table.createdAt),
  ],
);

export const nativeToolApprovals = orchestrationSchema.table(
  "native_tool_approvals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id").references(() => workflowRuns.id, { onDelete: "cascade" }),
    researchId: uuid("research_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    stepId: uuid("step_id").references(() => workflowSteps.id, { onDelete: "set null" }),
    invocationId: uuid("invocation_id").references(() => agentInvocations.id, {
      onDelete: "set null",
    }),
    trueforgeSessionId: text("trueforge_session_id").notNull(),
    trueforgeTurnId: text("trueforge_turn_id").notNull(),
    toolName: text("tool_name").notNull(),
    toolCallId: text("tool_call_id").notNull(),
    actionSummary: text("action_summary").notNull(),
    argumentsJson: jsonb("arguments_json").$type<Record<string, unknown>>().default({}).notNull(),
    requiredPermission: text("required_permission").default("approve_workflow").notNull(),
    status: text("status").default("pending").notNull(),
    decision: text("decision"),
    reason: text("reason"),
    approvedPlanVersion: integer("approved_plan_version"),
    decidedBy: text("decided_by").references(() => authUser.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("native_tool_approvals_proj_status_idx").on(table.researchId, table.status, table.createdAt),
    uniqueIndex("native_tool_approvals_turn_call_uidx").on(
      table.trueforgeSessionId,
      table.trueforgeTurnId,
      table.toolCallId,
    ),
  ],
);
