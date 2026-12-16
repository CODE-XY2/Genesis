import type { PermissionKey, ProjectRole } from "@genesis/contracts";
import {
  collaborationSchema,
  projectMemberPermissionOverrides,
  projectMemberships,
  projects,
  rolePermissions,
  userProfiles,
  type GenesisDb,
  type GenesisTx,
} from "@genesis/database";
import { and, eq, gt, isNull, ne, or, sql } from "drizzle-orm";
import { notFoundError, permissionDeniedError, unauthenticatedError } from "../lib/errors.js";
import { recordAuditEvent } from "./audit.js";

export interface ResolvedProjectAccess {
  userId: string;
  projectId: string;
  membershipId: string;
  role: ProjectRole;
  permissions: Record<string, boolean>;
}

/**
 * Verifies user account status, resolves active project & membership,
 * merges default role matrix + explicit member overrides (deny precedes grant),
 * enforces the required permission key, and audits denied attempts.
 */
export async function resolveAndAuthorizeProjectAccess(
  db: GenesisDb,
  options: {
    userId: string;
    projectId: string;
    requiredPermission: PermissionKey;
    requestId?: string;
  },
): Promise<ResolvedProjectAccess> {
  const { userId, projectId, requiredPermission, requestId } = options;

  const profileRows = await db
    .select({ accountStatus: userProfiles.accountStatus })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);

  if (profileRows[0] && profileRows[0].accountStatus !== "active") {
    throw unauthenticatedError("Account is disabled or suspended.");
  }

  const projectRows = await db
    .select({
      id: projects.id,
      visibility: projects.visibility,
      status: projects.status,
    })
    .from(projects)
    .where(and(eq(projects.id, projectId), ne(projects.status, "soft_deleted")))
    .limit(1);

  const project = projectRows[0];
  if (!project) {
    throw notFoundError("Project not found.");
  }

  const membershipRows = await db
    .select({
      id: projectMemberships.id,
      role: projectMemberships.role,
      status: projectMemberships.status,
    })
    .from(projectMemberships)
    .where(
      and(
        eq(projectMemberships.projectId, projectId),
        eq(projectMemberships.userId, userId),
        eq(projectMemberships.status, "active"),
      ),
    )
    .limit(1);

  const membership = membershipRows[0];
  if (!membership) {
    await recordAuditEvent(db, {
      actorUserId: userId,
      projectId,
      category: "rbac",
      action: `permission.${requiredPermission}`,
      targetType: "project",
      targetId: projectId,
      decision: "deny",
      requestId,
      metadata: { reason: "no_active_membership" },
    });
    // Non-disclosing 404 for private projects; 403 for discoverable projects
    if (project.visibility === "private") {
      throw notFoundError("Project not found.");
    }
    throw permissionDeniedError("Active project membership is required.");
  }

  const role = membership.role as ProjectRole;
  const presetRows = await db
    .select({
      permissionKey: rolePermissions.permissionKey,
      allowed: rolePermissions.allowed,
    })
    .from(rolePermissions)
    .where(eq(rolePermissions.role, role));

  const permissions: Record<string, boolean> = {};
  for (const row of presetRows) {
    permissions[row.permissionKey] = row.allowed;
  }

  const now = new Date();
  const overrideRows = await db
    .select({
      permissionKey: projectMemberPermissionOverrides.permissionKey,
      effect: projectMemberPermissionOverrides.effect,
    })
    .from(projectMemberPermissionOverrides)
    .where(
      and(
        eq(projectMemberPermissionOverrides.membershipId, membership.id),
        or(
          isNull(projectMemberPermissionOverrides.expiresAt),
          gt(projectMemberPermissionOverrides.expiresAt, now),
        ),
      ),
    );

  // Apply grants first, then explicit denies so deny always wins on conflict
  for (const ov of overrideRows) {
    if (ov.effect === "grant") permissions[ov.permissionKey] = true;
  }
  for (const ov of overrideRows) {
    if (ov.effect === "deny") permissions[ov.permissionKey] = false;
  }

  if (!permissions[requiredPermission]) {
    await recordAuditEvent(db, {
      actorUserId: userId,
      projectId,
      category: "rbac",
      action: `permission.${requiredPermission}`,
      targetType: "project",
      targetId: projectId,
      decision: "deny",
      requestId,
      metadata: { role },
    });
    throw permissionDeniedError(`Missing required permission: ${requiredPermission}`);
  }

  return {
    userId,
    projectId,
    membershipId: membership.id,
    role,
    permissions,
  };
}

/**
 * Executes a project-scoped operation inside a PostgreSQL transaction with:
 * 1. API-level RBAC enforcement
 * 2. Transaction-local tenant context (`app.current_user_id`, `app.current_project_id`)
 * 3. `SET LOCAL ROLE genesis_runtime` so PostgreSQL Row-Level Security policies
 *    and append-only `audit` privileges are enforced at the database kernel level.
 */
export async function withAuthorizedProjectTx<T>(
  db: GenesisDb,
  options: {
    userId: string;
    projectId: string;
    requiredPermission: PermissionKey;
    requestId?: string;
  },
  fn: (tx: GenesisTx, access: ResolvedProjectAccess) => Promise<T>,
): Promise<T> {
  const access = await resolveAndAuthorizeProjectAccess(db, options);

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT
        set_config('app.current_user_id', ${access.userId}, true),
        set_config('app.current_project_id', ${access.projectId}, true)`,
    );
    await tx.execute(sql`SET LOCAL ROLE genesis_runtime`);
    return fn(tx, access);
  });
}

export { collaborationSchema };
