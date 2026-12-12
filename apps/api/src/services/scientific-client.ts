import {
  CONTRACT_SCHEMA_VERSION,
  ScientificAnalyzeRequestSchema,
  ScientificAnalyzeResponseSchema,
  ScientificComputeRequestSchema,
  ScientificComputeResponseSchema,
  ScientificExtractRequestSchema,
  ScientificExtractResponseSchema,
  ScientificServiceHealthSchema,
  ScientificServiceStatusSchema,
  ScientificTranscribeRequestSchema,
  ScientificTranscribeResponseSchema,
  type ScientificAnalyzeResponse,
  type ScientificComputeRequest,
  type ScientificComputeResponse,
  type ScientificExtractResponse,
  type ScientificTranscribeResponse,
} from "@genesis/contracts";
import { z } from "zod";
import { serviceUnavailableError } from "../lib/errors.js";

const ScientificYoutubeResponseSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  video_id: z.string().min(1),
  title: z.string(),
  author: z.string().nullable().optional(),
  transcript_available: z.boolean(),
  transcript_status: z.enum(["ready", "unavailable", "access_restricted"]),
  language: z.string().nullable().optional(),
  segments: z.array(
    z.object({
      start_sec: z.number(),
      end_sec: z.number(),
      text: z.string(),
      confidence: z.number().nullable().optional(),
    }),
  ),
  transcript_text: z.string(),
  warnings: z.array(z.string()),
});
export type ScientificYoutubeInspectResult = z.infer<typeof ScientificYoutubeResponseSchema>;

export class ScientificServiceClient {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
    private readonly internalToken?: string,
  ) {}

  private buildHeaders(requestId: string): Record<string, string> {
    const headers: Record<string, string> = {
      accept: "application/json",
      "x-request-id": requestId,
    };
    if (this.internalToken && this.internalToken.trim() !== "") {
      headers["x-genesis-internal-token"] = this.internalToken.trim();
    }
    return headers;
  }

  private async fetchJson(path: string, requestId: string): Promise<unknown> {
    const url = `${this.baseUrl.replace(/\/+$/, "")}${path}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: "GET",
        headers: this.buildHeaders(requestId),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw serviceUnavailableError(`Scientific service unreachable or timed out: ${msg}`);
    }

    if (!res.ok) {
      throw serviceUnavailableError(`Scientific service returned HTTP ${res.status}.`);
    }

    return res.json();
  }

  async getHealth(requestId: string) {
    const raw = await this.fetchJson("/health", requestId);
    const parsed = ScientificServiceHealthSchema.safeParse(raw);
    if (!parsed.success) {
      throw serviceUnavailableError("Scientific service returned invalid /health schema.");
    }
    return parsed.data;
  }

  async getContractsStatus(requestId: string) {
    const raw = await this.fetchJson("/contracts/status", requestId);
    const parsed = ScientificServiceStatusSchema.safeParse(raw);
    if (!parsed.success) {
      throw serviceUnavailableError("Scientific service returned invalid /contracts/status schema.");
    }
    return parsed.data;
  }

  private async postJson(path: string, body: unknown, requestId: string, timeoutMs?: number): Promise<unknown> {
    const url = `${this.baseUrl.replace(/\/+$/, "")}${path}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          ...this.buildHeaders(requestId),
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs ?? Math.max(this.timeoutMs, 60_000)),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw serviceUnavailableError(`Scientific service unreachable or timed out: ${msg}`);
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw serviceUnavailableError(`Scientific service returned HTTP ${res.status}: ${detail.slice(0, 300)}`);
    }

    return res.json();
  }

  async extractDocument(
    payload: { filename: string; mimeType: string; data: Buffer; sourceUrl?: string },
    requestId: string,
  ): Promise<ScientificExtractResponse> {
    const reqBody = ScientificExtractRequestSchema.parse({
      schema_version: CONTRACT_SCHEMA_VERSION,
      filename: payload.filename,
      mime_type: payload.mimeType,
      content_base64: payload.data.toString("base64"),
      ...(payload.sourceUrl ? { source_url: payload.sourceUrl } : {}),
    });
    const raw = await this.postJson("/extract", reqBody, requestId);
    const parsed = ScientificExtractResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw serviceUnavailableError("Scientific service returned invalid /extract schema.");
    }
    return parsed.data;
  }

  async transcribeAudio(
    payload: {
      filename: string;
      mimeType: string;
      data: Buffer;
      language?: string;
      preferredEngine?: "auto" | "whisper.cpp" | "faster-whisper";
    },
    requestId: string,
  ): Promise<ScientificTranscribeResponse> {
    const reqBody = ScientificTranscribeRequestSchema.parse({
      schema_version: CONTRACT_SCHEMA_VERSION,
      filename: payload.filename,
      mime_type: payload.mimeType,
      audio_base64: payload.data.toString("base64"),
      language: payload.language ?? "en",
      preferred_engine: payload.preferredEngine ?? "auto",
    });
    const raw = await this.postJson("/transcribe", reqBody, requestId, 120_000);
    const parsed = ScientificTranscribeResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw serviceUnavailableError("Scientific service returned invalid /transcribe schema.");
    }
    return parsed.data;
  }

  async inspectYoutube(url: string, requestId: string): Promise<ScientificYoutubeInspectResult> {
    const raw = await this.postJson(
      "/youtube/inspect",
      { schema_version: CONTRACT_SCHEMA_VERSION, url },
      requestId,
      20_000,
    );
    const parsed = ScientificYoutubeResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw serviceUnavailableError("Scientific service returned invalid /youtube/inspect schema.");
    }
    return parsed.data;
  }

  async computeAnalyzeDataset(
    payload: Omit<ScientificComputeRequest, "schema_version">,
    requestId: string,
  ): Promise<ScientificComputeResponse> {
    const reqBody = ScientificComputeRequestSchema.parse({
      schema_version: CONTRACT_SCHEMA_VERSION,
      ...payload,
    });
    const raw = await this.postJson("/compute/analyze-dataset", reqBody, requestId, 30_000);
    const parsed = ScientificComputeResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw serviceUnavailableError("Scientific service returned invalid /compute/analyze-dataset schema.");
    }
    return parsed.data;
  }

  async analyzeValues(
    values: number[],
    requestId: string,
    alpha = 0.05,
  ): Promise<ScientificAnalyzeResponse> {
    const reqBody = ScientificAnalyzeRequestSchema.parse({
      schema_version: CONTRACT_SCHEMA_VERSION,
      values,
      alpha,
    });
    const raw = await this.postJson("/analyze", reqBody, requestId, 20_000);
    const parsed = ScientificAnalyzeResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw serviceUnavailableError("Scientific service returned invalid /analyze schema.");
    }
    return parsed.data;
  }
}
