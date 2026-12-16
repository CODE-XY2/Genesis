-- Migration 0010: Enforce at most one active Genesis workflow run per project under concurrency

CREATE UNIQUE INDEX IF NOT EXISTS workflow_runs_single_active_per_project_uidx
  ON orchestration.workflow_runs (research_id)
  WHERE status NOT IN ('completed', 'failed', 'cancelled');
