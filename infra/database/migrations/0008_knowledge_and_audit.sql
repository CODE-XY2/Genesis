-- Migration 0008: Universal Knowledge tables and append-only Audit schema

CREATE TABLE IF NOT EXISTS knowledge.verified_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type text NOT NULL,
  canonical_url text,
  doi text,
  title text NOT NULL,
  authors_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  license_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  verification_status text NOT NULL DEFAULT 'verified',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS knowledge.verified_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verified_source_id uuid NOT NULL REFERENCES knowledge.verified_sources(id) ON DELETE CASCADE,
  title text NOT NULL,
  content_hash text NOT NULL,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS knowledge.verified_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verified_document_id uuid NOT NULL REFERENCES knowledge.verified_documents(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL,
  content_text text NOT NULL,
  locator_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS knowledge.knowledge_embeddings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verified_chunk_id uuid NOT NULL REFERENCES knowledge.verified_chunks(id) ON DELETE CASCADE,
  embedding_profile_id uuid NOT NULL REFERENCES orchestration.memory_embedding_profiles(id) ON DELETE RESTRICT,
  embedding vector(1024) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS knowledge.knowledge_promotion_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_project_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  verified_source_id uuid NOT NULL REFERENCES knowledge.verified_sources(id) ON DELETE CASCADE,
  promoted_by text NOT NULL REFERENCES auth."user"(id) ON DELETE RESTRICT,
  decision_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit.audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id text,
  project_id uuid,
  category text NOT NULL,
  action text NOT NULL,
  target_type text,
  target_id text,
  decision text NOT NULL,
  request_id text,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit.memory_access_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor text NOT NULL,
  user_id text,
  research_id uuid,
  query_ref text NOT NULL,
  result_count integer NOT NULL DEFAULT 0,
  access_decision text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit.approval_audit_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  run_id uuid,
  interaction_id uuid,
  approval_kind text NOT NULL,
  actor_user_id text NOT NULL,
  decision text NOT NULL,
  rationale text,
  created_at timestamptz NOT NULL DEFAULT now()
);
