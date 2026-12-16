import { Hono } from "hono";
import {
  CreateProjectSchema,
  PaginationQuerySchema,
  UpdateProjectSchema,
} from "@genesis/contracts";
import { getRequestId, jsonSuccess } from "../lib/responses.js";
import { parseJsonBody, parseQueryParams, parseUuidParam } from "../lib/validate.js";
import { getAuthenticatedActor } from "../middleware/auth.js";
import type { Stage2Runtime } from "../runtime.js";
import {
  archiveAuthorizedProject,
  createProjectWithOwner,
  getAuthorizedProject,
  listAccessibleProjects,
  listDiscoverableProjects,
  softDeleteAuthorizedProject,
  updateAuthorizedProject,
} from "../services/projects.js";

export function createProjectRoutes(runtime: Stage2Runtime): Hono {
  const router = new Hono();

  // Discover endpoint MUST appear before /:id so "discover" does not capture as :id
  router.get("/discover", async (c) => {
    const page = parseQueryParams(c, PaginationQuerySchema);
    const items = await listDiscoverableProjects(runtime.db, page);
    return jsonSuccess(c, { items, ...page });
  });

  router.post("/", async (c) => {
    const actor = getAuthenticatedActor(c);
    const input = await parseJsonBody(c, CreateProjectSchema);
    const created = await createProjectWithOwner(runtime.db, {
      ownerUserId: actor.userId,
      requestId: getRequestId(c),
      input,
    });
    return jsonSuccess(c, created, 201);
  });

  router.get("/", async (c) => {
    const actor = getAuthenticatedActor(c);
    const page = parseQueryParams(c, PaginationQuerySchema);
    const items = await listAccessibleProjects(runtime.db, actor.userId, page);
    return jsonSuccess(c, { items, ...page });
  });

  router.get("/:id", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const result = await getAuthorizedProject(runtime.db, {
      userId: actor.userId,
      projectId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, result);
  });

  router.patch("/:id", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const input = await parseJsonBody(c, UpdateProjectSchema);
    const updated = await updateAuthorizedProject(runtime.db, {
      userId: actor.userId,
      projectId,
      requestId: getRequestId(c),
      input,
    });
    return jsonSuccess(c, updated);
  });

  router.post("/:id/archive", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const updated = await archiveAuthorizedProject(runtime.db, {
      userId: actor.userId,
      projectId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, updated);
  });

  router.delete("/:id", async (c) => {
    const actor = getAuthenticatedActor(c);
    const projectId = parseUuidParam(c, "id");
    const updated = await softDeleteAuthorizedProject(runtime.db, {
      userId: actor.userId,
      projectId,
      requestId: getRequestId(c),
    });
    return jsonSuccess(c, updated);
  });

  return router;
}
