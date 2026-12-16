import { Hono } from "hono";
import {
  PaginationQuerySchema,
  UpdatePreferencesSchema,
  UpdateProfileSchema,
} from "@genesis/contracts";
import { authUser, userPreferences, userProfiles } from "@genesis/database";
import { eq } from "drizzle-orm";
import { ensureUserProfileAndPreferences } from "../auth/better-auth.js";
import { jsonSuccess } from "../lib/responses.js";
import { parseJsonBody, parseQueryParams } from "../lib/validate.js";
import { getAuthenticatedActor } from "../middleware/auth.js";
import type { Stage2Runtime } from "../runtime.js";
import { listAccessibleProjects } from "../services/projects.js";

export function createMeRoutes(runtime: Stage2Runtime): Hono {
  const router = new Hono();

  router.get("/", async (c) => {
    const actor = getAuthenticatedActor(c);
    await ensureUserProfileAndPreferences(runtime.db, actor.userId, actor.name);

    const [userRow] = await runtime.db
      .select({
        id: authUser.id,
        name: authUser.name,
        email: authUser.email,
        emailVerified: authUser.emailVerified,
        image: authUser.image,
      })
      .from(authUser)
      .where(eq(authUser.id, actor.userId))
      .limit(1);

    const [profile] = await runtime.db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.userId, actor.userId))
      .limit(1);

    const [preferences] = await runtime.db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, actor.userId))
      .limit(1);

    return jsonSuccess(c, {
      user: userRow,
      profile,
      preferences,
    });
  });

  router.patch("/", async (c) => {
    const actor = getAuthenticatedActor(c);
    const input = await parseJsonBody(c, UpdateProfileSchema);
    await ensureUserProfileAndPreferences(runtime.db, actor.userId, actor.name);

    const [updated] = await runtime.db
      .update(userProfiles)
      .set({
        ...(input.display_name !== undefined ? { displayName: input.display_name } : {}),
        ...(input.avatar_url !== undefined ? { avatarUrl: input.avatar_url } : {}),
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
        updatedAt: new Date(),
      })
      .where(eq(userProfiles.userId, actor.userId))
      .returning();

    return jsonSuccess(c, updated);
  });

  router.patch("/profile", async (c) => {
    const actor = getAuthenticatedActor(c);
    const input = await parseJsonBody(c, UpdateProfileSchema);
    await ensureUserProfileAndPreferences(runtime.db, actor.userId, actor.name);

    const [updated] = await runtime.db
      .update(userProfiles)
      .set({
        ...(input.display_name !== undefined ? { displayName: input.display_name } : {}),
        ...(input.avatar_url !== undefined ? { avatarUrl: input.avatar_url } : {}),
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
        updatedAt: new Date(),
      })
      .where(eq(userProfiles.userId, actor.userId))
      .returning();

    return jsonSuccess(c, updated);
  });

  router.patch("/preferences", async (c) => {
    const actor = getAuthenticatedActor(c);
    const input = await parseJsonBody(c, UpdatePreferencesSchema);
    await ensureUserProfileAndPreferences(runtime.db, actor.userId, actor.name);

    const [updated] = await runtime.db
      .update(userPreferences)
      .set({
        ...(input.theme !== undefined ? { theme: input.theme } : {}),
        ...(input.reduce_motion !== undefined ? { reduceMotion: input.reduce_motion } : {}),
        ...(input.workspace_density !== undefined ? { workspaceDensity: input.workspace_density } : {}),
        ...(input.saved_layout_json !== undefined ? { savedLayoutJson: input.saved_layout_json } : {}),
        ...(input.notification_settings_json !== undefined
          ? { notificationSettingsJson: input.notification_settings_json }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(userPreferences.userId, actor.userId))
      .returning();

    return jsonSuccess(c, updated);
  });

  router.get("/projects", async (c) => {
    const actor = getAuthenticatedActor(c);
    const page = parseQueryParams(c, PaginationQuerySchema);
    const rows = await listAccessibleProjects(runtime.db, actor.userId, page);
    return jsonSuccess(c, { items: rows, ...page });
  });

  return router;
}
