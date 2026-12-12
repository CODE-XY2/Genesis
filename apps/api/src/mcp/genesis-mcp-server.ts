import crypto from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { and, desc, eq } from "drizzle-orm";
import {
  agentInvocations,
  artifacts,
  artifactVersions,
  humanInteractions,
  projects,
  researchInputs,
  workflowCheckpoints,
  workflowRuns,
  workflowSteps,
  type GenesisDb,
} from "@genesis/database";
import {
  DEFERRED_STAGE_5_6_MEMORY_TOOLS,
  GENESIS_AGENT_SPEC_CATALOG,
  GenesisMcpGetCheckpointInputSchema,
  GenesisMcpGetCurrentTaskInputSchema,
  GenesisMcpGetPreviousResultsInputSchema,
  GenesisMcpGetResearchContextInputSchema,
  GenesisMcpGetVerifiedSourcesInputSchema,
  GenesisMcpMemoryQueryInputSchema,
  GenesisMcpReportProgressInputSchema,
  GenesisMcpRequestApprovalInputSchema,
  GenesisMcpRequestHumanInputInputSchema,
  GenesisMcpRequestMemoryUpdateInputSchema,
  GenesisMcpSaveArtifactReferenceInputSchema,
  GenesisMcpSubmitAgentResultInputSchema,
  GenesisMcpSubmitMemoryCandidateInputSchema,
  type AgentId,
  type GenesisMcpToolName,
} from "@genesis/contracts";
import { buildProjectScopedStorageKey, redactSecrets } from "@genesis/shared";
import { emitProjectEventTx } from "../events/outbox.js";
import { recordAuditEvent } from "../services/audit.js";
import { resolveAndAuthorizeProjectAccess } from "../services/rbac.js";

export interface McpExecutionContext {
  userId: string;
  projectId: string;
  researchId: string;
  runId: string;
  stepId?: string;
  agentKey: AgentId;
  expMs: number;
}

const ContextTokenSchema = z.object({
  userId: z.string().min(1),
  projectId: z.string().uuid(),
  researchId: z.string().uuid(),
  runId: z.string().uuid(),
  stepId: z.string().uuid().optional(),
  agentKey: z.enum([
    "GENESIS",
    "ATLAS",
    "HYPATIA",
    "ARCHIMEDES",
    "NEWTON",
    "GAUSS",
    "DA_VINCI",
  ]),
  expMs: z.number().int().positive(),
});

function timingSafeMatch(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/**
 * Signs a server-side execution context header (HMAC-SHA256 using BETTER_AUTH_SECRET or dedicated secret).
 */
export function signMcpExecutionContext(
  ctx: Omit<McpExecutionContext, "expMs">,
  signingSecret: string,
  ttlMs = 300_000,
): string {
  const payload: McpExecutionContext = {
    ...ctx,
    expMs: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", signingSecret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySignedMcpContext(
  token: string,
  signingSecret: string,
): { ok: true; context: McpExecutionContext } | { ok: false; code: string; message: string } {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, code: "INVALID_CONTEXT_TOKEN", message: "Malformed X-Genesis-Context token." };
  }
  const expectedSig = crypto.createHmac("sha256", signingSecret).update(parts[0]).digest("base64url");
  if (!timingSafeMatch(parts[1], expectedSig)) {
    return { ok: false, code: "INVALID_CONTEXT_SIGNATURE", message: "Invalid context token signature." };
  }
  try {
    const raw = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const parsed = ContextTokenSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, code: "INVALID_CONTEXT_PAYLOAD", message: "Malformed context claims." };
    }
    if (Date.now() > parsed.data.expMs) {
      return { ok: false, code: "EXPIRED_CONTEXT_TOKEN", message: "Execution context token expired." };
    }
    return { ok: true, context: parsed.data };
  } catch {
    return { ok: false, code: "INVALID_CONTEXT_ENCODING", message: "Could not decode context token." };
  }
}

export interface GenesisMcpServerOptions {
  db: GenesisDb;
  authToken: string;
  contextSigningSecret: string;
  port?: number;
  host?: string;
}

export class GenesisMcpHttpService {
  private httpServer: ReturnType<typeof createServer> | null = null;
  private activeLeasedContext: McpExecutionContext | null = null;
  public readonly host: string;
  public port: number;

  constructor(private readonly options: GenesisMcpServerOptions) {
    this.host = options.host ?? "127.0.0.1";
    this.port = options.port ?? 3002;
  }

  /**
   * Binds the active leased turn context for requests dispatched from the single-slot scheduler
   * when an agent runtime does not inject per-turn X-Genesis-Context headers.
   */
  public bindActiveTurnContext(ctx: Omit<McpExecutionContext, "expMs">, ttlMs = 300_000): () => void {
    const bound: McpExecutionContext = { ...ctx, expMs: Date.now() + ttlMs };
    this.activeLeasedContext = bound;
    return () => {
      if (this.activeLeasedContext === bound) {
        this.activeLeasedContext = null;
      }
    };
  }

  private resolveRequestContext(req: IncomingMessage):
    | { ok: true; context: McpExecutionContext | null }
    | { ok: false; status: number; code: string; message: string } {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return { ok: false, status: 401, code: "UNAUTHENTICATED", message: "Missing Bearer token." };
    }
    const bearer = authHeader.slice("Bearer ".length).trim();
    if (!bearer || !timingSafeMatch(bearer, this.options.authToken)) {
      return { ok: false, status: 401, code: "INVALID_TOKEN", message: "Invalid Genesis MCP bearer token." };
    }

    const rawCtxHeader = req.headers["x-genesis-context"];
    if (typeof rawCtxHeader === "string" && rawCtxHeader.trim().length > 0) {
      const verified = verifySignedMcpContext(rawCtxHeader.trim(), this.options.contextSigningSecret);
      if (!verified.ok) {
        return { ok: false, status: 403, code: verified.code, message: verified.message };
      }
      return { ok: true, context: verified.context };
    }

    if (this.activeLeasedContext && Date.now() <= this.activeLeasedContext.expMs) {
      return { ok: true, context: this.activeLeasedContext };
    }

    return { ok: true, context: null };
  }

  private buildMcpInstance(
    resolvedCtx: McpExecutionContext | null,
    rawBodyArgs: Record<string, unknown> | null,
  ): McpServer {
    const server = new McpServer({
      name: "genesis-mcp",
      version: "1.0.0",
    });

    const wrapTool = <TArgs extends Record<string, unknown>>(
      toolName: GenesisMcpToolName,
      description: string,
      inputSchema: z.ZodObject<z.ZodRawShape>,
      handler: (ctx: McpExecutionContext, args: TArgs) => Promise<Record<string, unknown>>,
    ) => {
      server.registerTool(
        toolName,
        {
          description,
          inputSchema: inputSchema.shape,
        },
        async (args) => {
          const ctx = resolvedCtx;
          if (!ctx) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    error: "MISSING_EXECUTION_CONTEXT",
                    message: "Authenticated X-Genesis-Context or active leased execution context is required for tool execution.",
                  }),
                },
              ],
            };
          }

          // Anti-spoofing guard: reject caller attempts to override authority/scope via raw arguments
          if (rawBodyArgs) {
            const spoofedUser = rawBodyArgs.user_id ?? rawBodyArgs.userId;
            const spoofedProject = rawBodyArgs.research_id ?? rawBodyArgs.researchId ?? rawBodyArgs.project_id ?? rawBodyArgs.projectId;
            const spoofedAgent = rawBodyArgs.agent_id ?? rawBodyArgs.agentId;
            const spoofedRole = rawBodyArgs.role;
            if (
              (typeof spoofedUser === "string" && spoofedUser !== ctx.userId) ||
              (typeof spoofedProject === "string" && spoofedProject !== ctx.projectId) ||
              (typeof spoofedAgent === "string" && spoofedAgent !== ctx.agentKey) ||
              typeof spoofedRole === "string"
            ) {
              await recordAuditEvent(this.options.db, {
                actorUserId: ctx.userId,
                projectId: ctx.projectId,
                category: "rbac",
                action: "mcp.scope_spoof_rejected",
                decision: "deny",
                targetType: "mcp_tool",
                targetId: toolName,
                metadata: {
                  agent_key: ctx.agentKey,
                  spoof_keys_present: Object.keys(rawBodyArgs),
                },
              }).catch(() => undefined);

              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({
                      error: "SCOPE_SPOOFING_DENIED",
                      message: "Caller-supplied scope identifiers do not match authenticated execution context.",
                    }),
                  },
                ],
              };
            }
          }

          // Agent tool allowlist check
          const spec = GENESIS_AGENT_SPEC_CATALOG[ctx.agentKey];
          const isDeferredMemoryTool = (DEFERRED_STAGE_5_6_MEMORY_TOOLS as readonly string[]).includes(toolName);
          if (!spec.allowedGenesisMcpTools.includes(toolName)) {
            await recordAuditEvent(this.options.db, {
              actorUserId: ctx.userId,
              projectId: ctx.projectId,
              category: "rbac",
              action: "mcp.tool_denied_allowlist",
              decision: "deny",
              targetType: "mcp_tool",
              targetId: toolName,
              metadata: { agent_key: ctx.agentKey },
            }).catch(() => undefined);

            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    error: isDeferredMemoryTool ? "DEFERRED_TO_STAGE_5_6" : "TOOL_NOT_ALLOWED_FOR_AGENT",
                    tool: toolName,
                    agent_key: ctx.agentKey,
                    message: isDeferredMemoryTool
                      ? `Tool ${toolName} is reserved for Stage 5/6 memory retrieval implementation.`
                      : `Agent ${ctx.agentKey} is not authorized to invoke ${toolName}.`,
                  }),
                },
              ],
            };
          }

          if (isDeferredMemoryTool) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    error: "DEFERRED_TO_STAGE_5_6",
                    tool: toolName,
                    message: "Memory backend execution is deferred to Stage 5/6; contract verified.",
                  }),
                },
              ],
            };
          }

          try {
            await resolveAndAuthorizeProjectAccess(this.options.db, {
              userId: ctx.userId,
              projectId: ctx.projectId,
              requiredPermission: "view_project",
            });

            const parsedArgs = inputSchema.safeParse(args ?? {});
            if (!parsedArgs.success) {
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({
                      error: "MALFORMED_ARGUMENTS",
                      issues: parsedArgs.error.issues,
                    }),
                  },
                ],
              };
            }

            const resultPayload = await handler(ctx, parsedArgs.data as TArgs);
            await recordAuditEvent(this.options.db, {
              actorUserId: ctx.userId,
              projectId: ctx.projectId,
              category: "system",
              action: "mcp.tool_executed",
              decision: "allow",
              targetType: "mcp_tool",
              targetId: toolName,
              metadata: redactSecrets({
                agent_key: ctx.agentKey,
                run_id: ctx.runId,
                tool: toolName,
              }),
            }).catch(() => undefined);

            return {
              content: [{ type: "text", text: JSON.stringify(resultPayload) }],
            };
          } catch (err) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    error: "MCP_TOOL_EXECUTION_ERROR",
                    message: err instanceof Error ? err.message : "Tool execution failed.",
                  }),
                },
              ],
            };
          }
        },
      );
    };

    // 1. Active workflow tools (9)
    wrapTool("get_research_context", "Retrieve project objective, domain, constraints and desired outcomes strictly scoped to the active project.", GenesisMcpGetResearchContextInputSchema, async (ctx) => {
      const [proj] = await this.options.db
        .select()
        .from(projects)
        .where(eq(projects.id, ctx.projectId))
        .limit(1);
      if (!proj) throw new Error("Project not found.");
      return {
        project_id: proj.id,
        title: proj.title,
        research_domain: proj.researchDomain,
        objective: proj.objective,
        constraints: proj.constraintsJson,
        desired_outcomes: proj.desiredOutcomesJson,
      };
    });

    wrapTool("get_current_task", "Retrieve active workflow run and current step details scoped to the active project.", GenesisMcpGetCurrentTaskInputSchema, async (ctx, args) => {
      const [run] = await this.options.db
        .select()
        .from(workflowRuns)
        .where(and(eq(workflowRuns.id, ctx.runId), eq(workflowRuns.researchId, ctx.projectId)))
        .limit(1);
      if (!run) throw new Error("Workflow run not found in project scope.");
      const targetStepId = (args.step_id as string | undefined) ?? ctx.stepId;
      const steps = await this.options.db
        .select()
        .from(workflowSteps)
        .where(
          targetStepId
            ? and(eq(workflowSteps.id, targetStepId), eq(workflowSteps.researchId, ctx.projectId))
            : and(eq(workflowSteps.runId, run.id), eq(workflowSteps.researchId, ctx.projectId)),
        )
        .orderBy(desc(workflowSteps.sequenceNo))
        .limit(1);
      return {
        run_id: run.id,
        status: run.status,
        current_stage: run.currentStage,
        approved_plan_version: run.approvedPlanVersion,
        step: steps[0] ?? null,
      };
    });

    wrapTool("get_verified_sources", "List project-scoped source references and processing statuses.", GenesisMcpGetVerifiedSourcesInputSchema, async (ctx, args) => {
      const rows = await this.options.db
        .select()
        .from(researchInputs)
        .where(eq(researchInputs.researchId, ctx.projectId))
        .orderBy(desc(researchInputs.createdAt))
        .limit((args.limit as number | undefined) ?? 25);
      return {
        project_id: ctx.projectId,
        sources: rows.map((r) => ({
          id: r.id,
          input_type: r.inputType,
          display_name: r.displayName,
          source_ref: r.sourceRef,
          artifact_id: r.artifactId,
          processing_status: r.processingStatus,
        })),
      };
    });

    wrapTool("report_progress", "Emit a bounded user-safe progress event to the project SSE outbox.", GenesisMcpReportProgressInputSchema, async (ctx, args) => {
      await this.options.db.transaction(async (tx) => {
        await emitProjectEventTx(tx, {
          projectId: ctx.projectId,
          runId: ctx.runId,
          eventType: "tool.completed",
          idempotencyKey: `mcp-progress:${ctx.runId}:${crypto.randomUUID()}`,
          payload: {
            agent_key: ctx.agentKey,
            message: args.message,
            percent_complete: args.percent_complete ?? null,
            stage_note: args.stage_note ?? null,
          },
        });
      });
      return { acknowledged: true, project_id: ctx.projectId, run_id: ctx.runId };
    });

    wrapTool("submit_agent_result", "Submit validated structured agent result envelope for backend verification.", GenesisMcpSubmitAgentResultInputSchema, async (ctx, args) => {
      const resultObj = args.result as { task_id: string; status: string; concise_summary: string };
      await this.options.db.transaction(async (tx) => {
        await emitProjectEventTx(tx, {
          projectId: ctx.projectId,
          runId: ctx.runId,
          eventType: "agent.completed",
          idempotencyKey: `mcp-result:${ctx.runId}:${resultObj.task_id}`,
          payload: {
            agent_key: ctx.agentKey,
            task_id: resultObj.task_id,
            status: resultObj.status,
            summary: resultObj.concise_summary,
          },
        });
      });
      return { accepted: true, task_id: resultObj.task_id };
    });

    wrapTool("save_artifact_reference", "Register an opaque artifact metadata reference within the project.", GenesisMcpSaveArtifactReferenceInputSchema, async (ctx, args) => {
      const displayName = args.display_name as string;
      const category = args.category as string;
      const mimeType = args.mime_type as string;
      const sha256 = (args.sha256 as string).toLowerCase();

      const [inserted] = await this.options.db
        .insert(artifacts)
        .values({
          researchId: ctx.projectId,
          category,
          originalFilename: displayName,
          storageKey: buildProjectScopedStorageKey(ctx.projectId, category, sha256.slice(0, 16), 1),
          mimeType,
          sizeBytes: 0,
          sha256,
          provenanceJson: {
            registered_by_agent: ctx.agentKey,
            run_id: ctx.runId,
            opaque_ref: args.artifact_ref,
          },
          createdBy: ctx.userId,
        })
        .returning();

      const finalKey = buildProjectScopedStorageKey(ctx.projectId, category, inserted!.id, 1);
      await this.options.db
        .update(artifacts)
        .set({ storageKey: finalKey })
        .where(eq(artifacts.id, inserted!.id));

      await this.options.db.insert(artifactVersions).values({
        artifactId: inserted!.id,
        researchId: ctx.projectId,
        versionNo: 1,
        storageKey: finalKey,
        originalFilename: displayName,
        mimeType,
        sizeBytes: 0,
        sha256,
        createdBy: ctx.userId,
      });

      return { artifact_id: inserted!.id, opaque_storage_key: finalKey };
    });

    wrapTool("request_human_input", "Create a pending human question interaction (Gate 2) scoped to the active project.", GenesisMcpRequestHumanInputInputSchema, async (ctx, args) => {
      const [interaction] = await this.options.db
        .insert(humanInteractions)
        .values({
          runId: ctx.runId,
          researchId: ctx.projectId,
          interactionType: "human_question",
          requiredPermission: "edit_research_prompt",
          requestPayload: {
            requested_by_agent: ctx.agentKey,
            question: args.question,
            required_fields: args.required_fields,
          },
          status: "pending",
        })
        .returning();
      return { interaction_id: interaction!.id, status: interaction!.status };
    });

    wrapTool("request_approval", "Create a pending research approval gate request (Gate 1/2/3) scoped to the active project.", GenesisMcpRequestApprovalInputSchema, async (ctx, args) => {
      const gateType = args.gate_type as string;
      const perm =
        gateType === "methodology_change" ? "approve_methodology_change" : "approve_research_plan";
      const [interaction] = await this.options.db
        .insert(humanInteractions)
        .values({
          runId: ctx.runId,
          researchId: ctx.projectId,
          interactionType: gateType,
          requiredPermission: perm,
          requestPayload: {
            requested_by_agent: ctx.agentKey,
            summary: args.summary,
            plan_version: args.plan_version ?? null,
          },
          status: "pending",
        })
        .returning();
      return { interaction_id: interaction!.id, status: interaction!.status };
    });

    wrapTool("get_previous_results", "Retrieve previous step/invocation outputs scoped strictly to the active project run.", GenesisMcpGetPreviousResultsInputSchema, async (ctx, args) => {
      const rows = await this.options.db
        .select()
        .from(agentInvocations)
        .where(eq(agentInvocations.researchId, ctx.projectId))
        .orderBy(desc(agentInvocations.createdAt))
        .limit((args.limit as number | undefined) ?? 10);
      return {
        project_id: ctx.projectId,
        results: rows.map((r) => ({
          invocation_id: r.id,
          agent_key: r.agentKey,
          status: r.status,
          output_ref: r.outputRef,
          created_at: r.createdAt.toISOString(),
        })),
      };
    });

    // 2. Agreed Memory-Facing Contracts (7)
    wrapTool("get_workflow_checkpoint", "Retrieve persisted workflow checkpoint state for the active project run.", GenesisMcpGetCheckpointInputSchema, async (ctx, args) => {
      const rows = await this.options.db
        .select()
        .from(workflowCheckpoints)
        .where(
          args.checkpoint_id
            ? and(
                eq(workflowCheckpoints.id, args.checkpoint_id as string),
                eq(workflowCheckpoints.researchId, ctx.projectId),
              )
            : and(
                eq(workflowCheckpoints.runId, ctx.runId),
                eq(workflowCheckpoints.researchId, ctx.projectId),
              ),
        )
        .orderBy(desc(workflowCheckpoints.checkpointVersion))
        .limit(1);
      return { checkpoint: rows[0] ?? null };
    });

    for (const memTool of DEFERRED_STAGE_5_6_MEMORY_TOOLS) {
      const schema =
        memTool === "submit_memory_candidate"
          ? GenesisMcpSubmitMemoryCandidateInputSchema
          : memTool === "request_memory_update"
            ? GenesisMcpRequestMemoryUpdateInputSchema
            : GenesisMcpMemoryQueryInputSchema;
      wrapTool(memTool, `Memory contract (${memTool}) — retrieval/write engine scheduled for Stage 5/6.`, schema, async () => ({
        status: "deferred",
      }));
    }

    return server;
  }

  private async readJsonBody(req: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    for await (const ch of req) {
      chunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch));
    }
    const text = Buffer.concat(chunks).toString("utf8");
    return text.trim() ? JSON.parse(text) : undefined;
  }

  public async handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!req.url?.startsWith("/mcp")) {
      res.statusCode = 404;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ error: "NOT_FOUND" }));
      return;
    }

    const authResult = this.resolveRequestContext(req);
    if (!authResult.ok) {
      res.statusCode = authResult.status;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ error: authResult.code, message: authResult.message }));
      return;
    }

    let parsedBody: unknown;
    try {
      if (req.method === "POST") {
        parsedBody = await this.readJsonBody(req);
      }
    } catch {
      res.statusCode = 400;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ error: "INVALID_JSON" }));
      return;
    }

    const rpcMethod =
      parsedBody && typeof parsedBody === "object" && "method" in parsedBody
        ? String((parsedBody as { method: unknown }).method)
        : "";
    const rpcArgs =
      parsedBody &&
      typeof parsedBody === "object" &&
      "params" in parsedBody &&
      (parsedBody as { params?: { arguments?: Record<string, unknown> } }).params?.arguments
        ? (parsedBody as { params: { arguments: Record<string, unknown> } }).params.arguments
        : null;

    if (rpcMethod === "tools/call" && !authResult.context) {
      res.statusCode = 401;
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: (parsedBody as { id?: unknown })?.id ?? null,
          error: {
            code: -32001,
            message: "UNAUTHENTICATED_CONTEXT: Authenticated X-Genesis-Context or active leased run required for tools/call.",
          },
        }),
      );
      return;
    }

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    const mcpServer = this.buildMcpInstance(authResult.context, rpcArgs);
    await mcpServer.connect(transport);
    try {
      await transport.handleRequest(req, res, parsedBody);
    } finally {
      await mcpServer.close().catch(() => undefined);
    }
  }

  public async start(): Promise<void> {
    if (this.httpServer) return;
    this.httpServer = createServer((req, res) => {
      void this.handleHttpRequest(req, res).catch((err) => {
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ error: "INTERNAL_MCP_ERROR", message: err instanceof Error ? err.message : "Error" }));
        }
      });
    });

    await new Promise<void>((resolve, reject) => {
      this.httpServer!.once("error", reject);
      this.httpServer!.listen(this.port, this.host, () => {
        const addr = this.httpServer!.address();
        if (addr && typeof addr === "object") this.port = addr.port;
        resolve();
      });
    });
  }

  public async stop(): Promise<void> {
    if (!this.httpServer) return;
    const srv = this.httpServer;
    this.httpServer = null;
    srv.closeAllConnections?.();
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}
