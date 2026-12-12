"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useGenesis } from "@/components/providers/GenesisProvider";

export function ToastContainer() {
  const { toasts, dismissToast } = useGenesis();
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2"
    >
      {toasts.map((toast) => {
        const icon =
          toast.tone === "success" ? (
            <CheckCircle2 className="h-4 w-4 text-[var(--genesis-accent)]" />
          ) : toast.tone === "warning" ? (
            <AlertTriangle className="h-4 w-4 text-[var(--genesis-warning)]" />
          ) : toast.tone === "error" ? (
            <XCircle className="h-4 w-4 text-[var(--genesis-error)]" />
          ) : (
            <Info className="h-4 w-4 text-[var(--genesis-info)]" />
          );

        return (
          <div
            key={toast.id}
            role="status"
            className="glass-surface pointer-events-auto flex items-start gap-3 rounded-xl p-3.5 text-sm"
          >
            <div className="mt-0.5 shrink-0">{icon}</div>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-[var(--genesis-text)]">{toast.title}</p>
              {toast.description && (
                <p className="mt-0.5 text-xs text-[var(--genesis-muted)]">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="rounded-md p-1 text-[var(--genesis-muted)] hover:bg-[var(--genesis-surface-elevated)] hover:text-[var(--genesis-text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
