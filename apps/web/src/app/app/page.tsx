"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowRight,
  Clock,
  Database,
  FileText,
  FolderKanban,
  Plus,
  ShieldAlert,
} from "lucide-react";
import {
  listGlobalArtifacts,
  listPendingInteractions,
  listProjects,
  listProjectRuns,
} from "@/lib/api";
import type {
  ArtifactRecord,
  HumanInteractionRecord,
  ProjectRecord,
  WorkflowRunRecord,
} from "@/lib/types";
import { useGenesis } from "@/components/providers/GenesisProvider";
import { AppShell } from "@/components/shell/AppShell";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { NewResearchModal } from "@/components/research/NewResearchModal";

export default function DashboardPage() {
  const router = useRouter();
  const { user, profile, authenticated, authLoading } = useGenesis();
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activeRuns, setActiveRuns] = useState<Array<{ project: ProjectRecord; run: WorkflowRunRecord }>>([]);
  const [pendingApprovals, setPendingApprovals] = useState<
    Array<{ project: ProjectRecord; interaction: HumanInteractionRecord }>
  >([]);
  const [recentReports, setRecentReports] = useState<ArtifactRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newModalOpen, setNewModalOpen] = useState(false);

  const loadDashboard = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    setError(null);
    try {
      const [{ items: projItems }, { items: reportItems }] = await Promise.all([
        listProjects({ limit: 12 }),
        listGlobalArtifacts({ category: "report", limit: 6 }),
      ]);
      setProjects(projItems);
      setRecentReports(reportItems);

      const topProjects = projItems.slice(0, 6);
      const [runsRes, approvalsRes] = await Promise.all([
        Promise.allSettled(topProjects.map((p) => listProjectRuns(p.id))),
        Promise.allSettled(topProjects.map((p) => listPendingInteractions(p.id))),
      ]);

      const active: Array<{ project: ProjectRecord; run: WorkflowRunRecord }> = [];
      const pending: Array<{ project: ProjectRecord; interaction: HumanInteractionRecord }> = [];

      topProjects.forEach((p, idx) => {
        const rr = runsRes[idx];
        if (rr?.status === "fulfilled") {
          for (const run of rr.value.items) {
            if (!["completed", "failed", "cancelled"].includes(run.status)) {
              active.push({ project: p, run });
            }
          }
        }
        const ar = approvalsRes[idx];
        if (ar?.status === "fulfilled") {
          for (const interaction of ar.value.items) {
            pending.push({ project: p, interaction });
          }
        }
      });

      setActiveRuns(active);
      setPendingApprovals(pending);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard overview.");
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    if (!authLoading && authenticated) {
      void loadDashboard();
    }
  }, [authLoading, authenticated, loadDashboard]);

  const displayName = profile?.displayName || user?.name || "Researcher";

  return (
    <AppShell title="Dashboard" breadcrumbLabel="Home" breadcrumbHref="/app">
      <div className="space-y-8">
        {/* Welcome Header */}
        <section className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium tracking-wider text-[var(--genesis-accent)] uppercase">
              Research Overview
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-[var(--genesis-text-strong)] sm:text-3xl">
              Welcome back, {displayName}
            </h1>
            <p className="mt-1 text-xs text-[var(--genesis-muted)]">
              {projects.length === 0
                ? "Start a new research thread or browse stored materials."
                : `${projects.length} accessible project${projects.length === 1 ? "" : "s"} • ${activeRuns.length} active workflow run${activeRuns.length === 1 ? "" : "s"} • ${pendingApprovals.length} pending human gate${pendingApprovals.length === 1 ? "" : "s"}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNewModalOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--genesis-accent)] px-4 py-2 text-xs font-semibold text-[#080B0A] hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            <span>New Research</span>
          </button>
        </section>

        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-[var(--genesis-error)]/40 bg-[var(--genesis-error-soft)] px-4 py-3 text-xs text-[var(--genesis-error)]"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="rounded border border-current px-3 py-1 font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {/* Primary Action Cards (3 cards in one row) */}
        <section
          aria-label="Primary actions"
          className="grid grid-cols-1 gap-4 sm:grid-cols-3"
        >
          <button
            type="button"
            onClick={() => setNewModalOpen(true)}
            className="glass-surface group flex min-h-[128px] flex-col justify-between rounded-xl p-5 text-left transition-colors hover:border-[var(--genesis-accent)]"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]">
              <Plus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--genesis-text)]">New Research</h2>
              <p className="mt-1 text-xs text-[var(--genesis-muted)]">
                Start a fresh project workspace with files, links or objectives.
              </p>
            </div>
          </button>

          <Link
            href="/app/research"
            className="glass-surface group flex min-h-[128px] flex-col justify-between rounded-xl p-5 transition-colors hover:border-[var(--genesis-accent)]"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--genesis-info-soft)] text-[var(--genesis-info)]">
              <FolderKanban className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--genesis-text)]">My Research</h2>
              <p className="mt-1 text-xs text-[var(--genesis-muted)]">
                Browse, filter, resume and manage your research threads.
              </p>
            </div>
          </Link>

          <Link
            href="/app/storage"
            className="glass-surface group flex min-h-[128px] flex-col justify-between rounded-xl p-5 transition-colors hover:border-[var(--genesis-accent)]"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--genesis-surface-elevated)] text-[var(--genesis-text)]">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--genesis-text)]">Data Storage</h2>
              <p className="mt-1 text-xs text-[var(--genesis-muted)]">
                Inspect uploaded inputs and versioned deliverables across projects.
              </p>
            </div>
          </Link>
        </section>

        {/* Recent Research + Activity Snapshot */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section className="lg:col-span-2" aria-label="Recent research">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--genesis-text)]">
                Recent Research
              </h2>
              <Link
                href="/app/research"
                className="text-xs font-medium text-[var(--genesis-accent)] hover:underline"
              >
                View All &rarr;
              </Link>
            </div>

            {loading ? (
              <div className="surface-panel rounded-xl p-6 text-xs text-[var(--genesis-muted)]">
                Loading recent research projects...
              </div>
            ) : projects.length === 0 ? (
              <div className="surface-panel rounded-xl p-8 text-center">
                <FolderKanban className="mx-auto h-6 w-6 text-[var(--genesis-muted)]" />
                <h3 className="mt-3 text-sm font-semibold text-[var(--genesis-text)]">
                  No research projects yet
                </h3>
                <p className="mt-1 text-xs text-[var(--genesis-muted)]">
                  Create your first research thread to upload papers, datasets or links.
                </p>
                <button
                  type="button"
                  onClick={() => setNewModalOpen(true)}
                  className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[var(--genesis-accent)] px-4 text-xs font-semibold text-[#080B0A]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Start First Research Project</span>
                </button>
              </div>
            ) : (
              <div className="surface-panel divide-y divide-[var(--genesis-border)] overflow-hidden rounded-xl">
                {projects.slice(0, 6).map((project) => (
                  <Link
                    key={project.id}
                    href={`/app/research/${project.id}`}
                    className="flex min-h-[62px] items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-[var(--genesis-surface-elevated)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2.5">
                        <span className="truncate text-sm font-medium text-[var(--genesis-text)]">
                          {project.title}
                        </span>
                        {project.researchDomain && (
                          <span className="hidden rounded border border-[var(--genesis-border)] px-2 py-0.5 text-[10px] text-[var(--genesis-muted)] sm:inline-block">
                            {project.researchDomain}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[var(--genesis-muted)]">
                        Updated {new Date(project.updatedAt).toLocaleDateString()} •{" "}
                        {project.memberRole ?? "member"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <StatusBadge status={project.status} />
                      <ArrowRight className="h-4 w-4 text-[var(--genesis-muted)]" />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Activity Snapshot */}
          <aside className="space-y-4" aria-label="Activity snapshot">
            <h2 className="text-sm font-semibold text-[var(--genesis-text)]">
              Activity Snapshot
            </h2>

            <div className="surface-panel rounded-xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--genesis-text)]">
                <span className="flex items-center gap-2">
                  <Activity className="h-3.5 w-3.5 text-[var(--genesis-info)]" />
                  <span>Active Workflow Runs</span>
                </span>
                <span className="font-mono text-[var(--genesis-muted)]">
                  {activeRuns.length}
                </span>
              </div>
              {activeRuns.length === 0 ? (
                <p className="mt-2 text-xs text-[var(--genesis-muted)]">
                  No active workflow runs right now.
                </p>
              ) : (
                <ul className="mt-2.5 space-y-2">
                  {activeRuns.slice(0, 4).map(({ project, run }) => (
                    <li key={run.id}>
                      <Link
                        href={`/app/research/${project.id}`}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[var(--genesis-bg)] px-3 py-2 text-xs hover:border-[var(--genesis-accent)]"
                      >
                        <span className="truncate font-medium text-[var(--genesis-text)]">
                          {project.title}
                        </span>
                        <StatusBadge status={run.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="surface-panel rounded-xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--genesis-text)]">
                <span className="flex items-center gap-2">
                  <ShieldAlert className="h-3.5 w-3.5 text-[var(--genesis-warning)]" />
                  <span>Pending Human Approvals</span>
                </span>
                <span className="font-mono text-[var(--genesis-muted)]">
                  {pendingApprovals.length}
                </span>
              </div>
              {pendingApprovals.length === 0 ? (
                <p className="mt-2 text-xs text-[var(--genesis-muted)]">
                  No pending approvals across recent threads.
                </p>
              ) : (
                <ul className="mt-2.5 space-y-2">
                  {pendingApprovals.slice(0, 4).map(({ project, interaction }) => (
                    <li key={interaction.id}>
                      <Link
                        href={`/app/research/${project.id}`}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[var(--genesis-bg)] px-3 py-2 text-xs"
                      >
                        <span className="truncate font-medium text-[var(--genesis-text)]">
                          {project.title}: {interaction.interactionType.replace(/_/g, " ")}
                        </span>
                        <StatusBadge status={interaction.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="surface-panel rounded-xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--genesis-text)]">
                <span className="flex items-center gap-2">
                  <FileText className="h-3.5 w-3.5 text-[var(--genesis-accent)]" />
                  <span>Recent Reports</span>
                </span>
                <Link
                  href="/app/storage?category=report"
                  className="text-[11px] text-[var(--genesis-accent)] hover:underline"
                >
                  Open Library
                </Link>
              </div>
              {recentReports.length === 0 ? (
                <p className="mt-2 text-xs text-[var(--genesis-muted)]">
                  No generated reports saved yet.
                </p>
              ) : (
                <ul className="mt-2.5 space-y-2">
                  {recentReports.slice(0, 4).map((rep) => (
                    <li key={rep.id}>
                      <Link
                        href={`/app/research/${rep.researchId}`}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[var(--genesis-bg)] px-3 py-2 text-xs"
                      >
                        <span className="truncate font-medium text-[var(--genesis-text)]">
                          {rep.originalFilename}
                        </span>
                        <span className="flex shrink-0 items-center gap-1 text-[10px] text-[var(--genesis-muted)]">
                          <Clock className="h-3 w-3" />v{rep.currentVersion}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        </div>
      </div>

      <NewResearchModal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        onCreated={(proj) => {
          setNewModalOpen(false);
          router.push(`/app/research/${proj.id}`);
        }}
      />
    </AppShell>
  );
}
