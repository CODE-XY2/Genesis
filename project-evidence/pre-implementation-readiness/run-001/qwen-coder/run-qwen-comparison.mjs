import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const BASE = "http://localhost:8790";

async function req(method, urlPath, body) {
  const res = await fetch(BASE + urlPath, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  try { return { status: res.status, data: JSON.parse(text) }; } catch { return { status: res.status, data: text }; }
}

(async () => {
  const agentsList = await req("GET", "/api/v1/agents");
  for (const a of agentsList.data?.data || []) {
    if (a.name === "p05-qwen-coder-probe") await req("DELETE", `/api/v1/agents/${a.id}`);
  }
  await req("DELETE", "/api/v1/settings/mcp-servers/p05-probe-mcp");

  let probeCalls = 0;
  const mcpServer = http.createServer((r, res) => {
    if (r.url === "/mcp" && r.method === "POST") {
      let body = "";
      r.on("data", c => body += c);
      r.on("end", () => {
        const msg = JSON.parse(body);
        const reply = (result) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result })); };
        if (msg.method === "initialize") return reply({ protocolVersion: msg.params?.protocolVersion || "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "p05-probe-mcp", version: "1.0.0" } });
        if (msg.method === "notifications/initialized") { res.writeHead(202); return res.end(); }
        if (msg.method === "tools/list") return reply({ tools: [{ name: "probe_runtime", description: "Returns a fixed harmless probe string.", inputSchema: { type: "object", properties: { label: { type: "string" } }, required: ["label"] } }] });
        if (msg.method === "tools/call" && msg.params?.name === "probe_runtime") {
          probeCalls++;
          return reply({ content: [{ type: "text", text: "PROBE_RUNTIME_OK" }] });
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } }));
      });
    } else { res.writeHead(405); res.end(); }
  });
  await new Promise(r => mcpServer.listen(0, "127.0.0.1", r));
  const port = mcpServer.address().port;

  const reg = await req("POST", "/api/v1/settings/mcp-servers", {
    manifest: { type: "remote", name: "p05-probe-mcp", url: `http://127.0.0.1:${port}/mcp`, description: "Temporary P0.5 tool-call probe" }
  });
  if (reg.status >= 300) throw new Error("MCP reg failed: " + JSON.stringify(reg));

  const created = await req("POST", "/api/v1/agents", {
    name: "p05-qwen-coder-probe",
    description: "Temporary P0.5 Qwen Coder tool-calling probe",
    manifest: {
      model: { type: "fixed", name: "ollama-local/qwen-2-5-coder-7b", params: {} },
      instructions: "Call the probe_runtime tool with label \"p05\" and return its output.",
      mcp_servers: [{ name: "p05-probe-mcp", enable_tools: ["probe_runtime"], disable_tools: [], preload_tools: ["probe_runtime"], require_approval_for_tools: [], preload: true }],
      config: { iteration_limit: 4, sandbox: { enabled: false, file_downloads: false }, dynamic_sub_agents: { enabled: false }, generative_ui: { enabled: false }, ask_user_questions: { enabled: false }, web_search: { enabled: false }, memory: { enabled: false } }
    }
  });
  if (created.status >= 300) throw new Error("Agent create failed: " + JSON.stringify(created));
  const aid = created.data.data.id;

  async function runTrials(modelName, extraInstructions = "", params = {}) {
    const upd = await req("PUT", `/api/v1/agents/${aid}`, {
      description: `Probe ${modelName}`,
      manifest: {
        model: { type: "fixed", name: modelName, params },
        instructions: `Call the probe_runtime tool with label "p05" and then report its output. ${extraInstructions}`,
        mcp_servers: [{ name: "p05-probe-mcp", enable_tools: ["probe_runtime"], disable_tools: [], preload_tools: ["probe_runtime"], require_approval_for_tools: [], preload: true }],
        config: { iteration_limit: 4, sandbox: { enabled: false, file_downloads: false }, dynamic_sub_agents: { enabled: false }, generative_ui: { enabled: false }, ask_user_questions: { enabled: false }, web_search: { enabled: false }, memory: { enabled: false } }
      }
    });
    if (upd.status >= 300) return [{ error: upd.data }];
    const trials = [];
    for (let i = 0; i < 5; i++) {
      const beforeCalls = probeCalls;
      const s = await req("POST", "/api/v1/sessions", { agent: { name: "p05-qwen-coder-probe" }, metadata: { trial: String(i + 1), modelName } });
      if (s.status >= 300) { trials.push({ trial: i + 1, error: s.data }); continue; }
      const sid = s.data.data.id;
      const tRes = await fetch(`${BASE}/api/v1/sessions/${sid}/turns`, {
        method: "POST",
        headers: { "content-type": "application/json", "accept": "text/event-stream" },
        body: JSON.stringify({ input: [{ type: "user.message", content: "Run probe_runtime now with label \"p05\"." }], stream: true })
      });
      const raw = await tRes.text();
      const evs = raw.split("\n").filter(l => l.startsWith("data:")).map(l => { try { return JSON.parse(l.slice(5).trim()); } catch { return null; } }).filter(Boolean);
      const toolResps = evs.filter(e => e.type === "tool.response");
      const doneEv = evs.find(e => e.type === "turn.done");
      await req("DELETE", `/api/v1/sessions/${sid}`);
      trials.push({
        trial: i + 1,
        mcpServerInvoked: probeCalls > beforeCalls,
        toolResponsesCount: toolResps.length,
        turnStatus: doneEv?.state?.status,
        output: doneEv?.state?.output?.content
      });
    }
    return trials;
  }

  const qwenCoderTrials = await runTrials("ollama-local/qwen-2-5-coder-7b");
  const qwenCoderTemp0Trials = await runTrials("ollama-local/qwen-2-5-coder-7b", "Output the <tool_call> tag strictly.", { temperature: 0 });
  const qwen35ControlTrials = await runTrials("ollama-local/qwen-3-5-4b");

  await req("DELETE", `/api/v1/agents/${aid}`);
  await req("DELETE", "/api/v1/settings/mcp-servers/p05-probe-mcp");
  mcpServer.close();

  const summary = {
    qwenCoderDefaultSuccess: `${qwenCoderTrials.filter(t => t.mcpServerInvoked).length}/5`,
    qwenCoderTemp0MitigationSuccess: `${qwenCoderTemp0Trials.filter(t => t.mcpServerInvoked).length}/5`,
    qwen35ControlSuccess: `${qwen35ControlTrials.filter(t => t.mcpServerInvoked).length}/5`,
    qwenCoderTrials,
    qwenCoderTemp0Trials,
    qwen35ControlTrials
  };
  fs.writeFileSync(path.resolve(import.meta.dirname, "03-trueforge-comparison.json"), JSON.stringify(summary, null, 2));
  console.log("TRUEFORGE COMPARISON SUMMARY:", {
    qwenCoderDefaultSuccess: summary.qwenCoderDefaultSuccess,
    qwenCoderTemp0MitigationSuccess: summary.qwenCoderTemp0MitigationSuccess,
    qwen35ControlSuccess: summary.qwen35ControlSuccess
  });
})();
