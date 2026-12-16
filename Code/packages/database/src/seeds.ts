import { and, eq } from "drizzle-orm";
import type { GenesisDb } from "./client.js";
import { rolePermissions } from "./schema/collaboration.js";
import { memoryEmbeddingProfiles } from "./schema/orchestration.js";

export interface RolePermissionSeedRow {
  role: "owner" | "admin" | "researcher" | "viewer";
  permissionKey: string;
  allowed: boolean;
}

const ALL_PERMISSIONS = [
  "view_project",
  "upload_sources",
  "edit_research_prompt",
  "start_research_run",
  "view_outputs",
  "export_outputs",
  "manage_members",
  "approve_research_plan",
  "approve_methodology_change",
  "authorise_execution",
  "transfer_ownership",
  "delete_project",
] as const;

const DEFAULT_ROLE_ALLOW: Record<RolePermissionSeedRow["role"], ReadonlySet<string>> = {
  owner: new Set(ALL_PERMISSIONS),
  admin: new Set([
    "view_project",
    "upload_sources",
    "edit_research_prompt",
    "start_research_run",
    "view_outputs",
    "export_outputs",
    "manage_members",
  ]),
  researcher: new Set([
    "view_project",
    "upload_sources",
    "edit_research_prompt",
    "start_research_run",
    "view_outputs",
    "export_outputs",
  ]),
  viewer: new Set(["view_project", "view_outputs"]),
};

export const ROLE_PERMISSION_SEED_ROWS: RolePermissionSeedRow[] = (
  Object.keys(DEFAULT_ROLE_ALLOW) as Array<RolePermissionSeedRow["role"]>
).flatMap((role) =>
  ALL_PERMISSIONS.map((permissionKey) => ({
    role,
    permissionKey,
    allowed: DEFAULT_ROLE_ALLOW[role].has(permissionKey),
  })),
);

/**
 * Idempotently seeds default RBAC role permissions and the verified 1024-d
 * `qwen3-embedding:0.6b` embedding profile.
 */
export async function seedReferenceData(db: GenesisDb): Promise<void> {
  await db
    .insert(rolePermissions)
    .values(ROLE_PERMISSION_SEED_ROWS)
    .onConflictDoNothing({
      target: [rolePermissions.role, rolePermissions.permissionKey],
    });

  const existingProfile = await db
    .select({ id: memoryEmbeddingProfiles.id })
    .from(memoryEmbeddingProfiles)
    .where(
      and(
        eq(memoryEmbeddingProfiles.provider, "ollama"),
        eq(memoryEmbeddingProfiles.modelTag, "qwen3-embedding:0.6b"),
        eq(memoryEmbeddingProfiles.dimension, 1024),
      ),
    )
    .limit(1);

  if (existingProfile.length === 0) {
    await db.insert(memoryEmbeddingProfiles).values({
      provider: "ollama",
      modelTag: "qwen3-embedding:0.6b",
      dimension: 1024,
      distanceMetric: "cosine",
      modelRevision: "verified-live-2026-12-12",
      active: true,
    });
  }
}
