import {
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { authUser } from "./auth.js";
import { memoryEmbeddingProfiles } from "./orchestration.js";
import { projects } from "./research.js";

export const knowledgeSchema = pgSchema("knowledge");

export const verifiedSources = knowledgeSchema.table("verified_sources", {
  id: uuid("id").defaultRandom().primaryKey(),
  sourceType: text("source_type").notNull(),
  canonicalUrl: text("canonical_url"),
  doi: text("doi"),
  title: text("title").notNull(),
  authorsJson: jsonb("authors_json").$type<string[]>().default([]).notNull(),
  licenseMetadata: jsonb("license_metadata").$type<Record<string, unknown>>().default({}).notNull(),
  verificationStatus: text("verification_status").default("verified").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const verifiedDocuments = knowledgeSchema.table("verified_documents", {
  id: uuid("id").defaultRandom().primaryKey(),
  verifiedSourceId: uuid("verified_source_id")
    .notNull()
    .references(() => verifiedSources.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  contentHash: text("content_hash").notNull(),
  metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const verifiedChunks = knowledgeSchema.table(
  "verified_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    verifiedDocumentId: uuid("verified_document_id")
      .notNull()
      .references(() => verifiedDocuments.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    contentText: text("content_text").notNull(),
    locatorJson: jsonb("locator_json").$type<Record<string, unknown>>().default({}).notNull(),
    contentHash: text("content_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("verified_chunks_doc_idx").on(table.verifiedDocumentId, table.chunkIndex)],
);

export const knowledgeEmbeddings = knowledgeSchema.table(
  "knowledge_embeddings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    verifiedChunkId: uuid("verified_chunk_id")
      .notNull()
      .references(() => verifiedChunks.id, { onDelete: "cascade" }),
    embeddingProfileId: uuid("embedding_profile_id")
      .notNull()
      .references(() => memoryEmbeddingProfiles.id, { onDelete: "restrict" }),
    embedding: vector("embedding", { dimensions: 1024 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("knowledge_embeddings_chunk_idx").on(table.verifiedChunkId)],
);

export const knowledgePromotionEvents = knowledgeSchema.table("knowledge_promotion_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  sourceProjectId: uuid("source_project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  verifiedSourceId: uuid("verified_source_id")
    .notNull()
    .references(() => verifiedSources.id, { onDelete: "cascade" }),
  promotedBy: text("promoted_by")
    .notNull()
    .references(() => authUser.id, { onDelete: "restrict" }),
  decisionNote: text("decision_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
