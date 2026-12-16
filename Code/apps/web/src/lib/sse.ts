import { computeRetryDelayMs, getApiBaseUrl, parseRetryAfterMs } from "./api";
import type { ProjectEventItem } from "./types";

export type SseConnectionState = "connecting" | "live" | "reconnecting" | "disconnected";

export interface SseSubscriptionHandle {
  close: () => void;
}

const MAX_SSE_RETRIES = 6;

/**
 * Connects to authenticated Genesis SSE stream with Last-Event-ID replay support
 * and bounded Retry-After-aware exponential backoff with jitter when disconnects occur.
 */
export function subscribeProjectEvents(options: {
  projectId: string;
  initialLastSeq?: number;
  onEvent: (event: ProjectEventItem) => void;
  onStatusChange: (state: SseConnectionState) => void;
}): SseSubscriptionHandle {
  let closed = false;
  let lastSeq = options.initialLastSeq ?? 0;
  let activeController: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  async function pump() {
    if (closed) return;
    options.onStatusChange(attempt === 0 ? "connecting" : "reconnecting");
    activeController = new AbortController();
    let retryDelayOverrideMs: number | null = null;

    try {
      const res = await fetch(
        `${getApiBaseUrl()}/api/v1/projects/${options.projectId}/events`,
        {
          method: "GET",
          credentials: "include",
          headers: {
            Accept: "text/event-stream",
            ...(lastSeq > 0 ? { "Last-Event-ID": String(lastSeq) } : {}),
          },
          signal: activeController.signal,
        },
      );

      if (!res.ok || !res.body) {
        // Fatal authorization/not-found errors must stop reconnecting immediately
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          closed = true;
          options.onStatusChange("disconnected");
          return;
        }
        const retryAfterMs = parseRetryAfterMs(res.headers.get("retry-after"));
        retryDelayOverrideMs = computeRetryDelayMs(attempt, retryAfterMs);
        throw new Error(`SSE status ${res.status}`);
      }

      attempt = 0;
      options.onStatusChange("live");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (!closed) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          if (!frame.trim() || frame.startsWith(":")) continue;

          let frameId: string | null = null;
          let frameEvent: string | null = null;
          const dataLines: string[] = [];

          for (const line of frame.split("\n")) {
            if (line.startsWith("id:")) frameId = line.slice(3).trim();
            else if (line.startsWith("event:")) frameEvent = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
          }

          if (dataLines.length === 0) continue;
          if (frameEvent === "heartbeat") {
            attempt = 0;
            options.onStatusChange("live");
            continue;
          }
          const rawData = dataLines.join("\n");
          let parsed: Record<string, unknown>;
          try {
            parsed = JSON.parse(rawData) as Record<string, unknown>;
          } catch {
            continue;
          }

          const seqNo = Number(parsed.seq_no ?? frameId ?? 0);
          if (Number.isFinite(seqNo) && seqNo > lastSeq) {
            lastSeq = seqNo;
          }

          options.onEvent({
            id: String(parsed.id ?? `${options.projectId}-${seqNo}`),
            projectId: String(parsed.project_id ?? options.projectId),
            runId: parsed.run_id ? String(parsed.run_id) : null,
            seqNo: Number.isFinite(seqNo) ? seqNo : 0,
            eventVersion: Number(parsed.event_version ?? 1),
            eventType: String(
              parsed.event_type ?? frameEvent ?? "system.connection_status",
            ) as ProjectEventItem["eventType"],
            payloadJson: (parsed.payload_json ?? {}) as Record<string, unknown>,
            createdAt: String(parsed.created_at ?? new Date().toISOString()),
          });
        }
      }
    } catch {
      // Fall through to reconnect unless intentionally closed
    }

    if (!closed) {
      attempt += 1;
      if (attempt > MAX_SSE_RETRIES) {
        closed = true;
        options.onStatusChange("disconnected");
        return;
      }
      options.onStatusChange(attempt >= 3 ? "disconnected" : "reconnecting");
      const delayMs = retryDelayOverrideMs ?? computeRetryDelayMs(attempt - 1, null);
      retryTimer = setTimeout(() => {
        void pump();
      }, delayMs);
    }
  }

  void pump();

  return {
    close: () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (activeController) activeController.abort();
      options.onStatusChange("disconnected");
    },
  };
}
