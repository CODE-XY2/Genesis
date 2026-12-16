"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Archive,
  ArrowRight,
  Compass,
  FolderPlus,
  KeyRound,
  Pencil,
  Search,
  Trash2,
} from "lucide-react";
import {
  acceptInvitation,
  archiveProject,
  createAccessRequest,
  deleteProject,
  GenesisApiError,
  listDiscoverableProjects,
  listProjects,
  updateProject,
} from "@/lib/api";
import type { DiscoverableProjectRecord, ProjectRecord } from "@/lib/types";
import { useGenesis } from "@/components/providers/GenesisProvider";
import { AppShell } from "@/components/shell/AppShell";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { NewResearchModal } from "@/components/research/NewResearchModal";

type FilterStatus = "all" | "active" | "draft" | "archived";

function ResearchListInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { authenticated, authLoading, pushToast } = useGenesis();

  const [tab, setTab] = useState<"mine" | "discover">("mine");
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [discoverable, setDiscoverable] = useState<DiscoverableProjectRecord[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newOpen, setNewOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ProjectRecord | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ProjectRecord | null>(null);
  const [requestTarget, setRequestTarget] = useState<DiscoverableProjectRecord | null>(null);
  const [requestMessage, setRequestMessage] = useState("");
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteToken, setInviteToken] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setNewOpen(true);
    }
  }, [searchParams]);

  const loadAll = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    setError(null);
    try {
      const [mineRes, discRes] = await Promise.all([
        listProjects({ limit: 100 }),
        listDiscoverableProjects({ limit: 50 }),
      ]);
      setProjects(mineRes.items);
      setDiscoverable(discRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load research threads.");
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    if (!authLoading && authenticated) {
      void loadAll();
    }
  }, [authLoading, authenticated, loadAll]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.researchDomain ?? "").toLowerCase().includes(q) ||
        p.objective.toLowerCase().includes(q)
      );
    });
  }, [projects, search, statusFilter]);

  const filteredDiscoverable = useMemo(() => {
    const mineIds = new Set(projects.map((p) => p.id));
    const q = search.trim().toLowerCase();
    return discoverable.filter((d) => {
      if (mineIds.has(d.id)) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        (d.researchDomain ?? "").toLowerCase().includes(q)
      );
    });
  }, [discoverable, projects, search]);

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || renameTitle.trim().length < 2) return;
    setBusyId(renameTarget.id);
    try {
      const updated = await updateProject(renameTarget.id, {
        title: renameTitle.trim(),
        expected_version: renameTarget.version,
      });
      setProjects((prev) =>
        prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)),
      );
      pushToast({ tone: "success", title: "Project renamed" });
      setRenameTarget(null);
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Rename failed",
        description: err instanceof GenesisApiError ? err.message : "Could not rename project.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleArchive = async (proj: ProjectRecord) => {
    setBusyId(proj.id);
    try {
      const updated = await archiveProject(proj.id);
      setProjects((prev) =>
        prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)),
      );
      pushToast({ tone: "info", title: `Archived "${proj.title}"` });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Archive failed",
        description: err instanceof GenesisApiError ? err.message : "Insufficient permissions.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await deleteProject(deleteTarget.id);
      setProjects((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      pushToast({ tone: "info", title: `Deleted "${deleteTarget.title}"` });
      setDeleteTarget(null);
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Delete failed",
        description: err instanceof GenesisApiError ? err.message : "Only the project owner can delete.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRequestAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestTarget) return;
    setBusyId(requestTarget.id);
    try {
      await createAccessRequest(requestTarget.id, requestMessage.trim() || undefined);
      pushToast({
        tone: "success",
        title: "Access request sent",
        description: `The owner of "${requestTarget.title}" will review your request.`,
      });
      setRequestTarget(null);
      setRequestMessage("");
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Request failed",
        description: err instanceof GenesisApiError ? err.message : "Unable to request access.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteToken.trim()) return;
    setBusyId("invite");
    try {
      await acceptInvitation(inviteToken.trim());
      pushToast({ tone: "success", title: "Invitation accepted" });
      setInviteModalOpen(false);
      setInviteToken("");
      await loadAll();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Invalid or expired invitation",
        description: err instanceof GenesisApiError ? err.message : "Could not join project.",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AppShell title="My Research" breadcrumbLabel="Dashboard" breadcrumbHref="/app">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-[var(--genesis-text-strong)]">
              Research Projects
            </h1>
            <p className="mt-1 text-xs text-[var(--genesis-muted)]">
              Resume active projects, create new research workspaces or request access to
              discoverable threads.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setInviteModalOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-3.5 text-xs font-medium text-[var(--genesis-text)]"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Join via Invite</span>
            </button>
            <button
              type="button"
              onClick={() => setNewOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[var(--genesis-accent)] px-4 text-xs font-semibold text-[#080B0A]"
            >
              <FolderPlus className="h-4 w-4" />
              <span>New Research</span>
            </button>
          </div>
        </div>

        {/* Tabs + Search + Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab("mine")}
              className={`min-h-[38px] rounded-lg px-3.5 text-xs font-semibold ${
                tab === "mine"
                  ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                  : "border border-[var(--genesis-border)] text-[var(--genesis-muted)]"
              }`}
            >
              My Research ({projects.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("discover")}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold ${
                tab === "discover"
                  ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                  : "border border-[var(--genesis-border)] text-[var(--genesis-muted)]"
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Discoverable ({filteredDiscoverable.length})</span>
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--genesis-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, domain, objective..."
              aria-label="Search projects"
              className="h-10 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] pr-3 pl-8 text-xs text-[var(--genesis-text)]"
            />
          </div>
        </div>

        {tab === "mine" && (
          <div className="flex flex-wrap gap-2">
            {(["all", "active", "draft", "archived"] as FilterStatus[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`min-h-[32px] rounded-full border px-3 text-xs capitalize ${
                  statusFilter === f
                    ? "border-[var(--genesis-accent)] bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                    : "border-[var(--genesis-border)] text-[var(--genesis-muted)]"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--genesis-error)]/40 bg-[var(--genesis-error-soft)] p-4 text-xs text-[var(--genesis-error)]"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="surface-panel rounded-xl p-8 text-center text-xs text-[var(--genesis-muted)]">
            Loading projects...
          </div>
        ) : tab === "mine" ? (
          filteredProjects.length === 0 ? (
            <div className="surface-panel rounded-xl p-10 text-center">
              <p className="text-sm font-medium text-[var(--genesis-text)]">
                No matching research projects
              </p>
              <p className="mt-1 text-xs text-[var(--genesis-muted)]">
                Adjust filters or create a new project thread.
              </p>
            </div>
          ) : (
            <div className="surface-panel overflow-x-auto rounded-xl">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--genesis-border)] text-[11px] font-semibold tracking-wider text-[var(--genesis-muted)] uppercase">
                    <th className="px-4 py-3">Title &amp; Domain</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Last Activity</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--genesis-border)]">
                  {filteredProjects.map((project) => {
                    const role = project.memberRole ?? "viewer";
                    const canManage = role === "owner" || role === "admin";
                    const canEdit = role === "owner" || role === "admin" || role === "researcher";
                    return (
                      <tr
                        key={project.id}
                        className="hover:bg-[var(--genesis-surface-elevated)]/60"
                      >
                        <td className="px-4 py-3.5">
                          <Link
                            href={`/app/research/${project.id}`}
                            className="font-semibold text-[var(--genesis-text)] hover:text-[var(--genesis-accent)]"
                          >
                            {project.title}
                          </Link>
                          <p className="mt-0.5 line-clamp-1 max-w-md text-[11px] text-[var(--genesis-muted)]">
                            {project.researchDomain ? `${project.researchDomain} — ` : ""}
                            {project.objective}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 capitalize text-[var(--genesis-muted)]">
                          {role}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={project.status} />
                        </td>
                        <td className="px-4 py-3.5 text-[var(--genesis-muted)]">
                          {new Date(project.updatedAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Link
                              href={`/app/research/${project.id}`}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--genesis-border)] px-2.5 text-xs font-medium text-[var(--genesis-text)] hover:border-[var(--genesis-accent)]"
                            >
                              <span>Open</span>
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                            {canEdit && (
                              <button
                                type="button"
                                aria-label={`Rename ${project.title}`}
                                onClick={() => {
                                  setRenameTarget(project);
                                  setRenameTitle(project.title);
                                }}
                                className="flex h-9 w-9 items-center justify-center rounded-md border border-[var(--genesis-border)] text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canManage && project.status !== "archived" && (
                              <button
                                type="button"
                                aria-label={`Archive ${project.title}`}
                                disabled={busyId === project.id}
                                onClick={() => void handleArchive(project)}
                                className="flex h-9 w-9 items-center justify-center rounded-md border border-[var(--genesis-border)] text-[var(--genesis-muted)] hover:text-[var(--genesis-warning)]"
                              >
                                <Archive className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {role === "owner" && (
                              <button
                                type="button"
                                aria-label={`Delete ${project.title}`}
                                onClick={() => setDeleteTarget(project)}
                                className="flex h-9 w-9 items-center justify-center rounded-md border border-[var(--genesis-border)] text-[var(--genesis-muted)] hover:text-[var(--genesis-error)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : filteredDiscoverable.length === 0 ? (
          <div className="surface-panel rounded-xl p-10 text-center text-xs text-[var(--genesis-muted)]">
            No additional discoverable projects currently available.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredDiscoverable.map((proj) => (
              <div
                key={proj.id}
                className="surface-panel flex flex-col justify-between rounded-xl p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-sm font-semibold text-[var(--genesis-text)]">
                      {proj.title}
                    </h3>
                    <StatusBadge status={proj.visibility} />
                  </div>
                  {proj.researchDomain && (
                    <p className="mt-1 text-[11px] font-medium text-[var(--genesis-accent)]">
                      {proj.researchDomain}
                    </p>
                  )}
                  <p className="mt-2 text-xs text-[var(--genesis-muted)]">
                    {proj.description ||
                      "Private research materials remain hidden until an owner approves your access request."}
                  </p>
                </div>
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setRequestTarget(proj)}
                    className="min-h-[38px] rounded-lg border border-[var(--genesis-accent)]/50 bg-[var(--genesis-accent-soft)] px-4 text-xs font-semibold text-[var(--genesis-accent)]"
                  >
                    Request Access
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <NewResearchModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreated={(proj) => {
          setNewOpen(false);
          router.push(`/app/research/${proj.id}`);
        }}
      />

      {/* Rename Modal */}
      {renameTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Rename research project"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
        >
          <form
            onSubmit={(e) => void handleRename(e)}
            className="glass-surface w-full max-w-md rounded-2xl p-6"
          >
            <h2 className="text-base font-semibold text-[var(--genesis-text)]">Rename Project</h2>
            <input
              type="text"
              required
              minLength={2}
              value={renameTitle}
              onChange={(e) => setRenameTitle(e.target.value)}
              className="mt-4 h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 text-sm text-[var(--genesis-text)]"
            />
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="min-h-[38px] rounded-lg border border-[var(--genesis-border)] px-4 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === renameTarget.id}
                className="min-h-[38px] rounded-lg bg-[var(--genesis-accent)] px-4 text-xs font-semibold text-[#080B0A]"
              >
                Save Title
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Explicit Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm project deletion"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="glass-surface w-full max-w-md rounded-2xl p-6">
            <h2 className="text-base font-semibold text-[var(--genesis-error)]">
              Delete Research Project?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--genesis-muted)]">
              You are about to remove <strong className="text-[var(--genesis-text)]">{deleteTarget.title}</strong>.
              All associated project plans, workflow history, uploaded resources and generated
              artifacts for this research thread will become inaccessible.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[40px] rounded-lg border border-[var(--genesis-border)] px-4 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === deleteTarget.id}
                onClick={() => void handleDelete()}
                className="min-h-[40px] rounded-lg bg-[var(--genesis-error)] px-4 text-xs font-semibold text-white"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Request Access Modal */}
      {requestTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Request project access"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
        >
          <form
            onSubmit={(e) => void handleRequestAccess(e)}
            className="glass-surface w-full max-w-md rounded-2xl p-6"
          >
            <h2 className="text-base font-semibold text-[var(--genesis-text)]">
              Request Access: {requestTarget.title}
            </h2>
            <textarea
              rows={3}
              value={requestMessage}
              onChange={(e) => setRequestMessage(e.target.value)}
              placeholder="Briefly state your collaboration role or research need (optional)..."
              className="mt-4 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-3 text-xs text-[var(--genesis-text)]"
            />
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRequestTarget(null)}
                className="min-h-[38px] rounded-lg border border-[var(--genesis-border)] px-4 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === requestTarget.id}
                className="min-h-[38px] rounded-lg bg-[var(--genesis-accent)] px-4 text-xs font-semibold text-[#080B0A]"
              >
                Submit Request
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Accept Invitation Modal */}
      {inviteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Join project via invitation token"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
        >
          <form
            onSubmit={(e) => void handleAcceptInvite(e)}
            className="glass-surface w-full max-w-md rounded-2xl p-6"
          >
            <h2 className="text-base font-semibold text-[var(--genesis-text)]">
              Accept Project Invitation
            </h2>
            <p className="mt-1 text-xs text-[var(--genesis-muted)]">
              Paste the invitation token shared by a project owner or administrator.
            </p>
            <input
              type="text"
              required
              value={inviteToken}
              onChange={(e) => setInviteToken(e.target.value)}
              placeholder="Paste invitation token..."
              className="mt-4 h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 font-mono text-xs text-[var(--genesis-text)]"
            />
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                className="min-h-[38px] rounded-lg border border-[var(--genesis-border)] px-4 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === "invite"}
                className="min-h-[38px] rounded-lg bg-[var(--genesis-accent)] px-4 text-xs font-semibold text-[#080B0A]"
              >
                Accept Invitation
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}

export default function ResearchListPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--genesis-bg)]" />}>
      <ResearchListInner />
    </Suspense>
  );
}
