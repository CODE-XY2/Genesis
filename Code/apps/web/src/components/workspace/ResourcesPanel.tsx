"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  FileText,
  Globe,
  Mic,
  NotebookPen,
  Plus,
  Search,
  Trash2,
  UploadCloud,
  Youtube,
} from "lucide-react";
import {
  addNoteResource,
  addUrlResource,
  deleteResource,
  GenesisApiError,
  triggerResourceIngestion,
  uploadProjectResourceFile,
} from "@/lib/api";
import {
  MAX_UPLOAD_BYTES,
  type ArtifactRecord,
  type ResourceInputRecord,
} from "@/lib/types";
import { useGenesis } from "@/components/providers/GenesisProvider";
import { StatusBadge } from "@/components/ui/StatusBadge";

type ResourceFilter = "all" | "file" | "url" | "youtube" | "note";

interface UploadItemState {
  name: string;
  progress: number;
  status: "uploading" | "error";
  error?: string;
}

export function ResourcesPanel({
  projectId,
  resources,
  artifacts,
  canUpload,
  onChanged,
  onPreviewArtifact,
  onOpenAudio,
}: {
  projectId: string;
  resources: ResourceInputRecord[];
  artifacts: ArtifactRecord[];
  canUpload: boolean;
  onChanged: () => void;
  onPreviewArtifact: (artifact: ArtifactRecord) => void;
  onOpenAudio: () => void;
}) {
  const { pushToast } = useGenesis();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [filter, setFilter] = useState<ResourceFilter>("all");
  const [search, setSearch] = useState("");
  const [addMode, setAddMode] = useState<"none" | "url" | "note">("none");
  const [dragOver, setDragOver] = useState(false);

  const [urlValue, setUrlValue] = useState("");
  const [urlTitle, setUrlTitle] = useState("");
  const [urlType, setUrlType] = useState<"url" | "youtube">("url");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");

  const [uploads, setUploads] = useState<UploadItemState[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const artifactMap = useMemo(() => {
    const map = new Map<string, ArtifactRecord>();
    artifacts.forEach((a) => map.set(a.id, a));
    return map;
  }, [artifacts]);

  const filteredResources = useMemo(() => {
    const q = search.trim().toLowerCase();
    return resources.filter((r) => {
      if (filter !== "all" && r.inputType !== filter) return false;
      if (!q) return true;
      return (
        r.displayName.toLowerCase().includes(q) ||
        (r.sourceRef ?? "").toLowerCase().includes(q)
      );
    });
  }, [resources, filter, search]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !canUpload) return;
    const files = Array.from(fileList);

    for (const file of files) {
      if (file.size > MAX_UPLOAD_BYTES) {
        setUploads((prev) => [
          ...prev,
          {
            name: file.name,
            progress: 0,
            status: "error",
            error: `Exceeds 50 MB (${(file.size / (1024 * 1024)).toFixed(1)} MB)`,
          },
        ]);
        pushToast({
          tone: "error",
          title: "File too large",
          description: `${file.name} exceeds the 50 MB upload limit.`,
        });
        continue;
      }

      setUploads((prev) => [...prev, { name: file.name, progress: 0, status: "uploading" }]);
      try {
        await uploadProjectResourceFile(projectId, file, {
          category: "input",
          onProgress: (pct) => {
            setUploads((prev) =>
              prev.map((u) => (u.name === file.name && u.status === "uploading" ? { ...u, progress: pct } : u)),
            );
          },
        });
        setUploads((prev) => prev.filter((u) => u.name !== file.name));
        pushToast({ tone: "success", title: "Resource uploaded", description: file.name });
        onChanged();
      } catch (err) {
        const msg = err instanceof GenesisApiError ? err.message : "Upload failed.";
        setUploads((prev) =>
          prev.map((u) =>
            u.name === file.name && u.status === "uploading"
              ? { ...u, status: "error", error: msg }
              : u,
          ),
        );
        pushToast({ tone: "error", title: `Upload failed: ${file.name}`, description: msg });
      }
    }
  };

  const handleAddUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlValue.trim()) return;
    setSubmitting(true);
    try {
      await addUrlResource(projectId, {
        url: urlValue.trim(),
        ...(urlTitle.trim() ? { display_name: urlTitle.trim() } : {}),
        input_type: urlType,
      });
      pushToast({ tone: "success", title: "Link resource added" });
      setUrlValue("");
      setUrlTitle("");
      setAddMode("none");
      onChanged();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Invalid URL",
        description: err instanceof GenesisApiError ? err.message : "Failed to save link.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteContent.trim()) return;
    setSubmitting(true);
    try {
      await addNoteResource(projectId, {
        display_name: noteTitle.trim(),
        content: noteContent.trim(),
      });
      pushToast({ tone: "success", title: "Note saved to project resources" });
      setNoteTitle("");
      setNoteContent("");
      setAddMode("none");
      onChanged();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Could not save note",
        description: err instanceof GenesisApiError ? err.message : "Failed to save note.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async (resource: ResourceInputRecord) => {
    try {
      await deleteResource(resource.id);
      pushToast({ tone: "info", title: `Removed ${resource.displayName}` });
      onChanged();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Remove denied",
        description: err instanceof GenesisApiError ? err.message : "Failed to delete resource.",
      });
    }
  };

  const handleIngestOrRetry = async (resource: ResourceInputRecord) => {
    try {
      await triggerResourceIngestion(resource.id, "sync");
      pushToast({ tone: "success", title: `Processed ${resource.displayName}` });
      onChanged();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Ingestion error",
        description: err instanceof GenesisApiError ? err.message : "Extraction failed.",
      });
      onChanged();
    }
  };

  return (
    <section
      aria-label="Project Resources Panel"
      onDragOver={(e) => {
        if (!canUpload) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (canUpload) void handleFiles(e.dataTransfer.files);
      }}
      className={`surface-panel flex h-full flex-col overflow-hidden rounded-xl ${
        dragOver ? "border-[var(--genesis-accent)] ring-1 ring-[var(--genesis-accent)]" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--genesis-border)] px-3.5 py-2.5">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold tracking-wider text-[var(--genesis-text)] uppercase">
            Resources / Input ({resources.length})
          </h2>
          <p className="text-[10px] text-[var(--genesis-muted)]">Max 50 MB per file</p>
        </div>
        {canUpload && (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[var(--genesis-accent-soft)] px-2.5 text-xs font-semibold text-[var(--genesis-accent)] hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        )}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {/* Quick Action Strip */}
      {canUpload && (
        <div className="grid grid-cols-4 gap-1 border-b border-[var(--genesis-border)] p-2 text-[11px]">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[34px] items-center justify-center gap-1 rounded-md border border-[var(--genesis-border)] hover:border-[var(--genesis-accent)]"
          >
            <UploadCloud className="h-3.5 w-3.5 text-[var(--genesis-accent)]" />
            <span>File</span>
          </button>
          <button
            type="button"
            onClick={() => setAddMode(addMode === "url" ? "none" : "url")}
            className="flex min-h-[34px] items-center justify-center gap-1 rounded-md border border-[var(--genesis-border)] hover:border-[var(--genesis-accent)]"
          >
            <Globe className="h-3.5 w-3.5 text-[var(--genesis-info)]" />
            <span>Link</span>
          </button>
          <button
            type="button"
            onClick={() => setAddMode(addMode === "note" ? "none" : "note")}
            className="flex min-h-[34px] items-center justify-center gap-1 rounded-md border border-[var(--genesis-border)] hover:border-[var(--genesis-accent)]"
          >
            <NotebookPen className="h-3.5 w-3.5 text-[var(--genesis-warning)]" />
            <span>Note</span>
          </button>
          <button
            type="button"
            onClick={onOpenAudio}
            className="flex min-h-[34px] items-center justify-center gap-1 rounded-md border border-[var(--genesis-border)] hover:border-[var(--genesis-accent)]"
          >
            <Mic className="h-3.5 w-3.5 text-[var(--genesis-accent)]" />
            <span>Audio</span>
          </button>
        </div>
      )}

      {/* Inline URL / Note Forms */}
      {addMode === "url" && (
        <form onSubmit={(e) => void handleAddUrl(e)} className="space-y-2 border-b border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-3 text-xs">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setUrlType("url")}
              className={`rounded px-2 py-1 text-[11px] font-medium ${urlType === "url" ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]" : "border border-[var(--genesis-border)]"}`}
            >
              Web URL
            </button>
            <button
              type="button"
              onClick={() => setUrlType("youtube")}
              className={`rounded px-2 py-1 text-[11px] font-medium ${urlType === "youtube" ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]" : "border border-[var(--genesis-border)]"}`}
            >
              YouTube Link
            </button>
          </div>
          <input
            type="url"
            required
            value={urlValue}
            onChange={(e) => setUrlValue(e.target.value)}
            placeholder="https://..."
            className="h-9 w-full rounded border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-2.5 text-xs"
          />
          <input
            type="text"
            value={urlTitle}
            onChange={(e) => setUrlTitle(e.target.value)}
            placeholder="Optional display title"
            className="h-9 w-full rounded border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-2.5 text-xs"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddMode("none")} className="px-2 py-1 text-[11px] text-[var(--genesis-muted)]">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="rounded bg-[var(--genesis-accent)] px-3 py-1 text-[11px] font-semibold text-[#080B0A]">
              Save Link
            </button>
          </div>
        </form>
      )}

      {addMode === "note" && (
        <form onSubmit={(e) => void handleAddNote(e)} className="space-y-2 border-b border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-3 text-xs">
          <input
            type="text"
            required
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
            placeholder="Note title"
            className="h-9 w-full rounded border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-2.5 text-xs"
          />
          <textarea
            rows={3}
            required
            value={noteContent}
            onChange={(e) => setNoteContent(e.target.value)}
            placeholder="Paste experimental conditions, assumptions or reference notes..."
            className="w-full rounded border border-[var(--genesis-border)] bg-[var(--genesis-surface)] p-2 text-xs"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddMode("none")} className="px-2 py-1 text-[11px] text-[var(--genesis-muted)]">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="rounded bg-[var(--genesis-accent)] px-3 py-1 text-[11px] font-semibold text-[#080B0A]">
              Save Note
            </button>
          </div>
        </form>
      )}

      {/* Search + Type Filters */}
      <div className="space-y-2 border-b border-[var(--genesis-border)] p-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--genesis-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter resources..."
            aria-label="Filter resources"
            className="h-8 w-full rounded-md border border-[var(--genesis-border)] bg-[var(--genesis-bg)] pr-2.5 pl-7 text-xs"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {(["all", "file", "url", "youtube", "note"] as ResourceFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`rounded px-2 py-0.5 text-[10px] font-medium capitalize ${
                filter === f
                  ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                  : "text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {/* Upload Progress */}
      {uploads.length > 0 && (
        <div className="space-y-1.5 border-b border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-2.5">
          {uploads.map((u, idx) => (
            <div key={`${u.name}-${idx}`} className="rounded border border-[var(--genesis-border)] p-2 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-[var(--genesis-text)]">{u.name}</span>
                {u.status === "uploading" ? (
                  <span className="font-mono text-[var(--genesis-accent)]">{u.progress}%</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setUploads((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-[10px] text-[var(--genesis-error)] underline"
                  >
                    Dismiss
                  </button>
                )}
              </div>
              {u.status === "uploading" ? (
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--genesis-surface-elevated)]">
                  <div
                    className="h-full bg-[var(--genesis-accent)] transition-all"
                    style={{ width: `${u.progress}%` }}
                  />
                </div>
              ) : (
                <p className="mt-1 text-[10px] text-[var(--genesis-error)]">{u.error}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* List */}
      <div className="flex-1 overflow-y-auto p-2.5">
        {filteredResources.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--genesis-border)] p-5 text-center text-xs text-[var(--genesis-muted)]">
            {canUpload
              ? "Drop files here (up to 50 MB each) or add URLs, YouTube links or notes."
              : "No project input resources attached yet."}
          </div>
        ) : (
          <ul className="space-y-2">
            {filteredResources.map((res) => {
              const linkedArtifact = res.artifactId ? artifactMap.get(res.artifactId) : undefined;
              const icon =
                res.inputType === "youtube" ? (
                  <Youtube className="h-3.5 w-3.5 text-[var(--genesis-error)]" />
                ) : res.inputType === "url" ? (
                  <Globe className="h-3.5 w-3.5 text-[var(--genesis-info)]" />
                ) : res.inputType === "note" ? (
                  <NotebookPen className="h-3.5 w-3.5 text-[var(--genesis-warning)]" />
                ) : (
                  <FileText className="h-3.5 w-3.5 text-[var(--genesis-accent)]" />
                );

              return (
                <li
                  key={res.id}
                  className="group rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)]/80 p-2.5 text-xs transition-colors hover:border-[var(--genesis-muted)]/60"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      disabled={!linkedArtifact}
                      onClick={() => {
                        if (linkedArtifact) onPreviewArtifact(linkedArtifact);
                      }}
                      className="flex min-w-0 flex-1 items-start gap-2 text-left disabled:cursor-default"
                    >
                      <span className="mt-0.5 shrink-0">{icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-[var(--genesis-text)]">
                          {res.displayName}
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] text-[var(--genesis-muted)]">
                          {res.inputType}
                          {linkedArtifact
                            ? ` • ${(linkedArtifact.sizeBytes / 1024).toFixed(1)} KB`
                            : res.sourceRef
                              ? ` • ${res.sourceRef}`
                              : ""}
                        </span>
                      </span>
                    </button>

                    {canUpload && (
                      <button
                        type="button"
                        aria-label={`Remove ${res.displayName}`}
                        onClick={() => void handleRemove(res)}
                        className="rounded p-1 text-[var(--genesis-muted)] opacity-75 hover:text-[var(--genesis-error)] group-hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <StatusBadge status={res.processingStatus} />
                      {typeof res.metadataJson?.chunk_count === "number" && res.metadataJson.chunk_count > 0 && (
                        <span className="text-[10px] text-[var(--genesis-muted)]">
                          {res.metadataJson.chunk_count} chunks
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {canUpload &&
                        res.processingStatus !== "ready" &&
                        res.processingStatus !== "quarantined" &&
                        res.processingStatus !== "unsupported" && (
                          <button
                            type="button"
                            onClick={() => void handleIngestOrRetry(res)}
                            className="text-[10px] font-medium text-[var(--genesis-info)] hover:underline"
                          >
                            {res.processingStatus === "failed" ? "Retry" : "Extract"}
                          </button>
                        )}
                      {linkedArtifact && res.processingStatus !== "quarantined" && (
                        <button
                          type="button"
                          onClick={() => onPreviewArtifact(linkedArtifact)}
                          className="text-[10px] font-medium text-[var(--genesis-accent)] hover:underline"
                        >
                          Preview
                        </button>
                      )}
                    </div>
                  </div>
                  {(typeof res.metadataJson?.quarantine_reason === "string" ||
                    typeof res.metadataJson?.error_message === "string" ||
                    (Array.isArray(res.metadataJson?.warnings) && res.metadataJson.warnings.length > 0)) && (
                    <p className="mt-1 truncate text-[10px] text-[var(--genesis-warning)]">
                      {String(
                        res.metadataJson?.quarantine_reason ??
                          res.metadataJson?.error_message ??
                          (Array.isArray(res.metadataJson?.warnings) ? res.metadataJson.warnings[0] : ""),
                      )}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
