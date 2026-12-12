# Genesis Research Lab — Process 0.5: Environment Remediation, Diagnostics & Pre-Implementation Compatibility Gate Report

**Run ID:** `run-001`  
**Audit Date:** 2026-12-12 (UTC: `2026-12-11T21:17Z` – `2026-12-11T21:31Z`)  
**Workspace Root:** `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab`  
**Final Decision:** **CONDITIONAL GO**

---

## 1. Executive Summary

Process 0.5 diagnosed and remediated all Process 0 infrastructure blockers, verified TrueForge `0.189.0` hosted-mode compatibility (`STANDALONE=false` with PostgreSQL 17 and Redis 7), established the exact root cause of `qwen2.5-coder:7b` tool-calling failure (`0/5` across native Ollama, OpenAI-compatible Ollama, and TrueForge) and validated a `3/3` reliable **Structured Code Artifact** execution workflow, repaired Daytona artifact retrieval (`HTTP 200` via explicit absolute paths), verified all technology boundaries (Node/TypeScript, Next.js 16, Hono 5, Drizzle, Better Auth, BullMQ, Python 3.12 FastAPI + scientific stack, Streamable HTTP MCP, RBAC, and Global Inference Queue), and completed a final environment/connector recheck.

### Readiness Scorecard

| Test ID | Area | Status | Key Outcome | Evidence |
| :--- | :--- | :---: | :--- | :--- |
| `T-A` | Docker Desktop Startup & Engine | **PASS** | Engine `29.8.0` running (`desktop-linux`), container execution verified (`CONTAINER_OK`). CLI `docker desktop status` quirk documented. | [03-docker-start.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/docker/03-docker-start.log) |
| `T-B` | PostgreSQL 17 (`pgvector`) & Redis 7 | **PASS** | `PostgreSQL 17.12` + `pgvector 1.0.0` (1024-dim vector, tx, rollback, restart persistence) & `Redis 7` + BullMQ (exec, retry, fail, restart persistence). | [01-pre-restart.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/postgresql/01-pre-restart.json), [02-post-restart.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/postgresql/02-post-restart.json) |
| `T-C` | TrueForge `0.189.0` Hosted Mode | **PASS** | Booted `STANDALONE=false` on `:8791` with Postgres (`28` tables migrated) + Redis; tested health, OpenAPI, Ollama, DeepWiki MCP, approval pause/resume, delete. | [06-hosted-mode-test.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/trueforge/06-hosted-mode-test.json) |
| `T-D` | Env Vars & Network Routing | **PASS** | Audited env schemas, transferability, `host.docker.internal:11434` Docker->Ollama reachability, and `OUTBOUND_URL_ALLOWED_HOSTS` with `NETWORK_POLICY_ENABLED=true`. | [01-docker-to-ollama-and-uv.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/environment-inventory/01-docker-to-ollama-and-uv.log), [02-env-and-config-audit.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/environment-inventory/02-env-and-config-audit.json) |
| `T-E` | Qwen 2.5 Coder 7B Diagnosis | **PASS** (root cause + mitigation) | Direct Ollama `0/5`, OpenAI-compat `0/5`, TrueForge `0/5` (vs `qwen3.5:4b` `5/5`). Root cause: missing `<tool_call>` delimiters. Mitigated via JSON artifact schema (`3/3`). | [02-direct-ollama-tests.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/qwen-coder/02-direct-ollama-tests.json), [03-trueforge-comparison.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/qwen-coder/03-trueforge-comparison.json) |
| `T-F` | Daytona Exec & Artifact Retrieval | **PASS** | Fixed `404` root cause (absolute paths required). Control & `3/3` NEWTON runs executed in Daytona, retrieved via `download-sandbox-file` (`200`), SHA-256 verified. | [02-control-and-download.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/daytona/02-control-and-download.json), [03-newton-mitigation-3runs.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/daytona/03-newton-mitigation-3runs.json) |
| `T-G` | Technology Boundaries & Scheduler | **PASS** | Node 26 / TS 7 / Next.js 16.5.1 / Hono 5 / Zod 4 / Drizzle 0.45 / Better Auth 1.7 / TrueForge SDK / Python 3.12 FastAPI / MCP / RBAC / BullMQ `concurrency: 1` all verified. | [03-nextjs-e2e-contract.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/frontend-backend/03-nextjs-e2e-contract.json), [01-python-ts-boundary.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/python/01-python-ts-boundary.json) |
| `T-H` | Architecture Consistency Review | **PASS** | Audited 12 subsystems; identified 3 pending gaps (Stage 3 PDF absent, audio transcription engine unselected, hosted secrets re-entry). | [01-architecture-audit.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/architecture-review/01-architecture-audit.md) |
| `T-I` | Final Environment & Connector Recheck | **PASS** | Live re-verification of Docker, PG, Redis, TrueForge, SDK, all 4 Ollama models, Parallel web search, DeepWiki, Exa, Daytona, FastAPI. (`github` `502` & `linear` `422` remain optional/blocked). | [03-final-recheck.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/environment-inventory/03-final-recheck.json) |

---

## 2. Docker Diagnosis and Startup Procedure (`T-A`)

- **Status:** **PASS**
- **Versions & Context:** Docker CLI `29.8.0`, Docker Compose `v5.5.1`, Server `29.8.0` (`docker-desktop`, `linux/aarch64`, 10 CPUs, `7.748GiB` RAM), active context `desktop-linux` (`unix:///Users/siddharthwaikar/.docker/run/docker.sock`).
- **Diagnosis & Startup Quirk:**
  - `com.docker.backend` and `Docker Desktop` were running at `02:40 AM` with live `~/.docker/run/docker.sock`.
  - Running `docker desktop start --detach` returned `Docker Desktop is already running`.
  - **Root-Cause Quirk Observed:** `docker desktop status` (`v0.4.4`) still printed `Status: stopped` across all 6 poll iterations even while `docker info`, `docker ps`, and `docker run --rm postgres:15-alpine echo "CONTAINER_OK"` all succeeded (`CONTAINER_OK`).
- **Evidence:** [01-initial-diagnosis.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/docker/01-initial-diagnosis.log), [02-docker-verify.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/docker/02-docker-verify.log), [03-docker-start.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/docker/03-docker-start.log).

---

## 3. PostgreSQL and Redis Results (`T-B`)

- **Status:** **PASS**
- **Isolation:** Deployed via [docker-compose.yml](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/infrastructure/docker-compose.yml) under unique project `genesis_p05_infra`, bound strictly to `127.0.0.1:55432` (PostgreSQL) and `127.0.0.1:56379` (Redis), with credentials stored in gitignored `.env`. Cleaned up via `down -v` after testing without touching pre-existing container `campusmind-db`.
- **PostgreSQL (`pgvector/pgvector:pg17` -> `PostgreSQL 17.12`):**
  - Healthcheck (`pg_isready`) passed.
  - Created secondary test database `genesis_p05_db2` and enabled `vector` extension (`1.0.0`).
  - Verified `BEGIN` / `COMMIT` insert & retrieval of `vector(1024)` (`dims: 1024`).
  - Verified `BEGIN` / `ROLLBACK` (`rolled_back_row` count = `0`).
  - Verified persistence across `docker compose restart` (`id: 1`, `committed_row`, `dims: 1024`).
- **Redis (`redis:7-alpine`, `--appendonly yes`):**
  - `PING` -> `PONG`; `SET`/`GET` (`GENESIS_P05_PERSIST_OK`) persisted across `docker compose restart`.
  - BullMQ verified: `ok_job` completed (`{ processed: true, value: 42 }`), `retry_then_succeed` recovered on attempt `2`, `always_fail` emitted failed event cleanly.
- **Evidence:** [04-compose-up.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/docker/04-compose-up.log), [01-pre-restart.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/postgresql/01-pre-restart.json), [02-post-restart.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/postgresql/02-post-restart.json).

---

## 4. TrueForge Standalone vs. Hosted-Mode Comparison (`T-C`)

- **Status:** **PASS**
- **Documented Hosted-Mode Env Contract (Inspected from `@truefoundry/trueforge@0.189.0` `dist/main.js` & `dist/controller-main.js`):**
  - `STANDALONE=false` switches from SQLite/in-process to **distributed mode** (PostgreSQL + Redis + separate `controller-main.js` worker for schedules/memory).
  - Required when `STANDALONE=false`: `TRUEFORGE_API_KEY` (non-empty), `DATABASE_URL` or (`POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, optional `POSTGRES_SCHEMA` defaulting to `"trueforge"`), and `REDIS_URL` or `REDIS_HOST`.
  - Optional: `OIDC_ISSUER_URL` + `OIDC_CLIENT_ID` + `OIDC_CLIENT_SECRET` (when omitted, TrueForge runs in default admin mode `trueforge-default` while protecting internal/service routes with `TRUEFORGE_API_KEY`).
  - Security: `NETWORK_POLICY_ENABLED` defaults to `true`; `OUTBOUND_URL_ALLOWED_HOSTS` (JSON string array) allowlists local/internal hosts without disabling SSRF protection.
- **Live Hosted-Mode Test (`http://localhost:8791`, DB `trueforge_p05_hosted`, Redis DB `1`):**
  - Auto-executed all Kysely PostgreSQL migrations (`28` tables in `trueforge` schema).
  - Connected to Redis (`[RequestReplyExecutor] Subscribed to request channel`).
  - `/healthz` (`200`), `/api/v1/openapi.json` (`200`, `62` paths), `ollama-local` registration (`201` with `OUTBOUND_URL_ALLOWED_HOSTS`), `deepwiki` MCP discovery (`200`, `3` tools), saved agent creation (`201`), session (`201`), turn pause (`paused`) -> `user.tool_approval` (`201`) -> Ollama `qwen3.5:4b` + DeepWiki completion (`done`), and agent deletion (`200`) all succeeded.
  - Existing standalone instance (`http://localhost:8790`) and SQLite DB remained completely untouched.
- **Configuration Transfer Plan (Standalone -> Hosted):**
  - **Auto-exportable (no secrets):** `ollama-local` provider (`http://localhost:11434/v1`), unauthenticated MCP servers (`deepwiki`, `exa`, `parallel-web`), all `6` Git skills, Daytona sandbox environment definition (`trueforge-sandbox-env`), and saved agent manifests.
  - **Requires manual re-entry by owner:** `TRUEFORGE_API_KEY` (new hosted secret), Daytona API key (`PUT /api/v1/settings/sandbox-providers` or `TRUEFOUNDRY_SANDBOX_API_KEY`), Parallel Web Search API key (`PUT /api/v1/settings/web-search-providers` or `TRUEFOUNDRY_WEB_SEARCH_PROVIDER`), `openai` API key (if cloud fallback is kept), `sentry` DCR OAuth re-auth, `github` header token (currently `502` malformed), and `linear` DCR OAuth (currently `422`).
- **Evidence:** [04-hosted-env-details.txt](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/trueforge/04-hosted-env-details.txt), [05-hosted-env-tail.txt](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/trueforge/05-hosted-env-tail.txt), [06-hosted-mode-test.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/trueforge/06-hosted-mode-test.json).

---

## 5. Environment Variable Audit (`T-D`)

- **Status:** **PASS** (redacted audit; zero secret values exposed)
- **Container-to-Host Ollama Routing:** Tested `docker run --rm --add-host=host.docker.internal:host-gateway curlimages/curl:latest -sS http://host.docker.internal:11434/api/tags` -> **HTTP 200** returning all 4 Ollama models.
- **SSRF / Network Policy Finding:** Keeping `NETWORK_POLICY_ENABLED=true` and setting `OUTBOUND_URL_ALLOWED_HOSTS='["localhost","127.0.0.1","host.docker.internal"]'` allows TrueForge to reach Ollama and local MCP servers securely without disabling global SSRF protection.

| Variable | Defined / Target | Present in Current Shell? | Valid / Tested | Consumed By | Manual Action Needed? |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `STANDALONE` | `false` for hosted target | No (defaults `true`) | Tested `false` on `:8791` | TrueForge | Set in hosted `.env` |
| `TRUEFORGE_API_KEY` | Hosted auth/controller key | No | Tested ephemeral key on `:8791` | TrueForge + Node backend | Generate & store in `.env` |
| `DATABASE_URL` / `POSTGRES_*` | `127.0.0.1:55432` (test) | In `infrastructure/.env` | Tested PG 17 + `trueforge` schema | TrueForge + Node backend | Set Stage 2 `.env` |
| `REDIS_URL` | `redis://127.0.0.1:56379` | No | Tested Redis 7 + BullMQ | TrueForge + Node backend | Set Stage 2 `.env` |
| `OLLAMA_BASE_URL` | `http://localhost:11434` (host) / `http://host.docker.internal:11434` (Docker) | No | Both tested live (`200`) | TrueForge + Node backend | Set per runtime topology |
| `OUTBOUND_URL_ALLOWED_HOSTS` | `["localhost","127.0.0.1","host.docker.internal"]` | No | Tested on `:8791` (`NETWORK_POLICY_ENABLED=true`) | TrueForge `ssrfGuard` | Set in hosted `.env` |
| `TRUEFOUNDRY_SANDBOX_API_KEY` / Daytona auth | Configured in `:8790` SQLite | Redacted in SQLite | `:8790` Daytona tested `200` | TrueForge / `@daytona/sdk` | Re-enter for hosted / backend |
| `TRUEFOUNDRY_WEB_SEARCH_PROVIDER` / Parallel key | Configured in `:8790` SQLite | Redacted in SQLite | `:8790` Parallel tested `200` | TrueForge | Re-enter for hosted |

- **Evidence:** [01-docker-to-ollama-and-uv.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/environment-inventory/01-docker-to-ollama-and-uv.log), [02-env-and-config-audit.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/environment-inventory/02-env-and-config-audit.json).

---

## 6. Qwen 2.5 Coder 7B Direct Ollama Results (`T-E` Phases 1–2)

- **Status:** **PASS** (Diagnostic Complete — Failure Reproduced `10/10`)
- **Model Inspection (`ollama show qwen2.5-coder:7b`):**
  - Architecture `qwen2`, `7.6B` params, `Q4_K_M`, `32768` context, capabilities `["completion","tools","insert"]`.
  - Go template explicitly instructs: *"return a json object with function name and arguments within `<tool_call></tool_call>` with NO other text."*
- **Direct Ollama `probe_runtime` Results:**
  - Native `/api/chat` (non-streaming): **`0/5`** structured `tool_calls`.
  - OpenAI-compatible `/v1/chat/completions` (non-streaming): **`0/5`** structured `tool_calls`.
  - Native & OpenAI streaming: **`0`** `tool_calls`; raw text returned `{"name": "probe_runtime", "arguments": {"label": "p05-test"}}` **without `<tool_call>` tags**.
- **Root Cause:** `qwen2.5-coder:7b` (`Q4_K_M`) omits `<tool_call>...</tool_call>` delimiters when emitting tool JSON, so Ollama's Go template parser fails to extract `tool_calls` and passes the JSON into `message.content`.
- **Evidence:** [01-model-inspection.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/qwen-coder/01-model-inspection.log), [02-direct-ollama-tests.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/qwen-coder/02-direct-ollama-tests.json).

---

## 7. Qwen 2.5 Coder 7B TrueForge Results (`T-E` Phase 3)

- **Status:** **PASS** (Diagnostic Complete — Control `5/5` vs. Qwen Coder `0/5`)
- Exposed temporary Streamable HTTP MCP tool `probe_runtime` to saved agent `p05-qwen-coder-probe` in TrueForge `:8790`:
  - `ollama-local/qwen-2-5-coder-7b` (default params): **`0/5`** tool invocations (emitted raw JSON text).
  - `ollama-local/qwen-2-5-coder-7b` (`temperature: 0` + `<tool_call>` prompt hint): **`0/5`** tool invocations.
  - `ollama-local/qwen-3-5-4b` (control model): **`5/5`** (`100%`) tool invocations.
- **Conclusion:** TrueForge's MCP and tool-call parsing work reliably (`5/5` on `qwen3.5:4b`); the defect is strictly upstream in `qwen2.5-coder:7b`'s emitted token format.
- **Evidence:** [03-trueforge-comparison.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/qwen-coder/03-trueforge-comparison.json).

---

## 8. Daytona Create / Execute / Read / Download Results (`T-F` Phases 1–3)

- **Status:** **PASS**
- **Root Cause of Process 0 `404`:** Inspected `DaytonaProvider.mjs` (`downloadFile`) and `Sandbox.mjs`. Daytona commands default to `cwd = /home/trueforge`, while TrueForge's `GET /api/v1/sessions/{sid}/turns/{tid}/download-sandbox-file?path=...` calls `sandbox.fs.getFileDetails(path)` / `sandbox.fs.downloadFile(path)`, which expects **explicit absolute paths** (as documented in `Sandbox.mjs`: *"Use absolute paths, not ~/ or relative paths"*).
- **Control Execution Verification (`ollama-local/qwen-3-5-4b`):**
  - Provisioned `v1:daytona:default...` (`Hostname: f9952104-0c1d-44fd-8256-9f1e5287de36`, Python `3.13.15`, `cwd: /home/trueforge`).
  - Wrote `/tmp/p05_daytona_probe.json` (`{"ok": true, "source": "daytona", "value": 1337}`).
  - Retrieved via `download-sandbox-file?path=/tmp/p05_daytona_probe.json` -> **HTTP 200**, matching SHA-256 `6d03f46d5260f57496702bfeda75abc6fe237346f975330702ef978059596ef7`.
- **Evidence:** [01-trueforge-daytona-internals.txt](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/daytona/01-trueforge-daytona-internals.txt), [02-control-and-download.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/daytona/02-control-and-download.json).

---

## 9. Implemented NEWTON Execution Mitigation (`T-E` Phase 4 & `T-F` Phase 4)

- **Status:** **PASS (`3/3` Complete Runs)**
- **Architecture:** NEWTON keeps `ollama-local/qwen-2-5-coder-7b` (`temperature: 0`, `response_format: { type: "json_object" }`), generating a strict structured simulation contract (`kind: "python_simulation"`, `files`, `entrypoint`, `dependencies`, `expected_outputs`, `validation_plan`). The Genesis backend validates the schema (preventing path traversal and malformed payloads) and executes the script inside Daytona via controlled execution (base64 file injection into `/tmp/genesis_newton_run_<n>/`), then retrieves `simulation_result.json` via `download-sandbox-file` (**HTTP 200**), computes SHA-256, and persists the artifact.
- **3-Run Verification Results:**
  1. **Run 1:** Sandbox `v1:daytona:default.74c31fa8-a56c-4c15-b21d-0e94e6a0139b` (`host: 2758fb89-8986-4520-8ede-b6b0669dcf22`), download `200`, SHA-256 `cb48373f8f960ddf...` -> [newton-run-1-artifact.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/daytona/newton-run-1-artifact.json)
  2. **Run 2:** Sandbox `v1:daytona:default.cd1792ed-ccbd-4a07-9056-55f9cdf35e36` (`host: 87de9a63-3e29-4933-8e62-81f16f83dc08`), download `200`, SHA-256 `569d9989f197e0f7...` -> [newton-run-2-artifact.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/daytona/newton-run-2-artifact.json)
  3. **Run 3:** Sandbox `v1:daytona:default.49027905-81b2-4a5b-a32e-99d254900acf` (`host: 9b350145-856f-4567-96a5-1de11dabe4f7`), download `200`, SHA-256 `a20138b47c13c89f...` -> [newton-run-3-artifact.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/daytona/newton-run-3-artifact.json)
- **Evidence:** [03-newton-mitigation-3runs.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/daytona/03-newton-mitigation-3runs.json).

---

## 10. Node and TypeScript Compatibility (`T-G` A, E, F)

- **Status:** **PASS**
- **Verified Versions & Engines:** Node `v26.9.0`, npm `12.2.3`, TypeScript `7.0.2`, `hono@5.0.1` (`node >=22.12.0`), `zod@4.6.7`, `drizzle-orm@0.45.4`, `pg@8.23.1`, `better-auth@1.7.30`, `@truefoundry/trueforge-sdk@0.189.0` (`node >=22`), `bullmq` + `ioredis`.
- **Stage 1 Runtime Recommendation:** Pin `"engines": { "node": ">=22.14.0" }` (compatible with Next.js 16 `>=20.9.0`, Hono 5 `>=22.12.0`, TrueForge `>=22.14.0`, and installed `v26.9.0`), and enforce `"type": "module"` across all packages.
- **Drizzle + TrueForge SDK:** `tsc` strict compilation succeeded; Drizzle `transaction`, `insert`, `select`, `update`, `rollback`, and `vector(1024)` passed; `@truefoundry/trueforge-sdk` `client.agents.list()` passed.
- **Evidence:** [01-npm-versions-and-engines.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/frontend-backend/01-npm-versions-and-engines.json), [01-rbac-and-drizzle.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/collaboration/01-rbac-and-drizzle.json).

---

## 11. Next.js Frontend Compatibility (`T-G` B)

- **Status:** **PASS**
- **Verified:** `next@16.5.1` (Turbopack) + `react@19.3.1` + TypeScript `7.0.2` importing shared types from [shared-types.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/frontend-backend/backend/src/shared-types.ts).
- **Build & Serve:** Initial `npm init -y` `"type": "commonjs"` failed Turbopack; fixed with `"type": "module"` + explicit `turbopack.root` in [next.config.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/frontend-backend/web/next.config.ts). `next typegen && tsc --noEmit && next build` passed (`614ms`), and `next start` served HTTP `200`.
- **Evidence:** [02-nextjs-build.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/frontend-backend/02-nextjs-build.log).

---

## 12. Python and FastAPI Compatibility (`T-G` C, D)

- **Status:** **PASS**
- **Environment:** Isolated `uv` (`0.12.1`) virtual environment using CPython `3.12.13` (system Python `3.9.6` untouched): `fastapi@0.167.0`, `pydantic`, `numpy@2.5.5`, `pandas@3.1.2`, `scipy@1.18.1`, `sympy@1.14.0`, `matplotlib` (`Agg` backend).
- **TypeScript -> FastAPI Boundary:**
  - Deterministic calc (`/analyze` on `[1.5, 2.5, 3.5, 4.5]`): `200`, `{ count: 4, mean: 3, std: 1.2909944487358056, p_value_vs_zero: 0.018782784176974782, symbolic_integral: "9", matplotlib_backend: "Agg" }`.
  - Pydantic validation failure (`[1.0]`): `422`.
  - Timeout propagation (`250ms` `AbortSignal.timeout` vs `1500ms` delay): `TimeoutError` caught cleanly.
- **Evidence:** [01-python-ts-boundary.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/python/01-python-ts-boundary.json).

---

## 13. Frontend / Backend / Database Integration (`T-G` H)

- **Status:** **PASS**
- **Live End-to-End Contract:** Next.js (`127.0.0.1:18873`) -> Hono (`127.0.0.1:18872`, CORS `Access-Control-Allow-Origin: http://127.0.0.1:18873`) -> Zod validation -> PostgreSQL (`p05_drizzle_probes` + `p05_persisted_events`):
  - Valid `POST /api/probes` returned `201` with persisted row `id: 4`.
  - Invalid payload returned `400` (`VALIDATION_ERROR`).
  - `GET /api/workflows/run-nextjs-e2e/stream` streamed persisted events in order: `["running", "paused", "failed", "completed"]`.
- **Evidence:** [03-nextjs-e2e-contract.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/frontend-backend/03-nextjs-e2e-contract.json).

---

## 14. Authentication and Collaboration Tests (`T-G` I)

- **Status:** **PASS**
- **Better Auth:** `betterAuth({ secret, emailAndPassword: { enabled: true } })` initialized cleanly (note: requires `BETTER_AUTH_URL` in production/Stage 2).
- **Backend-Enforced RBAC & Isolation (`verify-boundaries.ts`):**
  - `viewer` read `proj-alpha`: **`200`**; `viewer` write `proj-alpha`: **`403`**
  - `outsider` access to `proj-alpha`: **`403`** (cross-project isolation)
  - `admin` audit read `proj-alpha`: **`200`**
  - `researcher` access request -> `viewer` approve attempt: **`403`** -> `owner` approve: **`200`** -> `researcher` write after approval: **`201`**
- **Evidence:** [01-rbac-and-drizzle.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/collaboration/01-rbac-and-drizzle.json).

---

## 15. Global Model Scheduler Tests (`T-G` J)

- **Status:** **PASS**
- **BullMQ Single-Concurrency Worker (`concurrency: 1`):** Enqueued 5 concurrent synthetic jobs (`qwen3.5_chat`, `qwen2.5_coder`, `gemma4_analysis`, `qwen3_embedding`, `audio_transcription`).
- **Observed Invariant:** `maxSimultaneous: 1` across the entire batch; sequential execution order with deterministic FIFO queueing (`wait=9ms, 96ms, 179ms, 263ms, 348ms`).
- **Evidence:** [01-global-queue-test.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/model-scheduler/01-global-queue-test.json).

---

## 16. MCP and Connector Verification (`T-G` G & `T-I`)

- **Temporary Streamable HTTP MCP Contract (`T-G` G):** Registered on `:8790` (`201`), discovered `["get_structured_state", "trigger_domain_error"]` (`200`), invoked structured output (`{"project_id":"proj-alpha","status":"active","version":1}`) and error output (`isError: true` -> `DOMAIN_ERROR: permission_denied`), then unregistered cleanly. Evidence: [01-streamable-http-mcp-contract.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/mcp/01-streamable-http-mcp-contract.json).
- **Final Recheck of Connectors (`T-I`):**
  - **Built-in Parallel `web_search`:** **PASS** (`status: "done"`, `toolResponses: 1`)
  - **`deepwiki` MCP:** **PASS** (`status: "done"`, `toolResponses: 1`)
  - **`exa` MCP:** **PASS** (`status: "done"`, `toolResponses: 1`)
  - **`parallel-web` MCP:** **PASS** (`200` tools, redundant with built-in Parallel `web_search`)
  - **`sentry` MCP:** **PASS** (`200`, `83` tools, `authenticated`)
  - **`github` MCP:** **BLOCKED** (`502`, malformed IDE header token) — optional, non-blocking for scientific research.
  - **`linear` MCP:** **BLOCKED** (`422`, DCR OAuth required) — optional, non-blocking.
- **Evidence:** [03-final-recheck.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/environment-inventory/03-final-recheck.json).

---

## 17. Architecture Inconsistencies and Corrections (`T-H`)

Full review recorded in [01-architecture-audit.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/architecture-review/01-architecture-audit.md) and [01-failures-and-fixes.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/failures-and-fixes/01-failures-and-fixes.md). Key corrections mandated for Stages 1–7:
1. **Separate Postgres Schemas:** Keep TrueForge in schema `trueforge` (`28` tables) and Genesis domain tables in `public` (or `genesis`).
2. **Global Inference Queue Single Entrypoint:** All TrueForge turns, `qwen3-embedding:0.6b` embeddings, and future audio transcription must acquire the Node backend BullMQ `concurrency: 1` lock.
3. **NEWTON Structured Artifact Pattern + Absolute Daytona Paths:** Never rely on `qwen2.5-coder:7b` native tool calls or relative Daytona paths.
4. **Universal Knowledge DB Isolation:** Enforce `visibility` (`public_corpus` vs `project_private`) + `project_id` + RBAC checks on every vector search.
5. **Persisted Events Before SSE:** Insert `workflow_events` into PostgreSQL before emitting SSE; support `Last-Event-ID` replay.
6. **Git Isolation & ESM:** Initialize `.git` inside `genesis-research-lab` (never touch parent `CodexBase/.git`) and enforce `"type": "module"` + `turbopack.root`.

---

## 18. Remaining Blockers and Precise Owner Actions

1. **Supply Stage 3 UI PDF:** Place the Genesis Research Lab UI PDF in the workspace before Stage 3 begins.
2. **Confirm Stage 5 Audio Transcription Engine:** Choose/approve a local audio transcription engine (e.g., `faster-whisper` via Python `uv` or `whisper.cpp`) and route it through the Global Inference Queue.
3. **Provide Hosted TrueForge Secrets at Stage 4:** When provisioning the dedicated hosted TrueForge `.env`, supply `TRUEFORGE_API_KEY`, Daytona API key, and Parallel Web Search API key (plus re-auth `github`/`linear` in TrueForge Settings only if those optional connectors are desired).

---

## 19. Recommended Final Architecture

- **Frontend (`apps/web`):** Next.js `16.5.1` + React `19.3.1` + TypeScript + Tailwind CSS + shadcn/ui, consuming shared Zod/TS contracts and reconnecting SSE streams (`Last-Event-ID`).
- **Backend (`apps/api`):** Node.js `>=22.14.0` (`v26.9.0`) + TypeScript (ESM) + Hono `5.x` + Better Auth (`BETTER_AUTH_URL` set) + Drizzle ORM + Zod `4.x`, enforcing RBAC and cross-project isolation in middleware.
- **Database & Queue:** Dockerized PostgreSQL `17` (`pgvector`) with isolated schemas (`trueforge` vs `genesis`) + Redis `7` + BullMQ (`concurrency: 1` Global Inference Scheduler).
- **Agent Runtime:** TrueForge `0.189.0` (`STANDALONE=false`, `main.js` + `controller-main.js`), `NETWORK_POLICY_ENABLED=true`, `OUTBOUND_URL_ALLOWED_HOSTS='["localhost","127.0.0.1","host.docker.internal"]'`, `dynamic_sub_agents: { enabled: false }` on all 7 agents, built-in Parallel `web_search` on GENESIS & ATLAS, Streamable HTTP `Genesis MCP` & `Academic MCP`.
- **Execution & Scientific Services:** Python `3.12` (`uv`) FastAPI scientific service (NumPy/Pandas/SciPy/SymPy/Matplotlib) + Daytona sandboxes for all model-generated simulation code (`NEWTON` via structured `python_simulation` JSON -> Zod validation -> Daytona `/tmp/...` execution -> `download-sandbox-file` -> SHA-256 persistence; `GAUSS` for quantitative validation).

---

## 20. Final Recommendation: **CONDITIONAL GO**

All technical remediation gates (Docker, PostgreSQL 17 + `pgvector`, Redis 7 + BullMQ, TrueForge hosted mode, Ollama host & container routing, Qwen 2.5 Coder 7B diagnosis & `3/3` Daytona mitigation, `download-sandbox-file` absolute-path fix, Next.js/Hono/Drizzle/FastAPI boundaries, RBAC isolation, Streamable HTTP MCP, and `concurrency: 1` Global Inference Queue) have **PASSED** live verification.

Proceeding to **Stage 1 and Stage 2 is ready immediately** once the owner reviews this report; **Stage 3** depends on supplying the UI PDF, **Stage 4** depends on hosted TrueForge secret provisioning, and **Stage 5** depends on confirming the local audio transcription engine.
