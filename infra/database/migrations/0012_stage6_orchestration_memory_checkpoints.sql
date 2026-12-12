-- Migration 0012: Stage 6 orchestration checkpoints, native TrueForge tool approvals, step outputs, and memory FTS indexes

ALTER TABLE orchestration.workflow_steps
  ADD COLUMN IF NOT EXISTS result_summary text,
  ADD COLUMN IF NOT EXISTS output_json jsonb,
  ADD COLUMN IF NOT EXISTS routing_decision text,
  ADD COLUMN IF NOT EXISTS skip_reason text,
  ADD COLUMN IF NOT EXISTS retry_count integer NOT NULL DEFAULT 0;

ALTER TABLE orchestration.workflow_checkpoints
  ADD COLUMN IF NOT EXISTS stage_key text,
  ADD COLUMN IF NOT EXISTS gate_type text,
  ADD COLUMN IF NOT EXISTS resume_from_stage text,
  ADD COLUMN IF NOT EXISTS approved_plan_version integer;

ALTER TABLE orchestration.memory_items
  ADD COLUMN IF NOT EXISTS confidence_level text DEFAULT 'medium',
  ADD COLUMN IF NOT EXISTS origin_agent text,
  ADD COLUMN IF NOT EXISTS updated_by text REFERENCES auth."user"(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS orchestration.stage_quality_checkpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES orchestration.workflow_runs(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  step_id uuid REFERENCES orchestration.workflow_steps(id) ON DELETE SET NULL,
  stage_key text NOT NULL,
  checkpoint_version integer NOT NULL,
  completeness_status text NOT NULL CHECK (completeness_status IN ('complete', 'partial', 'insufficient')),
  evidence_adequacy text NOT NULL CHECK (evidence_adequacy IN ('strong', 'adequate', 'weak', 'missing')),
  unresolved_gaps_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  contradictions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  confidence_score double precision NOT NULL,
  recommended_action text NOT NULL,
  human_intervention_required boolean NOT NULL DEFAULT false,
  summary text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS stage_quality_checkpoints_run_idx
  ON orchestration.stage_quality_checkpoints (run_id, checkpoint_version);
CREATE INDEX IF NOT EXISTS stage_quality_checkpoints_proj_idx
  ON orchestration.stage_quality_checkpoints (research_id, created_at);

CREATE TABLE IF NOT EXISTS orchestration.native_tool_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid REFERENCES orchestration.workflow_runs(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  step_id uuid REFERENCES orchestration.workflow_steps(id) ON DELETE SET NULL,
  invocation_id uuid REFERENCES orchestration.agent_invocations(id) ON DELETE SET NULL,
  trueforge_session_id text NOT NULL,
  trueforge_turn_id text NOT NULL,
  tool_name text NOT NULL,
  tool_call_id text NOT NULL,
  action_summary text NOT NULL,
  arguments_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  required_permission text NOT NULL DEFAULT 'approve_workflow',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  decision text,
  reason text,
  approved_plan_version integer,
  decided_by text REFERENCES auth."user"(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS native_tool_approvals_proj_status_idx
  ON orchestration.native_tool_approvals (research_id, status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS native_tool_approvals_turn_call_uidx
  ON orchestration.native_tool_approvals (trueforge_session_id, trueforge_turn_id, tool_call_id);

CREATE INDEX IF NOT EXISTS memory_items_fts_gin_idx
  ON orchestration.memory_items USING gin (
    to_tsvector('english', coalesce(summary, '') || ' ' || coalesce(content, ''))
  );
CREATE INDEX IF NOT EXISTS memory_items_verification_idx
  ON orchestration.memory_items (research_id, category, verification_status, status);

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA orchestration TO genesis_runtime;

ALTER TABLE orchestration.stage_quality_checkpoints ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_stage_quality_checkpoints_scope ON orchestration.stage_quality_checkpoints;
CREATE POLICY rls_stage_quality_checkpoints_scope ON orchestration.stage_quality_checkpoints
  USING (
    (NULLIF(current_setting('app.current_project_id', true), '') IS NULL OR orchestration.stage_quality_checkpoints.research_id = NULLIF(current_setting('app.current_project_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = orchestration.stage_quality_checkpoints.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = orchestration.stage_quality_checkpoints.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  );

ALTER TABLE orchestration.native_tool_approvals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_native_tool_approvals_scope ON orchestration.native_tool_approvals;
CREATE POLICY rls_native_tool_approvals_scope ON orchestration.native_tool_approvals
  USING (
    (NULLIF(current_setting('app.current_project_id', true), '') IS NULL OR orchestration.native_tool_approvals.research_id = NULLIF(current_setting('app.current_project_id', true), '')::uuid)
    AND EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = orchestration.native_tool_approvals.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM collaboration.project_memberships m
      WHERE m.project_id = orchestration.native_tool_approvals.research_id
        AND m.user_id = current_setting('app.current_user_id', true)
        AND m.status = 'active'
    )
  );
