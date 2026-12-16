import React from "react";

type SemanticTone = "success" | "info" | "warning" | "error" | "neutral";

const TONE_MAP: Record<string, SemanticTone> = {
  active: "success",
  completed: "success",
  ready: "success",
  indexed: "success",
  approved: "success",
  accepted: "success",
  live: "success",
  running: "info",
  planning: "info",
  recovering: "info",
  uploaded: "info",
  queued: "info",
  processing: "info",
  partially_processed: "warning",
  unsupported: "warning",
  awaiting_approval: "warning",
  paused: "warning",
  pending: "warning",
  changes_requested: "warning",
  reconnecting: "warning",
  draft: "neutral",
  archived: "neutral",
  quarantined: "error",
  failed: "error",
  rejected: "error",
  cancelled: "error",
  disconnected: "error",
  error: "error",
};

const TONE_CLASSES: Record<SemanticTone, string> = {
  success: "border-[var(--genesis-accent)]/35 bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]",
  info: "border-[var(--genesis-info)]/35 bg-[var(--genesis-info-soft)] text-[var(--genesis-info)]",
  warning: "border-[var(--genesis-warning)]/40 bg-[var(--genesis-warning-soft)] text-[var(--genesis-warning)]",
  error: "border-[var(--genesis-error)]/40 bg-[var(--genesis-error-soft)] text-[var(--genesis-error)]",
  neutral: "border-[var(--genesis-border)] bg-[var(--genesis-surface-elevated)] text-[var(--genesis-muted)]",
};

export function StatusBadge({
  status,
  label,
}: {
  status: string;
  label?: string;
}) {
  const tone = TONE_MAP[status.toLowerCase()] ?? "neutral";
  const text = label ?? status.replace(/_/g, " ");
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${TONE_CLASSES[tone]}`}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 rounded-full bg-current"
      />
      <span>{text}</span>
    </span>
  );
}
