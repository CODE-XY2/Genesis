-- Migration 0007: Conversation threads/messages and Zep-independent Genesis Native Memory tables (1024-dim pgvector verified)

CREATE TABLE IF NOT EXISTS orchestration.conversation_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES auth."user"(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.conversation_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES orchestration.conversation_threads(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  sequence_no integer NOT NULL,
  role text NOT NULL,
  content text NOT NULL,
  content_type text NOT NULL DEFAULT 'text',
  artifact_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.memory_embedding_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  model_tag text NOT NULL,
  dimension integer NOT NULL,
  distance_metric text NOT NULL DEFAULT 'cosine',
  model_revision text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.memory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text REFERENCES auth."user"(id) ON DELETE SET NULL,
  research_id uuid REFERENCES research.projects(id) ON DELETE CASCADE,
  category text NOT NULL,
  content text NOT NULL,
  summary text NOT NULL,
  source_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  confidence double precision,
  verification_status text NOT NULL DEFAULT 'candidate',
  status text NOT NULL DEFAULT 'active',
  version integer NOT NULL DEFAULT 1,
  supersedes_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.memory_embeddings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_id uuid NOT NULL REFERENCES orchestration.memory_items(id) ON DELETE CASCADE,
  embedding_profile_id uuid NOT NULL REFERENCES orchestration.memory_embedding_profiles(id) ON DELETE RESTRICT,
  embedding vector(1024) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.memory_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_memory_id uuid NOT NULL REFERENCES orchestration.memory_items(id) ON DELETE CASCADE,
  to_memory_id uuid NOT NULL REFERENCES orchestration.memory_items(id) ON DELETE CASCADE,
  relationship_type text NOT NULL,
  provenance_json jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS orchestration.memory_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type text NOT NULL,
  scope_id text NOT NULL,
  summary_type text NOT NULL,
  content text NOT NULL,
  source_sequence_range text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.memory_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_id uuid NOT NULL REFERENCES orchestration.memory_items(id) ON DELETE CASCADE,
  actor_user_id text NOT NULL REFERENCES auth."user"(id) ON DELETE RESTRICT,
  feedback_type text NOT NULL,
  correction text NOT NULL,
  resulting_action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
