-- Migration 0011: Stage 5 durable ingestion lifecycle, chunk embeddings (1024-dim pgvector), audio transcripts, lexical GIN indexes & RLS

ALTER TABLE research.artifacts
  ADD COLUMN IF NOT EXISTS processing_error text,
  ADD COLUMN IF NOT EXISTS quarantine_reason text,
  ADD COLUMN IF NOT EXISTS parser_version text;

ALTER TABLE research.research_sources
  ADD COLUMN IF NOT EXISTS abstract text,
  ADD COLUMN IF NOT EXISTS venue text,
  ADD COLUMN IF NOT EXISTS metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE research.content_chunks
  ADD COLUMN IF NOT EXISTS artifact_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS extraction_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS token_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS parser_name text,
  ADD COLUMN IF NOT EXISTS locator_label text;

CREATE TABLE IF NOT EXISTS research.artifact_extractions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  artifact_id uuid NOT NULL REFERENCES research.artifacts(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  version_no integer NOT NULL,
  extraction_version integer NOT NULL,
  status text NOT NULL CHECK (status IN (
    'uploaded',
    'queued',
    'processing',
    'partially_processed',
    'ready',
    'failed',
    'unsupported',
    'quarantined'
  )),
  parser_name text NOT NULL,
  parser_version text NOT NULL,
  extracted_storage_key text,
  summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  warnings_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS artifact_extractions_ver_uidx
  ON research.artifact_extractions (artifact_id, version_no, extraction_version);
CREATE INDEX IF NOT EXISTS artifact_extractions_proj_idx
  ON research.artifact_extractions (research_id, created_at);

CREATE TABLE IF NOT EXISTS research.content_chunk_embeddings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chunk_id uuid NOT NULL REFERENCES research.content_chunks(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  embedding_profile_id uuid NOT NULL REFERENCES orchestration.memory_embedding_profiles(id) ON DELETE RESTRICT,
  embedding vector(1024) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS content_chunk_embeddings_chunk_profile_uidx
  ON research.content_chunk_embeddings (chunk_id, embedding_profile_id);
CREATE INDEX IF NOT EXISTS content_chunk_embeddings_proj_idx
  ON research.content_chunk_embeddings (research_id);

CREATE TABLE IF NOT EXISTS research.audio_transcripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  artifact_id uuid REFERENCES research.artifacts(id) ON DELETE CASCADE,
  resource_input_id uuid REFERENCES research.research_inputs(id) ON DELETE SET NULL,
  engine text NOT NULL,
  model_version text NOT NULL,
  language text NOT NULL DEFAULT 'en',
  transcript_text text NOT NULL,
  segments_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  confidence double precision,
  edited_by_user boolean NOT NULL DEFAULT false,
  created_by text NOT NULL REFERENCES auth."user"(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audio_transcripts_proj_idx
  ON research.audio_transcripts (research_id, created_at);
CREATE INDEX IF NOT EXISTS audio_transcripts_artifact_idx
  ON research.audio_transcripts (artifact_id);

CREATE UNIQUE INDEX IF NOT EXISTS content_chunks_artifact_ver_ext_uidx
  ON research.content_chunks (artifact_id, artifact_version, extraction_version, chunk_index)
  WHERE artifact_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS content_chunks_fts_gin_idx
  ON research.content_chunks USING gin (to_tsvector('english', content_text));
CREATE INDEX IF NOT EXISTS verified_chunks_fts_gin_idx
  ON knowledge.verified_chunks USING gin (to_tsvector('english', content_text));

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA research TO genesis_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA knowledge TO genesis_runtime;

-- Row-Level Security policies matching migration 0009 for Stage 5 research tables
ALTER TABLE research.research_sources ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_research_sources_scope ON research.research_sources;
CREATE POLICY rls_research_sources_scope ON research.research_sources
  USING (
    (NULLIF(current_setting('app.current_project_id', true), '') IS NULL OR research.research_sources.research_id = NULLIF(current_setting('app.current_project_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.research_sources.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.research_sources.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  );

ALTER TABLE research.content_chunks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_content_chunks_scope ON research.content_chunks;
CREATE POLICY rls_content_chunks_scope ON research.content_chunks
  USING (
    (NULLIF(current_setting('app.current_project_id', true), '') IS NULL OR research.content_chunks.research_id = NULLIF(current_setting('app.current_project_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.content_chunks.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.content_chunks.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  );

ALTER TABLE research.content_chunk_embeddings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_content_chunk_embeddings_scope ON research.content_chunk_embeddings;
CREATE POLICY rls_content_chunk_embeddings_scope ON research.content_chunk_embeddings
  USING (
    (NULLIF(current_setting('app.current_project_id', true), '') IS NULL OR research.content_chunk_embeddings.research_id = NULLIF(current_setting('app.current_project_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.content_chunk_embeddings.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.content_chunk_embeddings.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  );

ALTER TABLE research.artifact_extractions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_artifact_extractions_scope ON research.artifact_extractions;
CREATE POLICY rls_artifact_extractions_scope ON research.artifact_extractions
  USING (
    (NULLIF(current_setting('app.current_project_id', true), '') IS NULL OR research.artifact_extractions.research_id = NULLIF(current_setting('app.current_project_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.artifact_extractions.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.artifact_extractions.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  );

ALTER TABLE research.audio_transcripts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_audio_transcripts_scope ON research.audio_transcripts;
CREATE POLICY rls_audio_transcripts_scope ON research.audio_transcripts
  USING (
    (NULLIF(current_setting('app.current_project_id', true), '') IS NULL OR research.audio_transcripts.research_id = NULLIF(current_setting('app.current_project_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.audio_transcripts.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.audio_transcripts.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  );
