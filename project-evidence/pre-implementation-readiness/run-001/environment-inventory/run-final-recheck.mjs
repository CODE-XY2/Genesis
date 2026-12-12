import fs from "node:fs";
import path from "node:path";
import { execSync, spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pg = require("../infrastructure/node_modules/pg");
const Redis = require("../infrastructure/node_modules/ioredis");
const { TrueForge } = require("../frontend-backend/backend/node_modules/@truefoundry/trueforge-sdk");

const root = path.resolve(import.meta.dirname, "..");
const envText = fs.readFileSync(path.join(root, "infrastructure/.env"), "utf8");
const infraEnv = Object.fromEntries(envText.trim().split("\n").map((l) => l.split("=")));
const BASE = "http://localhost:8790";

async function req(method, p, body) {
  const res = await fetch(BASE + p, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  try { return { status: res.status, data: JSON.parse(text) }; } catch { return { status: res.status, data: text }; }
}

(async () => {
  const recheck = { timestamp: new Date().toISOString(), checks: {} };

  // 1. Docker
  recheck.checks.docker = {
    serverVersion: execSync("docker info --format '{{.ServerVersion}}'", { encoding: "utf8" }).trim(),
    runningContainers: execSync("docker ps --format '{{.Names}}:{{.Status}}'", { encoding: "utf8" }).trim().split("\n"),
  };

  // 2. PostgreSQL + pgvector
  const pgClient = new pg.Client({
    host: "127.0.0.1", port: 55432, user: infraEnv.PG_USER, password: infraEnv.PG_PASSWORD, database: "genesis_p05_db2",
  });
  await pgClient.connect();
  const pgVer = await pgClient.query("SELECT version(), (SELECT extversion FROM pg_extension WHERE extname='vector') AS pgvector_ver");
  await pgClient.end();
  recheck.checks.postgresql = pgVer.rows[0];

  // 3. Redis
  const redis = new Redis({ host: "127.0.0.1", port: 56379 });
  recheck.checks.redis = { ping: await redis.ping() };
  await redis.quit();

  // 4. TrueForge + SDK + Daytona env status
  const healthz = await req("GET", "/healthz");
  const sbEnvs = await req("GET", "/api/v1/sandbox-environments");
  const tfSdk = new TrueForge({ baseUrl: BASE });
  const sdkAgents = await tfSdk.agents.list();
  recheck.checks.trueforge = { healthz: healthz.data, sdkAgentsCount: sdkAgents.data.length };
  recheck.checks.daytonaEnv = (sbEnvs.data?.data || []).map((e) => ({ name: e.name, status: e.status, enabled: e.enabled }));

  // 5. Ollama sequential checks across all 4 models
  const tags = await (await fetch("http://localhost:11434/api/tags")).json();
  recheck.checks.ollamaTags = (tags.models || []).map((m) => m.name);

  const chatChecks = {};
  for (const model of ["qwen3.5:4b", "qwen2.5-coder:7b", "gemma4:e4b"]) {
    const r = await fetch("http://localhost:11434/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, stream: false, messages: [{ role: "user", content: "Reply with OK." }] }),
    });
    const j = await r.json();
    chatChecks[model] = { status: r.status, contentPreview: (j.message?.content || "").slice(0, 60), done: j.done };
  }
  const embRes = await fetch("http://localhost:11434/v1/embeddings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "qwen3-embedding:0.6b", input: "recheck" }),
  });
  const embJson = await embRes.json();
  recheck.checks.ollamaModels = { ...chatChecks, "qwen3-embedding:0.6b": { status: embRes.status, dims: embJson.data?.[0]?.embedding?.length } };

  // 6. Live Parallel Web Search + DeepWiki + Exa read-only connector checks via single temp agent sequentially
  const list = await req("GET", "/api/v1/agents");
  for (const a of list.data?.data || []) if (a.name === "p05-recheck-probe") await req("DELETE", `/api/v1/agents/${a.id}`);

  const ag = await req("POST", "/api/v1/agents", {
    name: "p05-recheck-probe",
    description: "Temporary P0.5 final recheck probe",
    manifest: {
      model: { type: "fixed", name: "ollama-local/qwen-3-5-4b", params: {} },
      instructions: "Call the requested search or wiki tool once and summarize briefly.",
      mcp_servers: [
        { name: "deepwiki", enable_tools: ["read_wiki_structure"], disable_tools: [], preload_tools: ["read_wiki_structure"], require_approval_for_tools: [], preload: true },
        { name: "exa", enable_tools: ["web_search_exa"], disable_tools: [], preload_tools: ["web_search_exa"], require_approval_for_tools: [], preload: true }
      ],
      config: { iteration_limit: 4, sandbox: { enabled: false, file_downloads: false }, dynamic_sub_agents: { enabled: false }, generative_ui: { enabled: false }, ask_user_questions: { enabled: false }, web_search: { enabled: true }, memory: { enabled: false } }
    }
  });
  const aid = ag.data.data.id;

  async function askOnce(prompt) {
    const s = await req("POST", "/api/v1/sessions", { agent: { name: "p05-recheck-probe" }, metadata: { purpose: "recheck" } });
    const sid = s.data.data.id;
    const tr = await fetch(`${BASE}/api/v1/sessions/${sid}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json", "accept": "text/event-stream" },
      body: JSON.stringify({ input: [{ type: "user.message", content: prompt }], stream: true }),
    });
    const raw = await tr.text();
    const evs = raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => { try { return JSON.parse(l.slice(5).trim()); } catch { return null; } }).filter(Boolean);
    await req("DELETE", `/api/v1/sessions/${sid}`);
    return {
      status: evs.find((e) => e.type === "turn.done")?.state?.status,
      toolResponses: evs.filter((e) => e.type === "tool.response").length,
      outputPreview: (evs.find((e) => e.type === "turn.done")?.state?.output?.content || "").slice(0, 140),
    };
  }

  recheck.checks.parallelWebSearch = await askOnce("Use the built-in web_search tool to search for \"Model Context Protocol\" and give 1 sentence.");
  recheck.checks.deepwiki = await askOnce("Use deepwiki read_wiki_structure on \"modelcontextprotocol/modelcontextprotocol\" and list 2 topics.");
  recheck.checks.exa = await askOnce("Use web_search_exa to search for \"pgvector postgresql\" and list 1 result title.");

  await req("DELETE", `/api/v1/agents/${aid}`);

  // 7. Python FastAPI quick check
  const pyBin = path.join(root, "python/.venv/bin/python");
  const pyProc = spawn(pyBin, ["-m", "uvicorn", "app:app", "--host", "127.0.0.1", "--port", "18874"], {
    cwd: path.join(root, "python"),
    stdio: "ignore",
  });
  let pyOk = false;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch("http://127.0.0.1:18874/health");
      if (r.status === 200) { pyOk = true; break; }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  pyProc.kill("SIGTERM");
  recheck.checks.pythonFastApiHealth = pyOk;

  fs.writeFileSync(path.resolve(import.meta.dirname, "03-final-recheck.json"), JSON.stringify(recheck, null, 2));
  console.log("FINAL RECHECK:", JSON.stringify(recheck, null, 2));
})();
