"use client";

import React, { useMemo } from "react";
import { Code2, Database, Download, Eye, FileBarChart, FileText, Trash2 } from "lucide-react";
import { deleteArtifact, GenesisApiError, getArtifactDownloadUrl } from "@/lib/api";
import type { ArtifactRecord } from "@/lib/types";
import { useGenesis } from "@/components/providers/GenesisProvider";

type OutputGroupKey = "Reports" | "Analysis" | "Data" | "Code" | "Visualisations";

function classifyArtifactGroup(art: ArtifactRecord): OutputGroupKey {
  const name = art.originalFilename.toLowerCase();
  if (art.category === "report") return "Reports";
  if (art.category === "simulation" || /\.(py|ts|js|sh|json|log)$/.test(name)) return "Code";
  if (art.category === "dataset" || /\.(csv|xlsx|xls|parquet)$/.test(name)) return "Data";
  if (/\.(png|jpe?g|svg|webp|pdf)$/.test(name) && art.category === "preview") {
    return "Visualisations";
  }
  return "Analysis";
}

function groupIcon(group: OutputGroupKey) {
  switch (group) {
    case "Reports":
      return <FileText className="h-3.5 w-3.5 text-[var(--genesis-accent)]" />;
    case "Data":
      return <Database className="h-3.5 w-3.5 text-[var(--genesis-info)]" />;
    case "Code":
      return <Code2 className="h-3.5 w-3.5 text-[var(--genesis-warning)]" />;
    case "Visualisations":
      return <FileBarChart className="h-3.5 w-3.5 text-[var(--genesis-accent)]" />;
    default:
      return <FileText className="h-3.5 w-3.5 text-[var(--genesis-muted)]" />;
  }
}

export function OutputsPanel({
  artifacts,
  canExport,
  canDelete,
  onPreview,
  onDeleted,
}: {
  artifacts: ArtifactRecord[];
  canExport: boolean;
  canDelete: boolean;
  onPreview: (artifact: ArtifactRecord) => void;
  onDeleted: () => void;
}) {
  const { pushToast } = useGenesis();

  // Separate generated outputs from raw user inputs (while also surfacing exports/reports/datasets/simulations)
  const outputArtifacts = useMemo(
    () => artifacts.filter((a) => a.category !== "input"),
    [artifacts],
  );

  const grouped = useMemo(() => {
    const map = new Map<OutputGroupKey, ArtifactRecord[]>();
    const order: OutputGroupKey[] = ["Reports", "Analysis", "Data", "Code", "Visualisations"];
    order.forEach((k) => map.set(k, []));
    outputArtifacts.forEach((art) => {
      const k = classifyArtifactGroup(art);
      map.get(k)?.push(art);
    });
    return map;
  }, [outputArtifacts]);

  const handleDelete = async (art: ArtifactRecord) => {
    try {
      await deleteArtifact(art.id);
      pushToast({ tone: "info", title: `Removed output ${art.originalFilename}` });
      onDeleted();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Delete failed",
        description: err instanceof GenesisApiError ? err.message : "Permission denied.",
      });
    }
  };

  return (
    <section
      aria-label="Generated Outputs Panel"
      className="surface-panel flex h-full flex-col overflow-hidden rounded-xl"
    >
      <div className="flex items-center justify-between border-b border-[var(--genesis-border)] px-3.5 py-2.5">
        <div>
          <h2 className="text-xs font-semibold tracking-wider text-[var(--genesis-text)] uppercase">
            Outputs / Reports ({outputArtifacts.length})
          </h2>
          <p className="text-[10px] text-[var(--genesis-muted)]">
            Versioned deliverables &amp; datasets
          </p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {outputArtifacts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--genesis-border)] p-5 text-center text-xs leading-relaxed text-[var(--genesis-muted)]">
            <p className="font-medium text-[var(--genesis-text)]">No generated outputs yet</p>
            <p className="mt-1.5">
              Reports, validated datasets, numerical summaries and simulation artifacts produced in
              later execution stages will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {Array.from(grouped.entries()).map(([groupName, rows]) => {
              if (rows.length === 0) return null;
              return (
                <div key={groupName}>
                  <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-[var(--genesis-muted)] uppercase">
                    {groupName} ({rows.length})
                  </p>
                  <ul className="space-y-2">
                    {rows.map((art) => (
                      <li
                        key={art.id}
                        className="rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)]/85 p-2.5 text-xs transition-colors hover:border-[var(--genesis-accent)]/50"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onPreview(art)}
                            className="flex min-w-0 flex-1 items-start gap-2 text-left"
                          >
                            <span className="mt-0.5 shrink-0">{groupIcon(groupName)}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium text-[var(--genesis-text)]">
                                {art.originalFilename}
                              </span>
                              <span className="mt-0.5 block text-[10px] text-[var(--genesis-muted)]">
                                v{art.currentVersion} • {(art.sizeBytes / 1024).toFixed(1)} KB
                              </span>
                            </span>
                          </button>
                        </div>

                        <div className="mt-2 flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onPreview(art)}
                            className="inline-flex min-h-[28px] items-center gap-1 rounded border border-[var(--genesis-border)] px-2 text-[11px] text-[var(--genesis-text)] hover:border-[var(--genesis-accent)]"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Preview</span>
                          </button>
                          {canExport && (
                            <a
                              href={getArtifactDownloadUrl(art.id)}
                              download={art.originalFilename}
                              className="inline-flex min-h-[28px] items-center gap-1 rounded border border-[var(--genesis-border)] px-2 text-[11px] text-[var(--genesis-accent)] hover:border-[var(--genesis-accent)]"
                            >
                              <Download className="h-3 w-3" />
                              <span>Download</span>
                            </a>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              aria-label={`Delete ${art.originalFilename}`}
                              onClick={() => void handleDelete(art)}
                              className="inline-flex min-h-[28px] items-center justify-center rounded border border-[var(--genesis-border)] px-2 text-[var(--genesis-muted)] hover:text-[var(--genesis-error)]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
