# Genesis Research Lab — Seven-Stage Implementation Roadmap

**Document ID:** `ROADMAP-RUN-001 / SEVEN_STAGE_IMPLEMENTATION_ROADMAP`  
**Status:** Master Execution Plan (Authorisation Required Per Stage)

> [!IMPORTANT]
> No stage may begin without explicit project owner authorisation defining the stage number, starting/ending boundaries, and reference materials.

---

## Stage 1 — Project Foundation

- **Purpose:** Establish a clean, reproducible monorepo and infrastructure baseline capable of supporting all subsequent stages without touching the parent `CodexBase` repository.
- **Exact Scope:** Dedicated Git repository inside `genesis-research-lab`, workspace monorepo structure (`apps/web`, `apps/api`, `apps/sci-service`, `packages/shared`, `packages/mcp-genesis`, `packages/mcp-academic`), Node.js/TypeScript ESM tooling, Python/`uv` tooling, `.env.example` templates, Docker Compose definitions (PostgreSQL 17 + `pgvector` + Redis 7 + local storage volume), documentation conventions, and `project-evidence/stage-1/` skeleton.
- **Expected Implementation Work:**
  1. Run `git init` inside `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab` and create strict `.gitignore` (ignoring `.env`, `.env.local`, `node_modules`, `.venv`, `.next`, local storage blobs, and Docker data volumes).
  2. Configure root `package.json` (`"type": "module"`, `"engines": { "node": ">=22.14.0" }`, npm workspaces), base `tsconfig.base.json`, ESLint/formatting, and shared package scaffold (`packages/shared`).
  3. Scaffold minimal workspace entrypoints for `apps/web` (with `turbopack.root` configured), `apps/api`, and `apps/sci-service` (`uv` Python `3.12` `pyproject.toml`).
  4. Author Docker Compose configuration (`127.0.0.1`-bound PostgreSQL 17 `pgvector` and Redis 7, plus dedicated `trueforge` schema init script) and `.env.example` templates (zero real secrets).
  5. Document repository conventions and test runner scripts.
- **Components Involved:** Workspace filesystem, Git, Node `>=22.14.0` / npm `12.x`, TypeScript `7.x`, `uv` + Python `3.12`, Docker Compose.
- **Connections Required:** Local Docker engine verification (PostgreSQL & Redis Compose healthchecks only; no application DB schemas).
- **Dependencies:** Process 0 & Process 0.5 completion (Docker Engine healthy).
- **Inputs Required from Project Owner:** Explicit Stage 1 authorisation; confirmation of monorepo directory layout if any naming preference differs.
- **Outputs:** Clean monorepo skeleton, pinned toolchain manifests, `.env.example`, Docker Compose infrastructure files, passing foundation smoke tests, and `project-evidence/stage-1/run-001/REPORT.md`.
- **Tests:** Workspace `tsc --noEmit` across TS packages, Python `uv` environment import check, Docker Compose `config` + healthcheck test, `.gitignore` secret-safety verification.
- **Acceptance Criteria:** Fresh `npm install` + `uv sync` + `tsc` + `docker compose config` pass with zero errors; isolated `.git` verified (`git rev-parse --show-toplevel` returns `genesis-research-lab`, never `CodexBase`); zero business schema or full website implemented.
- **Explicitly Outside Stage 1:** Application database schemas/migrations, Better Auth implementation, business API routes, actual website pages/UI, TrueForge hosted deployment, agent creation, ingestion pipelines.

---

## Stage 2 — Database and Backend

- **Purpose:** Implement the complete persistent PostgreSQL/Redis application infrastructure, authentication, RBAC collaboration, file storage, and API contracts.
- **Exact Scope:** Logical PostgreSQL schemas (`auth`, `app`, `research`, `collaboration`, `knowledge`, `orchestration`, `audit`), Drizzle migrations, `pgvector` (`1024`-dim) tables/indexes, Better Auth accounts/sessions, user profiles, multi-user projects, invitations & access requests, role + explicit approval permissions, `50 MB` file upload & storage service, research/approval REST APIs, Redis/BullMQ queues, persisted `workflow_events` + SSE endpoint (`Last-Event-ID`), and backend error/security middleware.
- **Expected Implementation Work:**
  1. Implement Drizzle schemas and SQL migrations for all 7 logical schemas (isolated from TrueForge's `trueforge` schema).
  2. Configure Better Auth (`BETTER_AUTH_URL`, Postgres adapter in `auth` schema) with session cookies and user profile endpoints (`app` schema).
  3. Implement project CRUD, discoverable vs. private project visibility, memberships (`owner`, `admin`, `researcher`, `viewer`), explicit approval grants (`approve_research_plan`, `approve_methodology`), invitations, and owner-approved access requests (`collaboration` schema).
  4. Implement `50 MB` multipart file upload/download APIs with SHA-256 checksums, storage abstraction (`storage/local` with S3-ready interface), and `research.files` metadata.
  5. Implement `orchestration` checkpoint/approval tables, `audit.workflow_events` persistence, Redis Pub/Sub relay, and reconnectable SSE endpoint (`GET /api/projects/:id/runs/:runId/events`).
  6. Implement BullMQ base queue scaffolding (including `global-inference-queue` `concurrency: 1` contract) and centralized Hono Zod error/RBAC middleware.
- **Components Involved:** Node.js + Hono (`apps/api`), Better Auth, Drizzle ORM, Zod, PostgreSQL 17 + `pgvector`, Redis 7 + BullMQ, local/object file storage, `packages/shared` contracts.
- **Connections Required:** `apps/api` <-> PostgreSQL (`127.0.0.1`), `apps/api` <-> Redis (`127.0.0.1`), `apps/api` <-> local file storage directory.
- **Dependencies:** Stage 1 monorepo & Docker Compose infrastructure.
- **Inputs Required from Project Owner:** Explicit Stage 2 authorisation; confirmation of any authentication policy nuances (e.g., email/password vs. invite-only registration) if non-default.
- **Outputs:** Migrated PostgreSQL schemas, running `apps/api` backend, OpenAPI/Zod API contracts, integration test suite, and `project-evidence/stage-2/run-001/REPORT.md`.
- **Tests:** Migration up/verify tests, Better Auth signup/login/session tests, multi-user RBAC & cross-project isolation tests (`200`/`401`/`403`/`404`), access-request approval workflow tests, `50 MB` upload boundary & checksum tests, persisted-event SSE reconnect (`Last-Event-ID`) tests, Drizzle rollback tests.
- **Acceptance Criteria:** Every project endpoint enforces authentication and backend RBAC; discoverable unapproved projects expose zero confidential files/chunks; `workflow_events` persist prior to SSE delivery; all API and DB tests pass.
- **Explicitly Outside Stage 2:** Production frontend UI (Stage 3), TrueForge 7-agent creation & Genesis MCP (Stage 4), document parsing/OCR/embeddings/Whisper/Academic MCP (Stage 5), autonomous research orchestration loops (Stage 6).

---

## Stage 3 — Frontend Implementation

- **Purpose:** Build the complete Genesis Research Lab web application matching the owner's authoritative 20-page frontend specification PDF and wired to the real Stage 2 backend APIs.
- **Exact Scope:** Public landing page, particle transformation animation, login/signup, Dashboard, My Research page, Three-Panel Research Workspace (Resource panel, Genesis Activity panel, Report/Output panel), file preview, Data Storage view, Settings, account/navigation menus, collaboration interfaces (invitations, access requests, role/approval management), responsive layouts, dark/light/system themes, real API integration, and live SSE workflow rendering.
- **Expected Implementation Work:**
  1. Parse and trace every screen, interaction, layout rule, and state specified in the supplied 20-page UI specification PDF without redesigning it.
  2. Implement theme provider (`dark` / `light` / `system`), navigation shell, landing page + particle animation, and Better Auth login/signup pages.
  3. Implement Dashboard, My Research, project creation/discovery, and collaboration UI (members, invitations, access requests, approval toggles).
  4. Implement the 3-panel research workspace, file upload (`<= 50 MB`), file previewer, Data Storage manager, and Settings.
  5. Wire all forms/actions to `apps/api` REST endpoints and connect the Genesis Activity panel to live reconnectable SSE (`Last-Event-ID`) distinguishing running, paused/question, failed, and completed states.
- **Components Involved:** `apps/web` (Next.js 16, React 19, TypeScript, Tailwind CSS, shadcn/ui), `packages/shared`, `apps/api` (Stage 2 backend).
- **Connections Required:** Browser <-> `apps/web`, `apps/web` <-> `apps/api` (REST + Better Auth cookies + SSE).
- **Dependencies:** Stage 2 backend & APIs; **owner-supplied 20-page frontend specification PDF**.
- **Inputs Required from Project Owner:** Explicit Stage 3 authorisation + **the 20-page Genesis Research Lab frontend specification PDF** (and any brand assets/logos if referenced by the PDF).
- **Outputs:** Complete functional Next.js frontend wired to real Stage 2 APIs, Playwright/browser verification screenshots & logs, and `project-evidence/stage-3/run-001/REPORT.md`.
- **Tests:** `next typegen`, `tsc --noEmit`, `next build`, browser verification across desktop & mobile viewports, dark/light/system theme checks, real auth/project/upload/collaboration/SSE UI-to-PostgreSQL integration tests.
- **Acceptance Criteria:** Visual and functional fidelity to the 20-page PDF; zero static/fake-data stubs for Stage 2 features (AI execution controls gracefully show Stage 4/6 readiness status until enabled); all browser & build checks pass.
- **Explicitly Outside Stage 3:** Creating the 7 TrueForge agents or Genesis MCP (Stage 4), document ingestion/embeddings (Stage 5), autonomous multi-agent execution (Stage 6).

---

## Stage 4 — TrueForge and Local AI Architecture

- **Purpose:** Establish the hosted TrueForge runtime, register local Ollama models, build the custom Genesis MCP server, create the seven saved specialist agents, and wire sequential global inference scheduling from the Genesis backend.
- **Exact Scope:** Dedicated hosted TrueForge instance (`STANDALONE=false`, `main.js` + `controller-main.js`, PostgreSQL `trueforge` schema, Redis), `ollama-local` provider registration, verified skills audit/mapping, custom **Genesis MCP** Streamable HTTP server (`packages/mcp-genesis`), creation of **GENESIS, ATLAS, HYPATIA, ARCHIMEDES, NEWTON, GAUSS, DA VINCI** with exact verified IDs and `dynamic_sub_agents: { enabled: false }`, TrueForge SDK integration in `apps/api`, approval pause/resume adapter, and Global Inference Scheduler enforcement.
- **Expected Implementation Work:**
  1. Provision hosted TrueForge (`STANDALONE=false`) connected to PostgreSQL (`trueforge` schema) + Redis, with `TRUEFORGE_API_KEY`, `NETWORK_POLICY_ENABLED=true`, `OUTBOUND_URL_ALLOWED_HOSTS='["localhost","127.0.0.1","host.docker.internal"]'`, and `SANDBOX_FILE_MAX_BYTES_FOR_DOWNLOAD=52428800`.
  2. Configure `ollama-local` models (`qwen3.5:4b`, `qwen2.5-coder:7b`, `gemma4:e4b`, `qwen3-embedding:0.6b`), Daytona sandbox provider, and Parallel web search provider in hosted TrueForge.
  3. Build and register **Genesis MCP** (Streamable HTTP with internal auth header) exposing safe project context, checkpoint read/write, and artifact lookup tools.
  4. Create the 7 saved agents in TrueForge with `dynamic_sub_agents: { enabled: false }`, exact model IDs, role-appropriate system prompts, built-in Parallel `web_search` on `GENESIS` & `ATLAS` only, and explicit `gemma4:e4b` tool-call verification (using structured JSON contract for GAUSS if needed, matching NEWTON's verified pattern).
  5. Connect `@truefoundry/trueforge-sdk` inside `apps/api` exclusively through the BullMQ `concurrency: 1` Global Inference Scheduler, and create the Agent Registry + approval resume bridge.
- **Components Involved:** TrueForge `0.189.0` hosted (`main.js` + `controller-main.js`), PostgreSQL (`trueforge` schema), Redis, Ollama, `@truefoundry/trueforge-sdk`, `packages/mcp-genesis`, `apps/api`, Daytona provider.
- **Connections Required:** `apps/api` -> TrueForge Hosted (`TRUEFORGE_API_KEY`), TrueForge -> Ollama (`11434` / `host.docker.internal:11434`), TrueForge -> Genesis MCP (Streamable HTTP), TrueForge -> Daytona, TrueForge -> Parallel Web Search / `deepwiki` / `exa`.
- **Dependencies:** Stage 2 (`apps/api`, Postgres, Redis, BullMQ scheduler skeleton).
- **Inputs Required from Project Owner:** Explicit Stage 4 authorisation; hosted TrueForge secrets (`TRUEFORGE_API_KEY`, Daytona API key, Parallel Web Search key); agent prompt refinements if supplied.
- **Outputs:** Running hosted TrueForge with all 7 saved agents, Genesis MCP server, SDK bridge, concurrency=1 proof tests, and `project-evidence/stage-4/run-001/REPORT.md`.
- **Tests:** Hosted migration/health checks, agent CRUD/registry verification, Genesis MCP tool discovery/invocation/error tests, `gemma4:e4b` tool/JSON contract test, NEWTON structured artifact validation test, TrueForge approval pause/resume test, concurrent queue load test verifying `maxSimultaneous === 1`.
- **Acceptance Criteria:** All 7 agents exist in hosted TrueForge with exact IDs and `dynamic_sub_agents.enabled = false`; zero parallel local inferences possible under load; Genesis MCP connects cleanly with `NETWORK_POLICY_ENABLED=true`.
- **Explicitly Outside Stage 4:** Full research ingestion pipelines/OCR/Whisper/Academic MCP (Stage 5), autonomous multi-stage research execution loops & final report orchestration (Stage 6).

---

## Stage 5 — Research Ingestion and External Connections

- **Purpose:** Enable Genesis to ingest, extract, transcribe, chunk, embed (`qwen3-embedding:0.6b`), and retrieve heterogeneous research materials with strict provenance and project isolation, alongside external academic discovery.
- **Exact Scope:** `apps/sci-service` (Python 3.12 FastAPI) ingestion endpoints + Node ingestion workers for PDF, DOC/DOCX, Excel/CSV datasets, OCR, image/diagram analysis (using `qwen3.5:4b` or `gemma4:e4b` vision under Global Inference Queue), URL extraction, YouTube transcript extraction, English-only audio transcription (`Whisper` under Global Inference Queue), chunking, `qwen3-embedding:0.6b` (`1024`-dim) generation under Global Inference Queue, `pgvector` hybrid retrieval, **Academic MCP** (`packages/mcp-academic`) for publication discovery + DOI metadata + source verification, and Universal Knowledge Database (`public_corpus` vs `project_private`) isolation.
- **Expected Implementation Work:**
  1. Build `apps/sci-service` extractors for PDF, DOCX, XLSX/CSV, OCR, and English audio transcription (`faster-whisper` / confirmed Whisper engine).
  2. Implement Node ingestion pipeline (`ingestion-preprocess-queue` -> `global-inference-queue` for embeddings, vision diagram descriptions, and audio transcription) storing provenance (`source_id`, `page`, `row_range`, `timestamp`, `checksum`).
  3. Implement `knowledge.chunks` `pgvector` indexing and scoped retrieval APIs (strict `project_id` isolation for private uploads; `visibility = 'public_corpus'` for Universal Knowledge DB).
  4. Build and register **Academic MCP** (Streamable HTTP) for `ATLAS` (arXiv, Crossref/DOI, Semantic Scholar/OpenAlex/PubMed metadata & citation verification) and verify `deepwiki`/`exa` usage rules.
  5. Wire Stage 3 Resource panel & Data Storage UI ingestion statuses to real ingestion/retrieval endpoints.
- **Components Involved:** `apps/sci-service` (Python 3.12 FastAPI), `apps/api` ingestion workers, `packages/mcp-academic`, TrueForge + Ollama (`qwen3-embedding:0.6b`, vision, Whisper), PostgreSQL `knowledge` & `research` schemas, `apps/web` Resource panel.
- **Connections Required:** `apps/api` <-> `apps/sci-service`, `apps/api` -> Ollama (`/v1/embeddings` via Global Queue), TrueForge (`ATLAS`) -> Academic MCP / Parallel `web_search` / `exa` / `deepwiki`, `apps/api` <-> PostgreSQL `pgvector`.
- **Dependencies:** Stage 2 (DB/storage/BullMQ), Stage 4 (TrueForge hosted + Global Inference Queue).
- **Inputs Required from Project Owner:** Explicit Stage 5 authorisation; confirmation of local English Whisper engine (`faster-whisper` vs `whisper.cpp`) and whether optional `github`/`linear` connectors should be re-authenticated or skipped.
- **Outputs:** Working multimodal ingestion pipeline, `pgvector` retrieval service, Academic MCP server, provenance-tracked citations, and `project-evidence/stage-5/run-001/REPORT.md`.
- **Tests:** PDF/DOCX/CSV/XLSX/URL/YouTube/image/English-audio ingestion tests, `50 MB` file test, `1024`-dim `pgvector` recall & provenance tests, cross-project/Universal Knowledge isolation security test (confirming private user upload never leaks globally), Academic MCP DOI/citation lookup tests, global queue `concurrency: 1` test mixing ingestion + chat.
- **Acceptance Criteria:** All supported input formats ingest into provenance-tagged chunks/metadata; embeddings and audio transcription obey `concurrency: 1`; zero cross-project or private-to-global data leakage; Academic MCP operational for `ATLAS`.
- **Explicitly Outside Stage 5:** Full autonomous GENESIS multi-agent planning/loopback orchestration and final deliverable synthesis (Stage 6).

---

## Stage 6 — Genesis Orchestration and Autonomous Research

- **Purpose:** Make the entire seven-agent architecture operate end-to-end as an autonomous, checkpointed, human-gated scientific research system.
- **Exact Scope:** GENESIS state machine (`plan -> await_plan_approval -> literature -> hypothesis -> experiment_design -> simulation -> analysis -> validation -> report -> completed`, with dynamic loopbacks and `paused_question` / `failed` recovery), research-plan approval gate, dynamic specialist routing, gap/evidence loopback, **Daytona Execution Controller** for NEWTON's validated `python_simulation` artifacts (`absolute /tmp/...` paths, `download-sandbox-file` / `@daytona/sdk` retrieval, SHA-256 persistence), GAUSS deterministic numerical/statistical validation via `apps/sci-service` & Daytona, DA VINCI structured citation/report synthesis, checkpoint resume, and live UI updates.
- **Expected Implementation Work:**
  1. Implement the persistent Orchestrator state machine in `apps/api` (`orchestration` & `audit` schemas), persisting every transition and checkpoint before SSE emission.
  2. Implement mandatory **Research Plan Approval** gate (and configurable methodology/tool approval gates) checked against `collaboration` user permissions (`Owner` / explicit approval grant).
  3. Implement structured JSON handoff validation (Zod schemas) between GENESIS, ATLAS, HYPATIA, ARCHIMEDES, NEWTON, GAUSS, and DA VINCI, enforcing distinction between source-derived evidence, model interpretation, deterministic calculations, simulation outputs, and validated findings.
  4. Implement the **Daytona Execution Controller**: validate NEWTON's `python_simulation` JSON -> provision/execute in Daytona -> retrieve output artifacts (`200`) -> compute SHA-256 -> store persistently -> feed errors back to NEWTON for bounded debugging retries.
  5. Implement GAUSS quantitative validation calls to `apps/sci-service` (NumPy/SciPy/SymPy/Pandas/Matplotlib) and DA VINCI report generation (rendering into Stage 3 Report/Output panel).
  6. Implement human clarification pause/resume (`paused` -> `user.question_response` / `user.tool_approval` -> checkpoint resume) and failure retry from saved stage checkpoints.
- **Components Involved:** All 7 TrueForge agents, `apps/api` Orchestrator + Daytona Execution Controller + Global Inference Scheduler, `packages/mcp-genesis`, `packages/mcp-academic`, `apps/sci-service`, Daytona, PostgreSQL, Redis, `apps/web` 3-panel workspace.
- **Connections Required:** Full closed-loop connectivity across `apps/web` <-> `apps/api` <-> TrueForge SDK <-> 7 Agents <-> Genesis/Academic MCP + Parallel/Exa/DeepWiki + Daytona + `apps/sci-service` + Ollama (via Global Scheduler).
- **Dependencies:** Stage 3 (workspace UI), Stage 4 (7 agents & Genesis MCP), Stage 5 (ingestion, `pgvector` retrieval, Academic MCP).
- **Inputs Required from Project Owner:** Explicit Stage 6 authorisation; any specific agent prompt/handoff rubric PDFs or report formatting templates if supplied; solar thermal collector demonstration objective/seed materials (or prepared for Stage 7).
- **Outputs:** Autonomous research workflow engine, verified Daytona simulation controller, checkpoint/recovery & approval flows, report generator, and `project-evidence/stage-6/run-001/REPORT.md`.
- **Tests:** Planning + approval gate enforcement tests, multi-agent loopback tests, NEWTON -> Daytona -> artifact SHA-256 tests (including intentional Python bug -> NEWTON debug recovery), GAUSS deterministic verification tests, mid-run pause/disconnect/SSE-replay/checkpoint-resume tests, DA VINCI citation provenance tests.
- **Acceptance Criteria:** A research objective progresses from plan -> owner approval -> literature/hypothesis/design -> Daytona simulation -> GAUSS validation -> DA VINCI report with persisted checkpoints, zero host code execution, and strict `concurrency: 1` model scheduling.
- **Explicitly Outside Stage 6:** Final comprehensive multi-user stress/security verification and the complete end-to-end solar thermal collector demonstration sign-off (Stage 7).

---

## Stage 7 — Complete System Integration and Testing

- **Purpose:** Verify the entire Genesis Research Lab platform end-to-end across correctness, security, collaboration, resource discipline, browser usability, and complete operational documentation.
- **Exact Scope:** Comprehensive unit, integration, DB, API, frontend, Playwright browser, multi-user RBAC, concurrency=1, Daytona, RAG recall/citation, recovery, security/secret-leakage, performance/resource audits, operational runbooks, and a full end-to-end **solar thermal collector research** demonstration (without domain-specific hardcoding).
- **Expected Implementation Work:**
  1. Execute full automated test suites across `apps/web`, `apps/api`, `apps/sci-service`, `packages/shared`, `packages/mcp-genesis`, and `packages/mcp-academic`.
  2. Execute multi-user collaboration, access-request, permission-denial, and Universal Knowledge isolation security tests.
  3. Execute end-to-end browser tests (Playwright) covering auth, project creation, upload (`<= 50 MB`), plan approval, live SSE workspace updates, pause/question resume, simulation artifact preview, and report export.
  4. Run the complete **solar thermal collector** demonstration end-to-end as a domain-independent proof of the platform, verifying source provenance, Daytona isolation, GAUSS numerical validation, and final deliverable accuracy.
  5. Perform secret/credential leak scans, SSRF/CORS/auth boundary audits, memory/GPU concurrency checks (`maxSimultaneous === 1`), and author local setup/operation/troubleshooting runbooks.
- **Components Involved:** Complete platform stack (Next.js, Hono, Better Auth, PostgreSQL + `pgvector`, Redis + BullMQ, Hosted TrueForge, Ollama, 7 agents, Genesis/Academic MCPs, Daytona, Python FastAPI).
- **Connections Required:** Every production-target local connection active and verified simultaneously under realistic workflows.
- **Dependencies:** Stages 1 through 6 completed and approved.
- **Inputs Required from Project Owner:** Explicit Stage 7 authorisation; solar thermal collector demonstration prompt/seed documents (if specific papers/datasets are preferred by the owner).
- **Outputs:** Full test reports, Playwright screenshots/traces, security & concurrency audit logs, local operations/troubleshooting guide, solar thermal demonstration deliverables, and `project-evidence/stage-7/run-001/REPORT.md`.
- **Tests:** Full unit + integration + E2E + browser + RBAC + concurrency=1 + security + performance + solar thermal demonstration test matrix (all Section 9 Stage 7 items).
- **Acceptance Criteria:** Zero `FAIL`/`BLOCKED` items on required gates; zero secret exposure; `maxSimultaneous === 1` confirmed across full E2E run; zero host execution of generated code; complete local reproducibility from documented setup steps.
- **Explicitly Outside Stage 7:** Public cloud deployment, external hosting, or GitHub publishing (project remains local-first per current scope).
