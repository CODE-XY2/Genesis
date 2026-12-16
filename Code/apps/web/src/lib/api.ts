import type {
  ArtifactCategory,
  PermissionKey,
  ProjectRole,
  ProjectVisibility,
} from "@genesis/contracts";
import {
  MAX_UPLOAD_BYTES,
  type ApiErrorShape,
  type ApiSuccessEnvelope,
  type ArtifactRecord,
  type ArtifactVersionRecord,
  type AuthUserInfo,
  type DiscoverableProjectRecord,
  type HumanInteractionRecord,
  type MemoryItemRecord,
  type MeResponse,
  type ProjectAccessRequestRecord,
  type ProjectDetailResponse,
  type ProjectEventItem,
  type ProjectInvitationRecord,
  type ProjectMemberRecord,
  type ProjectRecord,
  type ProjectResearchStateResponse,
  type ResearchPlanRecord,
  type ResourceInputRecord,
  type ThemePreference,
  type UserPreferencesRecord,
  type UserProfileRecord,
  type WorkflowRunRecord,
  type WorkflowStepRecord,
  type WorkspaceDensity,
  type SavedWorkspaceLayout,
} from "./types";

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured && configured.length > 0) {
    return configured.replace(/\/+$/, "");
  }
  return "http://127.0.0.1:3001";
}

export class GenesisApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly details?: unknown;
  readonly isNetworkError: boolean;
  readonly retryAfterMs?: number;

  constructor(options: {
    message: string;
    status: number;
    code: string;
    requestId?: string;
    details?: unknown;
    isNetworkError?: boolean;
    retryAfterMs?: number;
  }) {
    super(options.message);
    this.name = "GenesisApiError";
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId;
    this.details = options.details;
    this.isNetworkError = Boolean(options.isNetworkError);
    this.retryAfterMs = options.retryAfterMs;
  }
}

export interface ApiReadOptions {
  signal?: AbortSignal;
  forceRefresh?: boolean;
}

const SAFE_GET_MAX_RETRIES = 2;
const METADATA_CACHE_TTL_MS = 2000;

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

interface InflightGetEntry {
  promise: Promise<unknown>;
  controller: AbortController;
  subscribers: number;
}

const getResponseCache = new Map<string, CacheEntry>();
const inflightGetRequests = new Map<string, InflightGetEntry>();

export function invalidateApiReadCache(pathPrefix?: string): void {
  if (!pathPrefix) {
    getResponseCache.clear();
    return;
  }
  for (const key of getResponseCache.keys()) {
    if (key.includes(pathPrefix)) {
      getResponseCache.delete(key);
    }
  }
}

export function isAbortError(err: unknown): boolean {
  return (
    err instanceof DOMException && err.name === "AbortError"
  ) || (err instanceof Error && err.name === "AbortError");
}

export function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null;
  }
  const timestamp = Date.parse(trimmed);
  if (Number.isFinite(timestamp)) {
    const delta = timestamp - Date.now();
    return delta > 0 ? delta : null;
  }
  return null;
}

export function computeRetryDelayMs(attemptIndex: number, retryAfterMs: number | null): number {
  const jitterMs = Math.floor(Math.random() * 350);
  const expBackoffMs = Math.min(8000, 450 * Math.pow(2, attemptIndex)) + jitterMs;
  if (retryAfterMs !== null) {
    const boundedHeaderMs = Math.min(Math.max(retryAfterMs, 250), 15_000);
    return boundedHeaderMs + Math.floor(jitterMs / 2);
  }
  return expBackoffMs;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException("The operation was aborted.", "AbortError"));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("The operation was aborted.", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function isCacheableMetadataPath(path: string): boolean {
  return path === "/api/v1/me" || /^\/api\/v1\/projects\/[^/?]+$/.test(path);
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal, onCallerAbort?: () => void): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    onCallerAbort?.();
    return Promise.reject(new DOMException("The operation was aborted.", "AbortError"));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      onCallerAbort?.();
      reject(new DOMException("The operation was aborted.", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener("abort", onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

async function executeFetchWithBackoff<T>(
  path: string,
  init: RequestInit & { rawJson?: boolean },
  signal?: AbortSignal,
): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  const method = (init.method ?? "GET").toUpperCase();
  const isSafeRead = method === "GET" || method === "HEAD";
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  for (let attempt = 0; ; attempt += 1) {
    if (signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }

    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers,
        signal,
        credentials: "include",
      });
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) {
        throw err instanceof Error ? err : new DOMException("The operation was aborted.", "AbortError");
      }
      if (isSafeRead && attempt < SAFE_GET_MAX_RETRIES) {
        await sleepWithAbort(computeRetryDelayMs(attempt, null), signal);
        continue;
      }
      throw new GenesisApiError({
        message:
          err instanceof Error && err.message
            ? `Unable to reach the Genesis API (${err.message}). Check that the backend service is running.`
            : "Unable to reach the Genesis API.",
        status: 0,
        code: "NETWORK_DISCONNECTED",
        isNetworkError: true,
      });
    }

    const retryAfterHeader = res.headers.get("retry-after");
    const retryAfterMs = parseRetryAfterMs(retryAfterHeader);

    if (
      isSafeRead &&
      (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) &&
      attempt < SAFE_GET_MAX_RETRIES
    ) {
      await sleepWithAbort(computeRetryDelayMs(attempt, retryAfterMs), signal);
      continue;
    }

    const text = await res.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      const errObj = parsed as Partial<ApiErrorShape> | null;
      const detailsRetrySec =
        errObj?.error?.details &&
        typeof errObj.error.details === "object" &&
        "retry_after_seconds" in errObj.error.details
          ? Number((errObj.error.details as { retry_after_seconds: unknown }).retry_after_seconds)
          : NaN;
      const effectiveRetryAfterMs =
        retryAfterMs ??
        (Number.isFinite(detailsRetrySec) && detailsRetrySec > 0
          ? Math.round(detailsRetrySec * 1000)
          : undefined);
      throw new GenesisApiError({
        message:
          errObj?.error?.message ||
          (parsed && typeof parsed === "object" && "message" in parsed
            ? String((parsed as { message: unknown }).message)
            : `Request failed with status ${res.status}`),
        status: res.status,
        code:
          errObj?.error?.code ||
          (parsed && typeof parsed === "object" && "code" in parsed
            ? String((parsed as { code: unknown }).code)
            : res.status === 401
              ? "UNAUTHENTICATED"
              : res.status === 429
                ? "RATE_LIMITED"
                : "INTERNAL_ERROR"),
        requestId: errObj?.request_id,
        details: errObj?.error?.details,
        ...(effectiveRetryAfterMs !== undefined ? { retryAfterMs: effectiveRetryAfterMs } : {}),
      });
    }

    if (init.rawJson) {
      return parsed as T;
    }

    const envelope = parsed as ApiSuccessEnvelope<T> | null;
    if (envelope && typeof envelope === "object" && "data" in envelope) {
      return envelope.data;
    }
    return parsed as T;
  }
}

async function requestApi<T>(
  path: string,
  init: RequestInit & { rawJson?: boolean; forceRefresh?: boolean } = {},
): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const isGet = method === "GET";

  if (!isGet) {
    try {
      return await executeFetchWithBackoff<T>(path, init, init.signal ?? undefined);
    } finally {
      invalidateApiReadCache();
    }
  }

  const cacheKey = `${init.rawJson ? "raw:" : "env:"}${path}`;
  if (!init.forceRefresh && isCacheableMetadataPath(path)) {
    const cached = getResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value as T;
    }
  } else if (init.forceRefresh) {
    getResponseCache.delete(cacheKey);
  }

  if (init.signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }

  let inflight = inflightGetRequests.get(cacheKey);
  if (!inflight) {
    const sharedController = new AbortController();
    const sharedPromise = executeFetchWithBackoff<T>(path, init, sharedController.signal)
      .then((result) => {
        if (isCacheableMetadataPath(path)) {
          getResponseCache.set(cacheKey, {
            value: result,
            expiresAt: Date.now() + METADATA_CACHE_TTL_MS,
          });
        }
        return result;
      })
      .finally(() => {
        if (inflightGetRequests.get(cacheKey)?.promise === sharedPromise) {
          inflightGetRequests.delete(cacheKey);
        }
      });

    inflight = {
      promise: sharedPromise,
      controller: sharedController,
      subscribers: 0,
    };
    inflightGetRequests.set(cacheKey, inflight);
  }

  inflight.subscribers += 1;
  let released = false;
  const releaseSubscriber = (abortedByCaller: boolean) => {
    if (released) return;
    released = true;
    inflight!.subscribers = Math.max(0, inflight!.subscribers - 1);
    if (abortedByCaller && inflight!.subscribers === 0) {
      inflight!.controller.abort();
      if (inflightGetRequests.get(cacheKey) === inflight) {
        inflightGetRequests.delete(cacheKey);
      }
    }
  };

  return raceWithAbort(
    inflight.promise.then((val) => {
      releaseSubscriber(false);
      return val as T;
    }),
    init.signal ?? undefined,
    () => releaseSubscriber(true),
  );
}

/**
 * Auth endpoints (Better Auth + Genesis `/api/v1/me`)
 */
export async function signUpEmail(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: AuthUserInfo }> {
  return requestApi<{ user: AuthUserInfo }>("/api/auth/sign-up/email", {
    method: "POST",
    rawJson: true,
    body: JSON.stringify(input),
  });
}

export async function signInEmail(input: {
  email: string;
  password: string;
  rememberMe?: boolean;
}): Promise<{ user: AuthUserInfo }> {
  return requestApi<{ user: AuthUserInfo }>("/api/auth/sign-in/email", {
    method: "POST",
    rawJson: true,
    body: JSON.stringify({
      email: input.email,
      password: input.password,
      ...(input.rememberMe !== undefined ? { rememberMe: input.rememberMe } : {}),
    }),
  });
}

export async function signOutSession(): Promise<void> {
  await requestApi<unknown>("/api/auth/sign-out", {
    method: "POST",
    rawJson: true,
    body: JSON.stringify({}),
  });
}

export async function getAuthSession(): Promise<{
  user: AuthUserInfo | null;
  session: { id: string; expiresAt: string } | null;
} | null> {
  try {
    return await requestApi<{
      user: AuthUserInfo | null;
      session: { id: string; expiresAt: string } | null;
    }>("/api/auth/get-session", {
      method: "GET",
      rawJson: true,
    });
  } catch (err) {
    if (err instanceof GenesisApiError && err.status === 401) return null;
    throw err;
  }
}

export async function getMe(): Promise<MeResponse> {
  return requestApi<MeResponse>("/api/v1/me");
}

export async function updateProfile(input: {
  display_name?: string;
  avatar_url?: string | null;
  bio?: string | null;
}): Promise<UserProfileRecord> {
  return requestApi<UserProfileRecord>("/api/v1/me/profile", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function updatePreferences(input: {
  theme?: ThemePreference;
  reduce_motion?: boolean;
  workspace_density?: WorkspaceDensity;
  saved_layout_json?: SavedWorkspaceLayout;
  notification_settings_json?: Record<string, unknown>;
}): Promise<UserPreferencesRecord> {
  return requestApi<UserPreferencesRecord>("/api/v1/me/preferences", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

/**
 * Projects & Collaboration
 */
export async function listProjects(params?: { limit?: number; offset?: number }): Promise<{
  items: ProjectRecord[];
  limit: number;
  offset: number;
}> {
  const sp = new URLSearchParams();
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.offset) sp.set("offset", String(params.offset));
  const qs = sp.toString();
  return requestApi(`/api/v1/projects${qs ? `?${qs}` : ""}`);
}

export async function listDiscoverableProjects(params?: {
  limit?: number;
  offset?: number;
}): Promise<{ items: DiscoverableProjectRecord[]; limit: number; offset: number }> {
  const sp = new URLSearchParams();
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.offset) sp.set("offset", String(params.offset));
  const qs = sp.toString();
  return requestApi(`/api/v1/projects/discover${qs ? `?${qs}` : ""}`);
}

export async function createProject(input: {
  title: string;
  description?: string | null;
  research_domain?: string | null;
  objective: string;
  constraints_json?: Record<string, unknown>;
  desired_outcomes_json?: string[];
  visibility?: ProjectVisibility;
}): Promise<{ project: ProjectRecord }> {
  return requestApi<{ project: ProjectRecord }>("/api/v1/projects", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getProjectDetail(
  projectId: string,
  options?: ApiReadOptions,
): Promise<ProjectDetailResponse> {
  const raw = await requestApi<{
    project: ProjectDetailResponse["project"];
    access: { role: ProjectRole; permissions: PermissionKey[] | Record<string, boolean> };
  }>(`/api/v1/projects/${projectId}`, options);

  const permsArray: PermissionKey[] = Array.isArray(raw.access.permissions)
    ? raw.access.permissions
    : (Object.entries(raw.access.permissions ?? {})
        .filter(([, allowed]) => Boolean(allowed))
        .map(([key]) => key) as PermissionKey[]);

  return {
    project: raw.project,
    access: {
      role: raw.access.role,
      permissions: permsArray,
    },
  };
}

export async function updateProject(
  projectId: string,
  input: {
    title?: string;
    description?: string | null;
    research_domain?: string | null;
    objective?: string;
    constraints_json?: Record<string, unknown>;
    desired_outcomes_json?: string[];
    visibility?: ProjectVisibility;
    expected_version: number;
  },
): Promise<ProjectRecord> {
  return requestApi<ProjectRecord>(`/api/v1/projects/${projectId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function archiveProject(projectId: string): Promise<ProjectRecord> {
  return requestApi<ProjectRecord>(`/api/v1/projects/${projectId}/archive`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function deleteProject(projectId: string): Promise<ProjectRecord> {
  return requestApi<ProjectRecord>(`/api/v1/projects/${projectId}`, {
    method: "DELETE",
  });
}

export async function listProjectMembers(
  projectId: string,
): Promise<{ items: ProjectMemberRecord[] }> {
  return requestApi(`/api/v1/projects/${projectId}/members`);
}

export async function updateProjectMember(
  projectId: string,
  userId: string,
  input: {
    role?: Exclude<ProjectRole, "owner">;
    overrides?: Array<{ permission_key: PermissionKey; effect: "grant" | "deny"; reason?: string }>;
  },
): Promise<unknown> {
  return requestApi(`/api/v1/projects/${projectId}/members/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function removeProjectMember(projectId: string, userId: string): Promise<unknown> {
  return requestApi(`/api/v1/projects/${projectId}/members/${encodeURIComponent(userId)}`, {
    method: "DELETE",
  });
}

export async function listProjectAccessRequests(
  projectId: string,
): Promise<{ items: ProjectAccessRequestRecord[] }> {
  return requestApi(`/api/v1/projects/${projectId}/access-requests`);
}

export async function createAccessRequest(
  projectId: string,
  message?: string,
): Promise<unknown> {
  return requestApi(`/api/v1/projects/${projectId}/access-requests`, {
    method: "POST",
    body: JSON.stringify({ ...(message ? { message } : {}) }),
  });
}

export async function decideAccessRequest(
  requestId: string,
  input: {
    decision: "approve" | "reject";
    assigned_role?: Exclude<ProjectRole, "owner">;
    decision_note?: string;
  },
): Promise<unknown> {
  return requestApi(`/api/v1/access-requests/${requestId}/decision`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listProjectInvitations(
  projectId: string,
): Promise<{ items: ProjectInvitationRecord[] }> {
  return requestApi(`/api/v1/projects/${projectId}/invitations`);
}

export async function createInvitation(
  projectId: string,
  input: {
    invited_email: string;
    invited_role: Exclude<ProjectRole, "owner">;
    expires_in_hours?: number;
  },
): Promise<{ invitation: ProjectInvitationRecord; inviteToken: string }> {
  return requestApi(`/api/v1/projects/${projectId}/invitations`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function acceptInvitation(token: string): Promise<unknown> {
  return requestApi("/api/v1/invitations/accept", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
}

export async function transferProjectOwnership(
  projectId: string,
  newOwnerUserId: string,
): Promise<unknown> {
  return requestApi(`/api/v1/projects/${projectId}/transfer-ownership`, {
    method: "POST",
    body: JSON.stringify({ new_owner_user_id: newOwnerUserId }),
  });
}

/**
 * Resources, Artifacts, Versioning & Previews
 */
export async function listProjectResources(
  projectId: string,
  params?: { limit?: number; offset?: number },
  options?: ApiReadOptions,
): Promise<{ items: ResourceInputRecord[] }> {
  const sp = new URLSearchParams();
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.offset) sp.set("offset", String(params.offset));
  const qs = sp.toString();
  return requestApi(`/api/v1/projects/${projectId}/resources${qs ? `?${qs}` : ""}`, options);
}

export function uploadProjectResourceFile(
  projectId: string,
  file: File,
  options?: {
    category?: ArtifactCategory;
    display_name?: string;
    onProgress?: (pct: number) => void;
  },
): Promise<{
  artifact: ArtifactRecord;
  version: ArtifactVersionRecord;
  input: ResourceInputRecord;
}> {
  if (file.size > MAX_UPLOAD_BYTES) {
    return Promise.reject(
      new GenesisApiError({
        message: `"${file.name}" (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 50 MB per-file upload limit.`,
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
      }),
    );
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${getApiBaseUrl()}/api/v1/projects/${projectId}/resources`);
    xhr.withCredentials = true;

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && options?.onProgress) {
        options.onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(xhr.responseText || "null");
      } catch {
        parsed = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        const env = parsed as ApiSuccessEnvelope<{
          artifact: ArtifactRecord;
          version: ArtifactVersionRecord;
          input: ResourceInputRecord;
        }>;
        resolve(env.data);
      } else {
        const err = parsed as Partial<ApiErrorShape> | null;
        reject(
          new GenesisApiError({
            message: err?.error?.message || `Upload failed with status ${xhr.status}.`,
            status: xhr.status,
            code: err?.error?.code || "UPLOAD_FAILED",
            requestId: err?.request_id,
          }),
        );
      }
    };

    xhr.onerror = () => {
      reject(
        new GenesisApiError({
          message: "Network failure while uploading file.",
          status: 0,
          code: "NETWORK_DISCONNECTED",
          isNetworkError: true,
        }),
      );
    };

    const form = new FormData();
    form.append("file", file);
    if (options?.category) form.append("category", options.category);
    if (options?.display_name) form.append("display_name", options.display_name);
    xhr.send(form);
  });
}

export async function addUrlResource(
  projectId: string,
  input: { url: string; display_name?: string; input_type: "url" | "youtube" },
): Promise<ResourceInputRecord> {
  return requestApi(`/api/v1/projects/${projectId}/resources/url`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function addNoteResource(
  projectId: string,
  input: { display_name: string; content: string },
): Promise<ResourceInputRecord> {
  return requestApi(`/api/v1/projects/${projectId}/resources/note`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deleteResource(resourceId: string): Promise<unknown> {
  return requestApi(`/api/v1/resources/${resourceId}`, { method: "DELETE" });
}

export async function triggerResourceIngestion(
  resourceId: string,
  mode: "sync" | "async" = "sync",
): Promise<Record<string, unknown>> {
  return requestApi(`/api/v1/resources/${resourceId}/ingest?mode=${mode}`, {
    method: "POST",
  });
}

export async function transcribeArtifactAudio(
  artifactId: string,
  language = "en",
): Promise<{
  transcript: {
    id: string;
    engine: string;
    modelVersion: string;
    language: string;
    transcriptText: string;
    confidence: number | null;
    segmentsJson: Array<{ start_sec: number; end_sec: number; text: string; confidence?: number }>;
  };
}> {
  return requestApi(`/api/v1/artifacts/${artifactId}/transcribe?language=${encodeURIComponent(language)}`, {
    method: "POST",
  });
}

export async function updateAudioTranscript(
  transcriptId: string,
  input: { transcript_text: string; save_as_note?: boolean; note_title?: string },
): Promise<{ transcript: { id: string; transcriptText: string; editedByUser: boolean }; indexedChunks: number }> {
  return requestApi(`/api/v1/audio-transcripts/${transcriptId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function searchProjectRetrieval(
  projectId: string,
  input: { query: string; scope?: "project" | "universal" | "both"; limit?: number },
): Promise<Record<string, unknown>> {
  return requestApi(`/api/v1/projects/${projectId}/retrieval/search`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listProjectArtifacts(
  projectId: string,
  params?: { limit?: number; offset?: number },
  options?: ApiReadOptions,
): Promise<{ items: ArtifactRecord[] }> {
  const sp = new URLSearchParams();
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.offset) sp.set("offset", String(params.offset));
  const qs = sp.toString();
  return requestApi(`/api/v1/projects/${projectId}/artifacts${qs ? `?${qs}` : ""}`, options);
}

export async function listGlobalArtifacts(params?: {
  category?: string;
  projectId?: string;
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<{ items: ArtifactRecord[]; limit: number; offset: number }> {
  const sp = new URLSearchParams();
  if (params?.category) sp.set("category", params.category);
  if (params?.projectId) sp.set("projectId", params.projectId);
  if (params?.q) sp.set("q", params.q);
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.offset) sp.set("offset", String(params.offset));
  const qs = sp.toString();
  return requestApi(`/api/v1/artifacts${qs ? `?${qs}` : ""}`);
}

export async function getArtifactVersions(
  artifactId: string,
): Promise<{ items: ArtifactVersionRecord[] }> {
  return requestApi(`/api/v1/artifacts/${artifactId}/versions`);
}

export async function deleteArtifact(artifactId: string): Promise<unknown> {
  return requestApi(`/api/v1/artifacts/${artifactId}`, { method: "DELETE" });
}

export function getArtifactPreviewUrl(artifactId: string, versionNo?: number): string {
  const vq = versionNo ? `?version=${versionNo}` : "";
  return `${getApiBaseUrl()}/api/v1/artifacts/${artifactId}/preview${vq}`;
}

export function getArtifactDownloadUrl(artifactId: string, versionNo?: number): string {
  const vq = versionNo ? `?version=${versionNo}` : "";
  return `${getApiBaseUrl()}/api/v1/artifacts/${artifactId}/download${vq}`;
}

export async function fetchArtifactBlob(
  artifactId: string,
  mode: "preview" | "download",
  versionNo?: number,
): Promise<{ blob: Blob; contentType: string; sha256: string | null }> {
  const url =
    mode === "preview"
      ? getArtifactPreviewUrl(artifactId, versionNo)
      : getArtifactDownloadUrl(artifactId, versionNo);

  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) {
    throw new GenesisApiError({
      message: `Unable to load file (${res.status}).`,
      status: res.status,
      code: res.status === 404 ? "RESOURCE_NOT_FOUND" : "INTERNAL_ERROR",
    });
  }
  const blob = await res.blob();
  return {
    blob,
    contentType: res.headers.get("content-type") || blob.type || "application/octet-stream",
    sha256: res.headers.get("X-Genesis-Artifact-Sha256"),
  };
}

/**
 * Plans, Runs, Steps, Interactions & Events
 */
export async function listProjectPlans(
  projectId: string,
  options?: ApiReadOptions,
): Promise<{ items: ResearchPlanRecord[] }> {
  return requestApi(`/api/v1/projects/${projectId}/plans`, options);
}

export async function createProjectPlan(
  projectId: string,
  input: {
    objective_snapshot: string;
    plan_json: Record<string, unknown>;
    submit_for_approval?: boolean;
  },
): Promise<ResearchPlanRecord> {
  return requestApi(`/api/v1/projects/${projectId}/plans`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listProjectRuns(
  projectId: string,
  options?: ApiReadOptions,
): Promise<{ items: WorkflowRunRecord[] }> {
  return requestApi(`/api/v1/projects/${projectId}/runs?limit=25`, options);
}

export async function createProjectRun(
  projectId: string,
  input: {
    objective_snapshot?: string;
    idempotency_key?: string;
    approved_plan_id?: string;
  },
): Promise<WorkflowRunRecord> {
  return requestApi(`/api/v1/projects/${projectId}/runs`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getRunSteps(
  runId: string,
  options?: ApiReadOptions,
): Promise<{ items: WorkflowStepRecord[] }> {
  return requestApi(`/api/v1/runs/${runId}/steps`, options);
}

export async function cancelWorkflowRun(runId: string): Promise<WorkflowRunRecord> {
  return requestApi(`/api/v1/runs/${runId}/cancel`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function retryWorkflowRun(runId: string): Promise<WorkflowRunRecord> {
  return requestApi(`/api/v1/runs/${runId}/retry`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function listPendingInteractions(
  projectId: string,
  options?: ApiReadOptions,
): Promise<{ items: HumanInteractionRecord[] }> {
  return requestApi(`/api/v1/projects/${projectId}/pending-interactions`, options);
}

export async function approveInteraction(
  interactionId: string,
  rationale?: string,
): Promise<HumanInteractionRecord> {
  return requestApi(`/api/v1/interactions/${interactionId}/approve`, {
    method: "POST",
    body: JSON.stringify({ ...(rationale ? { rationale } : {}) }),
  });
}

export async function rejectInteraction(
  interactionId: string,
  rationale?: string,
): Promise<HumanInteractionRecord> {
  return requestApi(`/api/v1/interactions/${interactionId}/reject`, {
    method: "POST",
    body: JSON.stringify({ ...(rationale ? { rationale } : {}) }),
  });
}

export async function requestChangesInteraction(
  interactionId: string,
  rationale?: string,
): Promise<HumanInteractionRecord> {
  return requestApi(`/api/v1/interactions/${interactionId}/request-changes`, {
    method: "POST",
    body: JSON.stringify({ ...(rationale ? { rationale } : {}) }),
  });
}

export async function answerInteraction(
  interactionId: string,
  answerPayload: Record<string, unknown>,
): Promise<HumanInteractionRecord> {
  return requestApi(`/api/v1/interactions/${interactionId}/answer`, {
    method: "POST",
    body: JSON.stringify({ answer_payload: answerPayload }),
  });
}

export async function listProjectEventsHistory(
  projectId: string,
  options?: ApiReadOptions,
): Promise<{ items: ProjectEventItem[] }> {
  return requestApi(`/api/v1/projects/${projectId}/events/history?limit=100`, options);
}

/**
 * Stage 6 — Orchestration, Master Research Plans, Gates 1–3, Tool Approvals & Native Memory
 */
export async function getProjectResearchState(
  projectId: string,
  options?: ApiReadOptions,
): Promise<ProjectResearchStateResponse> {
  return requestApi(`/api/v1/projects/${projectId}/research-state`, options);
}

export async function generateProjectPlan(
  projectId: string,
  input?: {
    objective_override?: string;
    revision_feedback?: string;
    use_local_model?: boolean;
  },
): Promise<{ plan: ResearchPlanRecord; run: WorkflowRunRecord; interaction: HumanInteractionRecord }> {
  return requestApi(`/api/v1/projects/${projectId}/plans/generate`, {
    method: "POST",
    body: JSON.stringify(input ?? {}),
  });
}

export async function decideProjectPlan(
  projectId: string,
  planId: string,
  input: {
    decision: "approve" | "reject" | "request_changes";
    reason?: string;
    requested_changes?: string;
    plan_version?: number;
  },
): Promise<{ plan: ResearchPlanRecord; run: WorkflowRunRecord | null }> {
  return requestApi(`/api/v1/projects/${projectId}/plans/${planId}/decide`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function startWorkflowRun(
  runId: string,
  input?: { dispatch_mode?: "sync" | "async"; max_steps?: number; use_local_model?: boolean },
): Promise<{ run: WorkflowRunRecord; steps: WorkflowStepRecord[] }> {
  return requestApi(`/api/v1/runs/${runId}/start`, {
    method: "POST",
    body: JSON.stringify(input ?? {}),
  });
}

export async function stepWorkflowRun(
  runId: string,
  input?: { max_steps?: number; use_local_model?: boolean },
): Promise<{ run: WorkflowRunRecord; steps: WorkflowStepRecord[] }> {
  return requestApi(`/api/v1/runs/${runId}/step`, {
    method: "POST",
    body: JSON.stringify(input ?? { max_steps: 1 }),
  });
}

export async function resumeWorkflowRun(
  runId: string,
  input: {
    interaction_id?: string;
    answer_payload?: Record<string, unknown>;
    dispatch_next?: boolean;
    use_local_model?: boolean;
  },
): Promise<{ run: WorkflowRunRecord; steps: WorkflowStepRecord[] }> {
  return requestApi(`/api/v1/runs/${runId}/resume`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function reopenWorkflowRunStage(
  runId: string,
  input: { target_stage: string; reason: string; reopen_mode?: "from_stage" | "single_stage" },
): Promise<{ run: WorkflowRunRecord; steps: WorkflowStepRecord[] }> {
  return requestApi(`/api/v1/runs/${runId}/reopen-stage`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function decideGate3FinalReview(
  runId: string,
  input: { interaction_id: string; decision: "approve" | "request_changes"; reason?: string },
): Promise<{ run: WorkflowRunRecord; interaction: HumanInteractionRecord }> {
  return requestApi(`/api/v1/runs/${runId}/gate3/decide`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function decideNativeToolApproval(
  approvalId: string,
  input: { decision: "approve" | "reject"; reason?: string; approved_plan_version?: number },
): Promise<Record<string, unknown>> {
  return requestApi(`/api/v1/native-tool-approvals/${approvalId}/decide`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listProjectMemory(
  projectId: string,
  options?: ApiReadOptions,
): Promise<{ items: MemoryItemRecord[]; feedbacks: Array<Record<string, unknown>> }> {
  return requestApi(`/api/v1/projects/${projectId}/memory`, options);
}

export async function appendProjectThreadMessage(
  projectId: string,
  content: string,
): Promise<Record<string, unknown>> {
  return requestApi(`/api/v1/projects/${projectId}/memory/thread/messages`, {
    method: "POST",
    body: JSON.stringify({ role: "user", content, auto_compact: true }),
  });
}

export async function getSystemStatusOverview(): Promise<{
  apiReady: boolean;
  queuesHealthy: boolean;
  scientificHealthy: boolean;
  scientificPackagesCount: number;
}> {
  const [readyRes, queuesRes, sciRes] = await Promise.allSettled([
    requestApi<{ ready?: boolean }>("/ready", { rawJson: true }),
    requestApi<{ ok?: boolean }>("/api/v1/system/queues/health"),
    requestApi<{ packages?: Record<string, string> }>("/api/v1/system/scientific/status"),
  ]);

  const apiReady = readyRes.status === "fulfilled" && Boolean(readyRes.value?.ready ?? true);
  const queuesHealthy = queuesRes.status === "fulfilled" && Boolean(queuesRes.value?.ok ?? true);
  const scientificHealthy = sciRes.status === "fulfilled";
  const scientificPackagesCount =
    sciRes.status === "fulfilled" && sciRes.value?.packages
      ? Object.keys(sciRes.value.packages).length
      : 0;

  return {
    apiReady,
    queuesHealthy,
    scientificHealthy,
    scientificPackagesCount,
  };
}
