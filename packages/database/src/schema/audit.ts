import {
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const auditSchema = pgSchema("audit");

export const auditEvents = auditSchema.table(
  "audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: text("actor_user_id"),
    projectId: uuid("project_id"),
    category: text("category").notNull(),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    decision: text("decision").notNull(),
    requestId: text("request_id"),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("audit_events_proj_created_idx").on(table.projectId, table.createdAt),
    index("audit_events_actor_created_idx").on(table.actorUserId, table.createdAt),
  ],
);

export const memoryAccessLogs = auditSchema.table(
  "memory_access_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actor: text("actor").notNull(),
    userId: text("user_id"),
    researchId: uuid("research_id"),
    queryRef: text("query_ref").notNull(),
    resultCount: integer("result_count").default(0).notNull(),
    accessDecision: text("access_decision").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("memory_access_logs_proj_idx").on(table.researchId, table.createdAt)],
);

export const approvalAuditRecords = auditSchema.table(
  "approval_audit_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id").notNull(),
    runId: uuid("run_id"),
    interactionId: uuid("interaction_id"),
    approvalKind: text("approval_kind").notNull(),
    actorUserId: text("actor_user_id").notNull(),
    decision: text("decision").notNull(),
    rationale: text("rationale"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("approval_audit_records_proj_idx").on(table.projectId, table.createdAt)],
);
