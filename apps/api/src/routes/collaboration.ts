import { Hono } from "hono";
import {
  AccessRequestDecisionSchema,
  CreateAccessRequestSchema,
  CreateInvitationSchema,
  TransferOwnershipSchema,
  UpdateMembershipSchema,
} from "@genesis/contracts";
import { z } from "zod";
import { getRequestId, jsonSuccess } from "../lib/responses.js";
import { parseJsonBody, parseUuidParam } from "../lib/validate.js";
import { getAuthenticatedActor } from "../middleware/auth.js";
import type { Stage2Runtime } from "../runtime.js";
import {
  acceptProjectInvitation,
  createAccessRequest,
  createProjectInvitation,
  decideAccessRequest,
  listProjectAccessRequests,
  listProjectInvitations,
  listProjectMembers,
  revokeProjectMember,
  transferProjectOwnership,
  updateMembershipAndOverrides,
} from "../services/projects.js";

const AcceptInvitationSchema = z.object({
  token: z.string().min(10),
});

export function createCollaborationRoutes(runtime: Stage2Runtime): Hono {
  const router = new Hono();

  router.get("/projects/:id/access-requests", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const items = await listProjectAccessRequests(runtime.db, {
      actorUserId: actor.userId,
      projectId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, { items });
  });

  router.get("/projects/:id/invitations", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const items = await listProjectInvitations(runtime.db, {
      actorUserId: actor.userId,
      projectId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, { items });
  });

  router.post("/projects/:id/access-requests", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, CreateAccessRequestSchema);
    const created = await createAccessRequest(runtime.db, {
      requesterUserId: actor.userId,
      projectId,
      message: input.message,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, created, 201);
  });

  router.post("/access-requests/:id/decision", async (c) => {
    const actor = getAuthenticatedActor(c);
    const accessRequestId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, AccessRequestDecisionSchema);
    const decided = await decideAccessRequest(runtime.db, {
      actorUserId: actor.userId,
      accessRequestId,
      decision: input.decision,
      assignedRole: input.assigned_role,
      decisionNote: input.decision_note,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, decided);
  });

  router.post("/projects/:id/invitations", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, CreateInvitationSchema);
    const created = await createProjectInvitation(runtime.db, {
      actorUserId: actor.userId,
      projectId,
      invitedEmail: input.invited_email,
      invitedRole: input.invited_role,
      expiresInHours: input.expires_in_hours,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, created, 201);
  });

  router.post("/invitations/accept", async (c) => {
    const actor = getAuthenticatedActor(c);
    const input = await parseJsonBody(c, AcceptInvitationSchema);
    const result = await acceptProjectInvitation(runtime.db, {
      userId: actor.userId,
      userEmail: actor.email,
      inviteToken: input.token,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, result);
  });

  router.get("/projects/:id/members", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const members = await listProjectMembers(runtime.db, {
      actorUserId: actor.userId,
      projectId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, { items: members });
  });

  router.patch("/projects/:id/members/:userId", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const targetUserId = c.req.param("userId");
    const input = await parseJsonBody(c, UpdateMembershipSchema);
    const updated = await updateMembershipAndOverrides(runtime.db, {
      actorUserId: actor.userId,
      projectId,
      targetUserId,
      role: input.role,
      overrides: input.overrides,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, updated);
  });

  router.delete("/projects/:id/members/:userId", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const targetUserId = c.req.param("userId");
    const revoked = await revokeProjectMember(runtime.db, {
      actorUserId: actor.userId,
      projectId,
      targetUserId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, revoked);
  });

  router.post("/projects/:id/transfer-ownership", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, TransferOwnershipSchema);
    const transferred = await transferProjectOwnership(runtime.db, {
      actorUserId: actor.userId,
      projectId,
      newOwnerUserId: input.new_owner_user_id,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, transferred);
  });

  return router;
}
