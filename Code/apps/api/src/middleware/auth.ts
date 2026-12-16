import type { Context, MiddlewareHandler } from "hono";
import { eq } from "drizzle-orm";
import { userProfiles, type GenesisDb } from "@genesis/database";
import type { GenesisAuth } from "../auth/better-auth.js";
import {
  permissionDeniedError,
  unauthenticatedError,
} from "../lib/errors.js";

export interface AuthenticatedActor {
  userId: string;
  email: string;
  name: string;
  sessionId: string;
  isSystemAdmin: boolean;
}

function resolveSystemAdminSet(): Set<string> {
  const raw = process.env.GENESIS_ADMIN_EMAILS ?? "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes("@")),
  );
}

export function getAuthenticatedActor(c: Context): AuthenticatedActor {
  const actor = c.get("authActor") as AuthenticatedActor | undefined;
  if (!actor) {
    throw unauthenticatedError();
  }
  return actor;
}

export function createRequireSystemAdminMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    const actor = getAuthenticatedActor(c);
    if (!actor.isSystemAdmin) {
      throw permissionDeniedError("Administrator privileges required.");
    }
    await next();
  };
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

    const adminEmails = resolveSystemAdminSet();
    const actor: AuthenticatedActor = {
      userId: sessionData.user.id,
      email: sessionData.user.email,
      name: sessionData.user.name,
      sessionId: sessionData.session.id,
      isSystemAdmin: adminEmails.has(sessionData.user.email.toLowerCase()),
    };
    c.set("authActor", actor);
    await next();
  };
}
