-- Migration 0009: Indexes, partial unique constraints, pgvector HNSW indexes, least-privilege role, and RLS isolation policies

-- Auth & collaboration indexes
CREATE INDEX IF NOT EXISTS session_user_id_idx ON auth.session (user_id);
CREATE INDEX IF NOT EXISTS account_user_id_idx ON auth.account (user_id);
CREATE INDEX IF NOT EXISTS verification_identifier_idx ON auth.verification (identifier);

CREATE INDEX IF NOT EXISTS projects_owner_idx ON research.projects (owner_user_id);
CREATE INDEX IF NOT EXISTS projects_visibility_status_idx ON research.projects (visibility, status);

CREATE UNIQUE INDEX IF NOT EXISTS project_memberships_proj_user_uidx ON collaboration.project_memberships (project_id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS project_memberships_single_active_owner_uidx ON collaboration.project_memberships (project_id) WHERE role = 'owner' AND status = 'active';
CREATE INDEX IF NOT EXISTS project_memberships_user_idx ON collaboration.project_memberships (user_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS pmpo_membership_perm_uidx ON collaboration.project_member_permission_overrides (membership_id, permission_key);
CREATE INDEX IF NOT EXISTS pmpo_project_idx ON collaboration.project_member_permission_overrides (project_id);
CREATE INDEX IF NOT EXISTS access_requests_proj_status_idx ON collaboration.project_access_requests (project_id, status);
CREATE INDEX IF NOT EXISTS access_requests_requester_idx ON collaboration.project_access_requests (requester_user_id);
CREATE INDEX IF NOT EXISTS project_invitations_proj_idx ON collaboration.project_invitations (project_id, status);
CREATE INDEX IF NOT EXISTS notifications_recipient_idx ON collaboration.notifications (recipient_user_id, created_at);

-- Research & artifact indexes
CREATE INDEX IF NOT EXISTS artifacts_research_idx ON research.artifacts (research_id, created_at);
CREATE INDEX IF NOT EXISTS artifacts_sha256_idx ON research.artifacts (sha256);
CREATE UNIQUE INDEX IF NOT EXISTS artifact_versions_artifact_ver_uidx ON research.artifact_versions (artifact_id, version_no);
CREATE INDEX IF NOT EXISTS artifact_versions_research_idx ON research.artifact_versions (research_id);
CREATE INDEX IF NOT EXISTS research_inputs_research_idx ON research.research_inputs (research_id, created_at);
CREATE INDEX IF NOT EXISTS research_sources_research_idx ON research.research_sources (research_id);
CREATE INDEX IF NOT EXISTS source_verifications_research_idx ON research.source_verifications (research_id);
CREATE INDEX IF NOT EXISTS content_chunks_research_idx ON research.content_chunks (research_id);
CREATE INDEX IF NOT EXISTS evidence_claims_research_idx ON research.evidence_claims (research_id);
CREATE INDEX IF NOT EXISTS evidence_claim_sources_claim_idx ON research.evidence_claim_sources (claim_id);
CREATE UNIQUE INDEX IF NOT EXISTS research_plans_research_ver_uidx ON research.research_plans (research_id, version);
CREATE INDEX IF NOT EXISTS research_tasks_research_idx ON research.research_tasks (research_id);
CREATE INDEX IF NOT EXISTS hypotheses_research_idx ON research.hypotheses (research_id);
CREATE INDEX IF NOT EXISTS research_gaps_research_idx ON research.research_gaps (research_id);
CREATE INDEX IF NOT EXISTS datasets_research_idx ON research.datasets (research_id);
CREATE INDEX IF NOT EXISTS simulation_specs_research_idx ON research.simulation_specs (research_id);
CREATE INDEX IF NOT EXISTS simulation_runs_research_idx ON research.simulation_runs (research_id);
CREATE INDEX IF NOT EXISTS calculations_research_idx ON research.calculations (research_id);
CREATE INDEX IF NOT EXISTS analyses_research_idx ON research.analyses (research_id);
CREATE INDEX IF NOT EXISTS validations_research_idx ON research.validations (research_id);
CREATE INDEX IF NOT EXISTS reports_research_idx ON research.reports (research_id);

-- Orchestration, outbox, jobs & memory indexes
CREATE INDEX IF NOT EXISTS workflow_runs_research_idx ON orchestration.workflow_runs (research_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS workflow_runs_idempotency_uidx ON orchestration.workflow_runs (research_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS workflow_steps_run_idx ON orchestration.workflow_steps (run_id, sequence_no);
CREATE INDEX IF NOT EXISTS agent_invocations_step_idx ON orchestration.agent_invocations (step_id);
CREATE INDEX IF NOT EXISTS workflow_checkpoints_run_idx ON orchestration.workflow_checkpoints (run_id, checkpoint_version);
CREATE INDEX IF NOT EXISTS human_interactions_proj_status_idx ON orchestration.human_interactions (research_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS project_events_proj_seq_uidx ON orchestration.project_events (project_id, seq_no);
CREATE UNIQUE INDEX IF NOT EXISTS project_events_proj_idem_uidx ON orchestration.project_events (project_id, idempotency_key);
CREATE INDEX IF NOT EXISTS outbox_records_status_idx ON orchestration.outbox_records (status, available_at);
CREATE UNIQUE INDEX IF NOT EXISTS background_jobs_queue_job_uidx ON orchestration.background_jobs (queue_name, bullmq_job_id);
CREATE INDEX IF NOT EXISTS conversation_threads_proj_idx ON orchestration.conversation_threads (research_id);
CREATE UNIQUE INDEX IF NOT EXISTS conversation_messages_thread_seq_uidx ON orchestration.conversation_messages (thread_id, sequence_no);
CREATE INDEX IF NOT EXISTS memory_items_research_idx ON orchestration.memory_items (research_id, category);
CREATE UNIQUE INDEX IF NOT EXISTS memory_embeddings_mem_profile_uidx ON orchestration.memory_embeddings (memory_id, embedding_profile_id);

-- Knowledge, pgvector HNSW (1024 cosine) & Audit indexes
CREATE INDEX IF NOT EXISTS verified_chunks_doc_idx ON knowledge.verified_chunks (verified_document_id, chunk_index);
CREATE INDEX IF NOT EXISTS knowledge_embeddings_chunk_idx ON knowledge.knowledge_embeddings (verified_chunk_id);
CREATE INDEX IF NOT EXISTS memory_embeddings_hnsw_cos_idx ON orchestration.memory_embeddings USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS knowledge_embeddings_hnsw_cos_idx ON knowledge.knowledge_embeddings USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS audit_events_proj_created_idx ON audit.audit_events (project_id, created_at);
CREATE INDEX IF NOT EXISTS audit_events_actor_created_idx ON audit.audit_events (actor_user_id, created_at);
CREATE INDEX IF NOT EXISTS memory_access_logs_proj_idx ON audit.memory_access_logs (research_id, created_at);
CREATE INDEX IF NOT EXISTS approval_audit_records_proj_idx ON audit.approval_audit_records (project_id, created_at);

-- Non-superuser runtime role (NOBYPASSRLS + append-only audit privileges)
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'genesis_runtime') THEN
    CREATE ROLE genesis_runtime NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA auth, collaboration, research, knowledge, orchestration, audit TO genesis_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA auth, collaboration, research, knowledge, orchestration TO genesis_runtime;
GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA audit TO genesis_runtime;
REVOKE UPDATE, DELETE ON ALL TABLES IN SCHEMA audit FROM genesis_runtime;

-- Row-Level Security defense-in-depth for project-scoped tables
ALTER TABLE research.projects ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_projects_scope ON research.projects;
CREATE POLICY rls_projects_scope ON research.projects
  USING (
    (research.projects.visibility = 'discoverable' AND research.projects.status <> 'soft_deleted')
    OR EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.projects.id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    research.projects.owner_user_id = current_setting('app.current_user_id', true)
    OR EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.projects.id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  );

ALTER TABLE research.artifacts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_artifacts_scope ON research.artifacts;
CREATE POLICY rls_artifacts_scope ON research.artifacts
  USING (
    (NULLIF(current_setting('app.current_project_id', true), '') IS NULL OR research.artifacts.research_id = NULLIF(current_setting('app.current_project_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.artifacts.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.artifacts.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  );

ALTER TABLE research.research_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_plans_scope ON research.research_plans;
CREATE POLICY rls_plans_scope ON research.research_plans
  USING (
    (NULLIF(current_setting('app.current_project_id', true), '') IS NULL OR research.research_plans.research_id = NULLIF(current_setting('app.current_project_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.research_plans.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = research.research_plans.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  );

ALTER TABLE orchestration.workflow_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_runs_scope ON orchestration.workflow_runs;
CREATE POLICY rls_runs_scope ON orchestration.workflow_runs
  USING (
    (NULLIF(current_setting('app.current_project_id', true), '') IS NULL OR orchestration.workflow_runs.research_id = NULLIF(current_setting('app.current_project_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = orchestration.workflow_runs.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = orchestration.workflow_runs.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  );

ALTER TABLE orchestration.project_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_events_scope ON orchestration.project_events;
CREATE POLICY rls_events_scope ON orchestration.project_events
  USING (
    (NULLIF(current_setting('app.current_project_id', true), '') IS NULL OR orchestration.project_events.project_id = NULLIF(current_setting('app.current_project_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = orchestration.project_events.project_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = orchestration.project_events.project_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  );
