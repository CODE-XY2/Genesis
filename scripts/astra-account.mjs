#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { and, eq } from "drizzle-orm";
import {
  authAccount,
  authSession,
  authUser,
  projects,
  userProfiles,
} from "../packages/database/dist/index.js";
import { loadValidatedEnv } from "../apps/api/dist/config/env.js";
import { createStage2Runtime } from "../apps/api/dist/runtime.js";
import { registerUploadedArtifact } from "../apps/api/dist/services/artifacts.js";
import { createProjectWithOwner } from "../apps/api/dist/services/projects.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const CREDENTIAL_FILE = path.join(REPO_ROOT, ".genesis-astra.local");
export const ASTRA_EMAIL = "astra@genesis.local";
export const ASTRA_DISPLAY_NAME = "Astra";
export const DEMO_PROJECT_TITLE = "[Demo] Solar Collector Thermal Efficiency Analysis";

function generateStrongPassword() {
  return `Ast!${crypto.randomBytes(16).toString("base64url")}9`;
}

async function writeLocalCredentialFile(password) {
  const payload = [
    "# Genesis Research Lab — Local Astra Demonstration Researcher Credentials",
    "# Auto-generated locally. Git-ignored (.genesis-*.local). Never commit.",
    `ASTRA_DISPLAY_NAME=${ASTRA_DISPLAY_NAME}`,
    `ASTRA_EMAIL=${ASTRA_EMAIL}`,
    "ASTRA_ROLE=Researcher",
    `ASTRA_PASSWORD=${password}`,
    `UPDATED_AT=${new Date().toISOString()}`,
    "",
  ].join("\n");
  await fs.writeFile(CREDENTIAL_FILE, payload, { encoding: "utf8", mode: 0o600 });
  await fs.chmod(CREDENTIAL_FILE, 0o600).catch(() => undefined);
}

async function readLocalCredentialFile() {
  const raw = await fs.readFile(CREDENTIAL_FILE, "utf8");
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const idx = line.indexOf("=");
    out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return out;
}

async function hashWithBetterAuth(runtime, password) {
  const ctx = await runtime.auth.$context;
  if (ctx?.password?.hash) {
    return ctx.password.hash(password);
  }
  const mod = await import("better-auth/crypto");
  return mod.hashPassword(password);
}

export async function provisionAstraAccount({ resetPassword = false } = {}) {
  const env = loadValidatedEnv();
  const adminSet = new Set(
    (process.env.GENESIS_ADMIN_EMAILS ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  if (adminSet.has(ASTRA_EMAIL)) {
    throw new Error("Security invariant violation: Astra must never be listed in GENESIS_ADMIN_EMAILS.");
  }

  const runtime = createStage2Runtime(env);
  try {
    let existing = await runtime.db
      .select()
      .from(authUser)
      .where(eq(authUser.email, ASTRA_EMAIL))
      .limit(1);

    let password = null;
    try {
      const saved = await readLocalCredentialFile();
      if (saved.ASTRA_PASSWORD && saved.ASTRA_PASSWORD.length >= 12) {
        password = saved.ASTRA_PASSWORD;
      }
    } catch {
      // ignore missing file
    }

    let userId;
    if (existing.length === 0) {
      password = password ?? generateStrongPassword();
      const signUpRes = await runtime.auth.api.signUpEmail({
        body: {
          name: ASTRA_DISPLAY_NAME,
          email: ASTRA_EMAIL,
          password,
        },
        headers: new Headers({ origin: env.CORS_ORIGIN }),
      });
      userId = signUpRes.user.id;
      await runtime.db
        .update(authUser)
        .set({ emailVerified: true, name: ASTRA_DISPLAY_NAME })
        .where(eq(authUser.id, userId));
      await runtime.db
        .update(userProfiles)
        .set({ displayName: ASTRA_DISPLAY_NAME, accountStatus: "active" })
        .where(eq(userProfiles.userId, userId));
      await writeLocalCredentialFile(password);
    } else {
      userId = existing[0].id;
      if (resetPassword || !password) {
        password = generateStrongPassword();
        const hashed = await hashWithBetterAuth(runtime, password);
        await runtime.db
          .update(authAccount)
          .set({ password: hashed, updatedAt: new Date() })
          .where(and(eq(authAccount.userId, userId), eq(authAccount.providerId, "credential")));
        await runtime.db.delete(authSession).where(eq(authSession.userId, userId));
        await writeLocalCredentialFile(password);
      }
      await runtime.db
        .update(userProfiles)
        .set({ displayName: ASTRA_DISPLAY_NAME, accountStatus: "active" })
        .where(eq(userProfiles.userId, userId));
    }

    // Seed ONE clearly labeled [Demo] project for Astra if absent
    const existingDemo = await runtime.db
      .select()
      .from(projects)
      .where(and(eq(projects.ownerUserId, userId), eq(projects.title, DEMO_PROJECT_TITLE)))
      .limit(1);

    let demoProjectId = existingDemo[0]?.id;
    if (!demoProjectId) {
      const created = await createProjectWithOwner(runtime.db, {
        ownerUserId: userId,
        input: {
          title: DEMO_PROJECT_TITLE,
          description:
            "Synthetic demonstration workspace evaluating flat-plate solar collector thermal efficiency across irradiance curves.",
          research_domain: "solar-thermal-engineering",
          objective:
            "Evaluate solar thermal collector efficiency across 600–1000 W/m2 irradiance using reproducible Python simulations and statistical regression.",
          constraints_json: {
            ambient_temp_c: 25,
            wind_speed_ms: 1.5,
            demo_dataset: true,
          },
          desired_outcomes_json: [
            "Validated simulation dataset (simulation_metrics.json)",
            "Sensitivity & regression analysis",
            "Traceable research report",
          ],
          visibility: "private",
        },
      });
      demoProjectId = created.project.id;

      const sampleCsv = [
        "irradiance_wm2,fluid_inlet_temp_c,ambient_temp_c,measured_efficiency",
        "600,32.0,25.0,0.615",
        "700,34.5,25.0,0.642",
        "800,36.8,25.0,0.668",
        "900,39.0,25.0,0.691",
        "1000,41.2,25.0,0.714",
      ].join("\n");

      await registerUploadedArtifact(runtime.db, runtime.storage, {
        userId,
        projectId: demoProjectId,
        originalFilename: "demo_collector_observations.csv",
        claimedMime: "text/csv",
        data: Buffer.from(sampleCsv, "utf8"),
        category: "input",
        displayName: "[Demo] Synthetic Collector Measurements (CSV)",
        provenanceJson: { source: "demo-seed", synthetic: true },
        maxProjectStorageBytes: env.MAX_PROJECT_STORAGE_BYTES,
      });
    }

    return {
      userId,
      email: ASTRA_EMAIL,
      displayName: ASTRA_DISPLAY_NAME,
      role: "Researcher",
      demoProjectId,
      credentialFile: ".genesis-astra.local",
      passwordUpdated: resetPassword || existing.length === 0,
    };
  } finally {
    await runtime.shutdown();
  }
}

async function main() {
  const cmd = process.argv[2] || "provision";
  if (cmd === "provision") {
    const info = await provisionAstraAccount({ resetPassword: false });
    console.log(JSON.stringify(info, null, 2));
  } else if (cmd === "reset") {
    const info = await provisionAstraAccount({ resetPassword: true });
    console.log(JSON.stringify(info, null, 2));
  } else if (cmd === "show") {
    const creds = await readLocalCredentialFile().catch(() => null);
    if (!creds) {
      console.error("Astra credential file (.genesis-astra.local) not found. Run: node scripts/astra-account.mjs provision");
      process.exit(1);
    }
    console.log(JSON.stringify({
      email: creds.ASTRA_EMAIL,
      displayName: creds.ASTRA_DISPLAY_NAME,
      role: creds.ASTRA_ROLE,
      password: creds.ASTRA_PASSWORD,
      credentialFile: ".genesis-astra.local",
    }, null, 2));
  } else {
    console.error("Usage: node scripts/astra-account.mjs [provision|reset|show]");
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
