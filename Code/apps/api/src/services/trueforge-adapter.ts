import { TrueForge, type TrueForgeApi } from "@truefoundry/trueforge-sdk";
import {
  GENESIS_AGENT_LIST,
  GENESIS_AGENT_SPEC_CATALOG,
  type AgentId,
  type GenesisSavedAgentSpec,
} from "@genesis/contracts";
import { redactSecrets } from "@genesis/shared";

export interface TrueForgeAdapterConfig {
  baseUrl: string;
  apiKey?: string;
  timeoutInSeconds?: number;
}

export interface UpsertedTrueForgeAgentSummary {
  canonicalAgentKey: AgentId;
  trueforgeAgentName: string;
  trueforgeAgentId: string;
  modelIdentifier: string;
  dynamicSubAgentsEnabled: boolean;
  action: "created" | "updated";
}

export interface ExecuteTurnStreamOptions {
  sessionId: string;
  userMessage: string;
  previousTurnId?: "auto" | "none" | string;
  onEvent?: (event: TrueForgeApi.TurnStreamingEvent) => Promise<void> | void;
  abortSignal?: AbortSignal;
}

export interface ExecutedTurnSummary {
  turnId: string;
  sessionId: string;
  status: "done" | "paused" | "error" | "cancelled" | "running";
  outputText: string;
  rawOutput: unknown;
  lastEventId: string | null;
  pendingApproval: {
    threadId: string;
    toolCallId: string;
    toolName: string;
    argumentsJson: unknown;
  } | null;
  errorMessage: string | null;
}

function extractTextContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (item && typeof item === "object" && "text" in item && typeof item.text === "string") {
          return item.text;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

/**
 * Typed Genesis adapter over @truefoundry/trueforge-sdk (verified v0.189.0).
 * Keeps TrueForge credentials and internal identifiers strictly server-side.
 */
export class GenesisTrueForgeAdapter {
  public readonly client: TrueForge;
  public readonly baseUrl: string;

  constructor(private readonly config: TrueForgeAdapterConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.client = new TrueForge({
      baseUrl: this.baseUrl,
      token: config.apiKey ?? "trueforge-standalone",
      timeoutInSeconds: config.timeoutInSeconds ?? 120,
      maxRetries: 1,
    });
  }

  public async checkHealth(): Promise<{ status: string; version: string }> {
    const res = await this.client.fetch("/healthz");
    if (!res.ok) {
      throw new Error(`TrueForge /healthz failed with status ${res.status}`);
    }
    const json = (await res.json()) as { status?: string; version?: string };
    return {
      status: json.status ?? "ok",
      version: json.version ?? "unknown",
    };
  }

  public async getServerCapabilities() {
    return this.client.server.getCapabilities();
  }

  public async listModelProviders() {
    const res = await this.client.settings.modelProviders.list();
    return res.data.map((p) => redactSecrets(p));
  }

  public async upsertOllamaLocalProvider(ollamaBaseUrl: string): Promise<{ name: string; modelsCount: number }> {
    const normalizedBase = `${ollamaBaseUrl.replace(/\/+$/, "")}/v1`;
    const res = await this.client.settings.modelProviders.createOrUpdate({
      manifest: {
        type: "custom",
        name: "ollama-local",
        baseUrl: normalizedBase,
        models: [
          {
            modelId: "qwen3.5:4b",
            name: "qwen-3-5-4b",
            properties: { contextLength: 8129, maxOutputTokens: 2048 },
          },
          {
            modelId: "qwen2.5-coder:7b",
            name: "qwen-2-5-coder-7b",
            properties: { contextLength: 8192, maxOutputTokens: 2048 },
          },
          {
            modelId: "gemma4:e4b",
            name: "gemma-4-e-4b",
            properties: { contextLength: 8192, maxOutputTokens: 2048 },
          },
          {
            modelId: "qwen3-embedding:0.6b",
            name: "qwen-3-embedding-0-6b",
            properties: { contextLength: 8192, maxOutputTokens: 512 },
          },
        ],
      },
    });
    return {
      name: res.data.name,
      modelsCount: 4,
    };
  }

  public async upsertRemoteMcpServer(options: {
    name: string;
    url: string;
    description: string;
    bearerToken?: string;
    extraHeaders?: Record<string, string>;
  }): Promise<{ name: string; url: string }> {
    const headers: Record<string, string> = { ...(options.extraHeaders ?? {}) };
    if (options.bearerToken) {
      headers.Authorization = `Bearer ${options.bearerToken}`;
    }
    const res = await this.client.settings.mcpServers.createOrUpdate({
      manifest: {
        type: "remote",
        name: options.name,
        url: options.url,
        description: options.description,
        ...(Object.keys(headers).length > 0
          ? {
              auth: {
                type: "header" as const,
                headers,
              },
            }
          : {}),
      },
    });
    return {
      name: res.data.name,
      url: options.url,
    };
  }

  public async listMcpServers() {
    const res = await this.client.settings.mcpServers.list();
    return res.data.map((m) => redactSecrets(m));
  }

  public async listMcpTools(serverName: string): Promise<Array<{ name: string; description?: string }>> {
    const res = await this.client.mcpServers.listTools(serverName);
    return (res.data ?? []).map((t) => ({
      name: String(t.name),
      ...(typeof t.description === "string" ? { description: t.description } : {}),
    }));
  }

  public async listAllAgents(): Promise<TrueForgeApi.Agent[]> {
    const page = await this.client.agents.list({ limit: 100 });
    return [...page.data];
  }

  public async getAgentById(agentId: string): Promise<TrueForgeApi.Agent> {
    const res = await this.client.agents.get(agentId);
    return res.data;
  }

  public async findAgentByName(name: string): Promise<TrueForgeApi.Agent | null> {
    const all = await this.listAllAgents();
    return all.find((a) => a.name === name) ?? null;
  }

  /**
   * Builds SDK AgentSpec enforcing least privilege & dynamicSubAgents.enabled=false.
   */
  public buildAgentManifest(
    spec: GenesisSavedAgentSpec,
    options?: {
      attachGenesisMcp?: boolean;
      attachedExternalMcpNames?: ReadonlySet<string>;
      enableWebSearchRuntime?: boolean;
    },
  ): TrueForgeApi.AgentSpec {
    const mcpServers: TrueForgeApi.McpServer[] = [];

    if (options?.attachGenesisMcp) {
      mcpServers.push({
        name: "genesis-mcp",
        enableTools: [...spec.allowedGenesisMcpTools],
        disableTools: [],
        preloadTools: [],
        requireApprovalForTools: [],
        preload: false,
      });
    }

    for (const ext of spec.externalMcpServers) {
      if (options?.attachedExternalMcpNames && !options.attachedExternalMcpNames.has(ext.name)) {
        continue;
      }
      mcpServers.push({
        name: ext.name,
        enableTools: ext.enableTools as TrueForgeApi.McpServerToolSelector[],
        disableTools: ext.disableTools as TrueForgeApi.McpServerToolSelector[],
        preloadTools: ext.preloadTools as TrueForgeApi.McpServerToolSelector[],
        requireApprovalForTools: ext.requireApprovalForTools as TrueForgeApi.McpServerApprovalToolSelector[],
        preload: ext.preload,
      });
    }

    return {
      model: {
        type: "fixed",
        name: spec.modelIdentifier,
        params: {
          maxCompletionTokens: spec.maxOutputTokens,
        },
      },
      instructions: spec.systemInstructions,
      mcpServers,
      skills: [],
      config: {
        iterationLimit: 8,
        dynamicSubAgents: { enabled: false },
        sandbox: { enabled: false, fileDownloads: false },
        webSearch: { enabled: Boolean(options?.enableWebSearchRuntime && spec.webSearchEnabled) },
        memory: { enabled: false },
        generativeUi: { enabled: false },
        askUserQuestions: { enabled: false },
      },
    };
  }

  /**
   * Idempotently creates or updates all 7 approved Genesis saved agents without duplicates.
   */
  public async upsertSevenGenesisAgents(options?: {
    attachGenesisMcp?: boolean;
    attachedExternalMcpNames?: ReadonlySet<string>;
    enableWebSearchRuntime?: boolean;
  }): Promise<UpsertedTrueForgeAgentSummary[]> {
    const existing = await this.listAllAgents();
    const byName = new Map(existing.map((a) => [a.name, a]));
    const summaries: UpsertedTrueForgeAgentSummary[] = [];

    for (const spec of GENESIS_AGENT_LIST) {
      const manifest = this.buildAgentManifest(spec, options);
      const current = byName.get(spec.trueforgeAgentName);
      if (current) {
        const updated = await this.client.agents.update(current.id, {
          description: spec.roleDescription,
          manifest,
        });
        summaries.push({
          canonicalAgentKey: spec.canonicalAgentKey,
          trueforgeAgentName: spec.trueforgeAgentName,
          trueforgeAgentId: updated.data.id,
          modelIdentifier: spec.modelIdentifier,
          dynamicSubAgentsEnabled: updated.data.manifest.config?.dynamicSubAgents?.enabled ?? false,
          action: "updated",
        });
      } else {
        const created = await this.client.agents.create({
          name: spec.trueforgeAgentName,
          description: spec.roleDescription,
          manifest,
        });
        summaries.push({
          canonicalAgentKey: spec.canonicalAgentKey,
          trueforgeAgentName: spec.trueforgeAgentName,
          trueforgeAgentId: created.data.id,
          modelIdentifier: spec.modelIdentifier,
          dynamicSubAgentsEnabled: created.data.manifest.config?.dynamicSubAgents?.enabled ?? false,
          action: "created",
        });
      }
    }

    return summaries;
  }

  public async createNamedSession(options: {
    agentKey: AgentId;
    title?: string;
    metadata?: Record<string, string>;
  }): Promise<TrueForgeApi.Session> {
    const spec = GENESIS_AGENT_SPEC_CATALOG[options.agentKey];
    const res = await this.client.sessions.create({
      agent: { name: spec.trueforgeAgentName },
      metadata: options.metadata,
    });
    if (options.title) {
      await this.client.sessions
        .update(res.data.id, { title: options.title.slice(0, 50) }, { headers: { "assume-user": "session-creator" } })
        .catch(() => undefined);
    }
    return res.data;
  }

  public async getSession(sessionId: string): Promise<TrueForgeApi.Session> {
    const res = await this.client.sessions.get(sessionId);
    return res.data;
  }

  public async cancelSession(sessionId: string): Promise<void> {
    await this.client.sessions.cancel(sessionId, undefined, { headers: { "assume-user": "session-creator" } });
  }

  public async startTurnNonStreaming(options: {
    sessionId: string;
    userMessage: string;
    previousTurnId?: "auto" | "none" | string;
  }): Promise<TrueForgeApi.Turn> {
    const res = await this.client.sessions.createTurn(options.sessionId, {
      assumeUser: "session-creator",
      previousTurnId: options.previousTurnId ?? "auto",
      input: [{ type: "user.message", content: options.userMessage }],
    });
    return res.data;
  }

  public async getTurn(sessionId: string, turnId: string): Promise<TrueForgeApi.Turn> {
    const res = await this.client.sessions.getTurn(sessionId, turnId);
    return res.data;
  }

  public async listTurnEvents(
    sessionId: string,
    turnId: string,
    afterEventId?: string,
  ): Promise<TrueForgeApi.SessionEvent[]> {
    const page = await this.client.sessions.listTurnEvents(sessionId, turnId, {
      limit: 100,
    });
    const items = [...page.data];
    if (!afterEventId) return items;
    const idx = items.findIndex((e) => e.id === afterEventId);
    return idx >= 0 ? items.slice(idx + 1) : items;
  }

  public async executeTurnStream(options: ExecuteTurnStreamOptions): Promise<ExecutedTurnSummary> {
    const stream = await this.client.sessions.createTurnStream(
      options.sessionId,
      {
        assumeUser: "session-creator",
        previousTurnId: options.previousTurnId ?? "auto",
        input: [{ type: "user.message", content: options.userMessage }],
      },
      options.abortSignal ? { abortSignal: options.abortSignal } : undefined,
    );

    let turnId = "";
    let lastEventId: string | null = null;
    let status: ExecutedTurnSummary["status"] = "running";
    let outputText = "";
    let rawOutput: unknown = null;
    let pendingApproval: ExecutedTurnSummary["pendingApproval"] = null;
    let errorMessage: string | null = null;
    const seenToolCalls = new Map<string, { name: string; arguments: unknown }>();

    for await (const ev of stream) {
      if ("id" in ev && typeof ev.id === "string") {
        lastEventId = ev.id;
      }
      if (options.onEvent) {
        await options.onEvent(ev);
      }

      if (ev.type === "turn.created") {
        turnId = ev.turnId;
      } else if (ev.type === "model.message") {
        if (Array.isArray(ev.toolCalls)) {
          for (const call of ev.toolCalls) {
            if (call.id && call.function?.name) {
              seenToolCalls.set(call.id, {
                name: call.function.name,
                arguments: call.function.arguments ?? null,
              });
            }
          }
        }
        const txt = extractTextContent(ev.content);
        if (txt) {
          outputText = txt;
          rawOutput = ev.content;
        }
      } else if (ev.type === "tool.approval_required") {
        const tc = ev.toolCalls[0];
        if (tc) {
          const meta = seenToolCalls.get(tc.id);
          pendingApproval = {
            threadId: ev.threadId,
            toolCallId: tc.id,
            toolName: meta?.name ?? "unknown",
            argumentsJson: meta?.arguments ?? null,
          };
        }
      } else if (ev.type === "turn.done") {
        const st = ev.state;
        status = st.status;
        if (st.status === "done") {
          const finalTxt = extractTextContent(st.output?.content);
          if (finalTxt) {
            outputText = finalTxt;
            rawOutput = st.output?.content;
          }
        } else if (st.status === "error") {
          errorMessage = st.message;
        }
      }
    }

    if (turnId && status === "running") {
      const latest = await this.getTurn(options.sessionId, turnId);
      status = latest.state.status;
      if (latest.state.status === "done") {
        const finalTxt = extractTextContent(latest.state.output?.content);
        if (finalTxt) {
          outputText = finalTxt;
          rawOutput = latest.state.output?.content;
        }
      } else if (latest.state.status === "error") {
        errorMessage = latest.state.message;
      }
    }

    return {
      turnId,
      sessionId: options.sessionId,
      status,
      outputText,
      rawOutput,
      lastEventId,
      pendingApproval,
      errorMessage,
    };
  }

  /**
   * Native TrueForge Tool Approval decision API (user.tool_approval event).
   * Distinct from Genesis workflow gates (Gate 1/2/3).
   */
  public async submitToolApproval(options: {
    sessionId: string;
    turnId: string;
    threadId: string;
    toolCallId: string;
    decision: "allow" | "deny";
  }): Promise<{ createdCount: number }> {
    const approval: TrueForgeApi.ApprovalDecision =
      options.decision === "allow"
        ? { status: "allow" }
        : { status: "deny" };

    const res = await this.client.sessions.createTurnEvents(
      options.sessionId,
      options.turnId,
      {
        events: [
          {
            type: "user.tool_approval",
            threadId: options.threadId,
            toolCallId: options.toolCallId,
            approval,
          },
        ],
      },
      { headers: { "assume-user": "session-creator" } },
    );
    return { createdCount: res.data.length };
  }

  public async waitForTurnTerminalOrPaused(
    sessionId: string,
    turnId: string,
    timeoutMs = 60_000,
  ): Promise<TrueForgeApi.Turn> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const turn = await this.getTurn(sessionId, turnId);
      if (turn.state.status !== "running") {
        return turn;
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    throw new Error(`Timed out waiting for TrueForge turn ${turnId} in session ${sessionId}`);
  }

  /**
   * Waits after submitting user.tool_approval so we never race against the pre-approval "paused" snapshot.
   */
  public async waitAfterApprovalDecision(
    sessionId: string,
    turnId: string,
    previousApprovalEventId: string,
    timeoutMs = 60_000,
  ): Promise<TrueForgeApi.Turn> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 350));
      const turn = await this.getTurn(sessionId, turnId);
      if (turn.state.status === "done" || turn.state.status === "error" || turn.state.status === "cancelled") {
        return turn;
      }
      if (turn.state.status === "paused") {
        const evs = await this.listTurnEvents(sessionId, turnId, previousApprovalEventId);
        if (evs.some((e) => e.type === "tool.approval_required" && e.id !== previousApprovalEventId)) {
          return turn;
        }
      }
    }
    throw new Error(`Timed out waiting for turn ${turnId} to progress after approval decision`);
  }
}
