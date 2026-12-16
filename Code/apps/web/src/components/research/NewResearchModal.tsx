"use client";

import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { createProject, GenesisApiError } from "@/lib/api";
import type { ProjectRecord } from "@/lib/types";
import { useGenesis } from "@/components/providers/GenesisProvider";

export function NewResearchModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (project: ProjectRecord) => void;
}) {
  const { pushToast } = useGenesis();
  const [title, setTitle] = useState("");
  const [domain, setDomain] = useState("");
  const [objective, setObjective] = useState("");
  const [constraintsText, setConstraintsText] = useState("");
  const [outcomesText, setOutcomesText] = useState("");
  const [visibility, setVisibility] = useState<"private" | "discoverable">("private");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (title.trim().length < 2) {
      setError("Please provide a project title (at least 2 characters).");
      return;
    }
    if (objective.trim().length < 3) {
      setError("Please describe your research objective (at least 3 characters).");
      return;
    }

    setSubmitting(true);
    try {
      const constraints = constraintsText.trim()
        ? { researcher_notes: constraintsText.trim() }
        : {};
      const desiredOutcomes = outcomesText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const { project } = await createProject({
        title: title.trim(),
        research_domain: domain.trim() || null,
        objective: objective.trim(),
        constraints_json: constraints,
        desired_outcomes_json: desiredOutcomes,
        visibility,
      });
      pushToast({ tone: "success", title: "Research thread created", description: project.title });
      setTitle("");
      setDomain("");
      setObjective("");
      setConstraintsText("");
      setOutcomesText("");
      onCreated(project);
    } catch (err) {
      setError(
        err instanceof GenesisApiError ? err.message : "Failed to create research project.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-research-heading"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
    >
      <div className="glass-surface max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--genesis-border)] pb-4">
          <div>
            <h2
              id="new-research-heading"
              className="text-lg font-semibold text-[var(--genesis-text)]"
            >
              New Research Project
            </h2>
            <p className="mt-1 text-xs text-[var(--genesis-muted)]">
              Create a general-purpose workspace. Attach datasets, papers, links or notes after
              opening.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--genesis-muted)] hover:bg-[var(--genesis-surface-elevated)] hover:text-[var(--genesis-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-[var(--genesis-error)]/40 bg-[var(--genesis-error-soft)] px-3.5 py-2.5 text-xs text-[var(--genesis-error)]"
          >
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="nr-title"
              className="mb-1.5 block text-xs font-medium text-[var(--genesis-text)]"
            >
              Research title *
            </label>
            <input
              id="nr-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Polymer Membrane Permeability Comparative Study"
              className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 text-sm text-[var(--genesis-text)]"
            />
          </div>

          <div>
            <label
              htmlFor="nr-domain"
              className="mb-1.5 block text-xs font-medium text-[var(--genesis-text)]"
            >
              Discipline or domain (optional, free-form)
            </label>
            <input
              id="nr-domain"
              type="text"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="e.g., Materials Science, Computational Biology, Economics..."
              className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 text-sm text-[var(--genesis-text)]"
            />
          </div>

          <div>
            <label
              htmlFor="nr-objective"
              className="mb-1.5 block text-xs font-medium text-[var(--genesis-text)]"
            >
              Research objective / question *
            </label>
            <textarea
              id="nr-objective"
              rows={3}
              required
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="State the central hypothesis, target phenomenon or deliverable scope..."
              className="w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-3 text-sm text-[var(--genesis-text)]"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="nr-constraints"
                className="mb-1.5 block text-xs font-medium text-[var(--genesis-text)]"
              >
                Constraints / bounds (optional)
              </label>
              <input
                id="nr-constraints"
                type="text"
                value={constraintsText}
                onChange={(e) => setConstraintsText(e.target.value)}
                placeholder="e.g., 293K-350K, open datasets only"
                className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 text-xs text-[var(--genesis-text)]"
              />
            </div>

            <div>
              <label
                htmlFor="nr-outcomes"
                className="mb-1.5 block text-xs font-medium text-[var(--genesis-text)]"
              >
                Desired outputs (comma-separated)
              </label>
              <input
                id="nr-outcomes"
                type="text"
                value={outcomesText}
                onChange={(e) => setOutcomesText(e.target.value)}
                placeholder="Literature review, statistical validation"
                className="h-11 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-3 text-xs text-[var(--genesis-text)]"
              />
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-[var(--genesis-text)]">
              Project visibility
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setVisibility("private")}
                className={`min-h-[42px] rounded-lg border px-3 py-2 text-left text-xs ${
                  visibility === "private"
                    ? "border-[var(--genesis-accent)] bg-[var(--genesis-accent-soft)] text-[var(--genesis-text)]"
                    : "border-[var(--genesis-border)] bg-[var(--genesis-bg)] text-[var(--genesis-muted)]"
                }`}
              >
                <span className="block font-semibold">Private</span>
                <span className="block text-[11px] opacity-80">Invited team members only</span>
              </button>
              <button
                type="button"
                onClick={() => setVisibility("discoverable")}
                className={`min-h-[42px] rounded-lg border px-3 py-2 text-left text-xs ${
                  visibility === "discoverable"
                    ? "border-[var(--genesis-accent)] bg-[var(--genesis-accent-soft)] text-[var(--genesis-text)]"
                    : "border-[var(--genesis-border)] bg-[var(--genesis-bg)] text-[var(--genesis-muted)]"
                }`}
              >
                <span className="block font-semibold">Discoverable</span>
                <span className="block text-[11px] opacity-80">Title discoverable; request access</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-[var(--genesis-border)] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-lg border border-[var(--genesis-border)] px-4 text-xs font-medium text-[var(--genesis-text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[42px] rounded-lg bg-[var(--genesis-accent)] px-5 text-xs font-semibold text-[#080B0A] disabled:opacity-60"
            >
              {submitting ? "Creating..." : "Create & Open Workspace"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
