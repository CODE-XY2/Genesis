"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  fetchArtifactBlob,
  getArtifactDownloadUrl,
  getArtifactPreviewUrl,
  getArtifactVersions,
} from "@/lib/api";
import type { ArtifactRecord, ArtifactVersionRecord } from "@/lib/types";
import {
  parseCsvText,
  parseDocxPreview,
  parsePptxPreview,
  parseXlsxPreview,
} from "@/lib/zipPreview";

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  gif: "image/gif",
};

const AUDIO_MIME_BY_EXT: Record<string, string> = {
  wav: "audio/wav",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  webm: "audio/webm",
};

const VIDEO_MIME_BY_EXT: Record<string, string> = {
  webm: "video/webm",
  mp4: "video/mp4",
  mov: "video/quicktime",
};

type ParsedPreview =
  | { kind: "pdf"; url: string }
  | { kind: "image"; url: string }
  | { kind: "audio"; url: string; transcript?: string }
  | { kind: "video"; url: string }
  | { kind: "text"; content: string; formattedJson?: boolean }
  | { kind: "docx"; paragraphs: string[] }
  | { kind: "table"; sheets: Array<{ sheetName: string; rows: string[][] }> }
  | { kind: "slides"; slides: Array<{ slideNo: number; lines: string[] }> }
  | { kind: "unsupported"; reason: string };

export function FilePreviewModal({
  artifact,
  onClose,
}: {
  artifact: ArtifactRecord | null;
  onClose: () => void;
}) {
  const [versions, setVersions] = useState<ArtifactVersionRecord[]>([]);
  const [selectedVersion, setSelectedVersion] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ParsedPreview | null>(null);
  const [zoom, setZoom] = useState(100);
  const [copied, setCopied] = useState(false);

  // Table state
  const [activeSheet, setActiveSheet] = useState(0);
  const [tableSearch, setTableSearch] = useState("");
  const [sortCol, setSortCol] = useState<{ col: number; asc: boolean } | null>(null);

  // Slides state
  const [slideIdx, setSlideIdx] = useState(0);

  useEffect(() => {
    if (!artifact) return;
    setSelectedVersion(artifact.currentVersion);
    setZoom(100);
    setActiveSheet(0);
    setTableSearch("");
    setSortCol(null);
    setSlideIdx(0);

    getArtifactVersions(artifact.id)
      .then((res) => setVersions(res.items))
      .catch(() => setVersions([]));
  }, [artifact]);

  useEffect(() => {
    if (!artifact) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [artifact, onClose]);

  useEffect(() => {
    if (!artifact) return;
    let active = true;
    let objectUrl: string | null = null;

    const load = async () => {
      setLoading(true);
      setError(null);
      setPreview(null);

      try {
        if (artifact.sizeBytes > 25 * 1024 * 1024) {
          setPreview({
            kind: "unsupported",
            reason: "This file exceeds 25 MB inline preview threshold. Download original file to inspect safely.",
          });
          setLoading(false);
          return;
        }

        const { blob, contentType } = await fetchArtifactBlob(
          artifact.id,
          "preview",
          selectedVersion,
        );
        if (!active) return;

        const name = artifact.originalFilename.toLowerCase();
        const fileExt = name.split(".").pop() ?? "";
        const mime = (contentType || artifact.mimeType || "").toLowerCase();

        if (mime.includes("pdf") || name.endsWith(".pdf")) {
          const pdfBlob =
            blob.type === "application/pdf" ? blob : new Blob([blob], { type: "application/pdf" });
          objectUrl = URL.createObjectURL(pdfBlob);
          setPreview({ kind: "pdf", url: objectUrl });
        } else if (mime.startsWith("image/") || Boolean(IMAGE_MIME_BY_EXT[fileExt])) {
          const normalizedImageMime =
            IMAGE_MIME_BY_EXT[fileExt] || (mime.startsWith("image/") ? mime : "image/png");
          const imgBlob =
            blob.type.toLowerCase() === normalizedImageMime
              ? blob
              : new Blob([blob], { type: normalizedImageMime });
          objectUrl = URL.createObjectURL(imgBlob);
          setPreview({ kind: "image", url: objectUrl });
        } else if (mime.startsWith("video/") || (fileExt === "webm" && !mime.startsWith("audio/")) || fileExt === "mp4" || fileExt === "mov") {
          const videoMime = VIDEO_MIME_BY_EXT[fileExt] || (mime.startsWith("video/") ? mime : "video/webm");
          const vidBlob =
            blob.type.toLowerCase() === videoMime ? blob : new Blob([blob], { type: videoMime });
          objectUrl = URL.createObjectURL(vidBlob);
          setPreview({ kind: "video", url: objectUrl });
        } else if (mime.startsWith("audio/") || Boolean(AUDIO_MIME_BY_EXT[fileExt])) {
          const audioMime = AUDIO_MIME_BY_EXT[fileExt] || (mime.startsWith("audio/") ? mime : "audio/wav");
          const audioTypedBlob =
            blob.type.toLowerCase() === audioMime ? blob : new Blob([blob], { type: audioMime });
          objectUrl = URL.createObjectURL(audioTypedBlob);
          const transcript =
            typeof artifact.provenanceJson?.transcript === "string"
              ? artifact.provenanceJson.transcript
              : undefined;
          setPreview({ kind: "audio", url: objectUrl, transcript });
        } else if (name.endsWith(".csv") || mime.includes("csv")) {
          const text = await blob.text();
          setPreview({
            kind: "table",
            sheets: [{ sheetName: "CSV Data", rows: parseCsvText(text) }],
          });
        } else if (name.endsWith(".xlsx") || mime.includes("spreadsheetml")) {
          try {
            const buf = await blob.arrayBuffer();
            const sheets = await parseXlsxPreview(buf);
            setPreview(
              sheets.length > 0
                ? { kind: "table", sheets }
                : { kind: "unsupported", reason: "No readable worksheet found in workbook." },
            );
          } catch (parseErr) {
            setPreview({
              kind: "unsupported",
              reason:
                parseErr instanceof Error
                  ? `Workbook preview unavailable (${parseErr.message}). Open in a new tab or download the original file.`
                  : "Workbook preview unavailable. Download original file to inspect.",
            });
          }
        } else if (name.endsWith(".docx") || mime.includes("wordprocessingml")) {
          try {
            const buf = await blob.arrayBuffer();
            const paragraphs = await parseDocxPreview(buf);
            setPreview(
              paragraphs.length > 0
                ? { kind: "docx", paragraphs }
                : { kind: "unsupported", reason: "Document contains no extractable paragraphs." },
            );
          } catch (parseErr) {
            setPreview({
              kind: "unsupported",
              reason:
                parseErr instanceof Error
                  ? `Document preview unavailable (${parseErr.message}). Open in a new tab or download the original file.`
                  : "Document preview unavailable. Download original file to inspect.",
            });
          }
        } else if (name.endsWith(".pptx") || mime.includes("presentationml")) {
          try {
            const buf = await blob.arrayBuffer();
            const slides = await parsePptxPreview(buf);
            setPreview(
              slides.length > 0
                ? { kind: "slides", slides }
                : { kind: "unsupported", reason: "No readable slide XML found in presentation." },
            );
          } catch (parseErr) {
            setPreview({
              kind: "unsupported",
              reason:
                parseErr instanceof Error
                  ? `Presentation preview unavailable (${parseErr.message}). Open in a new tab or download the original file.`
                  : "Presentation preview unavailable. Download original file to inspect.",
            });
          }
        } else if (
          mime.startsWith("text/") ||
          mime.includes("json") ||
          mime.includes("xml") ||
          /\.(txt|md|json|xml|py|ts|tsx|js|mjs|yaml|yml|log|sql|sh)$/.test(name)
        ) {
          const raw = await blob.text();
          if (name.endsWith(".json") || mime.includes("json")) {
            try {
              const formatted = JSON.stringify(JSON.parse(raw), null, 2);
              setPreview({ kind: "text", content: formatted, formattedJson: true });
            } catch {
              setPreview({ kind: "text", content: raw });
            }
          } else {
            setPreview({ kind: "text", content: raw });
          }
        } else {
          setPreview({
            kind: "unsupported",
            reason: `Inline preview is not supported for ${artifact.mimeType}. Use Download Original below.`,
          });
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Could not render file preview. File may be corrupted or unavailable.",
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
      setPreview(null);
      setError(null);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [artifact, selectedVersion]);

  const copyableText = useMemo(() => {
    if (!preview) return null;
    if (preview.kind === "text") return preview.content;
    if (preview.kind === "docx") return preview.paragraphs.join("\n\n");
    if (preview.kind === "slides") {
      return preview.slides.map((s) => `Slide ${s.slideNo}\n${s.lines.join("\n")}`).join("\n\n");
    }
    if (preview.kind === "table") {
      const sheet = preview.sheets[activeSheet];
      return sheet ? sheet.rows.map((r) => r.join(",")).join("\n") : null;
    }
    if (preview.kind === "audio") return preview.transcript ?? null;
    return null;
  }, [preview, activeSheet]);

  const handleCopy = async () => {
    if (!copyableText) return;
    try {
      await navigator.clipboard.writeText(copyableText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  if (!artifact) return null;

  const downloadUrl = getArtifactDownloadUrl(artifact.id, selectedVersion);
  const externalPreviewUrl = getArtifactPreviewUrl(artifact.id, selectedVersion);
  const ext = artifact.originalFilename.split(".").pop()?.toUpperCase() || "FILE";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`File preview: ${artifact.originalFilename}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-0 backdrop-blur-[2px] md:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-surface flex h-full w-full flex-col overflow-hidden rounded-none md:h-[min(82vh,820px)] md:w-[min(78vw,1120px)] md:min-w-[640px] md:rounded-2xl">
        {/* Dark glass modal header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--genesis-border)] bg-[var(--genesis-surface)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="rounded border border-[var(--genesis-accent)]/40 bg-[var(--genesis-accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--genesis-accent)]">
              {ext}
            </span>
            <h2 className="truncate text-sm font-semibold text-[var(--genesis-text)]">
              {artifact.originalFilename}
            </h2>
            {versions.length > 1 ? (
              <select
                aria-label="Artifact version"
                value={selectedVersion ?? artifact.currentVersion}
                onChange={(e) => setSelectedVersion(Number(e.target.value))}
                className="h-7 rounded border border-[var(--genesis-border)] bg-[var(--genesis-bg)] px-2 text-xs text-[var(--genesis-text)]"
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.versionNo}>
                    v{v.versionNo}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs text-[var(--genesis-muted)]">
                v{selectedVersion ?? artifact.currentVersion}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {(preview?.kind === "image" || preview?.kind === "pdf" || preview?.kind === "text" || preview?.kind === "docx") && (
              <>
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => setZoom((z) => Math.max(60, z - 20))}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--genesis-border)] text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-[44px] text-center font-mono text-[11px] text-[var(--genesis-muted)]">
                  {zoom}%
                </span>
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => setZoom((z) => Math.min(200, z + 20))}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--genesis-border)] text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </>
            )}

            {copyableText && (
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--genesis-border)] px-2.5 text-xs text-[var(--genesis-text)] hover:border-[var(--genesis-accent)]"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[var(--genesis-accent)]" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            )}

            <a
              href={downloadUrl}
              download={artifact.originalFilename}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--genesis-accent)] px-3 text-xs font-semibold text-[#080B0A]"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Download</span>
            </a>

            <a
              href={externalPreviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open externally"
              title="Open in browser tab"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--genesis-border)] text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close file preview"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--genesis-border)] text-[var(--genesis-text)] hover:bg-[var(--genesis-surface-elevated)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto bg-[var(--genesis-bg)] p-4">
          {loading ? (
            <div className="flex h-full items-center justify-center text-xs text-[var(--genesis-muted)]">
              Loading file preview...
            </div>
          ) : error ? (
            <div className="mx-auto mt-10 max-w-md rounded-xl border border-[var(--genesis-error)]/40 bg-[var(--genesis-error-soft)] p-6 text-center text-xs text-[var(--genesis-error)]">
              <AlertTriangle className="mx-auto h-6 w-6" />
              <p className="mt-2 font-semibold">{error}</p>
              <a
                href={downloadUrl}
                download={artifact.originalFilename}
                className="mt-4 inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[var(--genesis-accent)] px-4 font-semibold text-[#080B0A]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Original File</span>
              </a>
            </div>
          ) : preview?.kind === "pdf" ? (
            <div className="flex h-full flex-col gap-2">
              <iframe
                title={`PDF preview: ${artifact.originalFilename}`}
                src={preview.url}
                style={{ transform: `scale(${zoom / 100})`, transformOrigin: "top left" }}
                className="h-full min-h-[420px] w-full rounded-lg border border-[var(--genesis-border)] bg-white"
              />
            </div>
          ) : preview?.kind === "image" ? (
            <div className="flex min-h-full items-center justify-center overflow-auto p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={preview.url}
                alt={artifact.originalFilename}
                style={
                  zoom === 100
                    ? undefined
                    : { transform: `scale(${zoom / 100})`, transformOrigin: "center" }
                }
                className="h-auto max-h-[68vh] w-auto max-w-full rounded-lg border border-[var(--genesis-border)] object-contain"
              />
            </div>
          ) : preview?.kind === "audio" ? (
            <div className="mx-auto max-w-xl space-y-4 py-8">
              <div className="surface-panel rounded-xl p-5">
                <p className="text-xs font-semibold text-[var(--genesis-text)]">Audio Recording</p>
                <audio controls src={preview.url} className="mt-3 w-full" />
              </div>
              <div className="surface-panel rounded-xl p-5 text-xs text-[var(--genesis-muted)]">
                <p className="font-semibold text-[var(--genesis-text)]">Transcript</p>
                <p className="mt-2 whitespace-pre-wrap">
                  {preview.transcript ??
                    "No transcript attached yet. Automated speech-to-text transcription is scheduled for Stage 5."}
                </p>
              </div>
            </div>
          ) : preview?.kind === "video" ? (
            <div className="flex min-h-full items-center justify-center p-4">
              <video
                controls
                src={preview.url}
                className="max-h-[68vh] w-full max-w-4xl rounded-xl border border-[var(--genesis-border)] bg-black"
              />
            </div>
          ) : preview?.kind === "docx" ? (
            <div
              style={{ fontSize: `${Math.round((14 * zoom) / 100)}px` }}
              className="mx-auto max-w-3xl space-y-3 rounded-xl border border-[var(--genesis-border)] bg-[var(--genesis-surface)] p-6 leading-relaxed text-[var(--genesis-text)] select-text"
            >
              {preview.paragraphs.map((p, idx) => (
                <p key={idx}>{p}</p>
              ))}
            </div>
          ) : preview?.kind === "text" ? (
            <pre
              style={{ fontSize: `${Math.round((12 * zoom) / 100)}px` }}
              className="overflow-auto rounded-xl border border-[var(--genesis-border)] bg-[var(--genesis-surface)] p-4 font-mono leading-relaxed text-[var(--genesis-text)] select-text"
            >
              {preview.content}
            </pre>
          ) : preview?.kind === "slides" ? (
            <div className="mx-auto flex max-w-3xl flex-col gap-4 py-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--genesis-muted)]">
                  Slide {slideIdx + 1} of {preview.slides.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={slideIdx === 0}
                    onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                    className="inline-flex h-8 items-center gap-1 rounded border border-[var(--genesis-border)] px-3 text-xs disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    disabled={slideIdx >= preview.slides.length - 1}
                    onClick={() =>
                      setSlideIdx((i) => Math.min(preview.slides.length - 1, i + 1))
                    }
                    className="inline-flex h-8 items-center gap-1 rounded border border-[var(--genesis-border)] px-3 text-xs disabled:opacity-40"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div className="surface-panel min-h-[280px] rounded-2xl p-8">
                <ul className="space-y-3 text-sm text-[var(--genesis-text)]">
                  {preview.slides[slideIdx]?.lines.map((line, i) => (
                    <li key={i} className={i === 0 ? "text-lg font-semibold" : "text-[var(--genesis-muted)]"}>
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : preview?.kind === "table" ? (
            (() => {
              const sheet = preview.sheets[activeSheet] ?? { sheetName: "Sheet", rows: [] };
              const header = sheet.rows[0] ?? [];
              const bodyRows = sheet.rows.slice(1).filter((row) =>
                !tableSearch.trim()
                  ? true
                  : row.some((c) => c.toLowerCase().includes(tableSearch.trim().toLowerCase())),
              );
              const sortedRows = sortCol
                ? [...bodyRows].sort((a, b) => {
                    const av = a[sortCol.col] ?? "";
                    const bv = b[sortCol.col] ?? "";
                    return sortCol.asc ? av.localeCompare(bv, undefined, { numeric: true }) : bv.localeCompare(av, undefined, { numeric: true });
                  })
                : bodyRows;

              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {preview.sheets.map((s, idx) => (
                        <button
                          key={s.sheetName}
                          type="button"
                          onClick={() => setActiveSheet(idx)}
                          className={`rounded-md px-3 py-1 text-xs font-medium ${
                            idx === activeSheet
                              ? "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                              : "border border-[var(--genesis-border)] text-[var(--genesis-muted)]"
                          }`}
                        >
                          {s.sheetName}
                        </button>
                      ))}
                    </div>
                    <div className="relative w-56">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--genesis-muted)]" />
                      <input
                        type="search"
                        value={tableSearch}
                        onChange={(e) => setTableSearch(e.target.value)}
                        placeholder="Filter rows..."
                        className="h-8 w-full rounded-md border border-[var(--genesis-border)] bg-[var(--genesis-surface)] pr-2.5 pl-8 text-xs"
                      />
                    </div>
                  </div>
                  <div className="surface-panel overflow-auto rounded-xl">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--genesis-border)] bg-[var(--genesis-surface-elevated)]">
                          {header.map((colName, cIdx) => (
                            <th key={cIdx} className="whitespace-nowrap px-3 py-2 font-semibold">
                              <button
                                type="button"
                                onClick={() =>
                                  setSortCol((prev) =>
                                    prev?.col === cIdx ? { col: cIdx, asc: !prev.asc } : { col: cIdx, asc: true },
                                  )
                                }
                                className="flex items-center gap-1 hover:text-[var(--genesis-accent)]"
                              >
                                <span>{colName || `Col ${cIdx + 1}`}</span>
                              </button>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--genesis-border)]">
                        {sortedRows.map((row, rIdx) => (
                          <tr key={rIdx} className="hover:bg-[var(--genesis-surface-elevated)]/40">
                            {header.map((_, cIdx) => (
                              <td key={cIdx} className="whitespace-nowrap px-3 py-1.5 text-[var(--genesis-muted)]">
                                {row[cIdx] ?? ""}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()
          ) : preview?.kind === "unsupported" ? (
            <div className="mx-auto mt-10 max-w-md rounded-xl border border-[var(--genesis-border)] bg-[var(--genesis-surface)] p-6 text-center text-xs text-[var(--genesis-muted)]">
              <p className="font-semibold text-[var(--genesis-text)]">Preview Unavailable</p>
              <p className="mt-2">{preview.reason}</p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <a
                  href={externalPreviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-[var(--genesis-border)] px-4 font-semibold text-[var(--genesis-text)] hover:border-[var(--genesis-accent)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open in New Tab</span>
                </a>
                <a
                  href={downloadUrl}
                  download={artifact.originalFilename}
                  className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[var(--genesis-accent)] px-4 font-semibold text-[#080B0A]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download Original File</span>
                </a>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
