# Genesis Research Lab — Stage 1 Supplementary Verification Audit (`run-002`)

**Audit Date:** 2026-12-12  
**Run ID:** `run-002` (preserves [run-001](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-1/run-001/FINAL_STAGE_1_REPORT.md) completely unmodified)  
**Scope:** Audit-only pre-Stage-2 gate verification (no Stage 2 implementation started; no synthetic clean-up commits made).  
**Overall Audit Verdict:** **PASS** *(with exact `NOT TESTED` Stage 2+ boundaries documented below)*  
**Stage 2 Gate Recommendation:** **READY FOR HUMAN REVIEW / STAGE 2 AUTHORISATION**

---

## 1. Git and Repository Integrity — **PASS**

Inspected via [01-git-and-repo-audit.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-1/run-002/logs/01-git-and-repo-audit.log):

- **Current Git Root:** `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab`
- **Current Branch & Commit History:** Branch `main` is **unborn** (`fatal: your current branch 'main' does not have any commits yet`). Per audit instructions, no commit was made solely to alter `git status`.
- **`git status --short` Real State:** All project source files, config files, scripts, PDFs, tests, and evidence artifacts are untracked (`??`), including post-`run-001` IDE config additions [pyrightconfig.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/pyrightconfig.json) and [.vscode/settings.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/.vscode/settings.json). Zero important source/config/doc files are missing or unintentionally ignored.
- **Generated / Ignored Artifacts:** `node_modules/`, `services/scientific/.venv/`, `apps/web/.next/`, `**/dist/`, `apps/web/tsconfig.tsbuildinfo`, `.pytest_cache/`, and local `.env*` files are all excluded cleanly by [.gitignore](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/.gitignore) and absent from `git status`.
- **Nested Repositories:** `find . -name ".git" -maxdepth 6` returned solely `./.git` — **zero** unintended nested repositories.
- **Parent `CodexBase` Repository:** `git -C .. rev-parse --show-toplevel` returns `/Users/siddharthwaikar/Personal/CodexBase`; `genesis-research-lab/` appears solely as untracked (`?? genesis-research-lab/`) in `CodexBase`, with zero parent files modified by Genesis work (`git diff --check` exited `0`).

---

## 2. Frontend and Backend Boundary Verification — **PASS (Compile/Loopback) / NOT TESTED (Live Web->API HTTP Call)**

Inspected [apps/web/package.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/package.json), [page.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/app/page.tsx), [apps/api/src/app.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/app.ts), [apps/api/src/index.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/index.ts), [packages/contracts/src/index.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/packages/contracts/src/index.ts), and [packages/shared/src/index.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/packages/shared/src/index.ts):

- **Shared Package & Build Alignment — PASS:**
  - `@genesis/web` (`apps/web`) and `@genesis/api` (`apps/api`) both depend on `"@genesis/contracts": "*"` and `"@genesis/shared": "*"` (exact npm workspace names), compile cleanly under TypeScript `7.0.2`, and pass `next build` (`Next.js 16.5.1` Turbopack with `transpilePackages: ["@genesis/contracts", "@genesis/shared"]`) and `tsc`.
  - [page.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/app/page.tsx) imports `CONTRACT_SCHEMA_VERSION`, `CANONICAL_CONNECTION_IDS`, `GLOBAL_INFERENCE_CONCURRENCY`, and `MAX_UPLOAD_FILE_BYTES`.
  - [apps/api/src/app.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/app.ts) serves `GET /health` and `GET /api/v1/meta/boundaries` using those same contracts plus `@genesis/database` (`6` schemas).
  - Port defaults align with `.env.example`: `apps/web` `dev` runs on port `3000` (`APP_WEB_PORT=3000`), and `apps/api` listens on `APP_API_PORT ?? PORT ?? "3001"` (`APP_API_PORT=3001`).
- **Live Frontend-to-Backend HTTP Call (`apps/web` -> `apps/api`) — NOT TESTED:**
  - `apps/web` contains no `fetch()` call to `NEXT_PUBLIC_API_URL`, and no end-to-end browser/SSR test fetches `apps/api` from Next.js in Stage 1.
  - Full frontend-to-backend API integration, CORS verification, auth session cookies, and live SSE streaming belong to **Stages 2 and 3** (`NOT TESTED` in Stage 1 by design).

---

## 3. Python Dependency and Cross-Language Contract Parity — **PASS (Accurate Scoped Parity)**

Inspected [pyproject.toml](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/services/scientific/pyproject.toml), [uv.lock](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/services/scientific/uv.lock), [contracts.py](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/services/scientific/src/genesis_scientific/contracts.py), [export-contract-schemas.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/scripts/export-contract-schemas.mjs), and [test_scientific_foundation.py](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-1/test_scientific_foundation.py); logged in [02-python-lock-and-warning.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-1/run-002/logs/02-python-lock-and-warning.log):

- **Lockfile & `.venv` Consistency — PASS:**
  - `uv lock --check` exited `0` (`Resolved 43 packages in 8ms`).
  - `uv sync --locked --group dev --dry-run` exited `0` (`Checked 42 packages in 4ms`, `Would make no changes`), confirming `services/scientific/.venv` matches `uv.lock` and `pyproject.toml` (`Python 3.12.13`).
- **Exact Cross-Language Schema Parity Scope — PARTIAL across all 6 exported schemas / PASS for the 2 scientific-service schemas:**
  - [export-contract-schemas.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/scripts/export-contract-schemas.mjs) exports **6** JSON Schemas into `packages/contracts/dist/schemas/`: `AgentHandoffEnvelope`, `AgentResultEnvelope`, `NewtonCodeArtifact`, `ScientificAnalyzeRequest`, `ScientificAnalyzeResponse`, and `WorkflowSseEvent`.
  - **Only 2 of the 6 exported schemas** are mirrored in Pydantic v2 ([contracts.py](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/services/scientific/src/genesis_scientific/contracts.py)) and cross-validated in [test_scientific_foundation.py](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-1/test_scientific_foundation.py#L64-L93):
    1. `ScientificAnalyzeRequest` — **PASS** (validates compliant payload and rejects `values: [1.0]` on both `jsonschema` and Pydantic v2).
    2. `ScientificAnalyzeResponse` — **PASS** (validates compliant payload against both `jsonschema` and Pydantic v2).
  - The other **4 schemas** (`AgentHandoffEnvelope`, `AgentResultEnvelope`, `NewtonCodeArtifact`, `WorkflowSseEvent`) are **validated in TypeScript** (`tests/stage-1/foundation.test.mjs`) and **NOT TESTED** against Python Pydantic models because `services/scientific` does not consume orchestrator/agent-handoff envelopes in Stage 1.
- **Root Cause of `StarletteDeprecationWarning`:**
  - Installed versions: `fastapi==0.168.0`, `starlette==1.10.0`, `httpx==0.29.0`.
  - Inspection of `services/scientific/.venv/lib/python3.12/site-packages/starlette/testclient.py` (lines 24–40) shows `starlette==1.10.0` attempts `import httpx2 as httpx` first and falls back to `import httpx` with `StarletteDeprecationWarning: Using httpx with starlette.testclient is deprecated; install httpx2 instead.`
  - `httpx` is declared solely in `[dependency-groups] dev` for `pytest` `TestClient`; production FastAPI/Uvicorn serving does not import `testclient`. **No Stage 1 dependency change is necessary** (all 4 `pytest` tests pass); `httpx2` can optionally replace `httpx` in `dev` during Stage 5/6 if clean zero-warning pytest output is desired.

---

## 4. Environment and Secret Protection — **PASS**

Inspected [.env.example](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/.env.example), [.gitignore](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/.gitignore), [verify-env.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/scripts/verify-env.mjs), and [03-env-secrets-infra-audit.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-1/run-002/logs/03-env-secrets-infra-audit.log):

- No active `.env` file exists on disk; only `.env.example` (`44` keys, safe placeholders only) and `infra/trueforge/hosted.env.example` exist.
- `git check-ignore -v` confirmed `.env`, `.env.local`, `.env.production`, `data/*`, `**/dist/`, `**/.next/`, `**/.venv/`, and `**/.pytest_cache/` are ignored, while `.env.example` and `infra/trueforge/hosted.env.example` are **not** ignored.
- Regex secret scan across source, config, scripts, docs, and evidence returned zero live secret patterns (`PASS`).
- Consuming variables align across `.env.example`, `docker-compose.yml`, `docker-compose.services.yml`, `hosted.env.example`, `apps/api/src/index.ts`, and `apps/web/package.json`. *(Minor note: `apps/api/src/index.ts` reads optional `GENESIS_API_HOST ?? "127.0.0.1"`, which is omitted from `.env.example` but safely defaults to loopback `127.0.0.1`.)*
- Preserved infrastructure verified untouched: system `/usr/bin/python3` stays `Python 3.9.6`, `campusmind-db` remains stopped as before, zero Genesis Docker volumes exist yet, Ollama `:11434` serves 4 models (`qwen3-embedding:0.6b`, `qwen2.5-coder:7b`, `qwen3.5:4b`, `gemma4:e4b`), and TrueForge `:8790` was not started or altered (offline during check).

---

## 5. Infrastructure Template Consistency — **PASS**

Inspected [docker-compose.yml](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/infra/docker/docker-compose.yml), [docker-compose.services.yml](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/infra/docker/docker-compose.services.yml), [init-databases.sql](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/infra/docker/init-databases.sql), and [hosted.env.example](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/infra/trueforge/hosted.env.example):

- **Loopback Binding:** Postgres (`127.0.0.1:${POSTGRES_PORT:-5432}:5432`), Redis (`127.0.0.1:${REDIS_PORT:-6379}:6379`), Scientific service (`127.0.0.1:${SCI_SERVICE_PORT:-8001}:8001`), and TrueForge hosted (`127.0.0.1:8791:8791`) all bind exclusively to `127.0.0.1`.
- **Database & Schema Separation:** `init-databases.sql` creates distinct `genesis_app` and `trueforge` databases. `@genesis/database` defines strictly the **6 approved logical schemas** (`auth`, `research`, `collaboration`, `knowledge`, `orchestration`, `audit`), excluding `app`. `trueforge` service template targets `POSTGRES_DB=trueforge`, `POSTGRES_SCHEMA=trueforge`, `STANDALONE=false`, and Redis DB `1` (versus Genesis DB `0`).
- **Mac Host Ollama Access:** `docker-compose.services.yml` sets `extra_hosts: ["host.docker.internal:host-gateway"]` matching `OLLAMA_DOCKER_BASE_URL=http://host.docker.internal:11434` and `OUTBOUND_URL_ALLOWED_HOSTS` in `.env.example`.

---

## 6. Fresh Build and Test Results (`run-002`) — **PASS**

Captured in [04-bootstrap-check.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-1/run-002/logs/04-bootstrap-check.log) and [01-loopback-and-runtime-smoke.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-1/run-002/verification/01-loopback-and-runtime-smoke.log):

| Check | Result | Detail |
|---|---|---|
| `npm run build` | **PASS** | `@genesis/shared`, `@genesis/contracts`, `@genesis/database`, `@genesis/api` compiled (`tsc`); `@genesis/web` passed `next build` (`Next.js 16.5.1` Turbopack). |
| `npm run typecheck` & `npm run lint` | **PASS** | Zero errors across all 5 workspaces (`@genesis/api`, `@genesis/web`, `@genesis/contracts`, `@genesis/database`, `@genesis/shared`). |
| `npm run contracts:export` | **PASS** | Exported all 6 `.schema.json` files (`CONTRACT_SCHEMA_VERSION=1.0.0`). |
| `npm run verify:env` | **PASS** | `templateKeyCount: 44`, `requiredCoreOk: true`, `GLOBAL_INFERENCE_CONCURRENCY=1`, `MAX_UPLOAD_FILE_BYTES=52428800`. |
| `npm test` (`tests/stage-1/foundation.test.mjs`) | **PASS (8/8)** | Isolated Git root, `.gitignore`, `.env.example`, 6 PG schemas, shared utils, Zod contracts, Hono `app.request`, and build/PDF artifacts. |
| `npm run sci:check` (`tests/stage-1/test_scientific_foundation.py`) | **PASS (4/4)** | Python `3.12.13`, scientific libs, FastAPI `/health` & `/contracts/status`, and 2-schema Zod <-> Pydantic parity *(1 `StarletteDeprecationWarning`)*. |
| `docker compose config --quiet` (both files) | **PASS** | `docker-compose.yml` & `docker-compose.services.yml` validated with `.env.example`. |
| Live Loopback Smoke Test (`node` `:39211` & `uvicorn` `:39212`) | **PASS** | HTTP 200 on `/health` & `/api/v1/meta/boundaries` (`@genesis/api`) and `/health` & `/contracts/status` (`genesis-scientific`), followed by clean shutdown. |
| Frontend -> Backend live HTTP request | **NOT TESTED** | Intentionally deferred to Stages 2–3. |
| Live PG migrations / Better Auth / TrueForge hosted runtime | **NOT TESTED** | Intentionally deferred to Stages 2 and 4. |

---

## 7. Differences from Original `run-001`

1. Two new IDE configuration files exist in `run-002` that were created after [FINAL_STAGE_1_REPORT.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-1/run-001/FINAL_STAGE_1_REPORT.md) to fix your editor's system-Python `3.9` import diagnostic: [pyrightconfig.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/pyrightconfig.json) and [.vscode/settings.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/.vscode/settings.json).
2. Clarified two precision nuances compared to `run-001`:
   - Cross-language Pydantic parity is specifically tested for **2 schemas** (`ScientificAnalyzeRequest`, `ScientificAnalyzeResponse`), not all 6 exported JSON Schemas.
   - `C-01` (`@genesis/web` <-> `@genesis/api`) compile/type alignment and independent service loopback tests are **PASS**, whereas an actual HTTP fetch from `apps/web` to `apps/api` is **NOT TESTED** in Stage 1.
   - Confirmed Git branch `main` is unborn (`no commits yet`), matching our non-mutating repository boundary.

---

## 8. Corrections Performed During Supplementary Audit

- **None required.** All Stage 1 builds, tests, lockfile checks, environment validations, and infrastructure checks passed cleanly on the existing implementation.

---

## 9. Unresolved Issues / Non-Blocking Observations

1. **Starlette / `httpx` Dev Warning (`PARTIAL` / Cosmetic only):** `starlette==1.10.0` + `httpx==0.29.0` emits `StarletteDeprecationWarning` during `pytest` `TestClient` tests; does not affect production `uvicorn` runtime or test pass status (`4/4` PASS).
2. **IDE Language Server Diagnostic Refresh:** Workspace configs ([pyrightconfig.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/pyrightconfig.json), [.vscode/settings.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/.vscode/settings.json)) are verified JSON targeting `services/scientific/.venv`; standalone `pyright`/`basedpyright` CLI is not installed globally on this host, so IDE UI cache clearing depends on reloading the window or selecting `services/scientific/.venv/bin/python` if still cached.
3. **Optional `GENESIS_API_HOST` Env Var:** `apps/api/src/index.ts` reads `GENESIS_API_HOST ?? "127.0.0.1"`, which is safe by default though not listed in `.env.example`.

---

## 10. Final Stage 2 Readiness Recommendation

**Recommendation:** **GO — Stage 1 Verified Stable for Human Review and Stage 2 Authorisation**

- Core Stage 1 deliverables, boundaries, security/gitignore protections, Next.js/Hono/Python 3.12 foundations, contract tooling, and Docker/TrueForge templates are verified consistent and reproducible (`run-001` preserved, `run-002` green).
- **Development is stopped here at Stage 1.** Awaiting your explicit authorisation before beginning **Stage 2 (Database & Backend)**.
