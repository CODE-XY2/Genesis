-- Migration 0006: Orchestration, workflow runs/steps, checkpoints, human interactions, persisted events, transactional outbox, BullMQ job mirror, runtime leases

CREATE TABLE IF NOT EXISTS orchestration.agent_registry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_agent_key text NOT NULL UNIQUE,
  display_name text NOT NULL,
  trueforge_agent_id text,
  model_provider_id text NOT NULL,
  model_identifier text NOT NULL,
  role_description text NOT NULL,
  config_version integer NOT NULL DEFAULT 1,
  enabled boolean NOT NULL DEFAULT true,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.workflow_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  initiated_by text NOT NULL REFERENCES auth."user"(id) ON DELETE RESTRICT,
  idempotency_key text,
  status text NOT NULL DEFAULT 'draft',
  current_stage text NOT NULL DEFAULT 'intake_planning',
  objective_snapshot text NOT NULL,
  approved_plan_id uuid,
  approved_plan_version integer,
  latest_checkpoint_id uuid,
  error_summary text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.workflow_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES orchestration.workflow_runs(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  sequence_no integer NOT NULL,
  stage_key text NOT NULL,
  agent_id text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  input_contract_version text NOT NULL,
  output_contract_version text NOT NULL,
  attempt_no integer NOT NULL DEFAULT 1,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.agent_invocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  step_id uuid NOT NULL REFERENCES orchestration.workflow_steps(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  trueforge_session_id text,
  turn_id text,
  agent_key text NOT NULL,
  input_ref text,
  output_ref text,
  status text NOT NULL DEFAULT 'queued',
  event_cursor text,
  error_code text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.workflow_checkpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES orchestration.workflow_runs(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  step_id uuid REFERENCES orchestration.workflow_steps(id) ON DELETE SET NULL,
  checkpoint_version integer NOT NULL,
  state_json jsonb NOT NULL,
  artifacts_manifest_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.human_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES orchestration.workflow_runs(id) ON DELETE CASCADE,
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  interaction_type text NOT NULL,
  required_permission text NOT NULL,
  request_payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  decision_payload jsonb,
  requested_at timestamptz NOT NULL DEFAULT now(),
  responded_by text REFERENCES auth."user"(id) ON DELETE SET NULL,
  responded_at timestamptz
);

CREATE TABLE IF NOT EXISTS orchestration.project_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  run_id uuid REFERENCES orchestration.workflow_runs(id) ON DELETE SET NULL,
  seq_no bigint NOT NULL,
  event_version integer NOT NULL DEFAULT 1,
  event_type text NOT NULL,
  idempotency_key text NOT NULL,
  payload_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.outbox_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL UNIQUE REFERENCES orchestration.project_events(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'dispatched', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  available_at timestamptz NOT NULL DEFAULT now(),
  dispatched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orchestration.background_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_name text NOT NULL,
  bullmq_job_id text NOT NULL,
  project_id uuid REFERENCES research.projects(id) ON DELETE SET NULL,
  job_type text NOT NULL,
  is_model_job boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'active', 'completed', 'failed')),
  attempts_made integer NOT NULL DEFAULT 0,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  result_json jsonb,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE IF NOT EXISTS orchestration.runtime_leases (
  resource_key text PRIMARY KEY,
  holder text NOT NULL,
  fencing_token bigint NOT NULL,
  acquired_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
