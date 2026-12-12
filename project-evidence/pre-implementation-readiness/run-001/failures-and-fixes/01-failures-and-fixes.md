# Failures, Root Causes, and Verified Fixes (Process 0 -> Process 0.5)

## 1. Docker Desktop Status CLI Quirk (Resolved)
- **Observation:** `docker desktop status` reported `Status: stopped` while `com.docker.backend` was active and `docker desktop start --detach` printed `Docker Desktop is already running`.
- **Root Cause:** Docker Desktop CLI `v0.4.4` status subcommand reports `stopped` in certain tray/socket states even when the LinuxKit engine (`docker-desktop`, `29.8.0`) is running and serving `~/.docker/run/docker.sock`.
- **Evidence:** [03-docker-start.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/docker/03-docker-start.log) — `docker info`, `docker ps`, and `docker run --rm postgres:15-alpine echo "CONTAINER_OK"` all succeeded.
- **Fix:** Validate Docker readiness via `docker info` + `docker ps` + Compose healthchecks, not `docker desktop status` alone.

## 2. Qwen 2.5 Coder 7B Tool-Calling Failure (Root Cause Confirmed & Mitigated)
- **Observation:** `qwen2.5-coder:7b` (`Q4_K_M`) scored `0/5` on Ollama native `/api/chat`, `0/5` on Ollama OpenAI `/v1/chat/completions`, `0/5` in TrueForge default mode, and `0/5` in TrueForge with `temperature: 0` (vs `5/5` for `qwen3.5:4b`).
- **Root Cause:** Inspected via `ollama show --template qwen2.5-coder:7b`: Ollama's tool parser requires `<tool_call>{"name":...,"arguments":...}</tool_call>` delimiters, but `qwen2.5-coder:7b` omits the `<tool_call>` tags and emits raw JSON in `message.content`, resulting in empty `tool_calls`.
- **Evidence:** [01-model-inspection.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/qwen-coder/01-model-inspection.log), [02-direct-ollama-tests.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/qwen-coder/02-direct-ollama-tests.json), [03-trueforge-comparison.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/qwen-coder/03-trueforge-comparison.json).
- **Verified Fix:** Use the **Structured Code Artifact** mitigation (`response_format: { type: "json_object" }` + strict schema validation in backend -> backend-controlled Daytona execution -> artifact download & SHA-256 verification). Verified `3/3` complete runs in [03-newton-mitigation-3runs.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/daytona/03-newton-mitigation-3runs.json).

## 3. Daytona `download-sandbox-file` HTTP 404 (Root Cause Confirmed & Fixed)
- **Observation:** Process 0 passed relative path `process0_daytona_test.txt` and got `HTTP 404 File not found`.
- **Root Cause:** Daytona executes commands in `/home/trueforge` by default, while TrueForge's `DaytonaProvider.downloadFile` forwards the query `path` directly to `@daytona/sdk`'s `sandbox.fs.getFileDetails(path)` / `downloadFile(path)`, and TrueForge's `Sandbox.mjs` mandates absolute paths.
- **Evidence:** [01-trueforge-daytona-internals.txt](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/daytona/01-trueforge-daytona-internals.txt) & [02-control-and-download.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/daytona/02-control-and-download.json).
- **Verified Fix:** Write and retrieve all Daytona artifacts using explicit absolute paths (e.g., `/tmp/genesis_newton_run_1/simulation_result.json`). Verified `HTTP 200` and matching SHA-256 checksums across all control and NEWTON runs.

## 4. Hosted TrueForge SSRF Guard Blocked `localhost` Until Allowlisted (Resolved)
- **Observation:** Fresh `STANDALONE=false` TrueForge blocked `POST /api/v1/settings/model-providers` (`http://localhost:11434/v1`) with `400 Outbound URL blocked for host "localhost"`.
- **Root Cause:** `NETWORK_POLICY_ENABLED` defaults to `true` in `dist/main.js`, and `ssrfGuard.mjs` blocks single-label/loopback hosts unless listed in `OUTBOUND_URL_ALLOWED_HOSTS`.
- **Evidence:** [06-hosted-mode-test.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/trueforge/06-hosted-mode-test.json).
- **Verified Fix:** Keep `NETWORK_POLICY_ENABLED=true` and configure explicit `OUTBOUND_URL_ALLOWED_HOSTS='["localhost","127.0.0.1","host.docker.internal"]'`. Verified `200`/`201` on hosted TrueForge `:8791`.

## 5. Next.js 16 Turbopack CommonJS & Workspace Root Error (Resolved)
- **Observation:** `next build` failed on `app/layout.tsx` and `app/page.tsx` with `Specified module format (CommonJs) is not matching...` and warned about parent `CodexBase/.git`.
- **Root Cause:** `npm init -y` on npm `12.2.3` defaults `"type": "commonjs"`, and `genesis-research-lab` lacks its own `.git` directory.
- **Verified Fix:** Set `"type": "module"` in `package.json`, set `turbopack.root` in `next.config.ts`, and run `git init` inside `genesis-research-lab` during Stage 1.
