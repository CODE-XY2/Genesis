import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { eq } from "drizzle-orm";
import {
  authAccount,
  authSession,
  authUser,
  authVerification,
  userPreferences,
  userProfiles,
  type GenesisDb,
} from "@genesis/database";
import type { AppEnvConfig } from "../config/env.js";
import { recordAuditEvent } from "../services/audit.js";

export async function ensureUserProfileAndPreferences(
  db: GenesisDb,
  userId: string,
  displayName?: string | null,
): Promise<void> {
  const existingProfile = await db
    .select({ userId: userProfiles.userId })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);

  if (existingProfile.length === 0) {
    await db
      .insert(userProfiles)
      .values({
        userId,
        displayName: displayName ?? null,
        accountStatus: "active",
      })
      .onConflictDoNothing({ target: userProfiles.userId });
  }

  await db
    .insert(userPreferences)
    .values({
      userId,
      theme: "system",
      reduceMotion: false,
      workspaceDensity: "comfortable",
    })
    .onConflictDoNothing({ target: userPreferences.userId });
}

export function createAuthInstance(db: GenesisDb, env: AppEnvConfig) {
  const useHttpsCookies = env.BETTER_AUTH_URL.startsWith("https://");
  const trustedOrigins = Array.from(
    new Set([env.CORS_ORIGIN, env.BETTER_AUTH_URL, "http://127.0.0.1:3000", "http://localhost:3000"]),
  );

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    trustedOrigins,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: authUser,
        session: authSession,
        account: authAccount,
        verification: authVerification,
      },
      camelCase: false,
    }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: {
        enabled: false,
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: env.NODE_ENV === "test" ? 1000 : 60,
      customRules: {
        "/sign-up/email": {
          window: 10,
          max: env.NODE_ENV === "test" ? 200 : 10,
        },
        "/sign-in/email": {
          window: 10,
          max: env.NODE_ENV === "test" ? 200 : 20,
        },
      },
    },
    advanced: {
      useSecureCookies: useHttpsCookies,
      ipAddress: {
        ipAddressHeaders: ["x-forwarded-for", "x-real-ip"],
      },
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await ensureUserProfileAndPreferences(db, user.id, user.name);
            await recordAuditEvent(db, {
              actorUserId: user.id,
              category: "auth",
              action: "user.registered",
              targetType: "user",
              targetId: user.id,
              decision: "allow",
            });
          },
        },
      },
      session: {
        create: {
          after: async (session) => {
            await recordAuditEvent(db, {
              actorUserId: session.userId,
              category: "auth",
              action: "session.created",
              targetType: "session",
              targetId: session.id,
              decision: "allow",
            });
          },
        },
      },
    },
  });
}

export type GenesisAuth = ReturnType<typeof createAuthInstance>;
