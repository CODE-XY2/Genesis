-- Migration 0005: Research plans, tasks, hypotheses, gaps, datasets, simulations, calculations, analyses, validations, reports

CREATE TABLE IF NOT EXISTS research.research_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  version integer NOT NULL,
  objective_snapshot text NOT NULL,
  plan_json jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'awaiting_approval', 'approved', 'rejected', 'superseded')),
  created_by text NOT NULL REFERENCES auth."user"(id) ON DELETE RESTRICT,
  approved_by text REFERENCES auth."user"(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.research_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  plan_id uuid REFERENCES research.research_plans(id) ON DELETE SET NULL,
  parent_task_id uuid,
  task_key text NOT NULL,
  title text NOT NULL,
  assigned_agent text,
  depends_on_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.hypotheses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 1,
  statement text NOT NULL,
  rationale text NOT NULL,
  status text NOT NULL DEFAULT 'proposed',
  supersedes_id uuid,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.research_gaps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  gap_type text NOT NULL,
  description text NOT NULL,
  supporting_evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  severity text NOT NULL DEFAULT 'medium',
  status text NOT NULL DEFAULT 'open',
  next_action text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.datasets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  artifact_id uuid REFERENCES research.artifacts(id) ON DELETE SET NULL,
  dataset_type text NOT NULL,
  schema_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  row_count integer,
  units_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  provenance_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  quality_status text NOT NULL DEFAULT 'unvalidated',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.simulation_specs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 1,
  methodology text NOT NULL,
  assumptions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  parameters_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  variables_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  required_inputs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  expected_outputs_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  validation_plan_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.simulation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  spec_id uuid REFERENCES research.simulation_specs(id) ON DELETE SET NULL,
  sandbox_provider text NOT NULL DEFAULT 'daytona',
  sandbox_id text,
  execution_status text NOT NULL DEFAULT 'pending',
  exit_code integer,
  stdout_ref text,
  stderr_ref text,
  code_artifact_id uuid REFERENCES research.artifacts(id) ON DELETE SET NULL,
  output_artifact_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.calculations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  expression_method text NOT NULL,
  inputs_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  units text,
  result_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  engine_version text NOT NULL,
  validation_status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  dataset_id uuid REFERENCES research.datasets(id) ON DELETE SET NULL,
  analysis_type text NOT NULL,
  method text NOT NULL,
  result_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  artifact_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  agent_invocation_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.validations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  target_type text NOT NULL,
  target_id uuid NOT NULL,
  validation_type text NOT NULL,
  status text NOT NULL,
  checks_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  reviewer text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  artifact_id uuid REFERENCES research.artifacts(id) ON DELETE SET NULL,
  report_type text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  executive_summary text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  generated_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
