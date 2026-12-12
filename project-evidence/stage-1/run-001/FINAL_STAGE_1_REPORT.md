# Genesis Research Lab — Stage 1 Final Implementation, Audit & Handover Report

**Stage:** Stage 1 — Repository & Project Foundation  
**Run ID:** `run-001`  
**Workspace / Isolated Git Root:** `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab` (`main`)  
**Overall Stage 1 Status:** **PASS — READY FOR HUMAN REVIEW**  
**Gate Status:** **STOPPED AT STAGE 1 GATE** (Stage 2 has not started; awaiting owner review and explicit Stage 2 authorisation).

---

## 1. Executive Summary

Stage 1 established the complete, verified monorepo and engineering foundation for **Genesis Research Lab (BOS Genesis)** inside `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab` without modifying the parent `CodexBase` repository, system Python (`/usr/bin/python3`), TrueForge standalone SQLite configuration, or unrelated Docker resources.

Key outcomes verified after the final edit (`./scripts/bootstrap-check.sh` and Level 3 audit):
- **Repository & Boundary Isolation:** Initialised an isolated Git repository (`main`) inside `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab` while keeping parent `/Users/siddharthwaikar/Personal/CodexBase` untouched. Verified `.gitignore` rules for secrets, `.env*`, virtual environments, `node_modules/`, `.next/`, `dist/`, `.pytest_cache/`, and local `data/` files while preserving templates (`.env.example`, `infra/trueforge/hosted.env.example`).
- **Reference PDFs Verified:** Copied both authoritative PDFs into `docs/reference-pdfs/` with verified identical SHA-256 checksums and page counts (15 pages and 20 pages).
- **Monorepo Workspaces Built & Typechecked:** Configured npm workspaces (`apps/*`, `packages/*`) across `@genesis/shared`, `@genesis/contracts`, `@genesis/database`, `@genesis/api` (Hono 5 + Zod v4 + Drizzle ORM + Better Auth dependencies), and `@genesis/web` (Next.js 16.5.1 + React 19.3.1 + Tailwind CSS v4 + shadcn/ui conventions). All 5 packages compiled, typechecked, and linted with zero errors, including a passing `next build` (Turbopack).
- **Isolated Python 3.12 Scientific Environment:** Provisioned `services/scientific/.venv` (`Python 3.12.13`) using `uv 0.12.1` and generated `services/scientific/uv.lock` with FastAPI, Pydantic v2, NumPy, Pandas, SciPy, SymPy, and Matplotlib while leaving macOS `/usr/bin/python3` (`3.9.6`) untouched.
- **Cross-Language Contract Parity Verified:** Exported 6 Zod v4 JSON Schemas via `scripts/export-contract-schemas.mjs` and verified bidirectional JSON Schema <-> Pydantic v2 validation parity in `tests/stage-1/test_scientific_foundation.py`.
- **Infrastructure Templates Validated:** Created and validated `infra/docker/docker-compose.yml` (PostgreSQL 17 `pgvector` + Redis 7 bound to `127.0.0.1`), `infra/docker/docker-compose.services.yml`, `infra/docker/init-databases.sql` (`genesis_app` + `trueforge`), and `infra/trueforge/hosted.env.example`.
- **Live Loopback Smoke Tests & Automated Suites Passed:** All 8 Node.js tests (`npm test`), all 4 Python tests (`npm run sci:check`), and live ephemeral-port loopback HTTP checks for `@genesis/api` (`/health`, `/api/v1/meta/boundaries`) and `genesis-scientific` (`/health`, `/contracts/status`) passed.

Zero Stage 2–7 application features (business database tables, migrations, Better Auth login routes, Stage 3 UI screens, seven TrueForge agents, or live research orchestrator pipelines) were implemented prematurely.

---

## 2. Initial Workspace Condition

Pre-change inspection (`project-evidence/stage-1/run-001/inspection/01-initial-workspace-state.log`) confirmed:
- Existing directories inside `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab` consisted exclusively of prior audit and planning outputs:
  - `docs/process-0/PROCESS_0_CAPABILITY_REPORT.md`
  - `tests/process-0/` (`antigravity/` probes and `logs/*.json`, `logs/*.log`)
  - `project-evidence/pre-implementation-readiness/run-001/`
  - `project-evidence/roadmap/run-001/`
- Parent `/Users/siddharthwaikar/Personal/CodexBase` had an existing Git repository (`origin`), with `genesis-research-lab/` not tracked cleanly inside an isolated repo.
- Host toolchain present: Node `v26.9.0`, npm `12.2.3`, Git `2.55.0`, `uv 0.12.1`, system Python `3.9.6`, Docker `29.8.0`, Docker Compose `v5.5.1`.
- Docker daemon active (`docker-desktop` context, `linux/aarch64`), containing pre-existing stopped container `campusmind-db`.
- Ollama endpoint (`http://localhost:11434`) active with 4 installed local models (`qwen3.5:4b`, `qwen2.5-coder:7b`, `gemma4:e4b`, `qwen3-embedding:0.6b`).
- Standalone TrueForge (`0.189.0`) on `127.0.0.1:8790` responded `{"status":"ok","version":"0.189.0"}` during initial inspection (later stopped/offline during Level 3 check; untouched throughout Stage 1).

---

## 3. Final Repository Structure

Excludes `.git/`, `node_modules/`, `.venv/`, `.next/`, `dist/`, `__pycache__/`, and `.pytest_cache/`:

```text
genesis-research-lab/
├── .env.example
├── .gitignore
├── .nvmrc
├── README.md
├── package.json
├── package-lock.json
├── tsconfig.base.json
├── apps/
│   ├── api/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── app.ts
│   │       └── index.ts
│   └── web/
│       ├── components.json
│       ├── next-env.d.ts
│       ├── next.config.ts
│       ├── package.json
│       ├── postcss.config.mjs
│       ├── tsconfig.json
│       └── src/
│           ├── app/
│           │   ├── globals.css
│           │   ├── layout.tsx
│           │   └── page.tsx
│           └── lib/
│               └── utils.ts
├── data/
│   └── .gitkeep
├── docs/
│   ├── ARCHITECTURE_BASELINE.md
│   ├── DEVELOPMENT_GUIDE.md
│   ├── process-0/
│   │   └── PROCESS_0_CAPABILITY_REPORT.md
│   └── reference-pdfs/
│       ├── Genesis_Research_Lab_Architecture_Memory_Handover.pdf
│       └── Genesis_Research_Lab_Frontend_Specification.pdf
├── infra/
│   ├── database/
│   │   └── migrations/
│   │       ├── .gitkeep
│   │       └── README.md
│   ├── docker/
│   │   ├── docker-compose.services.yml
│   │   ├── docker-compose.yml
│   │   └── init-databases.sql
│   ├── redis/
│   │   └── README.md
│   └── trueforge/
│       ├── README.md
│       └── hosted.env.example
├── packages/
│   ├── contracts/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       └── index.ts
│   ├── database/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       └── index.ts
│   └── shared/
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           └── index.ts
├── project-evidence/
│   ├── pre-implementation-readiness/run-001/...   (preserved)
│   ├── roadmap/run-001/...                         (preserved)
│   └── stage-1/run-001/
│       ├── FINAL_STAGE_1_REPORT.md
│       ├── inspection/
│       ├── logs/
│       └── verification/
├── scripts/
│   ├── bootstrap-check.sh
│   ├── export-contract-schemas.mjs
│   └── verify-env.mjs
├── services/
│   ├── ingestion/
│   │   └── README.md
│   ├── orchestrator/
│   │   └── README.md
│   ├── scientific/
│   │   ├── pyproject.toml
│   │   ├── uv.lock
│   │   └── src/
│   │       └── genesis_scientific/
│   │           ├── __init__.py
│   │           ├── app.py
│   │           └── contracts.py
│   └── transcription/
│       └── README.md
└── tests/
    ├── process-0/...                               (preserved)
    └── stage-1/
        ├── foundation.test.mjs
        └── test_scientific_foundation.py
```

---

## 4. Files Created

| File Path | Purpose |
|---|---|
| `.gitignore` | Excludes `.env*`, credentials/keys, `node_modules/`, `.venv/`, `.next/`, `dist/`, `.pytest_cache/`, build artifacts, DB dumps, and `data/*` (except `.gitkeep`) while keeping `.env.example`, `hosted.env.example`, and structured evidence logs. |
| `.env.example` | Authoritative 44-variable local configuration template using safe placeholders (`GLOBAL_INFERENCE_CONCURRENCY=1`, `MAX_UPLOAD_FILE_BYTES=52428800`). |
| `.nvmrc` | Pins documented Node.js host version (`26.9.0`). |
| `package.json`, `package-lock.json` | Root ES-module npm workspace manifest (`apps/*`, `packages/*`) and workspace scripts. |
| `tsconfig.base.json` | Shared strict TypeScript base configuration (`ES2023`, `NodeNext`, `strict: true`). |
| `README.md` | Project overview, workspace map, and quick verification commands. |
| `data/.gitkeep` | Tracks clean local storage directory placeholder without staging runtime files. |
| `packages/shared/{package.json,tsconfig.json,src/index.ts}` | `@genesis/shared`: `MAX_UPLOAD_FILE_BYTES`, `GLOBAL_INFERENCE_CONCURRENCY`, `redactSecrets`, `sha256Hex`, `buildOpaqueArtifactKey`, `checkEnvPresence`. |
| `packages/contracts/{package.json,tsconfig.json,src/index.ts}` | `@genesis/contracts`: `CONTRACT_SCHEMA_VERSION`, enums, `AgentHandoffEnvelopeSchema`, `AgentResultEnvelopeSchema`, `NewtonCodeArtifactSchema`, `WorkflowSseEventSchema`, `ScientificAnalyzeRequestSchema`, `ScientificAnalyzeResponseSchema`, `CANONICAL_CONNECTION_IDS`, `HealthBoundaryResponse`. |
| `packages/database/{package.json,tsconfig.json,src/index.ts}` | `@genesis/database`: `GENESIS_LOGICAL_SCHEMAS` (strictly 6 schemas), `GENESIS_APPLICATION_DATABASE` (`genesis_app`), `TRUEFORGE_INTERNAL_DATABASE` (`trueforge`), `DATABASE_BOUNDARY`. |
| `apps/api/{package.json,tsconfig.json,src/app.ts,src/index.ts}` | `@genesis/api`: Hono 5 server foundation exposing `/health` and `/api/v1/meta/boundaries` defaulting to `APP_API_PORT` (`3001`) on `127.0.0.1`, wiring Better Auth / Drizzle ORM / Zod dependencies cleanly for Stage 2. |
| `apps/web/{package.json,tsconfig.json,next.config.ts,postcss.config.mjs,components.json,next-env.d.ts}` | `@genesis/web`: Next.js 16.5.1 + React 19.3.1 + Tailwind CSS v4 + shadcn/ui base configuration (`turbopack.root`, `transpilePackages`). |
| `apps/web/src/{lib/utils.ts,app/globals.css,app/layout.tsx,app/page.tsx}` | Minimal Stage 1 engineering foundation page importing `@genesis/contracts` & `@genesis/shared` with base dark theme tokens (`#080B0A`, `#131917`, `#28C76F`). |
| `services/scientific/{pyproject.toml,uv.lock,src/genesis_scientific/__init__.py,contracts.py,app.py}` | Python 3.12 (`uv`) scientific service foundation exposing FastAPI `/health` and `/contracts/status` and Pydantic v2 models mirrored with `@genesis/contracts`. |
| `services/{orchestrator,ingestion,transcription}/README.md` | Service boundary documentation reserving Stages 4, 5, and 6 scopes cleanly. |
| `infra/docker/{docker-compose.yml,docker-compose.services.yml,init-databases.sql}` | Local loopback infrastructure templates (`pgvector/pgvector:pg17`, `redis:7-alpine`, separate `genesis_app` and `trueforge` DB initialization, service overlay template). |
| `infra/trueforge/{hosted.env.example,README.md}` | TrueForge `0.189.0` hosted-mode reference template preserving standalone `:8790` untouched. |
| `infra/database/migrations/{.gitkeep,README.md}`, `infra/redis/README.md` | Stage 2 migration destination and Redis DB index (`0` vs `1`) documentation. |
| `docs/reference-pdfs/*.pdf` | Verbatim copies of `Genesis_Research_Lab_Architecture_Memory_Handover.pdf` (15 pages) and `Genesis_Research_Lab_Frontend_Specification.pdf` (20 pages). |
| `docs/{ARCHITECTURE_BASELINE.md,DEVELOPMENT_GUIDE.md}` | Authoritative architecture baseline (incl. `C-01`–`C-13` & discrepancy register) and developer setup guide. |
| `scripts/{verify-env.mjs,export-contract-schemas.mjs,bootstrap-check.sh}` | Env invariant validator, Zod -> JSON Schema exporter, and end-to-end Stage 1 check runner. |
| `tests/stage-1/{foundation.test.mjs,test_scientific_foundation.py}` | Stage 1 Node.js and Python automated verification suites. |
| `project-evidence/stage-1/run-001/**` | Stage 1 inspection logs, install/build/test logs, SHA-256 verification, Level 3 audit log, JSON summary, and this report. |

---

## 5. Files Modified

All modifications made during Stage 1 were refinements to files newly created within this stage (none of the pre-existing Process 0, Process 0.5, or Roadmap files were modified):
- `packages/contracts/src/index.ts` — Extended `HealthBoundaryResponse` with `service` and `globalInferenceConcurrency` fields so `/health` enforces the concurrency invariant in TypeScript.
- `apps/api/src/index.ts` — Updated port resolution to read `APP_API_PORT ?? PORT ?? "3001"` matching `.env.example`.
- `packages/shared/package.json`, `packages/shared/tsconfig.json`, `apps/api/tsconfig.json`, `apps/web/tsconfig.json` — Added `@types/node` to `@genesis/shared` and explicit `"types": ["node"]` required by TypeScript `7.0.2`. (Note: `next build` also auto-populated `.next/dev/types/**/*.ts` inside `apps/web/tsconfig.json` and generated `apps/web/next-env.d.ts`.)
- `tests/stage-1/foundation.test.mjs` — Aligned assertions with exact exported `DATABASE_BOUNDARY` properties and exact SHA-256 hex digest for `"genesis-stage-1"`.
- `.gitignore` — Added `.pytest_cache/` and `**/.pytest_cache/` so `pytest` cache artifacts remain excluded from Git tracking.

---

## 6. Files or Configurations Preserved

- **Parent `CodexBase` Repository:** `/Users/siddharthwaikar/Personal/CodexBase/.git` remains completely unmodified; project commits stay isolated inside `genesis-research-lab`.
- **Pre-existing Documentation & Evidence:** `docs/process-0/PROCESS_0_CAPABILITY_REPORT.md`, `tests/process-0/**`, `project-evidence/pre-implementation-readiness/run-001/**`, and `project-evidence/roadmap/run-001/**` preserved completely unchanged.
- **Host Tooling & Services:** macOS system Python (`/usr/bin/python3` `3.9.6`), pre-existing Docker container `campusmind-db`, TrueForge standalone SQLite configuration (`0.189.0` `:8790`), and Ollama (`:11434`) model store preserved untouched.

---

## 7. Dependency and Environment Configuration

### Verified Runtime & Package Versions
- **Host Tools:** Node.js `v26.9.0`, npm `12.2.3`, TypeScript `7.0.2`, Git `2.55.0`, `uv 0.12.1`, Docker `29.8.0`, Docker Compose `v5.5.1`.
- **Frontend (`@genesis/web`):** `next ^16.5.1` (Turbopack build verified on `16.5.1`), `react ^19.3.1`, `react-dom ^19.3.1`, `tailwindcss ^4.1.0`, `@tailwindcss/postcss ^4.1.0`, `clsx`, `tailwind-merge`, `class-variance-authority`, `lucide-react`.
- **Backend (`@genesis/api` & `@genesis/database`):** `hono ^5.0.1`, `@hono/node-server ^2.1.11`, `zod ^4.6.7`, `drizzle-orm ^0.45.4`, `pg ^8.23.1`, `better-auth ^1.7.30`. (npm security audit reported `0 vulnerabilities` across 114 audited packages.)
- **Scientific Service (`services/scientific/.venv` — `Python 3.12.13`):** `fastapi==0.168.0`, `pydantic==2.14.4`, `numpy==2.5.5`, `pandas==3.1.2`, `scipy==1.18.1`, `sympy==1.14.0`, `matplotlib==3.11.2`, `uvicorn==0.56.0`, plus dev group `pytest==9.2.0`, `httpx==0.29.0`, `jsonschema==4.26.0`.

### Reference PDF Integrity Check (`01-reference-pdfs-sha256.log`)
| Document | Pages | Size | Verified SHA-256 Match (Source vs Copied) |
|---|---|---|---|
| `docs/reference-pdfs/Genesis_Research_Lab_Architecture_Memory_Handover.pdf` | 15 | 73 KB | `3c7b1d8b79c72daa676b7b8ef0b3cdee58e25a86e578c261268d61c626f8420f` |
| `docs/reference-pdfs/Genesis_Research_Lab_Frontend_Specification.pdf` | 20 | 2.4 MB | `b48b8453de9c5bd003b43fbcf836506b60ceb7c6cd8c86d565c9e78f58108b4d` |

---

## 8. Component and Connection Verification

Clear separation between Stage 1 verified connections/boundaries and interfaces deferred to Stages 2–6:

| ID | Edge | Stage 1 Status | Verified Scope / Notes |
|---|---|---|---|
| `C-01` | `@genesis/web` <-> `@genesis/api` | **PASS (Boundary)** | Both workspaces import shared `@genesis/contracts` (`1.0.0`) & `@genesis/shared`; `next build` & Hono `/health` + `/api/v1/meta/boundaries` HTTP loopback smoke test passed. |
| `C-02` | `@genesis/api` -> Better Auth | **NOT TESTED** | `better-auth ^1.7.30` installed in `@genesis/api`; auth routes & PG `auth` tables belong to Stage 2. |
| `C-03` | `@genesis/api` -> PostgreSQL (`genesis_app`) | **NOT TESTED** | `pgvector/pgvector:pg17` Compose config + `init-databases.sql` + `@genesis/database` compiled; live migrations belong to Stage 2. |
| `C-04` | `@genesis/api` -> Redis / BullMQ | **NOT TESTED** | `redis:7-alpine` Compose config validated & `GLOBAL_INFERENCE_CONCURRENCY=1` verified; BullMQ workers belong to Stages 2 & 4. |
| `C-05` | File Storage (`MAX_UPLOAD_FILE_BYTES`) | **PASS (Unit Contract)** | `52_428_800` bytes constant, `sha256Hex`, and `buildOpaqueArtifactKey` unit-tested in Node; live upload API belongs to Stages 2 & 5. |
| `C-06` | `@genesis/api` -> `services/scientific` | **PASS (Boundary & Parity)** | Live `uvicorn` loopback `/health` + `/contracts/status` passed; Zod-exported JSON Schemas match Pydantic v2 `ScientificAnalyzeRequest` & `ScientificAnalyzeResponse` in `pytest`. |
| `C-07` | Orchestrator -> TrueForge Hosted | **NOT TESTED** | `infra/trueforge/hosted.env.example` & Compose `services` profile validated; TrueForge SDK client belongs to Stage 4. (Standalone `:8790` observed earlier, offline during Level 3 check, left untouched.) |
| `C-08` | TrueForge / Orchestrator -> Ollama | **NOT TESTED** | `OLLAMA_BASE_URL` & `OLLAMA_DOCKER_BASE_URL` env conventions verified; Ollama `:11434` reachable with 4 models; agent execution belongs to Stage 4. |
| `C-09` | TrueForge Hosted -> Genesis MCP | **NOT TESTED** | `GENESIS_MCP_URL` & `OUTBOUND_URL_ALLOWED_HOSTS` templates validated; Genesis MCP server belongs to Stage 4. |
| `C-10` | Execution Controller -> Daytona (`NEWTON`) | **PASS (Contract Schema)** | `NewtonCodeArtifactSchema` path-traversal rejection & validation tested in `foundation.test.mjs`; live Daytona execution belongs to Stages 4 & 6. |
| `C-11` | TrueForge -> External Search / Academic MCP | **NOT TESTED** | Stage 5 scope. |
| `C-12` | Ingestion -> OCR / Unstructured / Whisper | **NOT TESTED** | Service directories (`services/ingestion`, `services/transcription`) reserved; implementation belongs to Stage 5. |
| `C-13` | PG `pgvector` Knowledge & Native Memory | **NOT TESTED** | `knowledge` logical schema declared cleanly without Zep dependencies; tables & retrieval belong to Stages 2 & 5. |

---

## 9. Build and Test Results (Latest Post-Final-Edit Run)

Executed via `./scripts/bootstrap-check.sh` and Level 3 audit (`logs/11-final-bootstrap-check.log` & `verification/03-level3-audit.log`):

| Check | Command | Outcome | Notes |
|---|---|---|---|
| Full Workspace Build | `npm run build` | **PASS** | `@genesis/shared`, `@genesis/contracts`, `@genesis/database`, `@genesis/api` compiled via `tsc`; `@genesis/web` passed `next build` (`16.5.1` Turbopack). |
| Typecheck & Lint | `npm run typecheck && npm run lint` | **PASS** | Zero errors across all 5 workspaces (`@genesis/api`, `@genesis/web`, `@genesis/contracts`, `@genesis/database`, `@genesis/shared`). |
| Contract Schema Export | `npm run contracts:export` | **PASS** | Exported 6 JSON Schemas (`AgentHandoffEnvelope`, `AgentResultEnvelope`, `NewtonCodeArtifact`, `ScientificAnalyzeRequest`, `ScientificAnalyzeResponse`, `WorkflowSseEvent`). |
| Env Verification | `npm run verify:env` | **PASS** | Verified 44 variables in `.env.example`, required core keys present, `GLOBAL_INFERENCE_CONCURRENCY=1`, `MAX_UPLOAD_FILE_BYTES=52428800`. |
| Stage 1 Node Test Suite | `npm test` (`tests/stage-1/foundation.test.mjs`) | **PASS (8/8)** | Isolated Git root, `.gitignore` & template exclusions, `.env.example` safety, 6 PG schemas, shared utilities, Zod validation + traversal rejection, Hono endpoints, build artifacts/PDF checks. |
| Stage 1 Python Test Suite | `npm run sci:check` (`tests/stage-1/test_scientific_foundation.py`) | **PASS (4/4)** | Python `3.12.13` isolation, scientific imports (`numpy`, `pandas`, `scipy`, `sympy`, `matplotlib`), FastAPI `/health` + `/contracts/status`, Zod <-> Pydantic JSON Schema parity. *(1 non-blocking upstream `StarletteDeprecationWarning` on `httpx` version noted.)* |
| Live Loopback Smoke Test | `node apps/api/dist/index.js` (`:39111`) & `uvicorn genesis_scientific.app:app` (`:39112`) | **PASS** | Verified live TCP startup and HTTP 200 JSON responses for `/health`, `/api/v1/meta/boundaries`, `/contracts/status`, followed by clean teardown. |
| Docker Compose Templates | `docker compose --env-file .env.example -f ... config --quiet` | **PASS** | Validated both `docker-compose.yml` and `docker-compose.services.yml` without modifying running containers. |
| Secret Exposure Scan | `grep -rnE ...` across workspace | **PASS** | Zero API keys, tokens, or private keys committed or exposed. |

---

## 10. Stage 1 Audit Findings & Discrepancy Register

### Level 1, Level 2, and Level 3 Audit Summary
- **Repository Structure:** No duplicate service directories (`services/scientific` is single Python root), clean separation of `apps/`, `services/`, `packages/`, `infra/`, `docs/`, `tests/`, `scripts/`, and `project-evidence/`, and isolated Git root confirmed.
- **Architecture Compliance:** Strictly adhered to Stage 1 boundaries; confirmed zero Zep dependencies, strict 6-schema `genesis_app` separation, `GLOBAL_INFERENCE_CONCURRENCY=1`, `NEWTON` `NewtonCodeArtifact` pattern, and untouched standalone TrueForge / Ollama / `campusmind-db`.

### Reconciled Discrepancies
| Topic | Conflicting Inputs | Resolution Applied & Documented |
|---|---|---|
| PostgreSQL Logical Schemas | Stage 1 PDF §3 listed 7 schemas (incl. `app`). | Stage 1 Prompt §3 mandates **6 schemas** (`knowledge`, `orchestration`, `research`, `collaboration`, `auth`, `audit`) with no `app` schema; encoded in `packages/database` & `docs/ARCHITECTURE_BASELINE.md`. |
| Active Model Display | Frontend PDF p. 20 technical footer vs Stage 1 amendment. | Documented in `docs/ARCHITECTURE_BASELINE.md` to display active local model in the compact technical status area without exposing internal ports or raw provider IDs. |
| Memory Architecture | Legacy background notes referencing Zep vs Handover PDF (`MEM-01`–`MEM-08`). | Native PG + `pgvector` (`knowledge` schema) only; zero Zep packages installed or referenced. |

---

## 11. Errors Discovered and Fixed (with Root Causes)

1. **`TS2591: Cannot find name 'node:crypto'` / `'process'` under TypeScript `7.0.2`:**
   - **Root Cause:** TypeScript 7 requires explicit `@types/node` devDependency and `"types": ["node"]` in project `tsconfig.json` files when importing Node built-ins.
   - **Fix:** Added `@types/node` to `packages/shared/package.json` and `"types": ["node"]` to `packages/shared/tsconfig.json`, `apps/api/tsconfig.json`, and `apps/web/tsconfig.json`. Re-ran `npm install && npm run build && npm run typecheck`; all 5 workspaces passed.
2. **Environment Variable Port Name Mismatch (`GENESIS_API_PORT` vs `APP_API_PORT`):**
   - **Root Cause:** `.env.example` defined `APP_API_PORT=3001` while `apps/api/src/index.ts` initially read `GENESIS_API_PORT ?? "4000"`.
   - **Fix:** Updated `apps/api/src/index.ts` to read `APP_API_PORT ?? PORT ?? "3001"`.
3. **`HealthBoundaryResponse` Missing Runtime Fields:**
   - **Root Cause:** `apps/api/src/app.ts` returned `service` and `globalInferenceConcurrency` which were not yet declared on `HealthBoundaryResponse`.
   - **Fix:** Updated `HealthBoundaryResponse` in `packages/contracts/src/index.ts` cleanly and recompiled.
4. **Node Test Assertion Mismatches (`tests/stage-1/foundation.test.mjs`):**
   - **Root Cause:** Two assertions checked stale field names (`applicationDatabase` instead of `databaseName`) and an incorrect expected SHA-256 hex digest.
   - **Fix:** Updated `foundation.test.mjs` to assert against exact exported `DATABASE_BOUNDARY` fields (`databaseName`, `isolatedFromTrueForgeDb`, `connectionStringEnvKey`) and the verified SHA-256 digest (`e5129d22f51cc6a9aadc12c6b5f4781e5551b0adfc089168dba25736d92281f7`); 8/8 tests now pass.
5. **Untracked `.pytest_cache/` After `pytest` Run:**
   - **Root Cause:** `.gitignore` lacked `.pytest_cache/` entries prior to running `npm run sci:check`.
   - **Fix:** Added `.pytest_cache/` and `**/.pytest_cache/` to `.gitignore`, verified with `git check-ignore`, and re-ran `./scripts/bootstrap-check.sh`.

*(Note on `npm install` warning: npm 12 blocked postinstall scripts for optional `esbuild` and `fsevents` per `allowScripts`; Next.js 16.5.1 Turbopack build, TypeScript 7 `tsc`, and Node `--test` executed cleanly without needing `esbuild` postinstall scripts.)*

---

## 12. Acceptance Criteria Verification (`ST1-01`–`ST1-10` & Prompt Criteria)

| Criterion | Status | Evidence Summary |
|---|---|---|
| `ST1-01` Initial workspace & Git safety | **PASS** | `01-initial-workspace-state.log`, `git rev-parse --show-toplevel` isolated; parent `CodexBase/.git` untouched. |
| `ST1-02` Approved directory hierarchy | **PASS** | Exact structure (`apps/`, `services/`, `packages/`, `infra/`, `docs/`, `tests/`, `scripts/`, `project-evidence/`) verified; zero duplicates. |
| `ST1-03` Reference PDFs copied & verified | **PASS** | Exact SHA-256 matches and 15 / 20 page counts in `01-reference-pdfs-sha256.log`. |
| `ST1-04` Node & TypeScript foundations (`web`, `api`, `packages`) | **PASS** | All 5 workspaces build (`next build` + `tsc`), typecheck, and lint with zero errors. |
| `ST1-05` Isolated Python 3.12 (`uv`) scientific service | **PASS** | `services/scientific/.venv` (`3.12.13`) + `uv.lock` verified; system `python3` remains `3.9.6`. |
| `ST1-06` Cross-language versioned contracts (`@genesis/contracts` <-> Pydantic) | **PASS** | `contracts:export` + `test_zod_exported_json_schema_parity_with_pydantic` passed. |
| `ST1-07` Env template & secret protection (`.env.example`, `.gitignore`) | **PASS** | `verify-env.mjs` passed; secret scan clean; `git check-ignore` verified. |
| `ST1-08` Docker & hosted TrueForge config templates | **PASS** | `docker compose config --quiet` valid on both Compose files; `hosted.env.example` & `init-databases.sql` present. |
| `ST1-09` Component connections & 3-level audit | **PASS** | Level 1, 2, 3 checks executed after final edit; all logs captured in `run-001`. |
| `ST1-10` Stage scope discipline & Stage 1 Final Report | **PASS** | Zero Stage 2+ features started; `FINAL_STAGE_1_REPORT.md` & `stage1-summary.json` completed; stopped at gate. |

*(Live PostgreSQL migrations, Better Auth runtime login, Redis BullMQ workers, and TrueForge hosted runtime remain `NOT TESTED` here by explicit Stage 1 scope definition — deferred to Stages 2 and 4.)*

---

## 13. Evidence Inventory (`project-evidence/stage-1/run-001/`)

- `inspection/01-initial-workspace-state.log` — Pre-change workspace & tool inventory
- `logs/01-npm-install.log` through `logs/11-final-bootstrap-check.log` — Full dependency install, build, typecheck, lint, schema export, env check, `uv sync`, Node test, Python `pytest`, and final post-edit bootstrap verification logs
- `verification/01-reference-pdfs-sha256.log` — PDF SHA-256 & page-count verification
- `verification/02-infra-and-gitignore.log` — Docker Compose template & `.gitignore` checks
- `verification/03-level3-audit.log` — Level 3 directory tree, Git boundary, secret scan, host service check, and live TCP loopback smoke test results
- `verification/stage1-summary.json` — Machine-readable Stage 1 verification summary
- `FINAL_STAGE_1_REPORT.md` — This final Stage 1 handover report

---

## 14. Stage 2 Handoff Notes & Recommendation

- **Recommendation:** **GO FOR STAGE 2 (SUBJECT TO HUMAN REVIEW AUTHORISATION)**
- **Checklist for Stage 2 Startup:**
  1. Copy `.env.example` to `.env` locally with strong generated credentials for `BETTER_AUTH_SECRET` and `POSTGRES_PASSWORD`.
  2. Start `infra/docker/docker-compose.yml` (`pgvector/pgvector:pg17` on `:5432` and `redis:7-alpine` on `:6379`) and verify `init-databases.sql` creates `genesis_app` and `trueforge`.
  3. Define Drizzle schemas across the **6 approved logical PostgreSQL schemas** (`auth`, `research`, `collaboration`, `knowledge`, `orchestration`, `audit`) in `@genesis/database` and generate versioned migrations under `infra/database/migrations/`.
  4. Wire Better Auth + Hono RBAC middleware + SSE event persistence + BullMQ job queues inside `apps/api`.
  5. Note that `StarletteDeprecationWarning` (`httpx` minor version with `starlette.testclient`) can be silenced or pinned in Stage 5/6 if desired; runtime FastAPI `uvicorn` serving is unaffected.

**Work is paused here at Stage 1 completion pending your review and explicit Stage 2 instruction.**
