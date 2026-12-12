"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, Mic, Square, Upload, X } from "lucide-react";
import {
  addNoteResource,
  GenesisApiError,
  transcribeArtifactAudio,
  updateAudioTranscript,
  uploadProjectResourceFile,
} from "@/lib/api";
import { useGenesis } from "@/components/providers/GenesisProvider";

type AudioStage =
  | "idle"
  | "requesting_permission"
  | "permission_denied"
  | "recording"
  | "ready"
  | "uploading"
  | "transcribing"
  | "transcribed"
  | "failed";

/**
 * Encodes a recorded browser MediaRecorder Blob into uncompressed 16-bit PCM RIFF WAV
 * so it matches Stage 2 server MIME validation (RIFF -> audio/wav) without modifying Stage 2 rules.
 */
async function convertBlobToWav(blob: Blob): Promise<Blob> {
  const AudioCtx = window.AudioContext;
  if (!AudioCtx) throw new Error("AudioContext unavailable");
  const ctx = new AudioCtx();
  try {
    const raw = await blob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(raw);
    const numChannels = Math.min(2, audioBuf.numberOfChannels || 1);
    const sampleRate = audioBuf.sampleRate;
    const length = audioBuf.length;
    const bytesPerSample = 2;
    const blockAlign = numChannels * bytesPerSample;
    const dataSize = length * blockAlign;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset: number, s: string) => {
      for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i));
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataSize, true);

    const channels = Array.from({ length: numChannels }, (_, c) => audioBuf.getChannelData(c));
    let ptr = 44;
    for (let i = 0; i < length; i += 1) {
      for (let c = 0; c < numChannels; c += 1) {
        const s = Math.max(-1, Math.min(1, channels[c]![i] ?? 0));
        view.setInt16(ptr, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        ptr += 2;
      }
    }
    return new Blob([buffer], { type: "audio/wav" });
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

export function AudioRecorderModal({
  open,
  projectId,
  onClose,
  onAttached,
  onTranscriptHandoff,
}: {
  open: boolean;
  projectId: string;
  onClose: () => void;
  onAttached: () => void;
  onTranscriptHandoff: (text: string) => void;
}) {
  const { pushToast } = useGenesis();
  const [stage, setStage] = useState<AudioStage>("idle");
  const [seconds, setSeconds] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [transcript, setTranscript] = useState("");
  const [transcriptId, setTranscriptId] = useState<string | null>(null);
  const [uploadedArtifactId, setUploadedArtifactId] = useState<string | null>(null);
  const [engineMeta, setEngineMeta] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const cancelledRef = useRef(false);
  const audioUrlRef = useRef<string | null>(null);

  const stopActiveCapture = () => {
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        // Ignore already-stopped recorder
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (stage !== "recording") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [stage]);

  useEffect(() => {
    audioUrlRef.current = audioUrl;
  }, [audioUrl]);

  useEffect(() => {
    if (open) return;
    cancelledRef.current = true;
    stopActiveCapture();
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    chunksRef.current = [];
    setAudioUrl(null);
    setAudioBlob(null);
    setTranscript("");
    setTranscriptId(null);
    setUploadedArtifactId(null);
    setEngineMeta(null);
    setSeconds(0);
    setErrorMsg(null);
    setStage("idle");
  }, [open]);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      stopActiveCapture();
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
      }
    };
  }, []);

  if (!open) return null;

  const cancelRecording = () => {
    cancelledRef.current = true;
    stopActiveCapture();
    chunksRef.current = [];
    setSeconds(0);
    setErrorMsg(null);
    setStage(audioBlob ? "ready" : "idle");
  };

  const handleClose = () => {
    cancelledRef.current = true;
    stopActiveCapture();
    onClose();
  };

  const startRecording = async () => {
    setErrorMsg(null);
    cancelledRef.current = false;
    setStage("requesting_permission");
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setStage("failed");
      setErrorMsg("Browser microphone recording API is unavailable in this context.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (cancelledRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/ogg";
      const rec = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (streamRef.current === stream) streamRef.current = null;
        if (recorderRef.current === rec) recorderRef.current = null;
        if (cancelledRef.current) {
          chunksRef.current = [];
          return;
        }
        const recorded = new Blob(chunksRef.current, { type: mimeType });
        let uploadCandidate = recorded;
        try {
          uploadCandidate = await convertBlobToWav(recorded);
        } catch {
          // Keep original blob for local playback; unsupported upload guard handles non-WAV/MP3
        }
        if (cancelledRef.current) return;
        if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
        const nextUrl = URL.createObjectURL(uploadCandidate);
        audioUrlRef.current = nextUrl;
        setAudioBlob(uploadCandidate);
        setAudioUrl(nextUrl);
        setStage("ready");
      };
      recorderRef.current = rec;
      setSeconds(0);
      rec.start();
      setStage("recording");
    } catch {
      setStage("permission_denied");
      setErrorMsg("Microphone permission denied or unavailable. Check browser site permissions.");
    }
  };

  const stopRecording = () => {
    cancelledRef.current = false;
    recorderRef.current?.stop();
  };

  const isSupportedUploadMime =
    audioBlob !== null &&
    (audioBlob.type === "audio/wav" || audioBlob.type === "audio/mpeg");

  const handleAutoTranscribe = async () => {
    if (!audioBlob || !isSupportedUploadMime) {
      setErrorMsg("Record a valid WAV/MP3 audio snippet first before transcribing.");
      return;
    }
    setStage("transcribing");
    setErrorMsg(null);
    try {
      let targetArtifactId = uploadedArtifactId;
      if (!targetArtifactId) {
        const ext = audioBlob.type === "audio/mpeg" ? "mp3" : "wav";
        const file = new File([audioBlob], `voice-instruction-${Date.now()}.${ext}`, {
          type: audioBlob.type,
        });
        const uploaded = await uploadProjectResourceFile(projectId, file, { category: "input" });
        targetArtifactId = uploaded.artifact.id;
        setUploadedArtifactId(targetArtifactId);
        onAttached();
      }
      const res = await transcribeArtifactAudio(targetArtifactId, "en");
      setTranscript(res.transcript.transcriptText);
      setTranscriptId(res.transcript.id);
      setEngineMeta(`${res.transcript.engine} (${res.transcript.modelVersion})`);
      setStage("transcribed");
      pushToast({ tone: "success", title: "Draft English transcript ready for review" });
    } catch (err) {
      setStage("failed");
      setErrorMsg(err instanceof GenesisApiError ? err.message : "Local transcription failed.");
    }
  };

  const attachRecordingAndTranscript = async () => {
    if (!audioBlob || !isSupportedUploadMime) return;
    setStage("uploading");
    setErrorMsg(null);
    try {
      let targetArtifactId = uploadedArtifactId;
      if (!targetArtifactId) {
        const ext = audioBlob.type === "audio/mpeg" ? "mp3" : "wav";
        const file = new File([audioBlob], `voice-instruction-${Date.now()}.${ext}`, {
          type: audioBlob.type,
        });
        const uploaded = await uploadProjectResourceFile(projectId, file, { category: "input" });
        targetArtifactId = uploaded.artifact.id;
        setUploadedArtifactId(targetArtifactId);
      }

      if (transcript.trim()) {
        if (transcriptId) {
          await updateAudioTranscript(transcriptId, {
            transcript_text: transcript.trim(),
            save_as_note: true,
            note_title: `Audio Transcript (${new Date().toLocaleTimeString()})`,
          });
        } else {
          await addNoteResource(projectId, {
            display_name: `Audio Transcript (${new Date().toLocaleTimeString()})`,
            content: transcript.trim(),
          });
        }
        onTranscriptHandoff(transcript.trim());
      }
      pushToast({
        tone: "success",
        title: "Audio resource saved",
        description: transcript.trim()
          ? "Recording and reviewed transcript saved & transferred to composer."
          : "Audio recording attached to workspace resources.",
      });
      onAttached();
      onClose();
    } catch (err) {
      setStage("failed");
      setErrorMsg(err instanceof GenesisApiError ? err.message : "Failed to upload audio.");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Audio recording and transcript review"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
    >
      <div className="glass-surface w-full max-w-lg rounded-2xl p-6">
        <div className="flex items-start justify-between border-b border-[var(--genesis-border)] pb-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--genesis-text)]">
              Voice Input &amp; Transcript Review
            </h2>
            <p className="mt-0.5 text-xs text-[var(--genesis-muted)]">
              English-only initial release. Record audio instructions, review notes and attach to
              project resources.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close audio recorder"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Status Indicator */}
          <div className="flex items-center justify-between rounded-xl border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-4">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-10 w-10 items-center justify-center rounded-full ${
                  stage === "recording"
                    ? "bg-[var(--genesis-error-soft)] text-[var(--genesis-error)]"
                    : "bg-[var(--genesis-accent-soft)] text-[var(--genesis-accent)]"
                }`}
              >
                <Mic className="h-4 w-4" />
              </div>
              <div>
                <p className="text-xs font-semibold capitalize text-[var(--genesis-text)]">
                  State: {stage.replace(/_/g, " ")}
                </p>
                <p className="font-mono text-[11px] text-[var(--genesis-muted)]">
                  Duration: {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
                </p>
              </div>
            </div>

            {stage === "recording" ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cancelRecording}
                  className="inline-flex min-h-[40px] items-center rounded-lg border border-[var(--genesis-border)] px-3 text-xs font-medium text-[var(--genesis-muted)] hover:text-[var(--genesis-text)]"
                >
                  Cancel Recording
                </button>
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[var(--genesis-error)] px-4 text-xs font-semibold text-white"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Stop</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void startRecording()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[var(--genesis-accent)] px-4 text-xs font-semibold text-[#080B0A]"
              >
                <Mic className="h-3.5 w-3.5" />
                <span>{audioUrl ? "Record Again" : "Start Recording"}</span>
              </button>
            )}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-[var(--genesis-error)]/40 bg-[var(--genesis-error-soft)] p-3 text-xs text-[var(--genesis-error)]"
            >
              {errorMsg}
            </div>
          )}

          {audioUrl && (
            <div className="surface-panel rounded-xl p-3">
              <p className="mb-2 text-xs font-medium text-[var(--genesis-text)]">Playback</p>
              <audio controls src={audioUrl} className="w-full" />
            </div>
          )}

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="audio-transcript-edit"
                className="text-xs font-medium text-[var(--genesis-text)]"
              >
                Transcript review / editable instructions
              </label>
              <button
                type="button"
                disabled={!isSupportedUploadMime || stage === "transcribing" || stage === "uploading"}
                onClick={() => void handleAutoTranscribe()}
                className="text-[11px] font-medium text-[var(--genesis-accent)] hover:underline disabled:opacity-50"
              >
                {stage === "transcribing" ? "Transcribing..." : "Auto-transcribe (English)"}
              </button>
            </div>
            <textarea
              id="audio-transcript-edit"
              rows={3}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Review or type spoken instructions before sending to the workspace composer..."
              className="w-full rounded-lg border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-3 text-xs text-[var(--genesis-text)]"
            />
          </div>

          {stage === "transcribed" && engineMeta && (
            <div
              role="status"
              className="rounded-lg border border-[var(--genesis-accent)]/35 bg-[var(--genesis-accent-soft)] p-2.5 text-[11px] text-[var(--genesis-accent)]"
            >
              Scheduled local transcription complete via {engineMeta}. Review or edit text above before submitting.
            </div>
          )}

          {audioBlob && !isSupportedUploadMime && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-[var(--genesis-warning)]/40 bg-[var(--genesis-warning-soft)] p-3 text-xs text-[var(--genesis-warning)]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Upload is disabled because recorded format ({audioBlob.type || "unknown"}) could
                not be encoded to WAV/MP3. Local playback and transcript text handoff remain
                available.
              </span>
            </div>
          )}

          <div className="flex justify-end gap-2.5 border-t border-[var(--genesis-border)] pt-3">
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[40px] rounded-lg border border-[var(--genesis-border)] px-4 text-xs"
            >
              Close
            </button>
            {transcript.trim() && (
              <button
                type="button"
                onClick={() => {
                  onTranscriptHandoff(transcript.trim());
                  handleClose();
                }}
                className="min-h-[40px] rounded-lg border border-[var(--genesis-accent)] px-4 text-xs font-semibold text-[var(--genesis-accent)]"
              >
                Send Text to Composer
              </button>
            )}
            <button
              type="button"
              disabled={!isSupportedUploadMime || stage === "uploading"}
              onClick={() => void attachRecordingAndTranscript()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[var(--genesis-accent)] px-4 text-xs font-semibold text-[#080B0A] disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{stage === "uploading" ? "Uploading..." : "Upload Audio Resource"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
