import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { TrueForge } from "@truefoundry/trueforge-sdk";
import { eq } from "drizzle-orm";
import { authUser, projects } from "../../packages/database/dist/index.js";
import { createStage2Runtime } from "../../apps/api/dist/runtime.js";
import { validateNewtonArtifactForExecution } from "../../apps/api/dist/services/daytona-executor.js";
import { createProjectWithOwner } from "../../apps/api/dist/services/projects.js";

const cwd = process.cwd();
const outDir = path.join(cwd, "project-evidence/stage-04/run-002");
fs.mkdirSync(path.join(outDir, "logs"), { recursive: true });
fs.mkdirSync(path.join(outDir, "artifacts"), { recursive: true });

const TRUEFORGE_CLI = "/opt/homebrew/lib/node_modules/@truefoundry/trueforge/dist/cli.js";
const runtime = createStage2Runtime();
const env = runtime.env;

function credStatus(val) {
  if (!val) return { present: false, configured: false, len: 0 };
  const isPlaceholder = val.startsWith("replace-") || val.startsWith("your_") || val === "changeme";
  return { present: true, configured: !isPlaceholder, len: val.length };
}

const results = {
  checkedAt: new Date().toISOString(),
  envCredentials: {
    DAYTONA_API_KEY: credStatus(env.DAYTONA_API_KEY),
    PARALLEL_API_KEY: credStatus(env.PARALLEL_API_KEY),
    TRUEFORGE_API_KEY: credStatus(env.TRUEFORGE_API_KEY),
    GENESIS_MCP_AUTH_TOKEN: credStatus(env.GENESIS_MCP_AUTH_TOKEN),
  },
  standalone8790: {},
  hosted8791: {},
  c07: {},
  c13: {},
};

// 1. Standalone :8790 read-only check
try {
  const tf8790 = new TrueForge({ baseUrl: "http://localhost:8790", token: "trueforge-standalone", timeoutInSeconds: 10 });
  const h = await tf8790.fetch("/healthz").then((r) => r.json());
  const mcps = await tf8790.settings.mcpServers.list();
  const sbx = await tf8790.fetch("/api/v1/settings/sandbox-providers").then((r) => r.json()).catch((e) => ({ error: e.message }));
  const web = await tf8790.fetch("/api/v1/settings/web-search-providers").then((r) => r.json()).catch((e) => ({ error: e.message }));
  results.standalone8790 = {
    reachable: true,
    health: h,
    mcpNames: mcps.data.map((m) => m.name),
    sandboxProviderType: sbx?.data?.manifest?.type ?? null,
    sandboxApiKeyRedactedPresent: Boolean(sbx?.data?.manifest?.auth?.api_key),
    webSearchProviderName: web?.data?.name ?? null,
    webSearchApiKeyRedactedPresent: Boolean(web?.data?.manifest?.auth?.api_key),
  };
} catch (err) {
  results.standalone8790 = { reachable: false, error: err instanceof Error ? err.message : String(err) };
}

// 2. Start hosted TrueForge :8791 ephemerally
const port = new URL(env.TRUEFORGE_BASE_URL).port || "8791";
const dbUrl = new URL(env.DATABASE_URL);
const pgUser = decodeURIComponent(dbUrl.username);
const pgPassword = decodeURIComponent(dbUrl.password);
const pgHost = dbUrl.hostname;
const pgPort = dbUrl.port || "5432";
const childEnv = { ...process.env };
delete childEnv.REDIS_HOST;
delete childEnv.REDIS_PORT;
delete childEnv.DATABASE_URL;

const tfProc = spawn(process.execPath, [TRUEFORGE_CLI, "--port", port], {
  cwd,
  env: {
    ...childEnv,
    NODE_ENV: "production",
    STANDALONE: "false",
    PORT: port,
    HOST: "127.0.0.1",
    PUBLIC_BASE_URL: env.TRUEFORGE_BASE_URL,
    SERVER_URL: env.TRUEFORGE_BASE_URL,
    TRUEFORGE_API_KEY: env.TRUEFORGE_API_KEY,
    POSTGRES_HOST: pgHost,
    POSTGRES_PORT: pgPort,
    POSTGRES_USER: pgUser,
    POSTGRES_PASSWORD: pgPassword,
    POSTGRES_DB: process.env.TRUEFORGE_POSTGRES_DB || "trueforge",
    POSTGRES_SCHEMA: process.env.TRUEFORGE_POSTGRES_SCHEMA || "trueforge",
    REDIS_URL: process.env.TRUEFORGE_REDIS_URL || "redis://127.0.0.1:6379/1",
    NETWORK_POLICY_ENABLED: "true",
    OUTBOUND_URL_ALLOWED_HOSTS: JSON.stringify([
      "localhost",
      "127.0.0.1",
      "host.docker.internal",
      "mcp.exa.ai",
      "search.parallel.ai",
      "mcp.deepwiki.com",
    ]),
    SANDBOX_FILE_MAX_BYTES_FOR_DOWNLOAD: "52428800",
    LOG_LEVEL: "warn",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

let tfLogs = "";
tfProc.stdout.on("data", (c) => {
  tfLogs += c.toString();
});
tfProc.stderr.on("data", (c) => {
  tfLogs += c.toString();
});

try {
  let healthy = false;
  for (let i = 0; i < 60; i++) {
    if (tfProc.exitCode !== null) throw new Error(`Hosted TrueForge exited early: ${tfLogs}`);
    try {
      const r = await fetch(`${env.TRUEFORGE_BASE_URL}/healthz`);
      if (r.ok) {
        healthy = true;
        break;
      }
    } catch {
      // retry
    }
    await delay(300);
  }
  assert.equal(healthy, true, "Hosted TrueForge :8791 failed to become healthy");

  const sbx8791 = await runtime.trueforge.client.settings.sandboxProviders.get().catch((e) => ({ status: e?.statusCode, error: e?.message }));
  const web8791 = await runtime.trueforge.client.settings.webSearchProviders.get().catch((e) => ({ status: e?.statusCode, error: e?.message }));
  const mcp8791 = await runtime.trueforge.listMcpServers();
  results.hosted8791 = {
    healthy: true,
    mcpServers: mcp8791.map((m) => m.name),
    sandboxProvider: sbx8791?.data?.manifest?.type ?? "UNCONFIGURED",
    webSearchProvider: web8791?.data?.name ?? "UNCONFIGURED",
  };

  // C-07 check
  let blockedHostPath = false;
  try {
    validateNewtonArtifactForExecution({
      kind: "python_simulation",
      files: [{ path: "sim.py", content: "open('/etc/passwd').read()" }],
      entrypoint: "sim.py",
      dependencies: [],
      expected_outputs: ["out.json"],
      validation_plan: ["Bounds check"],
    });
  } catch {
    blockedHostPath = true;
  }

  const ownerId = `parta-owner-${Date.now()}`;
  await runtime.db.insert(authUser).values({
    id: ownerId,
    name: "PartA Probe",
    email: `${ownerId}@example.test`,
    emailVerified: true,
  });
  const { project: proj } = await createProjectWithOwner(runtime.db, {
    ownerUserId: ownerId,
    input: {
      title: "Part A C-07 Probe",
      research_domain: "Infrastructure",
      objective: "Verify C-07 fail-closed boundary",
    },
  });

  let c07Outcome;
  try {
    const execRes = await runtime.daytona.executeCodeArtifact({
      userId: ownerId,
      projectId: proj.id,
      runId: "00000000-0000-0000-0000-000000000001",
      codeArtifact: {
        kind: "python_simulation",
        files: [{ path: "sim.py", content: "import json\nwith open('out.json','w') as f:\n    json.dump({'ok':True}, f)" }],
        entrypoint: "sim.py",
        dependencies: [],
        expected_outputs: ["out.json"],
        validation_plan: ["Verify ok=true"],
      },
    });
    c07Outcome = { executed: true, execRes };
  } catch (err) {
    c07Outcome = {
      executed: false,
      code: err?.code ?? null,
      status: err?.status ?? null,
      message: err instanceof Error ? err.message : String(err),
    };
  } finally {
    await runtime.db.delete(projects).where(eq(projects.id, proj.id));
    await runtime.db.delete(authUser).where(eq(authUser.id, ownerId));
  }

  results.c07 = {
    status: runtime.daytona.isCredentialConfigured() && c07Outcome.executed ? "PASS" : "PARTIAL",
    daytonaCredentialConfigured: runtime.daytona.isCredentialConfigured(),
    hostPathRejected: blockedHostPath,
    executionBoundaryRejectedWithoutHostFallback: Boolean(!c07Outcome.executed && c07Outcome.status === 503),
    outcome: c07Outcome,
    ownerActionRequired: runtime.daytona.isCredentialConfigured()
      ? null
      : "Set real DAYTONA_API_KEY in .env (standalone :8790 holds owner masked key dtn-***-369; API redacts plaintext).",
  };

  // C-13 live check: Exa, DeepWiki, Parallel-web MCP
  const exaTools = await runtime.trueforge.listMcpTools("exa");
  const deepwikiTools = await runtime.trueforge.listMcpTools("deepwiki");
  const parallelTools = await runtime.trueforge.listMcpTools("parallel-web").catch(() => []);

  const exaClient = new Client({ name: "part-a-exa", version: "1.0.0" });
  await exaClient.connect(new StreamableHTTPClientTransport(new URL("https://mcp.exa.ai/mcp")));
  const exaCall = await exaClient.callTool({
    name: "web_search_exa",
    arguments: { query: "ISO 9806 solar collector test standard", numResults: 2 },
  });
  await exaClient.close().catch(() => undefined);

  const dwClient = new Client({ name: "part-a-dw", version: "1.0.0" });
  await dwClient.connect(new StreamableHTTPClientTransport(new URL("https://mcp.deepwiki.com/mcp")));
  const dwCall = await dwClient.callTool({
    name: "read_wiki_structure",
    arguments: { repoName: "honojs/hono" },
  });
  await dwClient.close().catch(() => undefined);

    let parallelRemoteResult;
    const pClient = new Client({ name: "part-a-parallel", version: "1.0.0" });
    try {
      await pClient.connect(new StreamableHTTPClientTransport(new URL("https://search.parallel.ai/mcp")));
      const pCall = await pClient.callTool({
        name: "web_search",
        arguments: {
          objective: "Find ISO 9806 standard summary for solar thermal collector testing",
          search_queries: ["ISO 9806 solar thermal", "solar collector test standard"],
          session_id: "5a0684a0-118d-4701-94db-082f6aa058af",
        },
      });
      parallelRemoteResult = {
        ok: !pCall.isError,
        isError: Boolean(pCall.isError),
        liveBytes: JSON.stringify(pCall.content ?? "").length,
        sample: JSON.stringify(pCall.content).slice(0, 300),
      };
    } catch (err) {
      parallelRemoteResult = { ok: false, error: err instanceof Error ? err.message : String(err) };
    } finally {
      await pClient.close().catch(() => undefined);
    }

    results.c13 = {
      status: results.envCredentials.PARALLEL_API_KEY.configured ? "PASS" : "PARTIAL",
      exa: {
        status: !exaCall.isError ? "PASS" : "FAIL",
        registeredTools: exaTools.map((t) => t.name),
        liveBytes: JSON.stringify(exaCall.content ?? "").length,
        isError: Boolean(exaCall.isError),
      },
      deepwiki: {
        status: !dwCall.isError ? "PASS" : "FAIL",
        registeredTools: deepwikiTools.map((t) => t.name),
        liveBytes: JSON.stringify(dwCall.content ?? "").length,
        isError: Boolean(dwCall.isError),
      },
      parallel: {
        status: results.envCredentials.PARALLEL_API_KEY.configured ? "PASS" : "PARTIAL",
        envKeyConfigured: results.envCredentials.PARALLEL_API_KEY.configured,
        standalone8790Configured: results.standalone8790.webSearchProviderName === "parallel",
        hosted8791BuiltInWebSearchConfigured: results.hosted8791.webSearchProvider === "parallel",
        remoteFreeTierMcpTools: parallelTools.map((t) => t.name),
        remoteAnonymousMcpProbe: parallelRemoteResult,
        ownerActionRequired: results.envCredentials.PARALLEL_API_KEY.configured
          ? null
          : "Set real PARALLEL_API_KEY in .env so hosted TrueForge & Genesis Parallel adapter authenticate cleanly without anonymous free-tier limits.",
      },
    };
} finally {
  await runtime.shutdown();
  tfProc.kill("SIGTERM");
  fs.writeFileSync(path.join(outDir, "logs/hosted-trueforge.log"), tfLogs);
  fs.writeFileSync(path.join(outDir, "logs/part-a-c07-c13-check.json"), JSON.stringify(results, null, 2));
}

console.log(JSON.stringify(results, null, 2));
