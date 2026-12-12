import {
  ScientificServiceHealthSchema,
  ScientificServiceStatusSchema,
} from "@genesis/contracts";
import { serviceUnavailableError } from "../lib/errors.js";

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
}
