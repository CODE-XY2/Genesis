import {
  approvalAuditRecords,
  auditEvents,
  type GenesisDb,
  type GenesisTx,
} from "@genesis/database";
import { redactSecrets } from "@genesis/shared";

export type DbOrTx = GenesisDb | GenesisTx;

export interface AuditEventInput {
  actorUserId?: string | null;
  projectId?: string | null;
  category:
    | "auth"
    | "rbac"
    | "membership"
    | "access_request"
    | "approval"
    | "artifact"
    | "ownership"
    | "knowledge"
    | "source_discovery"
    | "system";
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  decision: "allow" | "deny" | "info";
  requestId?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditEvent(
  executor: DbOrTx,
  input: AuditEventInput,
): Promise<void> {
  await executor.insert(auditEvents).values({
    actorUserId: input.actorUserId ?? null,
    projectId: input.projectId ?? null,
    category: input.category,
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    decision: input.decision,
    requestId: input.requestId ?? null,
    metadataJson: redactSecrets(input.metadata ?? {}),
  });
}

export async function recordApprovalAudit(
  executor: DbOrTx,
  input: {
    projectId: string;
    runId?: string | null;
    interactionId?: string | null;
    approvalKind: string;
    actorUserId: string;
    decision: string;
    rationale?: string | null;
  },
): Promise<void> {
  await executor.insert(approvalAuditRecords).values({
    projectId: input.projectId,
    runId: input.runId ?? null,
    interactionId: input.interactionId ?? null,
    approvalKind: input.approvalKind,
    actorUserId: input.actorUserId,
    decision: input.decision,
    rationale: input.rationale ?? null,
  });
}
