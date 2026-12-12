"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Database,
  Download,
  Eye,
  Folder,
  Search,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type { ArtifactCategory } from "@genesis/contracts";
import {
  deleteArtifact,
  GenesisApiError,
  getArtifactDownloadUrl,
  listGlobalArtifacts,
  listProjects,
  uploadProjectResourceFile,
} from "@/lib/api";
import { MAX_UPLOAD_BYTES, type ArtifactRecord, type ProjectRecord } from "@/lib/types";
import { useGenesis } from "@/components/providers/GenesisProvider";
import { AppShell } from "@/components/shell/AppShell";
import { FilePreviewModal } from "@/components/preview/FilePreviewModal";

type CategoryFilter = "all" | ArtifactCategory;
type SortKey = "newest" | "name" | "size" | "version";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function StorageLibraryInner() {
  const searchParams = useSearchParams();
  const { authenticated, authLoading, pushToast } = useGenesis();
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const [artifacts, setArtifacts] = useState<ArtifactRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const [category, setCategory] = useState<CategoryFilter>(
    (searchParams.get("category") as CategoryFilter) || "all",
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortKey>("newest");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [uploadTargetProject, setUploadTargetProject] = useState<string>("");
  const [uploading, setUploading] = useState(false);

  const [previewArtifact, setPreviewArtifact] = useState<ArtifactRecord | null>(null);

  const loadStorage = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    setError(null);
    try {
      const [artRes, projRes] = await Promise.all([
        listGlobalArtifacts({ limit: 100 }),
        listProjects({ limit: 100 }),
      ]);
      setArtifacts(artRes.items);
      setProjects(projRes.items);
      if (projRes.items.length > 0 && !uploadTargetProject) {
        setUploadTargetProject(projRes.items[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load Data Storage library.");
    } finally {
      setLoading(false);
    }
  }, [authenticated, uploadTargetProject]);

  useEffect(() => {
    if (!authLoading && authenticated) {
      void loadStorage();
    }
  }, [authLoading, authenticated, loadStorage]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = artifacts.filter((a) => {
      if (category !== "all" && a.category !== category) return false;
      if (selectedProjectId !== "all" && a.researchId !== selectedProjectId) return false;
      if (!q) return true;
      return (
        a.originalFilename.toLowerCase().includes(q) ||
        (a.projectTitle ?? "").toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === "name") return a.originalFilename.localeCompare(b.originalFilename);
      if (sortBy === "size") return b.sizeBytes - a.sizeBytes;
      if (sortBy === "version") return b.currentVersion - a.currentVersion;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [artifacts, category, selectedProjectId, search, sortBy]);

  const totalUsedBytes = useMemo(
    () => artifacts.reduce((sum, a) => sum + Number(a.sizeBytes || 0), 0),
    [artifacts],
  );

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !uploadTargetProject) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        if (file.size > MAX_UPLOAD_BYTES) {
          pushToast({
            tone: "error",
            title: "Exceeds 50 MB limit",
            description: `${file.name} (${formatBytes(file.size)}) rejected.`,
          });
          continue;
        }
        await uploadProjectResourceFile(uploadTargetProject, file, { category: "input" });
        pushToast({ tone: "success", title: "Uploaded", description: file.name });
      }
      await loadStorage();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Upload failed",
        description: err instanceof GenesisApiError ? err.message : "Could not store file.",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    if (!window.confirm(`Delete ${selectedIds.size} selected file(s) from project storage?`)) return;
    for (const id of selectedIds) {
      try {
        await deleteArtifact(id);
      } catch {
        // Individual permission denials reported gently
      }
    }
    setSelectedIds(new Set());
    pushToast({ tone: "info", title: "Selected files updated" });
    await loadStorage();
  };

  const handleDeleteOne = async (art: ArtifactRecord) => {
    if (!window.confirm(`Delete "${art.originalFilename}" from project storage?`)) return;
    try {
      await deleteArtifact(art.id);
      pushToast({ tone: "info", title: `Deleted ${art.originalFilename}` });
      await loadStorage();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Delete denied",
        description: err instanceof GenesisApiError ? err.message : "Permission required.",
      });
    }
  };

  const activeFolderTitle =
    selectedProjectId === "all"
      ? "All Projects"
      : projects.find((p) => p.id === selectedProjectId)?.title ?? "Selected Project";

  return (
    <AppShell title="Data Storage" breadcrumbLabel="Dashboard" breadcrumbHref="/app">
      <div className="space-y-6">
        {/* Header & Upload Target */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-[var(--genesis-text-strong)]">
              Data Storage &amp; Resource Library
            </h1>
            <p className="mt-1 text-xs text-[var(--genesis-muted)]">
              {artifacts.length} file{artifacts.length === 1 ? "" : "s"} indexed across your
              accessible projects • Total stored: {formatBytes(totalUsedBytes)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {projects.length > 0 && (
              <select
                aria-label="Target project for upload"
                value={uploadTargetProject}
                onChange={(e) => setUploadTargetProject(e.target.value)}
                className="h-10 rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-3 text-xs text-[var(--genesis-text)]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    Project: {p.title}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={projects.length === 0 || uploading}
              onClick={() => uploadInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[var(--genesis-accent)] px-4 text-xs font-semibold text-[#080B0A] disabled:opacity-50"
            >
              <UploadCloud className="h-4 w-4" />
              <span>{uploading ? "Uploading..." : "Upload File"}</span>
            </button>
            <input
              ref={uploadInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleUploadFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
        </div>

        {/* Folder Breadcrumb & Project Folder Chips */}
        <div className="surface-panel rounded-xl p-3.5">
          <div className="flex items-center gap-2 text-xs text-[var(--genesis-muted)]">
            <Folder className="h-3.5 w-3.5 text-[var(--genesis-accent)]" />
            <button
              type="button"
              onClick={() => setSelectedProjectId("all")}
              className="font-medium text-[var(--genesis-text)] hover:text-[var(--genesis-accent)]"
            >
              All Research Folders
            </button>
            {selectedProjectId !== "all" && (
              <>
                <span>/</span>
                <span className="font-semibold text-[var(--genesis-accent)]">
                  {activeFolderTitle}
                </span>
              </>
            )}
          </div>
          {projects.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedProjectId("all")}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                  selectedProjectId === "all"
                    ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                    : "border border-[var(--genesis-border)] text-[var(--genesis-muted)]"
                }`}
              >
                All Projects
              </button>
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedProjectId(p.id)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium ${
                    selectedProjectId === p.id
                      ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                      : "border border-[var(--genesis-border)] text-[var(--genesis-muted)]"
                  }`}
                >
                  <Folder className="h-3 w-3" />
                  <span className="max-w-[160px] truncate">{p.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Toolbar: Search + Category Filter + Sort + Bulk Delete */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(["all", "input", "extracted", "dataset", "simulation", "report", "export"] as CategoryFilter[]).map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`min-h-[32px] rounded-full border px-3 text-xs capitalize ${
                    category === cat
                      ? "border-[var(--genesis-accent)] bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                      : "border-[var(--genesis-border)] text-[var(--genesis-muted)]"
                  }`}
                >
                  {cat === "input" ? "Inputs" : cat === "report" ? "Reports" : cat}
                </button>
              ),
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => void handleBulkDelete()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--genesis-error)]/40 bg-[var(--genesis-error-soft)] px-3 text-xs font-medium text-[var(--genesis-error)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete ({selectedIds.size})</span>
              </button>
            )}

            <select
              aria-label="Sort files"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="h-9 rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-2.5 text-xs"
            >
              <option value="newest">Sort: Newest</option>
              <option value="name">Sort: Name</option>
              <option value="size">Sort: Size</option>
              <option value="version">Sort: Version</option>
            </select>

            <div className="relative w-64">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--genesis-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search filename or project..."
                aria-label="Search storage files"
                className="h-9 w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-surface)] pr-3 pl-8 text-xs"
              />
            </div>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--genesis-error)]/40 bg-[var(--genesis-error-soft)] p-4 text-xs text-[var(--genesis-error)]"
          >
            {error}
          </div>
        )}

        {/* File Table */}
        {loading ? (
          <div className="surface-panel rounded-xl p-8 text-center text-xs text-[var(--genesis-muted)]">
            Loading storage index...
          </div>
        ) : filtered.length === 0 ? (
          <div className="surface-panel rounded-xl p-10 text-center">
            <Database className="mx-auto h-6 w-6 text-[var(--genesis-muted)]" />
            <p className="mt-3 text-sm font-semibold text-[var(--genesis-text)]">
              No stored artifacts match your filter
            </p>
            <p className="mt-1 text-xs text-[var(--genesis-muted)]">
              Files uploaded inside research projects and generated research deliverables are
              indexed here with preserved versions.
            </p>
          </div>
        ) : (
          <div className="surface-panel overflow-x-auto rounded-xl">
            <table className="w-full min-w-[740px] border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-[var(--genesis-surface-elevated)]">
                <tr className="border-b border-[var(--genesis-border)] text-[11px] font-semibold tracking-wider text-[var(--genesis-muted)] uppercase">
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all visible artifacts"
                      checked={filtered.length > 0 && selectedIds.size === filtered.length}
                      onChange={(e) => {
                        if (e.target.checked) setSelectedIds(new Set(filtered.map((a) => a.id)));
                        else setSelectedIds(new Set());
                      }}
                    />
                  </th>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">Size</th>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3">Modified</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--genesis-border)]">
                {filtered.map((art) => (
                  <tr
                    key={art.id}
                    className="h-12 hover:bg-[var(--genesis-surface-elevated)]/60"
                  >
                    <td className="px-4 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={`Select ${art.originalFilename}`}
                        checked={selectedIds.has(art.id)}
                        onChange={(e) => {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(art.id);
                            else next.delete(art.id);
                            return next;
                          });
                        }}
                      />
                    </td>
                    <td className="px-4 py-2.5 font-medium text-[var(--genesis-text)]">
                      <button
                        type="button"
                        onClick={() => setPreviewArtifact(art)}
                        className="hover:text-[var(--genesis-accent)] hover:underline"
                      >
                        {art.originalFilename}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 capitalize text-[var(--genesis-muted)]">
                      {art.category}
                    </td>
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/app/research/${art.researchId}`}
                        className="text-[var(--genesis-accent)] hover:underline"
                      >
                        {art.projectTitle ?? art.researchId.slice(0, 8)}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[var(--genesis-muted)]">
                      {formatBytes(art.sizeBytes)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[var(--genesis-muted)]">
                      v{art.currentVersion}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--genesis-muted)]">
                      {new Date(art.updatedAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewArtifact(art)}
                          aria-label={`Preview ${art.originalFilename}`}
                          className="inline-flex h-8 items-center gap-1 rounded border border-[var(--genesis-border)] px-2 text-[11px] hover:border-[var(--genesis-accent)]"
                        >
                          <Eye className="h-3 w-3" />
                          <span>Preview</span>
                        </button>
                        <a
                          href={getArtifactDownloadUrl(art.id)}
                          download={art.originalFilename}
                          aria-label={`Download ${art.originalFilename}`}
                          className="inline-flex h-8 items-center gap-1 rounded border border-[var(--genesis-border)] px-2 text-[11px] text-[var(--genesis-accent)] hover:border-[var(--genesis-accent)]"
                        >
                          <Download className="h-3 w-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleDeleteOne(art)}
                          aria-label={`Delete ${art.originalFilename}`}
                          className="inline-flex h-8 items-center justify-center rounded border border-[var(--genesis-border)] px-2 text-[var(--genesis-muted)] hover:text-[var(--genesis-error)]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <FilePreviewModal
        artifact={previewArtifact}
        onClose={() => setPreviewArtifact(null)}
      />
    </AppShell>
  );
}

export default function StoragePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--genesis-bg)]" />}>
      <StorageLibraryInner />
    </Suspense>
  );
}
