import crypto from "node:crypto";
import type { ArtifactCategory } from "@genesis/contracts";
import {
  artifactVersions,
  artifacts,
  projectMemberships,
  projects,
  researchInputs,
  type GenesisDb,
} from "@genesis/database";
import {
  MAX_UPLOAD_FILE_BYTES,
  buildProjectScopedStorageKey,
  sanitizeClientFilename,
} from "@genesis/shared";
import { and, desc, eq, ilike, isNull, ne, sql } from "drizzle-orm";
import { emitProjectEventTx } from "../events/outbox.js";
import {
  notFoundError,
  payloadTooLargeError,
  unprocessableError,
  validationError,
} from "../lib/errors.js";
import { inspectUploadedFile } from "../storage/mime-check.js";
import type { ArtifactStorageAdapter } from "../storage/types.js";
import { recordAuditEvent } from "./audit.js";
import { resolveAndAuthorizeProjectAccess, withAuthorizedProjectTx } from "./rbac.js";
import { assertSafePublicUrl } from "./ssrf-fetch.js";

const DEFAULT_PROJECT_STORAGE_QUOTA_BYTES = 1_073_741_824;

export async function registerUploadedArtifact(
  db: GenesisDb,
  storage: ArtifactStorageAdapter,
  options: {
    userId: string;
    projectId: string;
    originalFilename: string;
    claimedMime?: string;
    data: Buffer;
    category: ArtifactCategory;
    displayName?: string;
    provenanceJson?: Record<string, unknown>;
    maxProjectStorageBytes?: number;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "upload_sources",
    requestId: options.requestId,
  });

  if (options.data.byteLength > MAX_UPLOAD_FILE_BYTES) {
    throw payloadTooLargeError(`Uploaded file exceeds ${MAX_UPLOAD_FILE_BYTES} bytes limit.`);
  }

  const quotaLimit = options.maxProjectStorageBytes ?? DEFAULT_PROJECT_STORAGE_QUOTA_BYTES;
  const usageRows = await db
    .select({
      usedBytes: sql<number>`COALESCE(SUM(${artifacts.sizeBytes}), 0)::bigint`,
    })
    .from(artifacts)
    .where(and(eq(artifacts.researchId, options.projectId), isNull(artifacts.deletedAt)));
  const currentUsed = Number(usageRows[0]?.usedBytes ?? 0);
  if (currentUsed + options.data.byteLength > quotaLimit) {
    throw payloadTooLargeError(
      `Project disk quota (${quotaLimit} bytes) exceeded: currently using ${currentUsed} bytes.`,
    );
  }

  const safeFilename = sanitizeClientFilename(options.originalFilename);
  const inspection = inspectUploadedFile(options.data, safeFilename, options.claimedMime);
  const initialStatus =
    inspection.disposition === "quarantined"
      ? "quarantined"
      : inspection.disposition === "unsupported"
        ? "unsupported"
        : "uploaded";

  const artifactId = crypto.randomUUID();
  const storageKey = buildProjectScopedStorageKey(
    options.projectId,
    options.category,
    artifactId,
    1,
  );

  const stored = await storage.putObject(storageKey, options.data);

  try {
    return await db.transaction(async (tx) => {
      const [artifact] = await tx
        .insert(artifacts)
        .values({
          id: artifactId,
          researchId: options.projectId,
          createdBy: options.userId,
          category: options.category,
          originalFilename: safeFilename,
          mimeType: inspection.verifiedMime,
          sizeBytes: stored.sizeBytes,
          sha256: stored.sha256,
          storageKey: stored.storageKey,
          currentVersion: 1,
          processingStatus: initialStatus,
          quarantineReason: inspection.quarantineReason ?? null,
          processingError: inspection.warning ?? null,
          provenanceJson: {
            ...(options.provenanceJson ?? {}),
            claimed_mime: inspection.claimedMime ?? null,
            verified_mime: inspection.verifiedMime,
            disposition: inspection.disposition,
          },
        })
        .returning();

      const [version] = await tx
        .insert(artifactVersions)
        .values({
          artifactId,
          researchId: options.projectId,
          versionNo: 1,
          storageKey: stored.storageKey,
          originalFilename: safeFilename,
          mimeType: inspection.verifiedMime,
          sizeBytes: stored.sizeBytes,
          sha256: stored.sha256,
          createdBy: options.userId,
        })
        .returning();

      const [inputRow] = await tx
        .insert(researchInputs)
        .values({
          researchId: options.projectId,
          artifactId,
          inputType: "file",
          displayName: options.displayName ?? safeFilename,
          processingStatus: initialStatus,
          metadataJson: {
            mime_type: inspection.verifiedMime,
            size_bytes: stored.sizeBytes,
            quarantine_reason: inspection.quarantineReason ?? null,
            warning: inspection.warning ?? null,
          },
          addedBy: options.userId,
        })
        .returning();

      await emitProjectEventTx(tx, {
        projectId: options.projectId,
        eventType: "artifact.created",
        idempotencyKey: `artifact-created-${artifactId}-v1`,
        payload: {
          artifact_id: artifactId,
          category: options.category,
          filename: safeFilename,
          version: 1,
          size_bytes: stored.sizeBytes,
          sha256: stored.sha256,
        },
      });

      await recordAuditEvent(tx, {
        actorUserId: options.userId,
        projectId: options.projectId,
        category: "artifact",
        action: "artifact.uploaded",
        targetType: "artifact",
        targetId: artifactId,
        decision: "allow",
        requestId: options.requestId,
        metadata: { filename: safeFilename, size_bytes: stored.sizeBytes },
      });

      return { artifact: artifact!, version: version!, input: inputRow! };
    });
  } catch (err) {
    // Prevent orphan files on disk if DB transaction fails
    await storage.deleteObject(stored.storageKey).catch(() => undefined);
    throw err;
  }
}

export async function appendArtifactVersion(
  db: GenesisDb,
  storage: ArtifactStorageAdapter,
  options: {
    userId: string;
    artifactId: string;
    originalFilename: string;
    claimedMime?: string;
    data: Buffer;
    requestId?: string;
  },
) {
  const existingRows = await db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, options.artifactId), isNull(artifacts.deletedAt)))
    .limit(1);

  const existing = existingRows[0];
  if (!existing) throw notFoundError("Artifact not found.");

  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: existing.researchId,
    requiredPermission: "upload_sources",
    requestId: options.requestId,
  });

  const nextVersion = existing.currentVersion + 1;
  const safeFilename = sanitizeClientFilename(options.originalFilename);
  const inspection = inspectUploadedFile(options.data, safeFilename, options.claimedMime);
  const nextStatus =
    inspection.disposition === "quarantined"
      ? "quarantined"
      : inspection.disposition === "unsupported"
        ? "unsupported"
        : "uploaded";
  const storageKey = buildProjectScopedStorageKey(
    existing.researchId,
    existing.category,
    existing.id,
    nextVersion,
  );
  const stored = await storage.putObject(storageKey, options.data);

  try {
    return await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(artifacts)
        .set({
          originalFilename: safeFilename,
          mimeType: inspection.verifiedMime,
          sizeBytes: stored.sizeBytes,
          sha256: stored.sha256,
          storageKey: stored.storageKey,
          currentVersion: nextVersion,
          processingStatus: nextStatus,
          quarantineReason: inspection.quarantineReason ?? null,
          processingError: inspection.warning ?? null,
          updatedAt: new Date(),
        })
        .where(eq(artifacts.id, existing.id))
        .returning();

      const [version] = await tx
        .insert(artifactVersions)
        .values({
          artifactId: existing.id,
          researchId: existing.researchId,
          versionNo: nextVersion,
          storageKey: stored.storageKey,
          originalFilename: safeFilename,
          mimeType: inspection.verifiedMime,
          sizeBytes: stored.sizeBytes,
          sha256: stored.sha256,
          createdBy: options.userId,
        })
        .returning();

      await emitProjectEventTx(tx, {
        projectId: existing.researchId,
        eventType: "artifact.updated",
        idempotencyKey: `artifact-updated-${existing.id}-v${nextVersion}`,
        payload: {
          artifact_id: existing.id,
          filename: safeFilename,
          version: nextVersion,
          size_bytes: stored.sizeBytes,
          sha256: stored.sha256,
        },
      });

      return { artifact: updated!, version: version! };
    });
  } catch (err) {
    await storage.deleteObject(stored.storageKey).catch(() => undefined);
    throw err;
  }
}

export async function listProjectArtifacts(
  db: GenesisDb,
  options: { userId: string; projectId: string; limit: number; offset: number; requestId?: string },
) {
  return withAuthorizedProjectTx(
    db,
    { userId: options.userId, projectId: options.projectId, requiredPermission: "view_outputs", requestId: options.requestId },
    async (tx) =>
      tx
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.researchId, options.projectId), isNull(artifacts.deletedAt)))
        .orderBy(desc(artifacts.createdAt))
        .limit(options.limit)
        .offset(options.offset),
  );
}

export async function getAuthorizedArtifactMetadata(
  db: GenesisDb,
  options: { userId: string; artifactId: string; requestId?: string },
) {
  const rows = await db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, options.artifactId), isNull(artifacts.deletedAt)))
    .limit(1);

  const row = rows[0];
  if (!row) throw notFoundError("Artifact not found.");

  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: row.researchId,
    requiredPermission: "view_outputs",
    requestId: options.requestId,
  });

  return row;
}

export async function getAuthorizedArtifactVersions(
  db: GenesisDb,
  options: { userId: string; artifactId: string; requestId?: string },
) {
  const meta = await getAuthorizedArtifactMetadata(db, options);
  return db
    .select()
    .from(artifactVersions)
    .where(eq(artifactVersions.artifactId, meta.id))
    .orderBy(desc(artifactVersions.versionNo));
}

export async function downloadAuthorizedArtifact(
  db: GenesisDb,
  storage: ArtifactStorageAdapter,
  options: { userId: string; artifactId: string; mode: "download" | "preview"; requestId?: string },
) {
  const rows = await db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, options.artifactId), isNull(artifacts.deletedAt)))
    .limit(1);

  const meta = rows[0];
  if (!meta) throw notFoundError("Artifact not found.");

  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: meta.researchId,
    requiredPermission: options.mode === "download" ? "export_outputs" : "view_outputs",
    requestId: options.requestId,
  });

  if (options.mode === "preview" && meta.processingStatus === "quarantined") {
    throw unprocessableError(
      meta.quarantineReason ?? "Inline preview blocked because artifact is quarantined.",
    );
  }

  const data = await storage.readObject(meta.storageKey);
  return { meta, data };
}

export async function softDeleteAuthorizedArtifact(
  db: GenesisDb,
  storage: ArtifactStorageAdapter,
  options: { userId: string; artifactId: string; requestId?: string },
) {
  const rows = await db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, options.artifactId), isNull(artifacts.deletedAt)))
    .limit(1);

  const meta = rows[0];
  if (!meta) throw notFoundError("Artifact not found.");

  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: meta.researchId,
    requiredPermission: "upload_sources",
    requestId: options.requestId,
  });

  const versions = await db
    .select({ storageKey: artifactVersions.storageKey })
    .from(artifactVersions)
    .where(eq(artifactVersions.artifactId, meta.id));

  await db.transaction(async (tx) => {
    await tx
      .update(artifacts)
      .set({ processingStatus: "deleted", deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(artifacts.id, meta.id));

    await recordAuditEvent(tx, {
      actorUserId: options.userId,
      projectId: meta.researchId,
      category: "artifact",
      action: "artifact.deleted",
      targetType: "artifact",
      targetId: meta.id,
      decision: "allow",
      requestId: options.requestId,
    });
  });

  for (const v of versions) {
    await storage.deleteObject(v.storageKey).catch(() => undefined);
  }
  return { deleted: true, artifactId: meta.id };
}

export async function registerUrlOrNoteInput(
  db: GenesisDb,
  options: {
    userId: string;
    projectId: string;
    inputType: "url" | "youtube" | "note";
    displayName: string;
    sourceRef?: string;
    metadataJson?: Record<string, unknown>;
    requestId?: string;
  },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "upload_sources",
    requestId: options.requestId,
  });

  if (options.inputType !== "note" && options.sourceRef) {
    await assertSafePublicUrl(options.sourceRef);
  }

  const [created] = await db
    .insert(researchInputs)
    .values({
      researchId: options.projectId,
      inputType: options.inputType,
      sourceRef: options.sourceRef ?? null,
      displayName: options.displayName,
      processingStatus: "registered",
      metadataJson: options.metadataJson ?? {},
      addedBy: options.userId,
    })
    .returning();

  return created!;
}

export async function listProjectInputs(
  db: GenesisDb,
  options: { userId: string; projectId: string; limit: number; offset: number; requestId?: string },
) {
  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: options.projectId,
    requiredPermission: "view_project",
    requestId: options.requestId,
  });

  return db
    .select()
    .from(researchInputs)
    .where(eq(researchInputs.researchId, options.projectId))
    .orderBy(desc(researchInputs.createdAt))
    .limit(options.limit)
    .offset(options.offset);
}

export async function getResourceStatus(
  db: GenesisDb,
  options: { userId: string; resourceId: string; requestId?: string },
) {
  const rows = await db
    .select()
    .from(researchInputs)
    .where(eq(researchInputs.id, options.resourceId))
    .limit(1);

  const row = rows[0];
  if (!row) throw notFoundError("Resource not found.");

  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: row.researchId,
    requiredPermission: "view_project",
    requestId: options.requestId,
  });

  return row;
}

export async function listAllAccessibleArtifacts(
  db: GenesisDb,
  options: {
    userId: string;
    category?: string;
    projectId?: string;
    q?: string;
    limit: number;
    offset: number;
  },
) {
  const conditions = [
    eq(projectMemberships.userId, options.userId),
    eq(projectMemberships.status, "active"),
    ne(projects.status, "soft_deleted"),
    isNull(artifacts.deletedAt),
  ];
  if (options.category) {
    conditions.push(eq(artifacts.category, options.category));
  }
  if (options.projectId) {
    conditions.push(eq(artifacts.researchId, options.projectId));
  }
  if (options.q && options.q.trim() !== "") {
    conditions.push(ilike(artifacts.originalFilename, `%${options.q.trim()}%`));
  }

  const rows = await db
    .select({
      artifact: artifacts,
      projectTitle: projects.title,
    })
    .from(artifacts)
    .innerJoin(projects, eq(artifacts.researchId, projects.id))
    .innerJoin(projectMemberships, eq(projectMemberships.projectId, projects.id))
    .where(and(...conditions))
    .orderBy(desc(artifacts.createdAt))
    .limit(options.limit)
    .offset(options.offset);

  return rows.map((r) => ({
    ...r.artifact,
    projectTitle: r.projectTitle,
  }));
}

export async function deleteAuthorizedResource(
  db: GenesisDb,
  storage: ArtifactStorageAdapter,
  options: { userId: string; resourceId: string; requestId?: string },
) {
  const rows = await db
    .select()
    .from(researchInputs)
    .where(eq(researchInputs.id, options.resourceId))
    .limit(1);

  const row = rows[0];
  if (!row) throw notFoundError("Resource not found.");

  await resolveAndAuthorizeProjectAccess(db, {
    userId: options.userId,
    projectId: row.researchId,
    requiredPermission: "upload_sources",
    requestId: options.requestId,
  });

  await db.delete(researchInputs).where(eq(researchInputs.id, row.id));

  if (row.artifactId) {
    const linked = await db
      .select({ id: artifacts.id })
      .from(artifacts)
      .where(and(eq(artifacts.id, row.artifactId), isNull(artifacts.deletedAt)))
      .limit(1);
    if (linked[0]) {
      await softDeleteAuthorizedArtifact(db, storage, {
        userId: options.userId,
        artifactId: linked[0].id,
        requestId: options.requestId,
      });
    }
  }

  return { deleted: true, resourceId: row.id };
}
