"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { FolderOpen, Layers, RotateCcw, Users, X } from "lucide-react";
import {
  GenesisApiError,
  getProjectDetail,
  getProjectResearchState,
  getRunSteps,
  listPendingInteractions,
  listProjectArtifacts,
  listProjectEventsHistory,
  listProjectMemory,
  listProjectPlans,
  listProjectResources,
  listProjectRuns,
  uploadProjectResourceFile,
} from "@/lib/api";
import { subscribeProjectEvents, type SseConnectionState } from "@/lib/sse";
import type {
  ArtifactRecord,
  HumanInteractionRecord,
  MemoryItemRecord,
  NativeToolApprovalRecord,
  ProjectDetailResponse,
  ProjectEventItem,
  ResearchPlanRecord,
  ResourceInputRecord,
  StageQualityCheckpointRecord,
  WorkflowRunRecord,
  WorkflowStepRecord,
} from "@/lib/types";
import { useGenesis } from "@/components/providers/GenesisProvider";
import { AppShell } from "@/components/shell/AppShell";
import { ResourcesPanel } from "@/components/workspace/ResourcesPanel";
import { GenesisCentrePanel } from "@/components/workspace/GenesisCentrePanel";
import { OutputsPanel } from "@/components/workspace/OutputsPanel";
import { CollaborationModal } from "@/components/workspace/CollaborationModal";
import { AudioRecorderModal } from "@/components/workspace/AudioRecorderModal";
import { FilePreviewModal } from "@/components/preview/FilePreviewModal";

const DEFAULT_LEFT_PCT = 22;
const DEFAULT_RIGHT_PCT = 22;

export default function ResearchWorkspacePage() {
  const params = useParams<{ id: string }>();
  const projectId = String(params?.id ?? "");
  const { authenticated, authLoading, savedLayout, saveLayout, pushToast } = useGenesis();

  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [resources, setResources] = useState<ResourceInputRecord[]>([]);
  const [artifacts, setArtifacts] = useState<ArtifactRecord[]>([]);
  const [plans, setPlans] = useState<ResearchPlanRecord[]>([]);
  const [runs, setRuns] = useState<WorkflowRunRecord[]>([]);
  const [steps, setSteps] = useState<WorkflowStepRecord[]>([]);
  const [interactions, setInteractions] = useState<HumanInteractionRecord[]>([]);
  const [qualityCheckpoints, setQualityCheckpoints] = useState<StageQualityCheckpointRecord[]>([]);
  const [nativeToolApprovals, setNativeToolApprovals] = useState<NativeToolApprovalRecord[]>([]);
  const [memoryItems, setMemoryItems] = useState<MemoryItemRecord[]>([]);
  const [activeExecutingAgent, setActiveExecutingAgent] = useState<string | null>(null);
  const [daytonaStatus, setDaytonaStatus] = useState<{ configured: boolean; status: string } | null>(null);
  const [events, setEvents] = useState<ProjectEventItem[]>([]);
  const [sseState, setSseState] = useState<SseConnectionState>("connecting");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ status?: number; message: string } | null>(null);

  // Resizable side panels (default 22 : 56 : 22; equal side panes on initial load)
  const [leftPct, setLeftPct] = useState<number>(DEFAULT_LEFT_PCT);
  const [rightPct, setRightPct] = useState<number>(DEFAULT_RIGHT_PCT);
  const desktopContainerRef = useRef<HTMLDivElement | null>(null);

  // Responsive tablet/mobile state
  const [mobileTab, setMobileTab] = useState<"resources" | "workspace" | "outputs">("workspace");
  const [tabletDrawer, setTabletDrawer] = useState<"none" | "resources" | "outputs">("none");

  // Overlays (non-navigating) + persistent composer draft
  const [previewArtifact, setPreviewArtifact] = useState<ArtifactRecord | null>(null);
  const [collabOpen, setCollabOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [composerText, setComposerText] = useState("");
  const hiddenAttachInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (
      typeof savedLayout.leftWidthPct === "number" &&
      savedLayout.leftWidthPct >= 18 &&
      savedLayout.leftWidthPct <= 32
    ) {
      setLeftPct(savedLayout.leftWidthPct);
    }
    if (
      typeof savedLayout.rightWidthPct === "number" &&
      savedLayout.rightWidthPct >= 18 &&
      savedLayout.rightWidthPct <= 32
    ) {
      setRightPct(savedLayout.rightWidthPct);
    }
  }, [savedLayout.leftWidthPct, savedLayout.rightWidthPct]);

  const loadWorkspace = useCallback(async () => {
    if (!authenticated || !projectId) return;
    setLoadError(null);
    try {
      const [projRes, resList, artList, planList, runList, pendingList, evtHist, stateRes, memRes] =
        await Promise.all([
          getProjectDetail(projectId),
          listProjectResources(projectId, { limit: 100 }),
          listProjectArtifacts(projectId, { limit: 100 }),
          listProjectPlans(projectId),
          listProjectRuns(projectId),
          listPendingInteractions(projectId),
          listProjectEventsHistory(projectId),
          getProjectResearchState(projectId).catch(() => null),
          listProjectMemory(projectId).catch(() => ({ items: [] })),
        ]);

      setDetail(projRes);
      setResources(resList.items);
      setArtifacts(artList.items);
      setPlans(stateRes?.plans ?? planList.items);
      setRuns(stateRes?.runs ?? runList.items);
      setInteractions(stateRes?.pending_interactions ?? pendingList.items);
      setQualityCheckpoints(stateRes?.quality_checkpoints ?? []);
      setNativeToolApprovals(stateRes?.native_tool_approvals ?? []);
      setMemoryItems(memRes.items);
      setActiveExecutingAgent(stateRes?.active_executing_agent ?? null);
      setDaytonaStatus(stateRes?.daytona_status ?? null);
      setEvents(evtHist.items);

      if (stateRes?.steps) {
        setSteps(stateRes.steps);
      } else {
        const activeOrLatestRun = runList.items[0];
        if (activeOrLatestRun) {
          const stepRes = await getRunSteps(activeOrLatestRun.id).catch(() => ({ items: [] }));
          setSteps(stepRes.items);
        } else {
          setSteps([]);
        }
      }
    } catch (err) {
      if (err instanceof GenesisApiError) {
        setLoadError({ status: err.status, message: err.message });
      } else {
        setLoadError({ message: "Unable to load project workspace." });
      }
    } finally {
      setLoading(false);
    }
  }, [authenticated, projectId]);

  useEffect(() => {
    if (!authLoading && authenticated) {
      setLoading(true);
      void loadWorkspace();
    }
  }, [authLoading, authenticated, loadWorkspace]);

  // Authenticated SSE stream with Last-Event-ID replay
  useEffect(() => {
    if (!authenticated || !projectId || loadError) return;
    const maxSeq = events.reduce((acc, e) => Math.max(acc, e.seqNo), 0);
    const sub = subscribeProjectEvents({
      projectId,
      initialLastSeq: maxSeq,
      onStatusChange: setSseState,
      onEvent: (incoming) => {
        setEvents((prev) => {
          if (prev.some((e) => e.id === incoming.id || e.seqNo === incoming.seqNo)) {
            return prev;
          }
          return [...prev, incoming].sort((a, b) => a.seqNo - b.seqNo);
        });
        if (
          incoming.eventType === "artifact.created" ||
          incoming.eventType === "artifact.updated" ||
          incoming.eventType === "artifact.processed" ||
          incoming.eventType === "deliverable.generated" ||
          incoming.eventType === "knowledge.promoted" ||
          incoming.eventType === "memory.updated" ||
          incoming.eventType === "plan.created" ||
          incoming.eventType === "plan.approved" ||
          incoming.eventType === "plan.revision_requested" ||
          incoming.eventType === "run.created" ||
          incoming.eventType === "run.status_changed" ||
          incoming.eventType === "stage.started" ||
          incoming.eventType === "stage.completed" ||
          incoming.eventType === "checkpoint.saved" ||
          incoming.eventType === "checkpoint.quality_recorded" ||
          incoming.eventType === "approval.requested" ||
          incoming.eventType === "approval.decided" ||
          incoming.eventType === "native_tool_approval.requested" ||
          incoming.eventType === "native_tool_approval.decided" ||
          incoming.eventType === "human_input.required" ||
          incoming.eventType === "workflow.resumed"
        ) {
          void loadWorkspace();
        }
      },
    });
    return () => sub.close();
    // Subscribe once per project/auth session; loadWorkspace triggers event updates cleanly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated, projectId, Boolean(loadError)]);

  const beginDrag = (side: "left" | "right", startClientX: number) => {
    const startLeft = leftPct;
    const startRight = rightPct;
    const containerWidth = desktopContainerRef.current?.clientWidth || 1280;

    const onMove = (ev: MouseEvent) => {
      const deltaPct = ((ev.clientX - startClientX) / containerWidth) * 100;
      if (side === "left") {
        const clamped = Math.max(18, Math.min(32, Math.round(startLeft + deltaPct)));
        if (100 - clamped - startRight >= 36) setLeftPct(clamped);
      } else {
        const clamped = Math.max(18, Math.min(32, Math.round(startRight - deltaPct)));
        if (100 - startLeft - clamped >= 36) setRightPct(clamped);
      }
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      const deltaPct = ((ev.clientX - startClientX) / containerWidth) * 100;
      if (side === "left") {
        const finalLeft = Math.max(18, Math.min(32, Math.round(startLeft + deltaPct)));
        void saveLayout({ leftWidthPct: finalLeft, rightWidthPct: startRight });
      } else {
        const finalRight = Math.max(18, Math.min(32, Math.round(startRight - deltaPct)));
        void saveLayout({ leftWidthPct: startLeft, rightWidthPct: finalRight });
      }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const resetPanelWidths = () => {
    setLeftPct(DEFAULT_LEFT_PCT);
    setRightPct(DEFAULT_RIGHT_PCT);
    void saveLayout({ leftWidthPct: DEFAULT_LEFT_PCT, rightWidthPct: DEFAULT_RIGHT_PCT });
    pushToast({ tone: "info", title: "Workspace layout reset to 22 / 56 / 22" });
  };

  const handleComposerQuickAttach = async (file: File | undefined) => {
    if (!file) return;
    try {
      await uploadProjectResourceFile(projectId, file, { category: "input" });
      pushToast({ tone: "success", title: "Attached file to project resources", description: file.name });
      void loadWorkspace();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Attach failed",
        description: err instanceof GenesisApiError ? err.message : "Upload failed.",
      });
    }
  };

  const project = detail?.project ?? null;
  const permissions = detail?.access.permissions ?? [];
  const role = detail?.access.role ?? "viewer";
  const canUpload = permissions.includes("upload_sources");
  const canExport = permissions.includes("export_outputs");
  const centrePct = Math.max(36, 100 - leftPct - rightPct);

  return (
    <AppShell
      title={project?.title ?? "Research Workspace"}
      breadcrumbLabel="My Research"
      breadcrumbHref="/app/research"
      fullBleed
      headerActions={
        project ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCollabOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-2.5 text-xs font-medium text-[var(--genesis-text)] hover:border-[var(--genesis-accent)]"
            >
              <Users className="h-3.5 w-3.5 text-[var(--genesis-accent)]" />
              <span className="hidden md:inline">Team</span>
            </button>
            <button
              type="button"
              onClick={resetPanelWidths}
              title="Reset panel layout to equal side widths"
              className="hidden h-9 items-center gap-1.5 rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-2.5 text-xs text-[var(--genesis-muted)] hover:text-[var(--genesis-text)] min-[1200px]:inline-flex"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Layout</span>
            </button>
          </div>
        ) : undefined
      }
    >
      {loading ? (
        <div className="flex flex-1 items-center justify-center p-8 text-xs text-[var(--genesis-muted)]">
          Loading project workspace...
        </div>
      ) : loadError || !project ? (
        <div className="mx-auto my-12 max-w-md rounded-2xl border border-[var(--genesis-error)]/40 bg-[var(--genesis-error-soft)] p-6 text-center text-xs text-[var(--genesis-error)]">
          <h1 className="text-base font-semibold">
            {loadError?.status === 403
              ? "Permission Denied"
              : loadError?.status === 404
                ? "Project Not Found or Inaccessible"
                : "Unable to Open Workspace"}
          </h1>
          <p className="mt-2 opacity-90">
            {loadError?.message ?? "This research project could not be loaded."}
          </p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col p-2.5 sm:p-3">
          {/* Mobile (< 768px) Workspace Tab Switcher */}
          <div
            role="tablist"
            aria-label="Mobile workspace panels"
            className="mb-2.5 grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--genesis-border)] bg-[var(--genesis-surface)] p-1 md:hidden"
          >
            {(["resources", "workspace", "outputs"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={mobileTab === tab}
                onClick={() => setMobileTab(tab)}
                className={`min-h-[44px] rounded-lg text-xs font-semibold capitalize ${
                  mobileTab === tab
                    ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                    : "text-[var(--genesis-muted)]"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {/* Tablet (768px - 1199px) Drawer Toggles */}
          <div className="mb-2.5 hidden items-center justify-between gap-2 md:max-[1199px]:flex">
            <button
              type="button"
              onClick={() =>
                setTabletDrawer((prev) => (prev === "resources" ? "none" : "resources"))
              }
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-3 text-xs font-medium"
            >
              <FolderOpen className="h-3.5 w-3.5 text-[var(--genesis-accent)]" />
              <span>Resources ({resources.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTabletDrawer((prev) => (prev === "outputs" ? "none" : "outputs"))}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-3 text-xs font-medium"
            >
              <Layers className="h-3.5 w-3.5 text-[var(--genesis-accent)]" />
              <span>Outputs ({artifacts.filter((a) => a.category !== "input").length})</span>
            </button>
          </div>

          {/* Single-Mount Responsive Three-Panel Container */}
          <div
            ref={desktopContainerRef}
            data-testid="desktop-three-panel-workspace"
            style={
              {
                "--left-panel-w": `${leftPct}%`,
                "--right-panel-w": `${rightPct}%`,
                "--centre-panel-w": `${centrePct}%`,
              } as React.CSSProperties
            }
            className="flex min-h-[calc(100vh-146px)] flex-1 items-stretch md:min-h-[calc(100vh-134px)] min-[1200px]:h-[calc(100vh-84px)] min-[1200px]:flex-none"
          >
            {/* Left Panel: Mobile tab OR Tablet slide-over drawer OR Desktop column */}
            <div
              data-testid="workspace-left-panel"
              className={
                mobileTab === "resources"
                  ? "h-full w-full flex-1 md:hidden min-[1200px]:block min-[1200px]:w-[var(--left-panel-w)] min-[1200px]:min-w-[240px] min-[1200px]:flex-none"
                  : tabletDrawer === "resources"
                    ? "fixed inset-y-14 left-0 z-40 w-80 bg-[var(--genesis-bg)] p-2.5 shadow-xl min-[1200px]:static min-[1200px]:z-auto min-[1200px]:w-[var(--left-panel-w)] min-[1200px]:min-w-[240px] min-[1200px]:bg-transparent min-[1200px]:p-0 min-[1200px]:shadow-none"
                    : "hidden h-full shrink-0 min-[1200px]:block min-[1200px]:w-[var(--left-panel-w)] min-[1200px]:min-w-[240px]"
              }
            >
              {tabletDrawer === "resources" && (
                <button
                  type="button"
                  aria-label="Close resources drawer"
                  onClick={() => setTabletDrawer("none")}
                  className="mb-2 ml-auto flex items-center gap-1 rounded border border-[var(--genesis-border)] px-2 py-1 text-xs text-[var(--genesis-muted)] min-[1200px]:hidden"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Close</span>
                </button>
              )}
              <ResourcesPanel
                projectId={project.id}
                resources={resources}
                artifacts={artifacts}
                canUpload={canUpload}
                onChanged={() => void loadWorkspace()}
                onPreviewArtifact={setPreviewArtifact}
                onOpenAudio={() => setAudioOpen(true)}
              />
            </div>

            {/* Left Splitter (Desktop >= 1200px only) */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize resources panel"
              aria-valuenow={leftPct}
              aria-valuemin={18}
              aria-valuemax={32}
              tabIndex={0}
              onMouseDown={(e) => beginDrag("left", e.clientX)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") {
                  const next = Math.min(32, leftPct + 1);
                  setLeftPct(next);
                  void saveLayout({ leftWidthPct: next, rightWidthPct: rightPct });
                } else if (e.key === "ArrowLeft") {
                  const next = Math.max(18, leftPct - 1);
                  setLeftPct(next);
                  void saveLayout({ leftWidthPct: next, rightWidthPct: rightPct });
                }
              }}
              className="mx-1 hidden w-2 shrink-0 cursor-col-resize rounded-full bg-transparent transition-colors hover:bg-[var(--genesis-accent)]/40 focus-visible:bg-[var(--genesis-accent)] min-[1200px]:block"
            />

            {/* Centre Panel: Mobile tab OR Always visible on Tablet & Desktop */}
            <div
              data-testid="workspace-centre-panel"
              className={
                mobileTab === "workspace"
                  ? "h-full min-w-0 flex-1 min-[1200px]:w-[var(--centre-panel-w)] min-[1200px]:min-w-[500px]"
                  : "hidden h-full min-w-0 flex-1 md:block min-[1200px]:w-[var(--centre-panel-w)] min-[1200px]:min-w-[500px]"
              }
            >
              <GenesisCentrePanel
                project={project}
                permissions={permissions}
                resources={resources}
                plans={plans}
                runs={runs}
                steps={steps}
                interactions={interactions}
                qualityCheckpoints={qualityCheckpoints}
                nativeToolApprovals={nativeToolApprovals}
                memoryItems={memoryItems}
                activeExecutingAgent={activeExecutingAgent}
                daytonaStatus={daytonaStatus}
                events={events}
                sseState={sseState}
                composerText={composerText}
                onComposerTextChange={setComposerText}
                onAttachFile={() => hiddenAttachInputRef.current?.click()}
                onOpenAudio={() => setAudioOpen(true)}
                onRefresh={() => void loadWorkspace()}
              />
            </div>

            {/* Right Splitter (Desktop >= 1200px only) */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize outputs panel"
              aria-valuenow={rightPct}
              aria-valuemin={18}
              aria-valuemax={32}
              tabIndex={0}
              onMouseDown={(e) => beginDrag("right", e.clientX)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") {
                  const next = Math.min(32, rightPct + 1);
                  setRightPct(next);
                  void saveLayout({ leftWidthPct: leftPct, rightWidthPct: next });
                } else if (e.key === "ArrowRight") {
                  const next = Math.max(18, rightPct - 1);
                  setRightPct(next);
                  void saveLayout({ leftWidthPct: leftPct, rightWidthPct: next });
                }
              }}
              className="mx-1 hidden w-2 shrink-0 cursor-col-resize rounded-full bg-transparent transition-colors hover:bg-[var(--genesis-accent)]/40 focus-visible:bg-[var(--genesis-accent)] min-[1200px]:block"
            />

            {/* Right Panel: Mobile tab OR Tablet slide-over drawer OR Desktop column */}
            <div
              data-testid="workspace-right-panel"
              className={
                mobileTab === "outputs"
                  ? "h-full w-full flex-1 md:hidden min-[1200px]:block min-[1200px]:w-[var(--right-panel-w)] min-[1200px]:min-w-[240px] min-[1200px]:flex-none"
                  : tabletDrawer === "outputs"
                    ? "fixed inset-y-14 right-0 z-40 w-80 bg-[var(--genesis-bg)] p-2.5 shadow-xl min-[1200px]:static min-[1200px]:z-auto min-[1200px]:w-[var(--right-panel-w)] min-[1200px]:min-w-[240px] min-[1200px]:bg-transparent min-[1200px]:p-0 min-[1200px]:shadow-none"
                    : "hidden h-full shrink-0 min-[1200px]:block min-[1200px]:w-[var(--right-panel-w)] min-[1200px]:min-w-[240px]"
              }
            >
              {tabletDrawer === "outputs" && (
                <button
                  type="button"
                  aria-label="Close outputs drawer"
                  onClick={() => setTabletDrawer("none")}
                  className="mb-2 ml-auto flex items-center gap-1 rounded border border-[var(--genesis-border)] px-2 py-1 text-xs text-[var(--genesis-muted)] min-[1200px]:hidden"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Close</span>
                </button>
              )}
              <OutputsPanel
                artifacts={artifacts}
                canExport={canExport}
                canDelete={canUpload}
                onPreview={setPreviewArtifact}
                onDeleted={() => void loadWorkspace()}
              />
            </div>
          </div>

          <input
            ref={hiddenAttachInputRef}
            type="file"
            className="hidden"
            onChange={(e) => {
              void handleComposerQuickAttach(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      )}

      {/* Overlays mounted cleanly over workspace without losing state */}
      <FilePreviewModal
        artifact={previewArtifact}
        onClose={() => setPreviewArtifact(null)}
      />

      {project && (
        <>
          <CollaborationModal
            open={collabOpen}
            projectId={project.id}
            userRole={role}
            permissions={permissions}
            onClose={() => setCollabOpen(false)}
          />
          <AudioRecorderModal
            open={audioOpen}
            projectId={project.id}
            onClose={() => setAudioOpen(false)}
            onAttached={() => void loadWorkspace()}
            onTranscriptHandoff={(text) =>
              setComposerText((prev) => (prev ? `${prev}\n${text}` : text))
            }
          />
        </>
      )}
    </AppShell>
  );
}
