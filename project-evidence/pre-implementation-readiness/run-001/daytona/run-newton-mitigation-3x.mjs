import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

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

function validateNewtonArtifact(obj) {
  if (!obj || typeof obj !== "object") throw new Error("Artifact is not an object");
  if (obj.kind !== "python_simulation") throw new Error(`Invalid kind: ${obj.kind}`);
  if (!Array.isArray(obj.files) || obj.files.length === 0) throw new Error("files must be non-empty array");
  for (const f of obj.files) {
    if (typeof f.path !== "string" || !f.path || f.path.includes("..") || f.path.startsWith("/")) {
      throw new Error(`Unsafe file path: ${f.path}`);
    }
    if (typeof f.content !== "string" || !f.content.trim()) throw new Error(`Empty content for ${f.path}`);
  }
  if (typeof obj.entrypoint !== "string" || !obj.files.some(f => f.path === obj.entrypoint)) {
    throw new Error(`Entrypoint ${obj.entrypoint} missing from files`);
  }
  if (!Array.isArray(obj.dependencies)) throw new Error("dependencies must be array");
  if (!Array.isArray(obj.expected_outputs) || obj.expected_outputs.length === 0) throw new Error("expected_outputs must be non-empty array");
  if (!Array.isArray(obj.validation_plan) || obj.validation_plan.length === 0) throw new Error("validation_plan must be non-empty array");
  return obj;
}

(async () => {
  // Cleanup leftovers if any
  const list = await req("GET", "/api/v1/agents");
  for (const a of list.data?.data || []) {
    if (a.name === "p05-newton-coder" || a.name === "p05-daytona-runner") {
      await req("DELETE", `/api/v1/agents/${a.id}`);
    }
  }

  // 1. NEWTON agent using Qwen 2.5 Coder 7B with JSON response_format (NO tool calling needed)
  const newtonCreated = await req("POST", "/api/v1/agents", {
    name: "p05-newton-coder",
    description: "Temporary NEWTON structured simulation generator (qwen2.5-coder:7b)",
    manifest: {
      model: { type: "fixed", name: "ollama-local/qwen-2-5-coder-7b", params: { temperature: 0 } },
      instructions: [
        "You are NEWTON, a scientific Python simulation engineer.",
        "Return ONLY a single valid JSON object (no markdown fences) matching this exact structure:",
        "{",
        '  "kind": "python_simulation",',
        '  "files": [{ "path": "main.py", "content": "<valid python3 stdlib script>" }],',
        '  "entrypoint": "main.py",',
        '  "dependencies": [],',
        '  "expected_outputs": ["simulation_result.json"],',
        '  "validation_plan": ["Check exit code 0", "Verify simulation_result.json exists and contains numeric result"]',
        "}",
        "The Python script in main.py must use ONLY Python standard library modules (json, math, socket) and write a JSON object to simulation_result.json in the current working directory."
      ].join("\n"),
      response_format: { type: "json_object" },
      config: {
        iteration_limit: 2,
        sandbox: { enabled: false, file_downloads: false },
        dynamic_sub_agents: { enabled: false },
        generative_ui: { enabled: false },
        ask_user_questions: { enabled: false },
        web_search: { enabled: false },
        memory: { enabled: false }
      }
    }
  });
  const newtonId = newtonCreated.data.data.id;

  // 2. Daytona execution controller runner agent (Qwen 3.5 4B reliable exec caller)
  const runnerCreated = await req("POST", "/api/v1/agents", {
    name: "p05-daytona-runner",
    description: "Temporary Daytona sandbox execution controller runner",
    manifest: {
      model: { type: "fixed", name: "ollama-local/qwen-3-5-4b", params: {} },
      instructions: "You are a deterministic sandbox runner. Always invoke the sandbox exec tool once with the exact shell command provided by the user, and return its stdout and exit code.",
      config: {
        iteration_limit: 4,
        sandbox: { enabled: true, file_downloads: true, environment_name: "trueforge-sandbox-env" },
        dynamic_sub_agents: { enabled: false },
        generative_ui: { enabled: false },
        ask_user_questions: { enabled: false },
        web_search: { enabled: false },
        memory: { enabled: false }
      }
    }
  });
  const runnerId = runnerCreated.data.data.id;

  const runs = [];
  for (let runIdx = 1; runIdx <= 3; runIdx++) {
    const runRecord = { run: runIdx, timestamp: new Date().toISOString() };

    // Step A: Invoke NEWTON (qwen2.5-coder:7b) sequentially
    const nSess = await req("POST", "/api/v1/sessions", { agent: { name: "p05-newton-coder" }, metadata: { run: String(runIdx) } });
    const nSid = nSess.data.data.id;
    const nTurnRes = await fetch(`${BASE}/api/v1/sessions/${nSid}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json", "accept": "text/event-stream" },
      body: JSON.stringify({
        input: [{
          type: "user.message",
          content: `Generate a python_simulation JSON object for run ${runIdx}. main.py must compute sum of squares 1..${runIdx * 10} and write {"run": ${runIdx}, "n": ${runIdx * 10}, "sum_of_squares": <value>, "host": socket.gethostname()} to simulation_result.json.`
        }],
        stream: true
      })
    });
    const nRaw = await nTurnRes.text();
    const nEvs = nRaw.split("\n").filter(l => l.startsWith("data:")).map(l => { try { return JSON.parse(l.slice(5).trim()); } catch { return null; } }).filter(Boolean);
    const nDone = nEvs.find(e => e.type === "turn.done");
    const rawContent = nDone?.state?.output?.content || "";
    const cleaned = rawContent.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
    const artifactSpec = validateNewtonArtifact(JSON.parse(cleaned));
    runRecord.newtonArtifact = artifactSpec;
    await req("DELETE", `/api/v1/sessions/${nSid}`);

    // Step B: Genesis controller prepares isolated Daytona working dir & base64-encodes validated files
    const workDir = `/tmp/genesis_newton_run_${runIdx}`;
    const fileWriteCmds = artifactSpec.files.map(f => {
      const b64 = Buffer.from(f.content, "utf8").toString("base64");
      return `echo '${b64}' | base64 -d > ${workDir}/${f.path}`;
    }).join(" && ");
    const execCmd = `mkdir -p ${workDir} && cd ${workDir} && ${fileWriteCmds} && python3 ${artifactSpec.entrypoint} && sha256sum ${artifactSpec.expected_outputs[0]}`;

    // Step C: Execute inside Daytona sandbox
    const rSess = await req("POST", "/api/v1/sessions", { agent: { name: "p05-daytona-runner" }, metadata: { run: String(runIdx) } });
    const rSid = rSess.data.data.id;
    const rTurnRes = await fetch(`${BASE}/api/v1/sessions/${rSid}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json", "accept": "text/event-stream" },
      body: JSON.stringify({
        input: [{ type: "user.message", content: `Execute this exact shell command in the sandbox:\n${execCmd}` }],
        stream: true
      })
    });
    const rRaw = await rTurnRes.text();
    const rEvs = rRaw.split("\n").filter(l => l.startsWith("data:")).map(l => { try { return JSON.parse(l.slice(5).trim()); } catch { return null; } }).filter(Boolean);
    const rTid = rEvs.find(e => e.type === "turn.created")?.turn_id;
    const sbEv = rEvs.find(e => e.type === "sandbox.created");
    const toolResp = rEvs.find(e => e.type === "tool.response");
    runRecord.sandboxId = sbEv?.sandbox_id;
    runRecord.execResponse = toolResp?.content;

    // Step D: Retrieve expected output artifact via TrueForge download-sandbox-file
    const remoteOutputPath = `${workDir}/${artifactSpec.expected_outputs[0]}`;
    const dl = await fetch(`${BASE}/api/v1/sessions/${rSid}/turns/${rTid}/download-sandbox-file?path=${encodeURIComponent(remoteOutputPath)}`);
    const dlBuf = Buffer.from(await dl.arrayBuffer());
    const sha256 = crypto.createHash("sha256").update(dlBuf).digest("hex");
    const persistedPath = path.resolve(import.meta.dirname, `newton-run-${runIdx}-artifact.json`);
    fs.writeFileSync(persistedPath, dlBuf);

    runRecord.downloadStatus = dl.status;
    runRecord.downloadedBody = JSON.parse(dlBuf.toString("utf8"));
    runRecord.sha256 = sha256;
    runRecord.persistedFile = `newton-run-${runIdx}-artifact.json`;

    await req("DELETE", `/api/v1/sessions/${rSid}`);
    runs.push(runRecord);
    console.log(`RUN ${runIdx}: newton=OK, daytona=${runRecord.sandboxId}, download=${dl.status}, sha256=${sha256.slice(0, 16)}..., host=${runRecord.downloadedBody.host}`);
  }

  await req("DELETE", `/api/v1/agents/${newtonId}`);
  await req("DELETE", `/api/v1/agents/${runnerId}`);

  fs.writeFileSync(path.resolve(import.meta.dirname, "03-newton-mitigation-3runs.json"), JSON.stringify({ runs }, null, 2));
})();
