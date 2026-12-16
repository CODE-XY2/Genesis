import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import {
  agentInvocations,
  agentRegistry,
  type GenesisDb,
} from "@genesis/database";
import {
  AgentHandoffEnvelopeSchema,
  AgentResultEnvelopeSchema,
  CONTRACT_SCHEMA_VERSION,
  FeedbackReviewEnvelopeSchema,
  GENESIS_AGENT_LIST,
  GENESIS_AGENT_SPEC_CATALOG,
  parseAndValidateAgentStructuredOutput,
  type AgentHandoffEnvelope,
  type AgentId,
  type AgentResultEnvelope,
  type FeedbackReviewEnvelope,
} from "@genesis/contracts";
import { emitProjectEventTx } from "../events/outbox.js";
import { AppError, permissionDeniedError, validationError } from "../lib/errors.js";
import type { GlobalInferenceScheduler } from "../queues/inference-scheduler.js";
import { resolveAndAuthorizeProjectAccess } from "./rbac.js";
import type {
  ExecutedTurnSummary,
  GenesisTrueForgeAdapter,
} from "./trueforge-adapter.js";

export interface RegistrySyncRecord {
  canonicalAgentKey: AgentId;
  trueforgeAgentName: string;
  trueforgeAgentId: string;
  modelProviderId: string;
  modelIdentifier: string;
  configVersion: number;
  dynamicSubAgentsEnabled: boolean;
  verificationStatus: "verified";
}

export interface PersistedInvocationResult {
  invocationId: string;
  trueforgeSessionId: string;
  turnId: string;
  eventCursor: string | null;
  status: string;
  fencingToken: number;
  turnSummary: ExecutedTurnSummary;
  validatedResult: AgentResultEnvelope | null;
  structuredPayloadValid: boolean;
}

export function stripModelThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*$/gi, "")
    .trim();
}

/**
 * Extracts first valid JSON object from model markdown/prose response safely.
 */
export function extractJsonObjectFromText(text: string): unknown {
  const trimmed = stripModelThinking(text);
  if (!trimmed) {
    throw new Error("Empty model output; expected valid JSON object.");
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("Could not extract valid JSON object from model response.");
  }
}

/**
 * Synchronizes strictly the 7 Genesis agents into TrueForge and PostgreSQL `orchestration.agent_registry`.
 * Never creates an 8th agent or duplicates existing rows.
 */
export async function syncSevenAgentsWithRegistry(
  db: GenesisDb,
  adapter: GenesisTrueForgeAdapter,
  options?: {
    attachGenesisMcp?: boolean;
    attachedExternalMcpNames?: ReadonlySet<string>;
    enableWebSearchRuntime?: boolean;
  },
): Promise<RegistrySyncRecord[]> {
  const upserted = await adapter.upsertSevenGenesisAgents(options);
  const results: RegistrySyncRecord[] = [];

  await db.transaction(async (tx) => {
    for (const item of upserted) {
      const spec = GENESIS_AGENT_SPEC_CATALOG[item.canonicalAgentKey];
      const metadata = {
        prompt_version: "1.0.0",
        ollama_tag: spec.ollamaTag,
        model_context_length: spec.modelContextLength,
        context_budget_tokens: spec.contextBudgetTokens,
        max_output_tokens: spec.maxOutputTokens,
        input_contract_version: spec.inputContractVersion,
        output_schema_id: spec.outputSchemaId,
        timeout_ms: spec.timeoutMs,
        retry_policy: spec.retryPolicy,
        dynamic_sub_agents_enabled: item.dynamicSubAgentsEnabled,
        allowed_genesis_mcp_tools: [...spec.allowedGenesisMcpTools],
        external_mcp_servers: spec.externalMcpServers.map((s) => s.name),
        allowed_skill_names: [...spec.allowedSkillNames],
        excluded_dev_skills: [...spec.excludedDevSkills],
        verification_status: "verified",
        verified_at: new Date().toISOString(),
      };

      const existing = await tx
        .select()
        .from(agentRegistry)
        .where(eq(agentRegistry.canonicalAgentKey, item.canonicalAgentKey))
        .limit(1);

      if (existing[0]) {
        await tx
          .update(agentRegistry)
          .set({
            displayName: spec.displayName,
            trueforgeAgentId: item.trueforgeAgentId,
            modelProviderId: spec.modelProviderId,
            modelIdentifier: spec.modelIdentifier,
            roleDescription: spec.roleDescription,
            configVersion: spec.configVersion,
            enabled: true,
            metadataJson: metadata,
          })
          .where(eq(agentRegistry.id, existing[0].id));
      } else {
        await tx.insert(agentRegistry).values({
          canonicalAgentKey: item.canonicalAgentKey,
          displayName: spec.displayName,
          trueforgeAgentId: item.trueforgeAgentId,
          modelProviderId: spec.modelProviderId,
          modelIdentifier: spec.modelIdentifier,
          roleDescription: spec.roleDescription,
          configVersion: spec.configVersion,
          enabled: true,
          metadataJson: metadata,
        });
      }

      results.push({
        canonicalAgentKey: item.canonicalAgentKey,
        trueforgeAgentName: item.trueforgeAgentName,
        trueforgeAgentId: item.trueforgeAgentId,
        modelProviderId: spec.modelProviderId,
        modelIdentifier: spec.modelIdentifier,
        configVersion: spec.configVersion,
        dynamicSubAgentsEnabled: item.dynamicSubAgentsEnabled,
        verificationStatus: "verified",
      });
    }
  });

  return results;
}

/**
 * Executes a bounded single-agent turn inside the global single-inference scheduler lease,
 * persists TrueForge session/turn IDs + event cursors, and validates structured JSON output.
 */
export async function executeAgentTurnSerialized(options: {
  db: GenesisDb;
  adapter: GenesisTrueForgeAdapter;
  scheduler: GlobalInferenceScheduler;
  userId: string;
  stepId: string;
  handoff: AgentHandoffEnvelope;
  promptOverride?: string;
  bindMcpExecutionContext?: (ctx: {
    userId: string;
    projectId: string;
    researchId: string;
    runId: string;
    stepId: string;
    agentKey: AgentId;
  }) => () => void;
}): Promise<PersistedInvocationResult> {
  const parsedHandoff = AgentHandoffEnvelopeSchema.safeParse(options.handoff);
  if (!parsedHandoff.success) {
    throw validationError("Invalid agent handoff envelope.", parsedHandoff.error.issues);
  }
  const h = parsedHandoff.data;

  await resolveAndAuthorizeProjectAccess(options.db, {
    userId: options.userId,
    projectId: h.research_id,
    requiredPermission: "view_project",
  });

  const [reg] = await options.db
    .select()
    .from(agentRegistry)
    .where(eq(agentRegistry.canonicalAgentKey, h.to_agent))
    .limit(1);

  if (!reg || !reg.enabled) {
    throw validationError(`Saved agent ${h.to_agent} is not registered/enabled in agent_registry.`);
  }

  const session = await options.adapter.createNamedSession({
    agentKey: h.to_agent,
    title: `${h.to_agent}:${h.task_id.slice(0, 24)}`,
    metadata: {
      genesis_project_id: h.research_id,
      genesis_run_id: h.workflow_run_id,
      genesis_task_id: h.task_id,
      genesis_agent_key: h.to_agent,
    },
  });

  const [invRow] = await options.db
    .insert(agentInvocations)
    .values({
      stepId: options.stepId,
      researchId: h.research_id,
      trueforgeSessionId: session.id,
      agentKey: h.to_agent,
      inputRef: `handoff:${h.task_id}`,
      status: "queued",
    })
    .returning();

  const invocationId = invRow!.id;
  const userMessage =
    options.promptOverride ??
    [
      "Execute your bounded task according to the following verified handoff envelope.",
      `Return valid JSON matching expected_output_schema=${h.expected_output_schema}.`,
      JSON.stringify(h),
    ].join("\n\n");

  return options.scheduler.runWithGlobalInferenceLease(
    {
      kind: "agent_turn",
      jobKey: `turn:${h.to_agent}:${invocationId}`,
      ttlMs: Math.max(30_000, h.timeout_ms),
    },
    async (lease) => {
      const releaseCtx = options.bindMcpExecutionContext
        ? options.bindMcpExecutionContext({
            userId: options.userId,
            projectId: h.research_id,
            researchId: h.research_id,
            runId: h.workflow_run_id,
            stepId: options.stepId,
            agentKey: h.to_agent,
          })
        : () => undefined;

      await options.db
        .update(agentInvocations)
        .set({ status: "running", startedAt: new Date() })
        .where(eq(agentInvocations.id, invocationId));

      try {
        const turnSummary = await options.adapter.executeTurnStream({
          sessionId: session.id,
          userMessage,
          onEvent: async (ev) => {
            if ("turnId" in ev && typeof ev.turnId === "string" && "id" in ev && typeof ev.id === "string") {
              await options.db
                .update(agentInvocations)
                .set({
                  turnId: ev.turnId,
                  eventCursor: ev.id,
                })
                .where(eq(agentInvocations.id, invocationId))
                .catch(() => undefined);
            }
          },
        });

        let validatedResult: AgentResultEnvelope | null = null;
        let structuredPayloadValid = false;

        if (turnSummary.status === "done" && turnSummary.outputText) {
          turnSummary.outputText = stripModelThinking(turnSummary.outputText);
          try {
            const rawJson = extractJsonObjectFromText(turnSummary.outputText);
            const envCheck = AgentResultEnvelopeSchema.safeParse(rawJson);
            if (envCheck.success) {
              validatedResult = {
                ...envCheck.data,
                concise_summary: stripModelThinking(envCheck.data.concise_summary),
              };
              structuredPayloadValid = parseAndValidateAgentStructuredOutput(
                h.to_agent,
                envCheck.data.structured_result,
              ).success;
            } else {
              const directStruct = parseAndValidateAgentStructuredOutput(h.to_agent, rawJson);
              if (directStruct.success) {
                structuredPayloadValid = true;
                validatedResult = {
                  schema_version: CONTRACT_SCHEMA_VERSION,
                  task_id: h.task_id,
                  agent_id: h.to_agent,
                  status: "success",
                  concise_summary: `${h.to_agent} returned schema-valid ${GENESIS_AGENT_SPEC_CATALOG[h.to_agent].outputSchemaId} payload.`,
                  structured_result: rawJson as Record<string, unknown>,
                  artifact_refs: h.input_artifact_refs,
                  source_refs: h.source_refs,
                  validation_checks: [
                    { name: "schema_validation", passed: true, detail: GENESIS_AGENT_SPEC_CATALOG[h.to_agent].outputSchemaId },
                  ],
                  warnings: [],
                  unresolved_gaps: [],
                  memory_candidates: [],
                  execution_metadata: {
                    model_id: reg.modelIdentifier,
                    duration_ms: 0,
                    attempt: 1,
                  },
                  recommended_next_action: "continue",
                };
              }
            }
          } catch {
            structuredPayloadValid = false;
          }
        }

        const terminalStatus =
          turnSummary.status === "done"
            ? "completed"
            : turnSummary.status === "paused"
              ? "paused"
              : "failed";

        await options.db
          .update(agentInvocations)
          .set({
            turnId: turnSummary.turnId || null,
            eventCursor: turnSummary.lastEventId,
            status: terminalStatus,
            outputRef: validatedResult ? `result:${h.task_id}` : null,
            errorCode: turnSummary.errorMessage ? "TRUEFORGE_TURN_ERROR" : null,
            completedAt: terminalStatus === "paused" ? null : new Date(),
          })
          .where(eq(agentInvocations.id, invocationId));

        return {
          invocationId,
          trueforgeSessionId: session.id,
          turnId: turnSummary.turnId,
          eventCursor: turnSummary.lastEventId,
          status: terminalStatus,
          fencingToken: lease.fencingToken,
          turnSummary,
          validatedResult,
          structuredPayloadValid,
        };
      } catch (err) {
        await options.db
          .update(agentInvocations)
          .set({
            status: "failed",
            errorCode: "ADAPTER_EXECUTION_ERROR",
            completedAt: new Date(),
          })
          .where(eq(agentInvocations.id, invocationId));
        throw new AppError(500, "INTERNAL_ERROR", err instanceof Error ? err.message : "Agent invocation failed.");
      } finally {
        releaseCtx();
      }
    },
  );
}

/**
 * Reconciles an interrupted TrueForge turn using persisted session_id/turn_id/event_cursor
 * without creating duplicate turns.
 */
export async function reconcileInterruptedInvocation(options: {
  db: GenesisDb;
  adapter: GenesisTrueForgeAdapter;
  invocationId: string;
}): Promise<{
  invocationId: string;
  sessionId: string;
  turnId: string;
  reconciledStatus: string;
  newEventsCount: number;
  latestCursor: string | null;
}> {
  const [inv] = await options.db
    .select()
    .from(agentInvocations)
    .where(eq(agentInvocations.id, options.invocationId))
    .limit(1);

  if (!inv || !inv.trueforgeSessionId || !inv.turnId) {
    throw validationError("Invocation cannot be reconciled without persisted TrueForge session/turn IDs.");
  }

  const turn = await options.adapter.getTurn(inv.trueforgeSessionId, inv.turnId);
  const newEvents = await options.adapter.listTurnEvents(
    inv.trueforgeSessionId,
    inv.turnId,
    inv.eventCursor ?? undefined,
  );
  const latestCursor = newEvents.length > 0 ? newEvents[newEvents.length - 1]!.id : inv.eventCursor;

  const reconciledStatus =
    turn.state.status === "done"
      ? "completed"
      : turn.state.status === "paused"
        ? "paused"
        : turn.state.status === "running"
          ? "running"
          : "failed";

  await options.db
    .update(agentInvocations)
    .set({
      status: reconciledStatus,
      eventCursor: latestCursor,
      completedAt: reconciledStatus === "completed" || reconciledStatus === "failed" ? new Date() : inv.completedAt,
    })
    .where(eq(agentInvocations.id, inv.id));

  return {
    invocationId: inv.id,
    sessionId: inv.trueforgeSessionId,
    turnId: inv.turnId,
    reconciledStatus,
    newEventsCount: newEvents.length,
    latestCursor,
  };
}

/**
 * Validates and records a structured GENESIS feedback envelope.
 * Rejects direct specialist-to-specialist feedback (only GENESIS may review/route).
 */
export async function recordGenesisFeedbackDecision(options: {
  db: GenesisDb;
  userId: string;
  projectId: string;
  runId: string;
  envelope: FeedbackReviewEnvelope;
}): Promise<{ feedbackId: string; disposition: FeedbackReviewEnvelope["disposition"] }> {
  const parsed = FeedbackReviewEnvelopeSchema.safeParse(options.envelope);
  if (!parsed.success) {
    throw validationError("Invalid FeedbackReviewEnvelope.", parsed.error.issues);
  }
  if (parsed.data.reviewer_agent_id !== "GENESIS") {
    throw permissionDeniedError("Only GENESIS is permitted to issue specialist feedback.");
  }

  await resolveAndAuthorizeProjectAccess(options.db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "view_project",
  });

  await options.db.transaction(async (tx) => {
    await emitProjectEventTx(tx, {
      projectId: options.projectId,
      runId: options.runId,
      eventType: "validation.completed",
      idempotencyKey: `feedback:${parsed.data.feedback_id}:rev:${parsed.data.revision_attempt}`,
      payload: {
        feedback_id: parsed.data.feedback_id,
        reviewer: parsed.data.reviewer_agent_id,
        target_agent: parsed.data.target_agent_id,
        disposition: parsed.data.disposition,
        validation_status: parsed.data.validation_status,
        overall_severity: parsed.data.overall_severity,
        revision_attempt: parsed.data.revision_attempt,
        findings_count: parsed.data.findings.length,
      },
    });
  });

  return {
    feedbackId: parsed.data.feedback_id,
    disposition: parsed.data.disposition,
  };
}

export async function listGenesisAgentRegistry(db: GenesisDb) {
  const rows = await db
    .select()
    .from(agentRegistry)
    .orderBy(desc(agentRegistry.createdAt));

  return GENESIS_AGENT_LIST.map((spec) => {
    const row = rows.find((r) => r.canonicalAgentKey === spec.canonicalAgentKey);
    return {
      canonicalAgentKey: spec.canonicalAgentKey,
      trueforgeAgentName: spec.trueforgeAgentName,
      registeredInDb: Boolean(row),
      enabled: row?.enabled ?? false,
      trueforgeAgentId: row?.trueforgeAgentId ?? null,
      modelIdentifier: row?.modelIdentifier ?? spec.modelIdentifier,
      configVersion: row?.configVersion ?? spec.configVersion,
      metadata: row?.metadataJson ?? null,
    };
  });
}

export function createInvocationCorrelationId(): string {
  return crypto.randomUUID();
}
