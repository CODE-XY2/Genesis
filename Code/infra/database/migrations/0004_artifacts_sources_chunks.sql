-- Migration 0004: Artifacts, versions, research inputs, sources, chunks, and evidence links

CREATE TABLE IF NOT EXISTS research.artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  created_by text NOT NULL REFERENCES auth."user"(id) ON DELETE RESTRICT,
  category text NOT NULL CHECK (category IN ('input', 'extracted', 'dataset', 'simulation', 'report', 'export', 'preview')),
  original_filename text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0 AND size_bytes <= 52428800),
  sha256 text NOT NULL,
  storage_key text NOT NULL UNIQUE,
  current_version integer NOT NULL DEFAULT 1,
  processing_status text NOT NULL DEFAULT 'uploaded',
  provenance_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.artifact_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  artifact_id uuid NOT NULL REFERENCES research.artifacts(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  version_no integer NOT NULL,
  storage_key text NOT NULL UNIQUE,
  original_filename text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0 AND size_bytes <= 52428800),
  sha256 text NOT NULL,
  created_by text NOT NULL REFERENCES auth."user"(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.research_inputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  artifact_id uuid REFERENCES research.artifacts(id) ON DELETE SET NULL,
  input_type text NOT NULL CHECK (input_type IN ('file', 'url', 'youtube', 'note', 'audio')),
  source_ref text,
  display_name text NOT NULL,
  processing_status text NOT NULL DEFAULT 'pending',
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  added_by text NOT NULL REFERENCES auth."user"(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.research_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  source_type text NOT NULL,
  canonical_url text,
  doi text,
  title text NOT NULL,
  authors_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  publisher text,
  published_at text,
  retrieved_at timestamptz NOT NULL DEFAULT now(),
  license_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.source_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES research.research_sources(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  checker text NOT NULL,
  status text NOT NULL,
  checks_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text,
  verified_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.content_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  source_id uuid REFERENCES research.research_sources(id) ON DELETE SET NULL,
  artifact_id uuid REFERENCES research.artifacts(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL,
  content_text text NOT NULL,
  locator_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.evidence_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  claim_text text NOT NULL,
  claim_type text NOT NULL,
  confidence double precision,
  status text NOT NULL DEFAULT 'candidate',
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.evidence_claim_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id uuid NOT NULL REFERENCES research.evidence_claims(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  source_id uuid REFERENCES research.research_sources(id) ON DELETE CASCADE,
  chunk_id uuid REFERENCES research.content_chunks(id) ON DELETE CASCADE,
  relationship text NOT NULL CHECK (relationship IN ('supports', 'contradicts', 'provenance')),
  locator text
);
