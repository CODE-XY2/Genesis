import type { Context, MiddlewareHandler } from "hono";
import { eq } from "drizzle-orm";
import { userProfiles, type GenesisDb } from "@genesis/database";
import type { GenesisAuth } from "../auth/better-auth.js";
import { unauthenticatedError } from "../lib/errors.js";

export interface AuthenticatedActor {
  userId: string;
  email: string;
  name: string;
  sessionId: string;
}

export function getAuthenticatedActor(c: Context): AuthenticatedActor {
  const actor = c.get("authActor") as AuthenticatedActor | undefined;
  if (!actor) {
    throw unauthenticatedError();
  }
  return actor;
}

export function createRequireAuthMiddleware(
  auth: GenesisAuth,
  db: GenesisDb,
): MiddlewareHandler {
  return async (c, next) => {
    const sessionData = await auth.api.getSession({
      headers: c.req.raw.headers,
    });

    if (!sessionData || !sessionData.user || !sessionData.session) {
      throw unauthenticatedError();
    }

    const profileRows = await db
      .select({ accountStatus: userProfiles.accountStatus })
      .from(userProfiles)
      .where(eq(userProfiles.userId, sessionData.user.id))
      .limit(1);

    if (profileRows[0] && profileRows[0].accountStatus !== "active") {
      throw unauthenticatedError("User account is not active.");
    }

    const actor: AuthenticatedActor = {
      userId: sessionData.user.id,
      email: sessionData.user.email,
      name: sessionData.user.name,
      sessionId: sessionData.session.id,
    };
    c.set("authActor", actor);
    await next();
  };
}
