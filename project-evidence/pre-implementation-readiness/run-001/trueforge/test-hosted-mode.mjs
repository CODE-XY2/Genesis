import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const pg = require("../infrastructure/node_modules/pg");

const infraDir = path.resolve(import.meta.dirname, "../infrastructure");
const envText = fs.readFileSync(path.join(infraDir, ".env"), "utf8");
const infraEnv = Object.fromEntries(envText.trim().split("\n").map(l => l.split("=")));

const BASE = "http://localhost:8791";
const TRUEFORGE_CLI = "/Users/siddharthwaikar/.npm/_npx/18da9bb0c07c9a14/node_modules/@truefoundry/trueforge/dist/cli.js";
const API_KEY = "tf_p05_ephemeral_" + crypto.randomBytes(12).toString("hex");

async function req(method, urlPath, body) {
  const res = await fetch(BASE + urlPath, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  try { return { status: res.status, data: JSON.parse(text) }; } catch { return { status: res.status, data: text }; }
}

(async () => {
  const result = { timestamp: new Date().toISOString(), checks: {}, startupLogs: [] };

  // 1. Create dedicated hosted-mode test DB
  const pgAdmin = new pg.Client({
    host: "127.0.0.1",
    port: 55432,
    user: infraEnv.PG_USER,
    password: infraEnv.PG_PASSWORD,
    database: infraEnv.PG_DB,
  });
  await pgAdmin.connect();
  await pgAdmin.query("DROP DATABASE IF EXISTS trueforge_p05_hosted");
  await pgAdmin.query("CREATE DATABASE trueforge_p05_hosted");
  await pgAdmin.end();
  result.checks.postgresDbCreated = true;

  // 2. Spawn TrueForge in STANDALONE=false mode on port 8791
  const child = spawn(process.execPath, [TRUEFORGE_CLI, "--port", "8791"], {
    env: {
      ...process.env,
      STANDALONE: "false",
      PORT: "8791",
      HOST: "127.0.0.1",
      PUBLIC_BASE_URL: BASE,
      SERVER_URL: BASE,
      POSTGRES_HOST: "127.0.0.1",
      POSTGRES_PORT: "55432",
      POSTGRES_USER: infraEnv.PG_USER,
      POSTGRES_PASSWORD: infraEnv.PG_PASSWORD,
      POSTGRES_DB: "trueforge_p05_hosted",
      REDIS_URL: "redis://127.0.0.1:56379/1",
      TRUEFORGE_API_KEY: API_KEY,
      NETWORK_POLICY_ENABLED: "true",
      OUTBOUND_URL_ALLOWED_HOSTS: JSON.stringify(["localhost", "127.0.0.1", "host.docker.internal"]),
      LOG_LEVEL: "info",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const appendLog = (stream, chunk) => {
    for (const line of chunk.toString().split("\n")) {
      if (!line.trim()) continue;
      // Redact any accidental credential tokens
      const safe = line.replaceAll(API_KEY, "[REDACTED_API_KEY]").replaceAll(infraEnv.PG_PASSWORD, "[REDACTED_PG_PW]");
      result.startupLogs.push(`[${stream}] ${safe}`);
    }
  };
  child.stdout.on("data", c => appendLog("out", c));
  child.stderr.on("data", c => appendLog("err", c));

  // Poll healthz
  let healthy = false;
  for (let i = 0; i < 30; i++) {
    if (child.exitCode !== null) break;
    try {
      const h = await req("GET", "/healthz");
      if (h.status === 200) {
        result.checks.healthz = h;
        healthy = true;
        break;
      }
    } catch {}
    await new Promise(r => setTimeout(r, 500));
  }

  if (!healthy) {
    result.checks.startupFailed = true;
    result.exitCode = child.exitCode;
    child.kill("SIGTERM");
    fs.writeFileSync(path.resolve(import.meta.dirname, "06-hosted-mode-test.json"), JSON.stringify(result, null, 2));
    console.log("HOSTED MODE STARTUP FAILED:", JSON.stringify(result, null, 2));
    process.exit(0);
  }

  try {
    // Check OpenAPI & Postgres schema tables
    const openapi = await req("GET", "/api/v1/openapi.json");
    result.checks.openapi = { status: openapi.status, version: openapi.data?.info?.version, pathsCount: Object.keys(openapi.data?.paths || {}).length };

    const pgCheck = new pg.Client({
      host: "127.0.0.1", port: 55432, user: infraEnv.PG_USER, password: infraEnv.PG_PASSWORD, database: "trueforge_p05_hosted"
    });
    await pgCheck.connect();
    const tables = await pgCheck.query("SELECT tablename FROM pg_tables WHERE schemaname = 'trueforge' ORDER BY tablename");
    result.checks.postgresTables = tables.rows.map(r => r.tablename);
    await pgCheck.end();

    // Check auth/me and agents list
    result.checks.authMe = await req("GET", "/api/v1/auth/me");
    result.checks.initialAgentsList = await req("GET", "/api/v1/agents");

    // Check Daytona / sandbox provider discovery on fresh hosted instance
    result.checks.sandboxProvidersBefore = await req("GET", "/api/v1/settings/sandbox-providers");
    result.checks.sandboxCatalog = await req("GET", "/api/v1/catalogs/sandbox-providers");

    // Register non-secret Ollama local provider & DeepWiki remote MCP on temporary hosted instance
    const regOllama = await req("POST", "/api/v1/settings/model-providers", {
      manifest: {
        type: "custom",
        name: "ollama-local",
        base_url: "http://localhost:11434/v1",
        models: [{ model_id: "qwen3.5:4b", name: "qwen-3-5-4b", properties: { context_length: 8129, max_output_tokens: 2048 } }]
      }
    });
    result.checks.registerOllama = { status: regOllama.status, name: regOllama.data?.data?.name };

    const regDeepwiki = await req("POST", "/api/v1/settings/mcp-servers", {
      manifest: {
        type: "remote",
        name: "deepwiki",
        url: "https://mcp.deepwiki.com/mcp",
        description: "DeepWiki remote MCP probe"
      }
    });
    result.checks.registerDeepwiki = { status: regDeepwiki.status };
    const mcpTools = await req("GET", "/api/v1/mcp-servers/deepwiki/tools");
    result.checks.mcpDiscovery = { status: mcpTools.status, tools: (mcpTools.data?.data || []).map(t => t.name) };

    // Create temporary agent with deepwiki approval gate
    const createAgent = await req("POST", "/api/v1/agents", {
      name: "p05-hosted-probe",
      description: "Temporary hosted-mode probe agent",
      manifest: {
        model: { type: "fixed", name: "ollama-local/qwen-3-5-4b", params: {} },
        instructions: "Call deepwiki read_wiki_structure on modelcontextprotocol/modelcontextprotocol and reply with OK.",
        mcp_servers: [{
          name: "deepwiki",
          enable_tools: ["read_wiki_structure"],
          disable_tools: [],
          preload_tools: ["read_wiki_structure"],
          require_approval_for_tools: ["@all"],
          preload: true
        }],
        config: {
          iteration_limit: 6,
          sandbox: { enabled: false, file_downloads: false },
          dynamic_sub_agents: { enabled: false },
          generative_ui: { enabled: false },
          ask_user_questions: { enabled: false },
          web_search: { enabled: false },
          memory: { enabled: false }
        }
      }
    });
    result.checks.createAgent = { status: createAgent.status, id: createAgent.data?.data?.id };
    const aid = createAgent.data?.data?.id;

    // Create session & run turn -> pause -> approve -> complete
    const sess = await req("POST", "/api/v1/sessions", { agent: { name: "p05-hosted-probe" }, metadata: { p05: "hosted" } });
    const sid = sess.data?.data?.id;
    result.checks.createSession = { status: sess.status, id: sid };

    // Start turn with stream: false so we can observe pause cleanly
    const tCreate = await req("POST", `/api/v1/sessions/${sid}/turns`, {
      input: [{ type: "user.message", content: "Use read_wiki_structure on modelcontextprotocol/modelcontextprotocol." }],
      stream: false
    });
    const tid = tCreate.data?.data?.id;
    let turnState = tCreate.data?.data?.state;
    for (let i = 0; i < 40; i++) {
      if (turnState?.status === "paused" || turnState?.status === "done" || turnState?.status === "error") break;
      await new Promise(r => setTimeout(r, 500));
      const tg = await req("GET", `/api/v1/sessions/${sid}/turns/${tid}`);
      turnState = tg.data?.data?.state;
    }
    result.checks.turnPreApproval = { id: tid, status: turnState?.status };

    if (turnState?.status === "paused") {
      const evs = await req("GET", `/api/v1/sessions/${sid}/turns/${tid}/events`);
      const appEv = (evs.data?.data || []).find(e => e.type === "tool.approval_required");
      if (appEv) {
        const resPost = await req("POST", `/api/v1/sessions/${sid}/turns/${tid}/events`, {
          events: [{
            type: "user.tool_approval",
            thread_id: appEv.thread_id,
            tool_call_id: appEv.tool_calls[0].id,
            approval: { status: "allow" }
          }]
        });
        result.checks.approvalSubmit = { status: resPost.status };
        for (let i = 0; i < 60; i++) {
          await new Promise(r => setTimeout(r, 500));
          const tg = await req("GET", `/api/v1/sessions/${sid}/turns/${tid}`);
          turnState = tg.data?.data?.state;
          if (turnState?.status === "done" || turnState?.status === "error") break;
        }
      }
    }
    result.checks.turnPostApproval = { status: turnState?.status, outputPreview: turnState?.output?.content?.slice(0, 200) };

    // Cleanup temporary agent and session
    await req("DELETE", `/api/v1/sessions/${sid}`);
    const delAgent = await req("DELETE", `/api/v1/agents/${aid}`);
    result.checks.deleteAgent = { status: delAgent.status };
  } finally {
    child.kill("SIGTERM");
    await new Promise(r => setTimeout(r, 500));
  }

  fs.writeFileSync(path.resolve(import.meta.dirname, "06-hosted-mode-test.json"), JSON.stringify(result, null, 2));
  console.log("HOSTED MODE RESULT:", JSON.stringify({
    healthz: result.checks.healthz,
    openapi: result.checks.openapi,
    postgresTablesCount: result.checks.postgresTables?.length,
    authMe: result.checks.authMe?.data?.type,
    sandboxProvidersBefore: result.checks.sandboxProvidersBefore,
    mcpDiscovery: result.checks.mcpDiscovery,
    createAgent: result.checks.createAgent,
    turnPreApproval: result.checks.turnPreApproval,
    approvalSubmit: result.checks.approvalSubmit,
    turnPostApproval: result.checks.turnPostApproval,
    deleteAgent: result.checks.deleteAgent,
    startupFailed: result.checks.startupFailed
  }, null, 2));
})();
