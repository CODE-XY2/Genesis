-- Migration 0003: Research projects and multi-user collaboration / RBAC tables

CREATE TABLE IF NOT EXISTS research.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  research_domain text,
  objective text NOT NULL DEFAULT '',
  constraints_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  desired_outcomes_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  owner_user_id text NOT NULL REFERENCES auth."user"(id) ON DELETE RESTRICT,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'discoverable')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived', 'soft_deleted')),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS collaboration.role_permissions (
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'researcher', 'viewer')),
  permission_key text NOT NULL,
  allowed boolean NOT NULL,
  PRIMARY KEY (role, permission_key)
);

CREATE TABLE IF NOT EXISTS collaboration.project_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES auth."user"(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'researcher', 'viewer')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  invited_by text REFERENCES auth."user"(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS collaboration.project_member_permission_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL REFERENCES collaboration.project_memberships(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  permission_key text NOT NULL,
  effect text NOT NULL CHECK (effect IN ('grant', 'deny')),
  granted_by text NOT NULL REFERENCES auth."user"(id) ON DELETE RESTRICT,
  expires_at timestamptz,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS collaboration.project_access_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  requester_user_id text NOT NULL REFERENCES auth."user"(id) ON DELETE CASCADE,
  message text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  assigned_role text CHECK (assigned_role IS NULL OR assigned_role IN ('admin', 'researcher', 'viewer')),
  decision_note text,
  decided_by text REFERENCES auth."user"(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS collaboration.project_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES research.projects(id) ON DELETE CASCADE,
  invited_email text NOT NULL,
  invited_user_id text REFERENCES auth."user"(id) ON DELETE SET NULL,
  invited_role text NOT NULL CHECK (invited_role IN ('admin', 'researcher', 'viewer')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  invited_by text NOT NULL REFERENCES auth."user"(id) ON DELETE RESTRICT,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS collaboration.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id text NOT NULL REFERENCES auth."user"(id) ON DELETE CASCADE,
  project_id uuid REFERENCES research.projects(id) ON DELETE CASCADE,
  type text NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
