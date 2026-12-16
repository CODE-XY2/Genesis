"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileCheck2,
  Mic,
  Paperclip,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Square,
  XCircle,
} from "lucide-react";
import type { PermissionKey } from "@genesis/contracts";
import {
  answerInteraction,
  appendProjectThreadMessage,
  approveInteraction,
  cancelWorkflowRun,
  createProjectRun,
  decideGate3FinalReview,
  decideNativeToolApproval,
  decideProjectPlan,
  generateProjectPlan,
  GenesisApiError,
  rejectInteraction,
  reopenWorkflowRunStage,
  requestChangesInteraction,
  resumeWorkflowRun,
  retryWorkflowRun,
  startWorkflowRun,
} from "@/lib/api";
import type { SseConnectionState } from "@/lib/sse";
import {
  STAGE_METADATA_MAP,
  type HumanInteractionRecord,
  type MemoryItemRecord,
  type NativeToolApprovalRecord,
  type ProjectEventItem,
  type ProjectRecord,
  type ResearchPlanRecord,
  type ResourceInputRecord,
  type StageQualityCheckpointRecord,
  type WorkflowRunRecord,
  type WorkflowStepRecord,
} from "@/lib/types";
import { useGenesis } from "@/components/providers/GenesisProvider";
import { StatusBadge } from "@/components/ui/StatusBadge";

function summarizeEvent(evt: ProjectEventItem): { title: string; detail: string } {
  const payload = evt.payloadJson ?? {};
  switch (evt.eventType) {
    case "project.created":
      return {
        title: "Research workspace initialized",
        detail: `Visibility: ${String(payload.visibility ?? "private")}`,
      };
    case "project.updated":
      return {
        title: "Project configuration updated",
        detail: `Version ${String(payload.version ?? "")}`,
      };
    case "run.created":
      return {
        title: "Workflow run foundation created",
        detail: `Status: ${String(payload.status ?? "draft")}`,
      };
    case "run.status_changed":
      return {
        title: "Workflow state transition",
        detail: `Status changed to ${String(payload.status ?? "updated")}`,
      };
    case "artifact.created":
      return {
        title: "Artifact stored in project repository",
        detail: `${String(payload.filename ?? "File")} (${String(payload.category ?? "input")})`,
      };
    case "artifact.updated":
      return {
        title: "Artifact updated",
        detail: `${String(payload.filename ?? "Artifact")}`,
      };
    case "artifact.processed":
      return {
        title: `Ingestion ${String(payload.status ?? "updated")}`,
        detail: `${String(payload.parser_name ?? "parser")} produced ${String(payload.chunk_count ?? 0)} chunks`,
      };
    case "knowledge.promoted":
      return {
        title: "Promoted to Universal Knowledge",
        detail: `Verified license: ${String(payload.license_spdx ?? "public")}`,
      };
    case "approval.requested":
      return {
        title: "Human approval required",
        detail: `${String(payload.interaction_type ?? "Review gate")} paused for decision`,
      };
    case "approval.decided":
      return {
        title: `Human gate decision: ${String(payload.decision ?? "recorded")}`,
        detail: payload.rationale ? String(payload.rationale) : "Recorded by authorised user",
      };
    case "human_input.required":
      return {
        title: "Human clarification requested",
        detail: "Genesis paused execution awaiting researcher answer",
      };
    default:
      return {
        title: evt.eventType.replace(/[._]/g, " "),
        detail: typeof payload.summary === "string" ? payload.summary : "Verified workspace event",
      };
  }
}

export function GenesisCentrePanel({
  project,
  permissions,
  resources,
  plans,
  runs,
  steps,
  interactions,
  qualityCheckpoints = [],
  nativeToolApprovals = [],
  memoryItems = [],
  activeExecutingAgent = null,
  daytonaStatus = null,
  events,
  sseState,
  composerText,
  onComposerTextChange,
  onAttachFile,
  onOpenAudio,
  onRefresh,
}: {
  project: ProjectRecord;
  permissions: PermissionKey[];
  resources: ResourceInputRecord[];
  plans: ResearchPlanRecord[];
  runs: WorkflowRunRecord[];
  steps: WorkflowStepRecord[];
  interactions: HumanInteractionRecord[];
  qualityCheckpoints?: StageQualityCheckpointRecord[];
  nativeToolApprovals?: NativeToolApprovalRecord[];
  memoryItems?: MemoryItemRecord[];
  activeExecutingAgent?: string | null;
  daytonaStatus?: { configured: boolean; status: string } | null;
  events: ProjectEventItem[];
  sseState: SseConnectionState;
  composerText: string;
  onComposerTextChange: (next: string) => void;
  onAttachFile: () => void;
  onOpenAudio: () => void;
  onRefresh: () => void;
}) {
  const { pushToast } = useGenesis();
  const [lowerTab, setLowerTab] = useState<"activity" | "details" | "logs">("activity");
  const [rationaleDrafts, setRationaleDrafts] = useState<Record<string, string>>({});
  const [deferredMessageNotice, setDeferredMessageNotice] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const latestRun = runs[0] ?? null;
  const activeRun =
    runs.find((r) => !["completed", "failed", "cancelled"].includes(r.status)) ?? null;
  const displayRun = activeRun ?? latestRun;

  const currentStageKey = displayRun?.currentStage ?? "intake_planning";
  const stageMeta = STAGE_METADATA_MAP[currentStageKey] ?? STAGE_METADATA_MAP.intake_planning;
  const isModelExecuting =
    Boolean(activeExecutingAgent) ||
    (displayRun?.status === "running" && steps.some((s) => s.status === "running"));

  const canStartRun = permissions.includes("start_research_run");
  const canEditPrompt = permissions.includes("edit_research_prompt");
  const canApproveExecution = permissions.includes("authorise_execution");
  const pendingToolApprovals = nativeToolApprovals.filter((t) => t.status === "pending");

  const activeQuestion = interactions.find(
    (i) =>
      (i.interactionType === "human_question" || i.interactionType === "human_input") &&
      i.status === "pending",
  );

  const handleSavePlan = async () => {
    setBusyAction(true);
    try {
      const out = await generateProjectPlan(project.id, { use_local_model: false });
      pushToast({
        tone: "success",
        title: `Master Research Plan v${out.plan.version ?? out.plan.versionNo ?? 1} generated`,
        description: "Gate 1 approval card opened before specialist execution.",
      });
      onRefresh();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Failed to generate plan",
        description: err instanceof GenesisApiError ? err.message : "Permission or server error.",
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateRun = async () => {
    setBusyAction(true);
    try {
      const approvedPlan = plans.find((p) => p.status === "approved");
      await createProjectRun(project.id, {
        objective_snapshot: project.objective,
        ...(approvedPlan?.id ? { approved_plan_id: approvedPlan.id } : {}),
      });
      pushToast({
        tone: "success",
        title: "Workflow run initialized",
        description: approvedPlan
          ? "Pinned approved Master Research Plan ready for autonomous execution."
          : "Draft run initialized; Gate 1 plan approval is required before specialist steps.",
      });
      onRefresh();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Cannot start run",
        description: err instanceof GenesisApiError ? err.message : "Failed to initialize run.",
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleExecuteApprovedRun = async () => {
    if (!displayRun) return;
    setBusyAction(true);
    try {
      const res = await startWorkflowRun(displayRun.id, {
        dispatch_mode: "sync",
        use_local_model: false,
      });
      const isIncomplete = ["paused", "failed"].includes(res.run.status);
      pushToast({
        tone: isIncomplete ? "warning" : "success",
        title: isIncomplete ? "Workflow requires attention" : "Workflow stages executed",
        description:
          res.run.errorSummary ||
          `Run status is now ${res.run.status}. Check Details & Outputs for results.`,
      });
      onRefresh();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Execution blocked",
        description: err instanceof GenesisApiError ? err.message : "Unable to execute run.",
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleCancelRun = async () => {
    if (!activeRun) return;
    setBusyAction(true);
    try {
      await cancelWorkflowRun(activeRun.id);
      pushToast({ tone: "info", title: "Workflow run cancelled" });
      onRefresh();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Cancel failed",
        description: err instanceof GenesisApiError ? err.message : "Failed to cancel run.",
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRetryRun = async () => {
    if (!displayRun) return;
    setBusyAction(true);
    try {
      await retryWorkflowRun(displayRun.id);
      pushToast({ tone: "info", title: "Run recovery initiated" });
      onRefresh();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Retry rejected",
        description: err instanceof GenesisApiError ? err.message : "Only failed/paused runs recover.",
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleInteractionAction = async (
    interaction: HumanInteractionRecord,
    action: "approve" | "reject" | "request_changes",
  ) => {
    const rationale = rationaleDrafts[interaction.id]?.trim();
    setBusyAction(true);
    try {
      const planId =
        typeof interaction.requestPayload?.plan_id === "string"
          ? interaction.requestPayload.plan_id
          : null;
      if (interaction.interactionType === "plan_approval" && planId) {
        await decideProjectPlan(project.id, planId, {
          decision: action,
          reason: rationale,
          ...(action === "request_changes" && rationale ? { requested_changes: rationale } : {}),
        });
      } else if (interaction.interactionType === "final_deliverable") {
        await decideGate3FinalReview(interaction.runId, {
          interaction_id: interaction.id,
          decision: action === "approve" ? "approve" : "request_changes",
          reason: rationale,
        });
      } else {
        if (action === "approve") await approveInteraction(interaction.id, rationale);
        else if (action === "reject") await rejectInteraction(interaction.id, rationale);
        else await requestChangesInteraction(interaction.id, rationale);
      }

      pushToast({
        tone: action === "approve" ? "success" : "info",
        title: `Gate ${action.replace(/_/g, " ")} recorded`,
      });
      onRefresh();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Action denied",
        description: err instanceof GenesisApiError ? err.message : "Insufficient permissions.",
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleNativeToolApproval = async (
    approvalId: string,
    decision: "approve" | "reject",
  ) => {
    setBusyAction(true);
    try {
      await decideNativeToolApproval(approvalId, { decision });
      pushToast({
        tone: decision === "approve" ? "success" : "info",
        title: `TrueForge native tool call ${decision === "approve" ? "approved" : "denied"}`,
      });
      onRefresh();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Tool approval error",
        description: err instanceof GenesisApiError ? err.message : "Permission or turn state error.",
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleComposerSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = composerText.trim();
    if (!text) return;

    // If a Gate 2 human question/input is pending, answer it directly and resume checkpoint
    if (activeQuestion && canEditPrompt) {
      setBusyAction(true);
      try {
        if (activeQuestion.interactionType === "human_input") {
          const reqFields = Array.isArray(activeQuestion.requestPayload?.required_fields)
            ? (activeQuestion.requestPayload.required_fields as string[])
            : ["clarification"];
          const payload: Record<string, unknown> = { answer_text: text };
          for (const field of reqFields) {
            payload[field] = text;
          }
          await resumeWorkflowRun(activeQuestion.runId, {
            interaction_id: activeQuestion.id,
            answer_payload: payload,
            dispatch_next: true,
            use_local_model: false,
          });
        } else {
          await answerInteraction(activeQuestion.id, { answer_text: text });
        }
        onComposerTextChange("");
        setDeferredMessageNotice(null);
        pushToast({ tone: "success", title: "Response submitted and checkpoint resumed" });
        onRefresh();
      } catch (err) {
        pushToast({
          tone: "error",
          title: "Submission failed",
          description: err instanceof GenesisApiError ? err.message : "Input retained cleanly.",
        });
      } finally {
        setBusyAction(false);
      }
      return;
    }

    // Persist researcher instruction directly into Genesis Native Memory conversation thread
    setBusyAction(true);
    try {
      await appendProjectThreadMessage(project.id, text);
      onComposerTextChange("");
      setDeferredMessageNotice(null);
      pushToast({
        tone: "success",
        title: "Instruction saved to Genesis research memory thread",
      });
      onRefresh();
    } catch (err) {
      setDeferredMessageNotice(
        err instanceof GenesisApiError
          ? err.message
          : "Unable to append conversation message right now; draft preserved.",
      );
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <section
      aria-label="Genesis Centre Workspace"
      className="flex h-full min-h-0 flex-col gap-2.5 overflow-hidden min-[1200px]:grid min-[1200px]:grid-rows-[minmax(160px,1fr)_minmax(320px,2fr)]"
    >
      {/* UPPER 1/3 (1:2 split amendment): Compact Technical Status Card */}
      <div
        data-testid="workspace-top-status-card"
        className="surface-panel flex min-h-0 flex-col justify-between overflow-y-auto rounded-xl p-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-[var(--genesis-accent)] uppercase">
                {stageMeta.label}
              </span>
              <span className="text-[var(--genesis-border)]">•</span>
              <span className="text-xs font-medium text-[var(--genesis-text)]">
                {stageMeta.agentRole}
              </span>
            </div>
            {/* Latest Approved Amendment: show stage model without ports/provider IDs or misleading active claims */}
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--genesis-muted)]">
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 ${
                  isModelExecuting
                    ? "border-[var(--genesis-accent)]/40 bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                    : "border-[var(--genesis-border)] bg-[var(--genesis-bg)] text-[var(--genesis-muted)]"
                }`}
              >
                <Cpu
                  className={`h-3 w-3 ${
                    isModelExecuting
                      ? "text-[var(--genesis-accent)]"
                      : "text-[var(--genesis-muted)]"
                  }`}
                />
                <span>
                  {isModelExecuting ? "Active model" : "Configured stage model"}:{" "}
                  {stageMeta.modelDisplay}
                </span>
              </span>
              {steps.length > 0 && (
                <span>
                  Step {steps.filter((s) => ["completed", "succeeded"].includes(s.status)).length}/{steps.length}
                </span>
              )}
              {daytonaStatus && (
                <span
                  data-testid="daytona-status-pill"
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 ${
                    daytonaStatus.configured
                      ? "border-[var(--genesis-accent)]/40 bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                      : "border-[var(--genesis-warning)]/40 bg-[var(--genesis-warning-soft)] text-[var(--genesis-warning)]"
                  }`}
                >
                  <span>
                    Sandbox: {daytonaStatus.configured ? "Daytona Ready" : "Setup Required"}
                  </span>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <StatusBadge
              status={sseState}
              label={`Stream: ${sseState}`}
            />
            <StatusBadge status={displayRun?.status ?? "draft"} />
          </div>
        </div>

        <div className="my-2.5 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
          <div className="rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 py-2">
            <span className="block text-[10px] font-semibold tracking-wider text-[var(--genesis-muted)] uppercase">
              Input received
            </span>
            <span className="mt-0.5 line-clamp-2 block text-[var(--genesis-text)]">
              {resources.length} resource{resources.length === 1 ? "" : "s"} • {project.objective}
            </span>
          </div>
          <div className="rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 py-2">
            <span className="block text-[10px] font-semibold tracking-wider text-[var(--genesis-muted)] uppercase">
              Expected output
            </span>
            <span className="mt-0.5 line-clamp-2 block text-[var(--genesis-text)]">
              {stageMeta.expectedOutput}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-[var(--genesis-muted)]">
            Plans saved: {plans.length} • Active run constraint: 1 active run per project
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {canEditPrompt && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleSavePlan()}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-2.5 text-[11px] font-medium text-[var(--genesis-text)] hover:border-[var(--genesis-accent)]"
              >
                <FileCheck2 className="h-3 w-3 text-[var(--genesis-accent)]" />
                <span>Generate Master Plan</span>
              </button>
            )}
            {canStartRun && displayRun?.approvedPlanId && ["queued", "paused", "recovering"].includes(displayRun.status) && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleExecuteApprovedRun()}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-md bg-[var(--genesis-accent)] px-3 text-[11px] font-semibold text-[#080B0A]"
              >
                <Play className="h-3 w-3" />
                <span>Execute Approved Run</span>
              </button>
            )}
            {canStartRun && !activeRun && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleCreateRun()}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--genesis-accent)]/60 px-2.5 text-[11px] font-semibold text-[var(--genesis-accent)]"
              >
                <Play className="h-3 w-3" />
                <span>Initialize Run</span>
              </button>
            )}
            {canStartRun && activeRun && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleCancelRun()}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--genesis-error)]/50 px-2.5 text-[11px] font-medium text-[var(--genesis-error)]"
              >
                <Square className="h-3 w-3" />
                <span>Cancel Run</span>
              </button>
            )}
            {canStartRun &&
              displayRun &&
              (displayRun.status === "failed" || displayRun.status === "paused") && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleRetryRun()}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--genesis-warning)]/50 px-2.5 text-[11px] font-medium text-[var(--genesis-warning)]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Recover Run</span>
                </button>
              )}
          </div>
        </div>
      </div>

      {/* LOWER 2/3 (1:2 split amendment): Main Genesis Terminal, Activity, Approvals & Prompt */}
      <div
        data-testid="workspace-bottom-terminal"
        className="surface-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--genesis-border)] px-3.5 py-2">
          <div role="tablist" aria-label="Workspace telemetry views" className="flex gap-1.5">
            {(["activity", "details", "logs"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={lowerTab === tab}
                onClick={() => setLowerTab(tab)}
                className={`min-h-[32px] rounded-md px-3 text-xs font-medium capitalize ${
                  lowerTab === tab
                    ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                    : "text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-[var(--genesis-muted)]">
            {events.length} event{events.length === 1 ? "" : "s"}
          </span>
        </div>

        {/* Scrollable Activity / Details / Logs + Inline Approval Cards */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {displayRun?.errorSummary && ["paused", "failed"].includes(displayRun.status) && (
            <div
              data-testid="run-recovery-banner"
              className="rounded-xl border border-[var(--genesis-error)]/40 bg-[var(--genesis-error)]/10 p-3.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-[var(--genesis-error)]">
                  <AlertTriangle className="h-4 w-4" />
                  <span>
                    {displayRun.status === "paused"
                      ? "Workflow Paused — Checkpoint Preserved"
                      : "Workflow Run Failed"}
                  </span>
                </span>
                {canStartRun && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleRetryRun()}
                    className="inline-flex min-h-[28px] items-center gap-1 rounded border border-[var(--genesis-warning)]/60 bg-[var(--genesis-bg)] px-2.5 text-[11px] font-medium text-[var(--genesis-warning)]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Recover Run</span>
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[var(--genesis-text)]">{displayRun.errorSummary}</p>
            </div>
          )}
          {/* Pending Human Gates (Gate 1 Plan / Gate 2 Question / Gate 3 Final Review) */}
          {interactions.map((inter) => {
            const gateLabel =
              inter.interactionType === "plan_approval"
                ? "Gate 1 — Master Research Plan Approval"
                : inter.interactionType === "final_deliverable" || inter.interactionType === "final_review"
                  ? "Gate 3 — Final Deliverable Review"
                  : inter.interactionType === "human_question" || inter.interactionType === "human_input"
                    ? "Gate 2 — Researcher Clarification Required"
                    : `Human Review Gate (${inter.interactionType.replace(/_/g, " ")})`;
            const canDecide = permissions.includes(inter.requiredPermission as PermissionKey);

            return (
              <div
                key={inter.id}
                data-testid="inline-approval-card"
                className="rounded-xl border border-[var(--genesis-warning)]/50 bg-[var(--genesis-warning-soft)] p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-semibold text-[var(--genesis-warning)]">
                    <ShieldAlert className="h-4 w-4" />
                    <span>{gateLabel}</span>
                  </span>
                  <StatusBadge status={inter.status} />
                </div>
                <p className="mt-2 text-[var(--genesis-text)]">
                  Required permission:{" "}
                  <code className="rounded bg-[var(--genesis-bg)]/60 px-1.5 py-0.5 font-mono text-[11px]">
                    {inter.requiredPermission}
                  </code>
                </p>
                {Object.keys(inter.requestPayload ?? {}).length > 0 && (
                  <pre className="mt-2 overflow-x-auto rounded bg-[var(--genesis-bg)]/70 p-2 font-mono text-[11px] text-[var(--genesis-muted)]">
                    {JSON.stringify(inter.requestPayload, null, 2)}
                  </pre>
                )}

                {inter.interactionType !== "human_question" && inter.interactionType !== "human_input" && (
                  <div className="mt-3 space-y-2">
                    <input
                      type="text"
                      value={rationaleDrafts[inter.id] ?? ""}
                      onChange={(e) =>
                        setRationaleDrafts((prev) => ({
                          ...prev,
                          [inter.id]: e.target.value,
                        }))
                      }
                      disabled={!canDecide || busyAction}
                      placeholder="Optional approval rationale or requested revisions..."
                      className="h-9 w-full rounded border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-2.5 text-xs text-[var(--genesis-text)]"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={!canDecide || busyAction}
                        onClick={() => void handleInteractionAction(inter, "approve")}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-[var(--genesis-accent)] px-3 font-semibold text-[#080B0A] disabled:opacity-45"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        disabled={!canDecide || busyAction}
                        onClick={() => void handleInteractionAction(inter, "request_changes")}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--genesis-warning)] px-3 font-medium text-[var(--genesis-warning)] disabled:opacity-45"
                      >
                        <span>Request changes</span>
                      </button>
                      {inter.interactionType === "final_deliverable" && (
                        <button
                          type="button"
                          disabled={!canDecide || busyAction}
                          onClick={async () => {
                            setBusyAction(true);
                            try {
                              await reopenWorkflowRunStage(inter.runId, {
                                target_stage: "gap_hypothesis_analysis",
                                reason: rationaleDrafts[inter.id]?.trim() || "Reopen hypothesis & validation stage from Gate 3",
                              });
                              pushToast({ tone: "info", title: "Workflow stage reopened" });
                              onRefresh();
                            } finally {
                              setBusyAction(false);
                            }
                          }}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--genesis-info)] px-3 font-medium text-[var(--genesis-info)] disabled:opacity-45"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Reopen Prior Stage</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!canDecide || busyAction}
                        onClick={() => void handleInteractionAction(inter, "reject")}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--genesis-error)] px-3 font-medium text-[var(--genesis-error)] disabled:opacity-45"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                    {!canDecide && (
                      <p className="text-[11px] text-[var(--genesis-muted)]">
                        Disabled: your role lacks <code>{inter.requiredPermission}</code>.
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {lowerTab === "activity" && (
            <>
              {events.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--genesis-border)] p-6 text-center text-xs text-[var(--genesis-muted)]">
                  No workflow events recorded yet. Upload resources, save a research plan or
                  initialize a run to populate the live timeline.
                </div>
              ) : (
                <ol className="space-y-2.5">
                  {events.map((evt) => {
                    const summary = summarizeEvent(evt);
                    return (
                      <li
                        key={evt.id}
                        className="rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)]/80 px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--genesis-text)]">
                            {summary.title}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--genesis-muted)]">
                            #{evt.seqNo} • {new Date(evt.createdAt).toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="mt-1 text-[var(--genesis-muted)]">{summary.detail}</p>
                      </li>
                    );
                  })}
                </ol>
              )}
            </>
          )}

          {lowerTab === "details" && (
            <div className="space-y-4 text-xs">
              <div className="rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-3.5">
                <h3 className="font-semibold text-[var(--genesis-text)]">
                  Research Objective &amp; Scope
                </h3>
                <p className="mt-1.5 leading-relaxed text-[var(--genesis-muted)]">
                  {project.objective}
                </p>
                {project.desiredOutcomesJson.length > 0 && (
                  <p className="mt-2 text-[11px] text-[var(--genesis-text)]">
                    Desired outputs: {project.desiredOutcomesJson.join(" • ")}
                  </p>
                )}
              </div>

              <div className="rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-3.5">
                <h3 className="font-semibold text-[var(--genesis-text)]">
                  Saved Research Plans ({plans.length})
                </h3>
                {plans.length === 0 ? (
                  <p className="mt-1.5 text-[var(--genesis-muted)]">No plan drafts saved yet.</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {plans.map((plan) => (
                      <li
                        key={plan.id}
                        className="flex items-center justify-between rounded border border-[var(--genesis-border)] px-3 py-2"
                      >
                        <span>
                          Plan v{plan.version ?? plan.versionNo ?? 1} — {plan.objectiveSnapshot.slice(0, 70)}
                        </span>
                        <StatusBadge status={plan.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-3.5">
                <h3 className="font-semibold text-[var(--genesis-text)]">
                  Quality Checkpoints ({qualityCheckpoints.length}) &amp; Memory ({memoryItems.length})
                </h3>
                {qualityCheckpoints.length === 0 ? (
                  <p className="mt-1.5 text-[var(--genesis-muted)]">No stage quality checkpoints recorded yet.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {qualityCheckpoints.slice(0, 6).map((cp) => (
                      <li key={cp.id} className="rounded border border-[var(--genesis-border)] px-2.5 py-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-[var(--genesis-text)]">
                            {cp.stageKey} (#{cp.checkpointVersion})
                          </span>
                          <StatusBadge status={cp.completenessStatus} />
                        </div>
                        <p className="mt-0.5 text-[var(--genesis-muted)]">{cp.summary}</p>
                      </li>
                    ))}
                  </ul>
                )}
                {memoryItems.length > 0 && (
                  <ul className="mt-3 space-y-1">
                    {memoryItems.slice(0, 5).map((mem) => (
                      <li key={mem.id} className="text-[11px] text-[var(--genesis-muted)]">
                        [{mem.category} · {mem.verificationStatus} · v{mem.version}] {mem.summary}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-3.5">
                <h3 className="font-semibold text-[var(--genesis-text)]">
                  Native TrueForge Tool Approvals ({pendingToolApprovals.length} pending)
                </h3>
                <p className="mt-1 text-[var(--genesis-muted)]">
                  TrueForge native tool approvals for external tool calls are isolated from Gate 1/2/3 workflow gates.
                </p>
                {pendingToolApprovals.map((ta) => (
                  <div key={ta.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--genesis-warning)]/40 bg-[var(--genesis-warning-soft)] px-3 py-2">
                    <div>
                      <span className="font-semibold text-[var(--genesis-text)]">{ta.toolName}</span>
                      <p className="text-[11px] text-[var(--genesis-muted)]">{ta.actionSummary}</p>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={!canApproveExecution || busyAction}
                        onClick={() => void handleNativeToolApproval(ta.id, "approve")}
                        className="rounded bg-[var(--genesis-accent)] px-2.5 py-1 font-semibold text-[#080B0A] disabled:opacity-45"
                      >
                        Approve Tool
                      </button>
                      <button
                        type="button"
                        disabled={!canApproveExecution || busyAction}
                        onClick={() => void handleNativeToolApproval(ta.id, "reject")}
                        className="rounded border border-[var(--genesis-error)] px-2.5 py-1 text-[var(--genesis-error)] disabled:opacity-45"
                      >
                        Deny Tool
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {lowerTab === "logs" && (
            <div className="space-y-1.5 font-mono text-[11px] text-[var(--genesis-muted)]">
              <p>
                SSE stream status: <strong className="text-[var(--genesis-text)]">{sseState}</strong>
              </p>
              {events.map((evt) => (
                <div
                  key={`log-${evt.id}`}
                  className="rounded border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-2.5 py-1.5"
                >
                  [{evt.createdAt}] seq={evt.seqNo} type={evt.eventType}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Deferred Autonomous Agent Prompt Notice (never loses composer draft!) */}
        {deferredMessageNotice && (
          <div
            role="status"
            className="mx-3 mb-2 flex items-start gap-2 rounded-lg border border-[var(--genesis-warning)]/40 bg-[var(--genesis-warning-soft)] px-3 py-2 text-[11px] text-[var(--genesis-warning)]"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="flex-1">{deferredMessageNotice}</span>
            <button
              type="button"
              onClick={() => setDeferredMessageNotice(null)}
              className="font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Persistent Prompt Composer */}
        <form
          onSubmit={(e) => void handleComposerSend(e)}
          className="border-t border-[var(--genesis-border)] bg-[var(--genesis-surface)] p-3"
        >
          <div className="flex items-end gap-2">
            <button
              type="button"
              aria-label="Attach resource file"
              onClick={onAttachFile}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--genesis-border)] text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Record audio instructions"
              onClick={onOpenAudio}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--genesis-border)] text-[var(--genesis-muted)] hover:text-[var(--genesis-accent)]"
            >
              <Mic className="h-4 w-4" />
            </button>
            <textarea
              rows={2}
              value={composerText}
              onChange={(e) => onComposerTextChange(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void handleComposerSend(e);
                }
              }}
              placeholder={
                activeQuestion
                  ? "Answer the pending Gate 2 clarification question..."
                  : "Ask a question, draft instructions, or respond to Genesis (Stage 4/6 enables autonomous execution)..."
              }
              aria-label="Genesis prompt composer"
              className="min-h-[42px] flex-1 resize-none rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 py-2 text-xs text-[var(--genesis-text)] placeholder:text-[var(--genesis-muted)]"
            />
            <button
              type="submit"
              disabled={busyAction || composerText.trim().length === 0}
              aria-label="Send instruction"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--genesis-accent)] text-[#080B0A] disabled:opacity-45"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
