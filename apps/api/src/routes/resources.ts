import { Hono } from "hono";
import {
  CreateNoteResourceSchema,
  CreateUrlResourceSchema,
  PaginationQuerySchema,
  RegisterArtifactMetadataSchema,
} from "@genesis/contracts";
import { MAX_UPLOAD_FILE_BYTES } from "@genesis/shared";
import {
  payloadTooLargeError,
  validationError,
} from "../lib/errors.js";
import { getRequestId, jsonSuccess } from "../lib/responses.js";
import { parseJsonBody, parseQueryParams, parseUuidParam } from "../lib/validate.js";
import { getAuthenticatedActor } from "../middleware/auth.js";
import type { Stage2Runtime } from "../runtime.js";
import {
  appendArtifactVersion,
  deleteAuthorizedResource,
  downloadAuthorizedArtifact,
  getAuthorizedArtifactMetadata,
  getAuthorizedArtifactVersions,
  getResourceStatus,
  listAllAccessibleArtifacts,
  listProjectArtifacts,
  listProjectInputs,
  registerUploadedArtifact,
  registerUrlOrNoteInput,
  softDeleteAuthorizedArtifact,
} from "../services/artifacts.js";

function sanitizeArtifactView<T extends { storageKey: string }>(row: T) {
  // Never expose server filesystem/storage key structure directly if internal; expose opaque reference ID instead
  return {
    ...row,
    storageKey: `opaque://${row.storageKey}`,
  };
}

export function createResourceAndArtifactRoutes(runtime: Stage2Runtime): Hono {
  const router = new Hono();

  router.post("/projects/:id/resources", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const contentLength = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_FILE_BYTES + 65_536) {
      throw payloadTooLargeError(`Upload exceeds ${MAX_UPLOAD_FILE_BYTES} bytes maximum.`);
    }

    const body = await c.req.parseBody();
    const fileField = body.file;
    if (!(fileField instanceof File)) {
      throw validationError("Multipart upload requires a 'file' binary field.");
    }

    const metaParsed = RegisterArtifactMetadataSchema.safeParse({
      category: typeof body.category === "string" ? body.category : undefined,
      display_name: typeof body.display_name === "string" ? body.display_name : undefined,
    });
    if (!metaParsed.success) {
      throw validationError("Invalid artifact registration metadata.");
    }

    const buffer = Buffer.from(await fileField.arrayBuffer());
    const result = await registerUploadedArtifact(runtime.db, runtime.storage, {
      userId: actor.userId,
      projectId,
      originalFilename: fileField.name || "upload.bin",
      claimedMime: fileField.type || undefined,
      data: buffer,
      category: metaParsed.data.category,
      displayName: metaParsed.data.display_name,
      provenanceJson: metaParsed.data.provenance_json,
      requestId: getRequestId(c),
    });

    return jsonSuccess(
      c,
      {
        artifact: sanitizeArtifactView(result.artifact),
        version: sanitizeArtifactView(result.version),
        input: result.input,
      },
      201,
    );
  });

  router.post("/projects/:id/resources/url", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, CreateUrlResourceSchema);
    const created = await registerUrlOrNoteInput(runtime.db, {
      userId: actor.userId,
      projectId,
      inputType: input.input_type,
      displayName: input.display_name ?? input.url,
      sourceRef: input.url,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, created, 201);
  });

  router.post("/projects/:id/resources/note", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, CreateNoteResourceSchema);
    const created = await registerUrlOrNoteInput(runtime.db, {
      userId: actor.userId,
      projectId,
      inputType: "note",
      displayName: input.display_name,
      metadataJson: { content: input.content },
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, created, 201);
  });

  router.get("/projects/:id/resources", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const page = parseQueryParams(c, PaginationQuerySchema);
    const items = await listProjectInputs(runtime.db, {
      userId: actor.userId,
      projectId,
      ...page,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, { items, ...page });
  });

  router.get("/resources/:id/status", async (c) => {
    const actor = getAuthenticatedActor(c);
    const resourceId = parseUuidParam(c, "id");
    const row = await getResourceStatus(runtime.db, {
      userId: actor.userId,
      resourceId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, row);
  });

  router.delete("/resources/:id", async (c) => {
    const actor = getAuthenticatedActor(c);
    const resourceId = parseUuidParam(c, "id");
    const result = await deleteAuthorizedResource(runtime.db, runtime.storage, {
      userId: actor.userId,
      resourceId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, result);
  });

  router.get("/artifacts", async (c) => {
    const actor = getAuthenticatedActor(c);
    const page = parseQueryParams(c, PaginationQuerySchema);
    const category = c.req.query("category");
    const projectId = c.req.query("projectId");
    const q = c.req.query("q");
    const items = await listAllAccessibleArtifacts(runtime.db, {
      userId: actor.userId,
      category: category && category.length > 0 ? category : undefined,
      projectId: projectId && projectId.length > 0 ? projectId : undefined,
      q: q && q.length > 0 ? q : undefined,
      ...page,
    });
    return jsonSuccess(c, {
      items: items.map(sanitizeArtifactView),
      ...page,
    });
  });

  router.get("/projects/:id/artifacts", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const page = parseQueryParams(c, PaginationQuerySchema);
    const items = await listProjectArtifacts(runtime.db, {
      userId: actor.userId,
      projectId,
      ...page,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, {
      items: items.map(sanitizeArtifactView),
      ...page,
    });
  });

  router.post("/artifacts/:id/versions", async (c) => {
    const actor = getAuthenticatedActor(c);
    const artifactId = parseUuidParam(c, "id");
    const body = await c.req.parseBody();
    const fileField = body.file;
    if (!(fileField instanceof File)) {
      throw validationError("Multipart version upload requires a 'file' binary field.");
    }
    const buffer = Buffer.from(await fileField.arrayBuffer());
    const result = await appendArtifactVersion(runtime.db, runtime.storage, {
      userId: actor.userId,
      artifactId,
      originalFilename: fileField.name || "version.bin",
      claimedMime: fileField.type || undefined,
      data: buffer,
      requestId: getRequestId(c),
    });
    return jsonSuccess(
      c,
      {
        artifact: sanitizeArtifactView(result.artifact),
        version: sanitizeArtifactView(result.version),
      },
      201,
    );
  });

  router.get("/artifacts/:id", async (c) => {
    const actor = getAuthenticatedActor(c);
    const artifactId = parseUuidParam(c, "id");
    const row = await getAuthorizedArtifactMetadata(runtime.db, {
      userId: actor.userId,
      artifactId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, sanitizeArtifactView(row));
  });

  router.get("/artifacts/:id/versions", async (c) => {
    const actor = getAuthenticatedActor(c);
    const artifactId = parseUuidParam(c, "id");
    const rows = await getAuthorizedArtifactVersions(runtime.db, {
      userId: actor.userId,
      artifactId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, { items: rows.map(sanitizeArtifactView) });
  });

  router.get("/artifacts/:id/download", async (c) => {
    const actor = getAuthenticatedActor(c);
    const artifactId = parseUuidParam(c, "id");
    const { meta, data } = await downloadAuthorizedArtifact(runtime.db, runtime.storage, {
      userId: actor.userId,
      artifactId,
      mode: "download",
      requestId: getRequestId(c),
    });

    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        "content-type": meta.mimeType,
        "content-length": String(data.byteLength),
        "content-disposition": `attachment; filename="${meta.originalFilename}"`,
        "x-content-type-options": "nosniff",
        "x-genesis-artifact-sha256": meta.sha256,
      },
    });
  });

  router.get("/artifacts/:id/preview", async (c) => {
    const actor = getAuthenticatedActor(c);
    const artifactId = parseUuidParam(c, "id");
    const { meta, data } = await downloadAuthorizedArtifact(runtime.db, runtime.storage, {
      userId: actor.userId,
      artifactId,
      mode: "preview",
      requestId: getRequestId(c),
    });

    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        "content-type": meta.mimeType,
        "content-length": String(data.byteLength),
        "content-disposition": `inline; filename="${meta.originalFilename}"`,
        "x-content-type-options": "nosniff",
        "x-genesis-artifact-sha256": meta.sha256,
      },
    });
  });

  router.delete("/artifacts/:id", async (c) => {
    const actor = getAuthenticatedActor(c);
    const artifactId = parseUuidParam(c, "id");
    const result = await softDeleteAuthorizedArtifact(runtime.db, runtime.storage, {
      userId: actor.userId,
      artifactId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, result);
  });

  return router;
}
