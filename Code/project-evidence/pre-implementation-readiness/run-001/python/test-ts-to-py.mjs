import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const pythonBin = path.resolve(import.meta.dirname, ".venv/bin/python");
const port = 18871;
const base = `http://127.0.0.1:${port}`;

(async () => {
  const proc = spawn(pythonBin, ["-m", "uvicorn", "app:app", "--host", "127.0.0.1", "--port", String(port)], {
    cwd: import.meta.dirname,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const logs = [];
  proc.stdout.on("data", d => logs.push(d.toString()));
  proc.stderr.on("data", d => logs.push(d.toString()));

  let up = false;
  for (let i = 0; i < 80; i++) {
    if (proc.exitCode !== null) break;
    try {
      const r = await fetch(`${base}/health`);
      if (r.status === 200) { up = true; break; }
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  if (!up) {
    proc.kill("SIGTERM");
    throw new Error(`FastAPI did not start (exit=${proc.exitCode}): ` + logs.join("\n"));
  }

  const report = { timestamp: new Date().toISOString(), base, tests: {} };

  // 1. Valid deterministic scientific calc
  const okRes = await fetch(`${base}/analyze`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ values: [1.5, 2.5, 3.5, 4.5], alpha: 0.05 })
  });
  report.tests.validCalc = { status: okRes.status, body: await okRes.json() };

  // 2. Pydantic validation error (min_length=2)
  const badRes = await fetch(`${base}/analyze`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ values: [1.0] })
  });
  report.tests.validationFailure = { status: badRes.status, body: await badRes.json() };

  // 3. Timeout handling
  let timeoutCaught = null;
  try {
    await fetch(`${base}/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ values: [1.0, 2.0], delay_ms: 1500 }),
      signal: AbortSignal.timeout(250)
    });
  } catch (err) {
    timeoutCaught = { name: err.name, message: err.message };
  }
  report.tests.timeoutHandling = timeoutCaught;

  proc.kill("SIGTERM");
  await new Promise(r => setTimeout(r, 300));

  fs.writeFileSync(path.resolve(import.meta.dirname, "01-python-ts-boundary.json"), JSON.stringify(report, null, 2));
  console.log("PY-TS BOUNDARY:", JSON.stringify(report, null, 2));
})();
