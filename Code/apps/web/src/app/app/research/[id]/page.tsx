"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { FolderOpen, Layers, RotateCcw, Users, X } from "lucide-react";
import {
  GenesisApiError,
  getProjectDetail,
  getProjectResearchState,
  getRunSteps,
  invalidateApiReadCache,
  isAbortError,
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
  const [retrying, setRetrying] = useState(false);
  const [loadError, setLoadError] = useState<{
    status?: number;
    message: string;
    retryAfterMs?: number;
  } | null>(null);
  const [streamReadyProjectId, setStreamReadyProjectId] = useState<string | null>(null);

  const activeProjectRef = useRef<string>(projectId);
  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightLoadRef = useRef<Promise<void> | null>(null);
  const pendingRefreshRef = useRef(false);
  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedSeqWatermarkRef = useRef<number>(0);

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

  const loadWorkspace = useCallback(
    async (options?: { mode?: "initial" | "refresh"; force?: boolean }) => {
      if (!authenticated || !projectId) return;
      const mode = options?.mode ?? (detail?.project.id === projectId ? "refresh" : "initial");

      // Single-flight guard: collapse overlapping workspace initialization/refresh requests
      if (inFlightLoadRef.current) {
        pendingRefreshRef.current = true;
        return inFlightLoadRef.current;
      }

      if (mode === "initial") {
        setLoadError(null);
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      let runPromise: Promise<void> | null = null;
      runPromise = (async () => {
        try {
          const readOpts = { signal: controller.signal, forceRefresh: options?.force };
          if (mode === "initial") {
            const [projRes, resList, artList, evtHist, stateRes, memRes] = await Promise.all([
              getProjectDetail(projectId, readOpts),
              listProjectResources(projectId, { limit: 100 }, readOpts),
              listProjectArtifacts(projectId, { limit: 100 }, readOpts),
              listProjectEventsHistory(projectId, readOpts),
              getProjectResearchState(projectId, readOpts).catch((err) => {
                if (isAbortError(err)) throw err;
                if (err instanceof GenesisApiError && err.status === 429) throw err;
                return null;
              }),
              listProjectMemory(projectId, readOpts).catch((err) => {
                if (isAbortError(err)) throw err;
                return { items: [] };
              }),
            ]);

            if (controller.signal.aborted || activeProjectRef.current !== projectId) return;

            setDetail(projRes);
            setResources(resList.items);
            setArtifacts(artList.items);
            setMemoryItems(memRes.items);
            setEvents(evtHist.items);
            const maxSeq = evtHist.items.reduce((acc, e) => Math.max(acc, e.seqNo), 0);
            loadedSeqWatermarkRef.current = Math.max(loadedSeqWatermarkRef.current, maxSeq);

            if (stateRes) {
              setPlans(stateRes.plans);
              setRuns(stateRes.runs);
              setInteractions(stateRes.pending_interactions);
              setQualityCheckpoints(stateRes.quality_checkpoints ?? []);
              setNativeToolApprovals(stateRes.native_tool_approvals ?? []);
              setActiveExecutingAgent(stateRes.active_executing_agent ?? null);
              setDaytonaStatus(stateRes.daytona_status ?? null);
              setSteps(stateRes.steps ?? []);
            } else {
              // Fallback only if /research-state was unavailable
              const [planList, runList, pendingList] = await Promise.all([
                listProjectPlans(projectId, readOpts),
                listProjectRuns(projectId, readOpts),
                listPendingInteractions(projectId, readOpts),
              ]);
              if (controller.signal.aborted || activeProjectRef.current !== projectId) return;
              setPlans(planList.items);
              setRuns(runList.items);
              setInteractions(pendingList.items);
              setQualityCheckpoints([]);
              setNativeToolApprovals([]);
              setActiveExecutingAgent(null);
              setDaytonaStatus(null);
              const activeOrLatestRun = runList.items[0];
              if (activeOrLatestRun) {
                const stepRes = await getRunSteps(activeOrLatestRun.id, readOpts).catch(() => ({
                  items: [],
                }));
                if (controller.signal.aborted || activeProjectRef.current !== projectId) return;
                setSteps(stepRes.items);
              } else {
                setSteps([]);
              }
            }

            setLoadError(null);
            setStreamReadyProjectId(projectId);
          } else {
            // Light incremental refresh triggered by live SSE events or user actions
            const [resList, artList, stateRes, memRes] = await Promise.all([
              listProjectResources(projectId, { limit: 100 }, { signal: controller.signal }),
              listProjectArtifacts(projectId, { limit: 100 }, { signal: controller.signal }),
              getProjectResearchState(projectId, { signal: controller.signal }).catch((err) => {
                if (isAbortError(err)) throw err;
                return null;
              }),
              listProjectMemory(projectId, { signal: controller.signal }).catch((err) => {
                if (isAbortError(err)) throw err;
                return { items: [] };
              }),
            ]);

            if (controller.signal.aborted || activeProjectRef.current !== projectId) return;

            setResources(resList.items);
            setArtifacts(artList.items);
            setMemoryItems(memRes.items);
            if (stateRes) {
              setPlans(stateRes.plans);
              setRuns(stateRes.runs);
              setInteractions(stateRes.pending_interactions);
              setQualityCheckpoints(stateRes.quality_checkpoints ?? []);
              setNativeToolApprovals(stateRes.native_tool_approvals ?? []);
              setActiveExecutingAgent(stateRes.active_executing_agent ?? null);
              setDaytonaStatus(stateRes.daytona_status ?? null);
              setSteps(stateRes.steps ?? []);
            }
          }
        } catch (err) {
          if (isAbortError(err) || controller.signal.aborted || activeProjectRef.current !== projectId) {
            return;
          }
          if (mode === "initial") {
            if (err instanceof GenesisApiError) {
              setLoadError({
                status: err.status,
                message: err.message,
                retryAfterMs: err.retryAfterMs,
              });
            } else {
              setLoadError({ message: "Unable to load project workspace." });
            }
          }
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
          if (inFlightLoadRef.current === runPromise) {
            inFlightLoadRef.current = null;
          }
          setLoading(false);
          setRetrying(false);
          if (
            pendingRefreshRef.current &&
            !controller.signal.aborted &&
            activeProjectRef.current === projectId
          ) {
            pendingRefreshRef.current = false;
            void loadWorkspace({ mode: "refresh" });
          }
        }
      })();

      inFlightLoadRef.current = runPromise;
      return runPromise;
    },
    [authenticated, projectId, detail?.project.id],
  );

  const scheduleCoalescedRefresh = useCallback(() => {
    if (refreshDebounceRef.current) return;
    refreshDebounceRef.current = setTimeout(() => {
      refreshDebounceRef.current = null;
      void loadWorkspace({ mode: "refresh" });
    }, 300);
  }, [loadWorkspace]);

  useEffect(() => {
    activeProjectRef.current = projectId;
    loadedSeqWatermarkRef.current = 0;
    pendingRefreshRef.current = false;
    setStreamReadyProjectId(null);

    if (!authLoading && authenticated && projectId) {
      setLoading(true);
      void loadWorkspace({ mode: "initial" });
    }

    return () => {
      if (refreshDebounceRef.current) {
        clearTimeout(refreshDebounceRef.current);
        refreshDebounceRef.current = null;
      }
      pendingRefreshRef.current = false;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      inFlightLoadRef.current = null;
    };
    // Initial load triggers per-project / auth transition
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, authenticated, projectId]);

  // Authenticated SSE stream starts AFTER initial history load so Last-Event-ID prevents replay storms
  useEffect(() => {
    if (!authenticated || !projectId || loadError || streamReadyProjectId !== projectId) return;
    const sub = subscribeProjectEvents({
      projectId,
      initialLastSeq: loadedSeqWatermarkRef.current,
      onStatusChange: setSseState,
      onEvent: (incoming) => {
        const isAlreadyLoadedHistorical = incoming.seqNo <= loadedSeqWatermarkRef.current;
        if (incoming.seqNo > loadedSeqWatermarkRef.current) {
          loadedSeqWatermarkRef.current = incoming.seqNo;
        }
        setEvents((prev) => {
          if (prev.some((e) => e.id === incoming.id || e.seqNo === incoming.seqNo)) {
            return prev;
          }
          return [...prev, incoming].sort((a, b) => a.seqNo - b.seqNo);
        });
        if (isAlreadyLoadedHistorical) {
          return;
        }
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
          scheduleCoalescedRefresh();
        }
      },
    });
    return () => sub.close();
  }, [authenticated, projectId, loadError, streamReadyProjectId, scheduleCoalescedRefresh]);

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
          {loadError?.status === 429 && loadError.retryAfterMs ? (
            <p className="mt-1.5 text-[11px] opacity-80">
              Suggested wait: ~{Math.max(1, Math.ceil(loadError.retryAfterMs / 1000))} seconds before
              retrying.
            </p>
          ) : null}
          <div className="mt-4 flex justify-center gap-2">
            <button
              type="button"
              disabled={retrying}
              onClick={() => {
                setRetrying(true);
                setLoading(true);
                invalidateApiReadCache(projectId);
                void loadWorkspace({ mode: "initial", force: true });
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-current bg-[var(--genesis-surface)] px-4 py-1.5 text-xs font-semibold text-[var(--genesis-text)] hover:border-[var(--genesis-accent)] disabled:opacity-60"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{retrying ? "Retrying..." : "Retry Opening Workspace"}</span>
            </button>
          </div>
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
