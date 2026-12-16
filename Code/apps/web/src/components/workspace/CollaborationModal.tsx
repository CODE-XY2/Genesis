"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Copy, MailPlus, Shield, Trash2, UserCheck, X } from "lucide-react";
import type { PermissionKey, ProjectRole } from "@genesis/contracts";
import {
  createInvitation,
  decideAccessRequest,
  GenesisApiError,
  listProjectAccessRequests,
  listProjectInvitations,
  listProjectMembers,
  removeProjectMember,
  transferProjectOwnership,
  updateProjectMember,
} from "@/lib/api";
import type {
  ProjectAccessRequestRecord,
  ProjectInvitationRecord,
  ProjectMemberRecord,
} from "@/lib/types";
import { useGenesis } from "@/components/providers/GenesisProvider";
import { StatusBadge } from "@/components/ui/StatusBadge";

const SELECTABLE_ROLES: Array<Exclude<ProjectRole, "owner">> = ["admin", "researcher", "viewer"];

export function CollaborationModal({
  open,
  projectId,
  userRole,
  permissions,
  onClose,
}: {
  open: boolean;
  projectId: string;
  userRole: ProjectRole;
  permissions: PermissionKey[];
  onClose: () => void;
}) {
  const { user, pushToast } = useGenesis();
  const canManage = permissions.includes("manage_members");
  const isOwner = userRole === "owner";

  const [members, setMembers] = useState<ProjectMemberRecord[]>([]);
  const [requests, setRequests] = useState<ProjectAccessRequestRecord[]>([]);
  const [invitations, setInvitations] = useState<ProjectInvitationRecord[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Exclude<ProjectRole, "owner">>("researcher");
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadCollab = useCallback(async () => {
    if (!open || !canManage) return;
    setLoading(true);
    try {
      const [mRes, rRes, iRes] = await Promise.all([
        listProjectMembers(projectId),
        listProjectAccessRequests(projectId),
        listProjectInvitations(projectId),
      ]);
      setMembers(mRes.items);
      setRequests(rRes.items);
      setInvitations(iRes.items);
    } catch {
      // Backend enforces manage_members permission
    } finally {
      setLoading(false);
    }
  }, [open, canManage, projectId]);

  useEffect(() => {
    void loadCollab();
  }, [loadCollab]);

  if (!open) return null;

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    try {
      const res = await createInvitation(projectId, {
        invited_email: inviteEmail.trim(),
        invited_role: inviteRole,
      });
      setGeneratedToken(res.inviteToken);
      setInviteEmail("");
      pushToast({ tone: "success", title: "Invitation created" });
      await loadCollab();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Invitation failed",
        description: err instanceof GenesisApiError ? err.message : "Could not invite user.",
      });
    }
  };

  const handleRoleChange = async (targetUserId: string, role: Exclude<ProjectRole, "owner">) => {
    try {
      await updateProjectMember(projectId, targetUserId, { role });
      pushToast({ tone: "success", title: "Role updated" });
      await loadCollab();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Role change rejected",
        description: err instanceof GenesisApiError ? err.message : "Backend denied action.",
      });
    }
  };

  const handleDecision = async (reqId: string, decision: "approve" | "reject") => {
    try {
      await decideAccessRequest(reqId, {
        decision,
        ...(decision === "approve" ? { assigned_role: "researcher" } : {}),
      });
      pushToast({
        tone: decision === "approve" ? "success" : "info",
        title: decision === "approve" ? "Access approved" : "Access rejected",
      });
      await loadCollab();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Decision failed",
        description: err instanceof GenesisApiError ? err.message : "Unable to update request.",
      });
    }
  };

  const handleRemove = async (targetUserId: string) => {
    try {
      await removeProjectMember(projectId, targetUserId);
      pushToast({ tone: "info", title: "Member removed" });
      await loadCollab();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Removal failed",
        description: err instanceof GenesisApiError ? err.message : "Denied.",
      });
    }
  };

  const handleTransferOwnership = async (targetUserId: string, targetName: string) => {
    if (!window.confirm(`Transfer project ownership to ${targetName}?`)) return;
    try {
      await transferProjectOwnership(projectId, targetUserId);
      pushToast({ tone: "success", title: "Ownership transferred" });
      await loadCollab();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Transfer failed",
        description: err instanceof GenesisApiError ? err.message : "Only owner can transfer.",
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Project collaboration and permissions"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
    >
      <div className="glass-surface max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6">
        <div className="flex items-start justify-between border-b border-[var(--genesis-border)] pb-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--genesis-text)]">
              Project Team &amp; Permissions
            </h2>
            <p className="mt-0.5 text-xs text-[var(--genesis-muted)]">
              Your project role: <span className="font-semibold capitalize">{userRole}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close team modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!canManage ? (
          <div className="mt-4 rounded-xl border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-5 text-xs text-[var(--genesis-muted)]">
            <Shield className="mb-2 h-5 w-5 text-[var(--genesis-warning)]" />
            <p className="font-semibold text-[var(--genesis-text)]">
              Member management requires Owner or Admin permission
            </p>
            <p className="mt-1">
              Active granted permissions for your membership:{" "}
              {permissions.map((p) => p.replace(/_/g, " ")).join(", ") || "none"}.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-6">
            {/* Invite Collaborator */}
            <form
              onSubmit={(e) => void handleInvite(e)}
              className="surface-panel rounded-xl p-4"
            >
              <h3 className="flex items-center gap-2 text-xs font-semibold text-[var(--genesis-text)]">
                <MailPlus className="h-3.5 w-3.5 text-[var(--genesis-accent)]" />
                <span>Invite Collaborator</span>
              </h3>
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="collaborator@institution.org"
                  className="h-10 min-w-[200px] flex-1 rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 text-xs"
                />
                <select
                  aria-label="Invited role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as Exclude<ProjectRole, "owner">)}
                  className="h-10 rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 text-xs capitalize"
                >
                  {SELECTABLE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="h-10 rounded-lg bg-[var(--genesis-accent)] px-4 text-xs font-semibold text-[#080B0A]"
                >
                  Create Invite
                </button>
              </div>
              {generatedToken && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-[var(--genesis-accent)]/40 bg-[var(--genesis-accent-soft)] px-3 py-2 text-xs">
                  <span className="truncate font-mono text-[11px] text-[var(--genesis-text)]">
                    Invite Token: {generatedToken}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(generatedToken);
                      setCopiedToken(true);
                      setTimeout(() => setCopiedToken(false), 2000);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--genesis-accent)]"
                  >
                    {copiedToken ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedToken ? "Copied" : "Copy"}</span>
                  </button>
                </div>
              )}
            </form>

            {/* Pending Access Requests */}
            <section>
              <h3 className="text-xs font-semibold text-[var(--genesis-text)]">
                Access Requests ({requests.filter((r) => r.status === "pending").length} pending)
              </h3>
              {requests.length === 0 ? (
                <p className="mt-2 text-xs text-[var(--genesis-muted)]">No access requests.</p>
              ) : (
                <div className="mt-2 space-y-2">
                  {requests.map((req) => (
                    <div
                      key={req.id}
                      className="surface-panel flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[var(--genesis-text)]">
                          {req.requesterName} ({req.requesterEmail})
                        </p>
                        {req.message && (
                          <p className="mt-0.5 text-[var(--genesis-muted)]">{req.message}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={req.status} />
                        {req.status === "pending" && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleDecision(req.id, "approve")}
                              className="min-h-[32px] rounded-md bg-[var(--genesis-accent)] px-3 font-semibold text-[#080B0A]"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDecision(req.id, "reject")}
                              className="min-h-[32px] rounded-md border border-[var(--genesis-error)]/50 px-3 text-[var(--genesis-error)]"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Active Members */}
            <section>
              <h3 className="text-xs font-semibold text-[var(--genesis-text)]">
                Members ({members.length})
              </h3>
              {loading ? (
                <p className="mt-2 text-xs text-[var(--genesis-muted)]">Loading members...</p>
              ) : (
                <div className="mt-2 divide-y divide-[var(--genesis-border)] rounded-xl border border-[var(--genesis-border)] bg-[var(--genesis-surface)]">
                  {members.map((m) => (
                    <div
                      key={m.membershipId}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[var(--genesis-text)]">
                          {m.userName}{" "}
                          {m.userId === user?.id && (
                            <span className="text-[10px] text-[var(--genesis-accent)]">(you)</span>
                          )}
                        </p>
                        <p className="text-[11px] text-[var(--genesis-muted)]">{m.userEmail}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {m.role === "owner" ? (
                          <StatusBadge status="active" label="Owner" />
                        ) : (
                          <>
                            <select
                              aria-label={`Role for ${m.userName}`}
                              value={m.role}
                              onChange={(e) =>
                                void handleRoleChange(
                                  m.userId,
                                  e.target.value as Exclude<ProjectRole, "owner">,
                                )
                              }
                              className="h-8 rounded border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-2 text-xs capitalize"
                            >
                              {SELECTABLE_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                            {isOwner && (
                              <button
                                type="button"
                                title="Transfer Ownership"
                                onClick={() => void handleTransferOwnership(m.userId, m.userName)}
                                className="flex h-8 w-8 items-center justify-center rounded border border-[var(--genesis-border)] text-[var(--genesis-muted)] hover:text-[var(--genesis-accent)]"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Remove ${m.userName}`}
                              onClick={() => void handleRemove(m.userId)}
                              className="flex h-8 w-8 items-center justify-center rounded border border-[var(--genesis-border)] text-[var(--genesis-muted)] hover:text-[var(--genesis-error)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Invitations */}
            {invitations.length > 0 && (
              <section>
                <h3 className="text-xs font-semibold text-[var(--genesis-text)]">
                  Sent Invitations ({invitations.length})
                </h3>
                <div className="mt-2 space-y-1.5">
                  {invitations.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between rounded-lg border border-[var(--genesis-border)] px-3 py-2 text-xs"
                    >
                      <span>
                        {inv.invitedEmail} ({inv.invitedRole})
                      </span>
                      <StatusBadge status={inv.status} />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
