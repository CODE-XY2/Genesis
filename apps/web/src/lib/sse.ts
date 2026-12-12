import { getApiBaseUrl } from "./api";
import type { ProjectEventItem } from "./types";

export type SseConnectionState = "connecting" | "live" | "reconnecting" | "disconnected";

export interface SseSubscriptionHandle {
  close: () => void;
}

/**
 * Connects to authenticated Genesis SSE stream with Last-Event-ID replay support
 * and clean reconnect backoff when transient disconnects occur.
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
      options.onStatusChange(attempt >= 3 ? "disconnected" : "reconnecting");
      const delayMs = Math.min(8000, 1000 * Math.pow(1.6, attempt - 1));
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
