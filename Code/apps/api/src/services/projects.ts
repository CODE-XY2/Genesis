import crypto from "node:crypto";
import type { PermissionKey, ProjectRole } from "@genesis/contracts";
import {
  authUser,
  notifications,
  projectAccessRequests,
  projectInvitations,
  projectMemberPermissionOverrides,
  projectMemberships,
  projects,
  type GenesisDb,
} from "@genesis/database";
import { sha256Hex } from "@genesis/shared";
import { and, desc, eq, ne, or } from "drizzle-orm";
import { emitProjectEventTx } from "../events/outbox.js";
import {
  conflictError,
  notFoundError,
  permissionDeniedError,
  validationError,
} from "../lib/errors.js";
import { recordAuditEvent } from "./audit.js";
import { resolveAndAuthorizeProjectAccess, withAuthorizedProjectTx } from "./rbac.js";

export async function createProjectWithOwner(
  db: GenesisDb,
  options: {
    ownerUserId: string;
    requestId?: string;
    input: {
      title: string;
      description?: string | null;
      research_domain?: string | null;
      objective: string;
      constraints_json: Record<string, unknown>;
      desired_outcomes_json: string[];
      visibility: "private" | "discoverable";
    };
  },
) {
  const { ownerUserId, requestId, input } = options;

  return db.transaction(async (tx) => {
    const [project] = await tx
      .insert(projects)
      .values({
        title: input.title,
        description: input.description ?? null,
        researchDomain: input.research_domain ?? null,
        objective: input.objective,
        constraintsJson: input.constraints_json,
        desiredOutcomesJson: input.desired_outcomes_json,
        ownerUserId,
        visibility: input.visibility,
        status: "active",
        version: 1,
      })
      .returning();

    const [membership] = await tx
      .insert(projectMemberships)
      .values({
        projectId: project!.id,
        userId: ownerUserId,
        role: "owner",
        status: "active",
        invitedBy: ownerUserId,
      })
      .returning();

    await emitProjectEventTx(tx, {
      projectId: project!.id,
      eventType: "project.created",
      idempotencyKey: `project-created-${project!.id}`,
      payload: {
        project_id: project!.id,
        title: project!.title,
        visibility: project!.visibility,
        owner_user_id: ownerUserId,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: ownerUserId,
      projectId: project!.id,
      category: "ownership",
      action: "project.created",
      targetType: "project",
      targetId: project!.id,
      decision: "allow",
      requestId,
    });

    return { project: project!, membership: membership! };
  });
}

export async function listAccessibleProjects(
  db: GenesisDb,
  userId: string,
  options: { limit: number; offset: number },
) {
  const rows = await db
    .select({
      project: projects,
      role: projectMemberships.role,
    })
    .from(projectMemberships)
    .innerJoin(projects, eq(projectMemberships.projectId, projects.id))
    .where(
      and(
        eq(projectMemberships.userId, userId),
        eq(projectMemberships.status, "active"),
        ne(projects.status, "soft_deleted"),
      ),
    )
    .orderBy(desc(projects.updatedAt))
    .limit(options.limit)
    .offset(options.offset);

  return rows.map((r) => ({ ...r.project, memberRole: r.role }));
}

/**
 * Returns ONLY approved discoverable metadata projection (never objectives, artifacts, runs, or events).
 */
export async function listDiscoverableProjects(
  db: GenesisDb,
  options: { limit: number; offset: number },
) {
  return db
    .select({
      id: projects.id,
      title: projects.title,
      description: projects.description,
      researchDomain: projects.researchDomain,
      visibility: projects.visibility,
      status: projects.status,
      createdAt: projects.createdAt,
    })
    .from(projects)
    .where(and(eq(projects.visibility, "discoverable"), eq(projects.status, "active")))
    .orderBy(desc(projects.createdAt))
    .limit(options.limit)
    .offset(options.offset);
}

export async function getAuthorizedProject(
  db: GenesisDb,
  options: { userId: string; projectId: string; requestId?: string },
) {
  return withAuthorizedProjectTx(
    db,
    { ...options, requiredPermission: "view_project" },
    async (tx, access) => {
      const rows = await tx
        .select()
        .from(projects)
        .where(and(eq(projects.id, options.projectId), ne(projects.status, "soft_deleted")))
        .limit(1);

      if (!rows[0]) throw notFoundError("Project not found.");
      return { project: rows[0], access };
    },
  );
}

export async function updateAuthorizedProject(
  db: GenesisDb,
  options: {
    userId: string;
    projectId: string;
    requestId?: string;
    input: {
      title?: string;
      description?: string | null;
      research_domain?: string | null;
      objective?: string;
      constraints_json?: Record<string, unknown>;
      desired_outcomes_json?: string[];
      visibility?: "private" | "discoverable";
      expected_version: number;
    };
  },
) {
  return withAuthorizedProjectTx(
    db,
    { userId: options.userId, projectId: options.projectId, requiredPermission: "edit_research_prompt", requestId: options.requestId },
    async (tx) => {
      const updated = await tx
        .update(projects)
        .set({
          ...(options.input.title !== undefined ? { title: options.input.title } : {}),
          ...(options.input.description !== undefined ? { description: options.input.description } : {}),
          ...(options.input.research_domain !== undefined ? { researchDomain: options.input.research_domain } : {}),
          ...(options.input.objective !== undefined ? { objective: options.input.objective } : {}),
          ...(options.input.constraints_json !== undefined ? { constraintsJson: options.input.constraints_json } : {}),
          ...(options.input.desired_outcomes_json !== undefined ? { desiredOutcomesJson: options.input.desired_outcomes_json } : {}),
          ...(options.input.visibility !== undefined ? { visibility: options.input.visibility } : {}),
          version: options.input.expected_version + 1,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(projects.id, options.projectId),
            eq(projects.version, options.input.expected_version),
            ne(projects.status, "soft_deleted"),
          ),
        )
        .returning();

      if (!updated[0]) {
        throw conflictError("Project version conflict or project not found.");
      }

      await emitProjectEventTx(tx, {
        projectId: options.projectId,
        eventType: "project.updated",
        idempotencyKey: `project-updated-${options.projectId}-v${updated[0].version}`,
        payload: { project_id: options.projectId, version: updated[0].version },
      });

      return updated[0];
    },
  );
}

export async function archiveAuthorizedProject(
  db: GenesisDb,
  options: { userId: string; projectId: string; requestId?: string },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "manage_members",
    requestId: options.requestId,
  });

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(projects)
      .set({ status: "archived", archivedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(projects.id, options.projectId), ne(projects.status, "soft_deleted")))
      .returning();

    if (!updated) throw notFoundError("Project not found.");

    await recordAuditEvent(tx, {
      actorUserId: options.userId,
      projectId: options.projectId,
      category: "membership",
      action: "project.archived",
      targetType: "project",
      targetId: options.projectId,
      decision: "allow",
      requestId: options.requestId,
    });
    return updated;
  });
}

export async function softDeleteAuthorizedProject(
  db: GenesisDb,
  options: { userId: string; projectId: string; requestId?: string },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "delete_project",
    requestId: options.requestId,
  });

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(projects)
      .set({ status: "soft_deleted", deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(projects.id, options.projectId))
      .returning();

    if (!updated) throw notFoundError("Project not found.");

    await recordAuditEvent(tx, {
      actorUserId: options.userId,
      projectId: options.projectId,
      category: "ownership",
      action: "project.soft_deleted",
      targetType: "project",
      targetId: options.projectId,
      decision: "allow",
      requestId: options.requestId,
    });
    return updated;
  });
}

export async function createAccessRequest(
  db: GenesisDb,
  options: { requesterUserId: string; projectId: string; message?: string; requestId?: string },
) {
  const projRows = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, options.projectId), ne(projects.status, "soft_deleted")))
    .limit(1);

  const project = projRows[0];
  if (!project || project.visibility !== "discoverable") {
    throw notFoundError("Discoverable project not found.");
  }

  const existingMember = await db
    .select({ id: projectMemberships.id })
    .from(projectMemberships)
    .where(
      and(
        eq(projectMemberships.projectId, options.projectId),
        eq(projectMemberships.userId, options.requesterUserId),
        eq(projectMemberships.status, "active"),
      ),
    )
    .limit(1);

  if (existingMember[0]) {
    throw conflictError("You are already an active member of this project.");
  }

  return db.transaction(async (tx) => {
    const [reqRow] = await tx
      .insert(projectAccessRequests)
      .values({
        projectId: options.projectId,
        requesterUserId: options.requesterUserId,
        message: options.message ?? null,
        status: "pending",
      })
      .returning();

    await tx.insert(notifications).values({
      recipientUserId: project.ownerUserId,
      projectId: options.projectId,
      type: "access_request.created",
      payloadJson: { access_request_id: reqRow!.id, requester_user_id: options.requesterUserId },
    });

    await recordAuditEvent(tx, {
      actorUserId: options.requesterUserId,
      projectId: options.projectId,
      category: "access_request",
      action: "access_request.created",
      targetType: "access_request",
      targetId: reqRow!.id,
      decision: "info",
      requestId: options.requestId,
    });

    return reqRow!;
  });
}

export async function decideAccessRequest(
  db: GenesisDb,
  options: {
    actorUserId: string;
    accessRequestId: string;
    decision: "approve" | "reject";
    assignedRole: Exclude<ProjectRole, "owner">;
    decisionNote?: string;
    requestId?: string;
  },
) {
  const reqRows = await db
    .select()
    .from(projectAccessRequests)
    .where(eq(projectAccessRequests.id, options.accessRequestId))
    .limit(1);

  const reqRow = reqRows[0];
  if (!reqRow) throw notFoundError("Access request not found.");

  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.actorUserId,
    projectId: reqRow.projectId,
    requiredPermission: "manage_members",
    requestId: options.requestId,
  });

  if (reqRow.status !== "pending") {
    throw conflictError(`Access request is already ${reqRow.status}.`);
  }

  return db.transaction(async (tx) => {
    const nextStatus = options.decision === "approve" ? "approved" : "rejected";
    const [updatedReq] = await tx
      .update(projectAccessRequests)
      .set({
        status: nextStatus,
        assignedRole: options.decision === "approve" ? options.assignedRole : null,
        decisionNote: options.decisionNote ?? null,
        decidedBy: options.actorUserId,
        decidedAt: new Date(),
      })
      .where(and(eq(projectAccessRequests.id, reqRow.id), eq(projectAccessRequests.status, "pending")))
      .returning();

    if (!updatedReq) throw conflictError("Access request already decided.");

    if (options.decision === "approve") {
      await tx
        .insert(projectMemberships)
        .values({
          projectId: reqRow.projectId,
          userId: reqRow.requesterUserId,
          role: options.assignedRole,
          status: "active",
          invitedBy: options.actorUserId,
        })
        .onConflictDoUpdate({
          target: [projectMemberships.projectId, projectMemberships.userId],
          set: {
            role: options.assignedRole,
            status: "active",
            revokedAt: null,
            updatedAt: new Date(),
          },
        });
    }

    await tx.insert(notifications).values({
      recipientUserId: reqRow.requesterUserId,
      projectId: reqRow.projectId,
      type: `access_request.${nextStatus}`,
      payloadJson: {
        access_request_id: reqRow.id,
        decision: options.decision,
        assigned_role: options.decision === "approve" ? options.assignedRole : null,
      },
    });

    await emitProjectEventTx(tx, {
      projectId: reqRow.projectId,
      eventType: "access_request.decided",
      idempotencyKey: `access-req-${reqRow.id}-${nextStatus}`,
      payload: {
        access_request_id: reqRow.id,
        decision: nextStatus,
        requester_user_id: reqRow.requesterUserId,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: options.actorUserId,
      projectId: reqRow.projectId,
      category: "access_request",
      action: `access_request.${nextStatus}`,
      targetType: "access_request",
      targetId: reqRow.id,
      decision: "allow",
      requestId: options.requestId,
      metadata: {
        requester_user_id: reqRow.requesterUserId,
        assigned_role: options.decision === "approve" ? options.assignedRole : null,
      },
    });

    return updatedReq;
  });
}

export async function listProjectMembers(
  db: GenesisDb,
  options: { actorUserId: string; projectId: string; requestId?: string },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.actorUserId,
    projectId: options.projectId,
    requiredPermission: "manage_members",
    requestId: options.requestId,
  });

  return db
    .select({
      membershipId: projectMemberships.id,
      userId: projectMemberships.userId,
      role: projectMemberships.role,
      status: projectMemberships.status,
      joinedAt: projectMemberships.joinedAt,
      userEmail: authUser.email,
      userName: authUser.name,
    })
    .from(projectMemberships)
    .innerJoin(authUser, eq(projectMemberships.userId, authUser.id))
    .where(eq(projectMemberships.projectId, options.projectId));
}

export async function listProjectAccessRequests(
  db: GenesisDb,
  options: { actorUserId: string; projectId: string; requestId?: string },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.actorUserId,
    projectId: options.projectId,
    requiredPermission: "manage_members",
    requestId: options.requestId,
  });

  return db
    .select({
      id: projectAccessRequests.id,
      projectId: projectAccessRequests.projectId,
      requesterUserId: projectAccessRequests.requesterUserId,
      message: projectAccessRequests.message,
      status: projectAccessRequests.status,
      assignedRole: projectAccessRequests.assignedRole,
      createdAt: projectAccessRequests.createdAt,
      decidedAt: projectAccessRequests.decidedAt,
      requesterName: authUser.name,
      requesterEmail: authUser.email,
    })
    .from(projectAccessRequests)
    .innerJoin(authUser, eq(projectAccessRequests.requesterUserId, authUser.id))
    .where(eq(projectAccessRequests.projectId, options.projectId))
    .orderBy(desc(projectAccessRequests.createdAt));
}

export async function listProjectInvitations(
  db: GenesisDb,
  options: { actorUserId: string; projectId: string; requestId?: string },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.actorUserId,
    projectId: options.projectId,
    requiredPermission: "manage_members",
    requestId: options.requestId,
  });

  return db
    .select({
      id: projectInvitations.id,
      projectId: projectInvitations.projectId,
      invitedEmail: projectInvitations.invitedEmail,
      invitedRole: projectInvitations.invitedRole,
      status: projectInvitations.status,
      expiresAt: projectInvitations.expiresAt,
      createdAt: projectInvitations.createdAt,
    })
    .from(projectInvitations)
    .where(eq(projectInvitations.projectId, options.projectId))
    .orderBy(desc(projectInvitations.createdAt));
}

export async function updateMembershipAndOverrides(
  db: GenesisDb,
  options: {
    actorUserId: string;
    projectId: string;
    targetUserId: string;
    role?: Exclude<ProjectRole, "owner">;
    overrides?: Array<{ permission_key: PermissionKey; effect: "grant" | "deny"; reason?: string }>;
    requestId?: string;
  },
) {
  const actorAccess = await resolveAndAuthorizeProjectAccess(db, {
    userId: options.actorUserId,
    projectId: options.projectId,
    requiredPermission: "manage_members",
    requestId: options.requestId,
  });

  const targetRows = await db
    .select()
    .from(projectMemberships)
    .where(
      and(
        eq(projectMemberships.projectId, options.projectId),
        eq(projectMemberships.userId, options.targetUserId),
        eq(projectMemberships.status, "active"),
      ),
    )
    .limit(1);

  const target = targetRows[0];
  if (!target) throw notFoundError("Active project membership not found.");
  if (target.role === "owner") {
    throw permissionDeniedError("Project owner role can only change via transfer-ownership.");
  }
  if (actorAccess.role !== "owner" && options.role === "admin") {
    throw permissionDeniedError("Only the project owner can promote a member to admin.");
  }

  return db.transaction(async (tx) => {
    let updatedMembership = target;
    if (options.role) {
      const [m] = await tx
        .update(projectMemberships)
        .set({ role: options.role, updatedAt: new Date() })
        .where(eq(projectMemberships.id, target.id))
        .returning();
      updatedMembership = m!;
    }

    if (options.overrides && options.overrides.length > 0) {
      for (const ov of options.overrides) {
        await tx
          .insert(projectMemberPermissionOverrides)
          .values({
            membershipId: target.id,
            projectId: options.projectId,
            permissionKey: ov.permission_key,
            effect: ov.effect,
            grantedBy: options.actorUserId,
            reason: ov.reason ?? null,
          })
          .onConflictDoUpdate({
            target: [
              projectMemberPermissionOverrides.membershipId,
              projectMemberPermissionOverrides.permissionKey,
            ],
            set: {
              effect: ov.effect,
              grantedBy: options.actorUserId,
              reason: ov.reason ?? null,
            },
          });
      }
    }

    await emitProjectEventTx(tx, {
      projectId: options.projectId,
      eventType: "membership.changed",
      idempotencyKey: `membership-update-${target.id}-${Date.now()}`,
      payload: {
        target_user_id: options.targetUserId,
        new_role: updatedMembership.role,
        overrides_count: options.overrides?.length ?? 0,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: options.actorUserId,
      projectId: options.projectId,
      category: "membership",
      action: "membership.updated",
      targetType: "user",
      targetId: options.targetUserId,
      decision: "allow",
      requestId: options.requestId,
      metadata: {
        role: updatedMembership.role,
        overrides: options.overrides ?? [],
      },
    });

    return updatedMembership;
  });
}

export async function revokeProjectMember(
  db: GenesisDb,
  options: {
    actorUserId: string;
    projectId: string;
    targetUserId: string;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.actorUserId,
    projectId: options.projectId,
    requiredPermission: "manage_members",
    requestId: options.requestId,
  });

  const targetRows = await db
    .select()
    .from(projectMemberships)
    .where(
      and(
        eq(projectMemberships.projectId, options.projectId),
        eq(projectMemberships.userId, options.targetUserId),
        eq(projectMemberships.status, "active"),
      ),
    )
    .limit(1);

  const target = targetRows[0];
  if (!target) throw notFoundError("Active project membership not found.");
  if (target.role === "owner") {
    throw permissionDeniedError("Owner cannot be removed; use transfer-ownership first.");
  }

  return db.transaction(async (tx) => {
    const [revoked] = await tx
      .update(projectMemberships)
      .set({ status: "revoked", revokedAt: new Date(), updatedAt: new Date() })
      .where(eq(projectMemberships.id, target.id))
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: options.actorUserId,
      projectId: options.projectId,
      category: "membership",
      action: "membership.revoked",
      targetType: "user",
      targetId: options.targetUserId,
      decision: "allow",
      requestId: options.requestId,
    });

    return revoked!;
  });
}

export async function transferProjectOwnership(
  db: GenesisDb,
  options: {
    actorUserId: string;
    projectId: string;
    newOwnerUserId: string;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.actorUserId,
    projectId: options.projectId,
    requiredPermission: "transfer_ownership",
    requestId: options.requestId,
  });

  if (options.actorUserId === options.newOwnerUserId) {
    throw validationError("Target user is already the project owner.");
  }

  return db.transaction(async (tx) => {
    const targetRows = await tx
      .select()
      .from(projectMemberships)
      .where(
        and(
          eq(projectMemberships.projectId, options.projectId),
          eq(projectMemberships.userId, options.newOwnerUserId),
          eq(projectMemberships.status, "active"),
        ),
      )
      .limit(1);

    const target = targetRows[0];
    if (!target) {
      throw notFoundError("New owner must already be an active project member.");
    }

    // Demote current owner BEFORE promoting new owner to preserve partial unique index
    await tx
      .update(projectMemberships)
      .set({ role: "admin", updatedAt: new Date() })
      .where(
        and(
          eq(projectMemberships.projectId, options.projectId),
          eq(projectMemberships.userId, options.actorUserId),
          eq(projectMemberships.role, "owner"),
          eq(projectMemberships.status, "active"),
        ),
      );

    await tx
      .update(projectMemberships)
      .set({ role: "owner", updatedAt: new Date() })
      .where(eq(projectMemberships.id, target.id));

    const [updatedProject] = await tx
      .update(projects)
      .set({ ownerUserId: options.newOwnerUserId, updatedAt: new Date() })
      .where(eq(projects.id, options.projectId))
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: options.actorUserId,
      projectId: options.projectId,
      category: "ownership",
      action: "project.ownership_transferred",
      targetType: "user",
      targetId: options.newOwnerUserId,
      decision: "allow",
      requestId: options.requestId,
      metadata: { previous_owner: options.actorUserId, new_owner: options.newOwnerUserId },
    });

    return updatedProject!;
  });
}

export async function createProjectInvitation(
  db: GenesisDb,
  options: {
    actorUserId: string;
    projectId: string;
    invitedEmail: string;
    invitedRole: Exclude<ProjectRole, "owner">;
    expiresInHours: number;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.actorUserId,
    projectId: options.projectId,
    requiredPermission: "manage_members",
    requestId: options.requestId,
  });

  const rawToken = crypto.randomBytes(24).toString("hex");
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + options.expiresInHours * 3600 * 1000);

  const [inv] = await db
    .insert(projectInvitations)
    .values({
      projectId: options.projectId,
      invitedEmail: options.invitedEmail.toLowerCase(),
      invitedRole: options.invitedRole,
      tokenHash,
      expiresAt,
      status: "pending",
      invitedBy: options.actorUserId,
    })
    .returning();

  await recordAuditEvent(db, {
    actorUserId: options.actorUserId,
    projectId: options.projectId,
    category: "membership",
    action: "invitation.created",
    targetType: "invitation",
    targetId: inv!.id,
    decision: "allow",
    requestId: options.requestId,
    metadata: { invited_role: options.invitedRole },
  });

  return { invitation: inv!, inviteToken: rawToken };
}

export async function acceptProjectInvitation(
  db: GenesisDb,
  options: { userId: string; userEmail: string; inviteToken: string; requestId?: string },
) {
  const tokenHash = sha256Hex(options.inviteToken);
  const invRows = await db
    .select()
    .from(projectInvitations)
    .where(and(eq(projectInvitations.tokenHash, tokenHash), eq(projectInvitations.status, "pending")))
    .limit(1);

  const inv = invRows[0];
  if (!inv) throw notFoundError("Valid pending invitation not found.");
  if (inv.expiresAt < new Date()) throw conflictError("Invitation has expired.");
  if (inv.invitedEmail.toLowerCase() !== options.userEmail.toLowerCase()) {
    throw permissionDeniedError("Invitation email does not match authenticated user.");
  }

  return db.transaction(async (tx) => {
    await tx
      .update(projectInvitations)
      .set({ status: "accepted", invitedUserId: options.userId, acceptedAt: new Date() })
      .where(eq(projectInvitations.id, inv.id));

    await tx
      .insert(projectMemberships)
      .values({
        projectId: inv.projectId,
        userId: options.userId,
        role: inv.invitedRole,
        status: "active",
        invitedBy: inv.invitedBy,
      })
      .onConflictDoUpdate({
        target: [projectMemberships.projectId, projectMemberships.userId],
        set: { role: inv.invitedRole, status: "active", revokedAt: null, updatedAt: new Date() },
      });

    await recordAuditEvent(tx, {
      actorUserId: options.userId,
      projectId: inv.projectId,
      category: "membership",
      action: "invitation.accepted",
      targetType: "invitation",
      targetId: inv.id,
      decision: "allow",
      requestId: options.requestId,
    });

    return { projectId: inv.projectId, role: inv.invitedRole };
  });
}

export { or };
