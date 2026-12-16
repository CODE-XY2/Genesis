# Genesis Research Lab — Master System Architecture

**Document ID:** `ROADMAP-RUN-001 / MASTER_SYSTEM_ARCHITECTURE`  
**Status:** Consolidated Architecture Blueprint (Pre-Stage 1)  
**Baseline Evidence:** [Process 0 Report](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/docs/process-0/PROCESS_0_CAPABILITY_REPORT.md), [Process 0.5 Report](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/REPORT.md), [Architecture Audit](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/architecture-review/01-architecture-audit.md)

---

## 1. High-Level Topology & Trust Boundaries

```text
Researcher / Browser (Untrusted Client)
    │  HTTPS / Cookie Session / SSE (Last-Event-ID)
    ▼
Next.js 16 Frontend (apps/web)
    │  Typed REST + SSE Proxy / CORS-restricted API calls
    ▼
Genesis Backend API (apps/api — Node.js >=22.14 + TypeScript + Hono 5 + Better Auth + Drizzle + Zod)
    ├── Auth & Project RBAC Middleware (Owner / Admin / Researcher / Viewer + Explicit Approval Grants)
    ├── PostgreSQL 17 + pgvector (Application schemas: auth, app, research, collaboration, knowledge, orchestration, audit)
    ├── File / Object Storage (Local volume in dev, S3-compatible interface; 50 MB/file limit; SHA-256 checksums)
    ├── Redis 7 + BullMQ
    │      ├── Ingestion Queue (chunking, extraction) -> enqueues embedding/OCR into Global Inference Queue
    │      ├── Global Inference Scheduler (concurrency = 1) -> TrueForge turns | Ollama embeddings | Audio transcription
    │      └── Pub/Sub Event Relay (after PostgreSQL event persistence)
    ├── Genesis Orchestrator & Checkpoint Engine
    │      └── @truefoundry/trueforge-sdk (Authenticated via TRUEFORGE_API_KEY)
    │             ▼
    │      TrueForge 0.189.0 Hosted Runtime (STANDALONE=false, PostgreSQL schema `trueforge`, Redis peering, controller-main)
    │             ├── 7 Specialist Agents (dynamic_sub_agents.enabled = false on all 7)
    │             ├── Built-in Parallel web_search (GENESIS & ATLAS)
    │             ├── External MCP Connectors (deepwiki, exa, future Academic MCP)
    │             ├── Genesis MCP Server (Streamable HTTP, internal service token)
    │             └── Daytona Sandbox Provider (execution + absolute-path download-sandbox-file)
    ├── Ollama 0.40.16 (http://localhost:11434 or http://host.docker.internal:11434 from containers)
    ├── Daytona Execution Controller (@daytona/sdk / controlled TrueForge Daytona runner)
    └── Python 3.12 FastAPI Scientific Services (NumPy, Pandas, SciPy, SymPy, Matplotlib; deterministic calculations)
```

---

## 2. Component Ownership & Responsibilities

### 2.1 Frontend (`apps/web` — Next.js 16 + React 19 + Tailwind + shadcn/ui)
- **Owns:** Rendering the public landing page, particle animation, auth flows, dashboard, My Research, 3-panel research workspace (Resources, Genesis Activity, Report/Output), file previews, Data Storage view, settings, collaboration UI, and theme switching (`dark`/`light`/`system`).
- **Constraints:** Never holds DB credentials, TrueForge API keys, Daytona keys, or Ollama URLs. Consumes typed API contracts and reconnectable SSE streams (`Last-Event-ID`). Must follow the owner's 20-page UI specification PDF (pending delivery for Stage 3).

### 2.2 Genesis Backend API (`apps/api` — Node.js + Hono + Better Auth + Drizzle + Zod)
- **Owns:**
  - User authentication and session management (Better Auth in `auth` schema).
  - Project discovery, RBAC enforcement (`Owner`, `Administrator`, `Researcher`, `Viewer`), invitations, access requests, and explicit approval privileges (`collaboration` schema).
  - File upload validation (`<= 50 MB`), MIME/magic-byte verification, local/object storage persistence, and metadata/checksum tracking (`research` schema).
  - Workflow state machine, human approval gates, checkpoint persistence, and persisted `workflow_events` before SSE emission (`orchestration` & `audit` schemas).
  - **Global Inference Scheduler** (`concurrency: 1` BullMQ worker / Redis lock) gating every call to TrueForge turns, `qwen3-embedding:0.6b`, and audio transcription.
  - Typed HTTP client to Python FastAPI scientific services and Daytona execution controller.

### 2.3 PostgreSQL 17 + `pgvector 1.0.0` (Single Server, Logically Separated)
- **TrueForge Internal Schema:** `trueforge` (`POSTGRES_SCHEMA=trueforge`), containing TrueForge's `28` Kysely-managed tables and migrations. Genesis Backend never writes directly to `trueforge.*` tables.
- **Genesis Application Schemas (7 logical schemas managed by Drizzle ORM migrations):**
  1. `auth` — Better Auth users, sessions, accounts, verification records.
  2. `app` — User profiles, preferences, UI settings, global app metadata.
  3. `research` — Projects, objectives, constraints, source materials, uploaded file metadata, storage keys, checksums, ingestion jobs, deliverables/reports.
  4. `collaboration` — Project memberships (`owner`, `admin`, `researcher`, `viewer`), explicit permission grants (`approve_research_plan`, `approve_methodology`), invitations, access requests (never exposing private project details prior to approval).
  5. `knowledge` — Document chunks, `vector(1024)` embeddings (`qwen3-embedding:0.6b`), provenance metadata, and explicit visibility partitioning (`project_private` vs `public_corpus` Universal Knowledge Database).
  6. `orchestration` — Research workflow runs, stage checkpoints, TrueForge session/turn ID mappings, agent handoff payloads, human questions, approval gates, simulation job records, Daytona artifact references.
  7. `audit` — Append-only security, permission, approval, and workflow event log (`workflow_events` with monotonic per-run sequence IDs for SSE replay).

### 2.4 Redis 7 + BullMQ (Shared Infrastructure, Logically Partitioned)
- **TrueForge Peering:** Dedicated Redis DB index or key prefix (`REDIS_URL=.../1` or prefix isolation) used by TrueForge `0.189.0` Request-Reply and SSE stream peering.
- **Genesis Queues:** Separate Redis DB index (`.../0`) hosting:
  - `global-inference-queue` (**strict `concurrency: 1`**) — executes TrueForge agent turns, Ollama `/v1/embeddings` batches, and English audio transcription tasks one at a time.
  - `ingestion-preprocess-queue` — non-LLM CPU work (PDF/DOCX/CSV parsing, hashing, chunk splitting) which then enqueues embedding tasks onto `global-inference-queue`.
  - Redis Pub/Sub channels (`genesis:run:<runId>:events`) notified *only after* PostgreSQL `audit.workflow_events` commit.

### 2.5 TrueForge Hosted Runtime (`0.189.0`, `STANDALONE=false`) & Seven Agents
- Runs `dist/main.js` (API/session server) + `dist/controller-main.js` (schedules/memory controller), secured with `TRUEFORGE_API_KEY`, `NETWORK_POLICY_ENABLED=true`, and `OUTBOUND_URL_ALLOWED_HOSTS='["localhost","127.0.0.1","host.docker.internal"]'`.
- **Mandatory Agent Runtime Settings:**
  - `config.dynamic_sub_agents: { enabled: false }` on all 7 agents (verified in `@truefoundry/trueforge-core/dist/agent-session/builtinsFromSpec.mjs`, because schema default is `true`).
  - `model.type: "fixed"` with exact verified TrueForge identifiers (`auto` routing disabled as unsupported locally).
  - `config.web_search: { enabled: true }` (built-in Parallel provider) **only** on `GENESIS` and `ATLAS` — `parallel-web` MCP is **not** attached to avoid duplicate tools and the `24,000`-char MCP `web_fetch` cap.

| Agent | Exact TrueForge Model ID | Ollama Tag | Primary Role | Tools / Connectors |
| :--- | :--- | :--- | :--- | :--- |
| **GENESIS** | `ollama-local/qwen-3-5-4b` | `qwen3.5:4b` | Central controller, planning, routing, recovery | Built-in Parallel `web_search`, `Genesis MCP` |
| **ATLAS** | `ollama-local/qwen-3-5-4b` | `qwen3.5:4b` | Literature discovery, citations, source verification | Built-in Parallel `web_search`, `deepwiki`/`exa` (selective), future `Academic MCP` |
| **HYPATIA** | `ollama-local/qwen-3-5-4b` | `qwen3.5:4b` | Hypothesis evaluation, evidence assessment, gaps | `Genesis MCP` |
| **ARCHIMEDES** | `ollama-local/qwen-3-5-4b` | `qwen3.5:4b` | Experiment design, methodology, simulation specs | `Genesis MCP` |
| **NEWTON** | `ollama-local/qwen-2-5-coder-7b` | `qwen2.5-coder:7b` | Python simulation code, debugging, recovery | Structured JSON output (`json_object`) -> Backend Daytona Controller (no native tool calling) |
| **GAUSS** | `ollama-local/gemma-4-e-4b` | `gemma4:e4b` | Numerical/statistical analysis, quantitative validation | `Genesis MCP` / Structured JSON -> Python FastAPI & Daytona |
| **DA VINCI** | `ollama-local/qwen-3-5-4b` | `qwen3.5:4b` | Scientific writing, citations, final deliverables | `Genesis MCP` |
| *(Retrieval)* | `ollama-local/qwen-3-embedding-0-6b` | `qwen3-embedding:0.6b` | `1024`-dim vector embeddings (not conversational) | Backend `/v1/embeddings` via Global Inference Queue |

### 2.6 Custom MCP Servers & External Connectors
- **Genesis MCP (Stage 4):** Custom Streamable HTTP MCP server hosted internally by Genesis Backend (or dedicated workspace package), authenticated via service header token, allowing TrueForge agents to read project objectives, fetch retrieved knowledge chunks, inspect simulation results, and write structured stage handoffs/checkpoints back to Genesis Backend without raw DB access.
- **Academic MCP (Stage 5):** Custom Streamable HTTP MCP server exposing normalized academic search and DOI/metadata lookup (e.g., arXiv, Crossref, Semantic Scholar, PubMed) for `ATLAS`.
- **Verified Existing Connectors:** `deepwiki` (`3` tools), `exa` (`2` tools), `sentry` (`83` tools). (`github` `502` and `linear` `422` are non-blocking/optional and excluded from the core scientific path unless repaired by the owner).

### 2.7 Daytona Sandbox & Python Scientific Services
- **Daytona (`@daytona/sdk` / TrueForge `trueforge-sandbox-env`):** Mandatory isolation boundary for all NEWTON-generated simulation scripts and any untrusted code execution. All outputs must use explicit absolute sandbox paths (`/tmp/...` or `/opt/tf/artifacts/...`), be retrieved immediately (either via `@daytona/sdk` or TrueForge `download-sandbox-file` with `SANDBOX_FILE_MAX_BYTES_FOR_DOWNLOAD` raised from `20 MiB` to `52428800` if >20 MB sandbox outputs are expected), SHA-256 hashed, and persisted in Genesis file storage.
- **Python Scientific Services (`apps/sci-service` — Python 3.12 via `uv`, FastAPI):** Stateless deterministic scientific calculation API (NumPy, Pandas, SciPy, SymPy, Matplotlib) called synchronously/with bounded timeouts over HTTP from the Node backend for GAUSS validation, dataset profiling, and document/figure preprocessing. Never executes arbitrary LLM-generated code on the host and never calls Ollama directly outside the Global Inference Queue.

---

## 3. Communication Patterns, Error Propagation & Security Controls

| Path | Pattern | Auth & Validation | Error Propagation & Recovery |
| :--- | :--- | :--- | :--- |
| Browser -> Next.js -> Hono | Sync HTTP (`REST` + `Zod`) & `SSE` | Better Auth cookie + RBAC middleware | Structured `{ code, message, details }`; SSE `Last-Event-ID` replays `audit.workflow_events` |
| Backend -> PostgreSQL / Storage | Sync Drizzle transactions | Least-privilege DB role; `project_id` scoping | Transaction rollback on failure; SHA-256 verification on storage reads |
| Backend -> Global Inference Queue | Async BullMQ (`concurrency: 1`) | Internal queue job signed with `runId` & `projectId` | Retry with backoff on transient Ollama/network error; stage checkpoint saved before failure state |
| Backend -> TrueForge Hosted | Sync control REST + SSE stream / async turn poll | `TRUEFORGE_API_KEY` Bearer/service auth | Incremental SSE parser; `paused` turns create `orchestration.approvals` record and resume via `user.tool_approval` |
| TrueForge Agent -> Genesis MCP | Streamable HTTP (`OUTBOUND_URL_ALLOWED_HOSTS`) | Internal bearer header + `session_id` -> `project_id` binding | MCP `isError: true` returns structured domain errors without crashing the turn |
| Backend -> Python FastAPI | Sync HTTP (`AbortSignal.timeout`) | Internal localhost/Docker network + Pydantic schemas | `422` validation errors and timeouts caught by backend and recorded on run step |
| Backend -> Daytona | Controlled execution + file download | `DAYTONA_API_KEY` / TrueForge sandbox provider | Non-zero exit codes captured with `stdout`/`stderr` and routed back to NEWTON for debugging loop |

---

## 4. Reconciling Process 0 / 0.5 Findings with Architectural Requirements

1. **50 MB Upload Limit vs. TrueForge 20 MiB / 30 MiB Defaults:** Section 3 mandates **50 MB per file**, whereas TrueForge's `MAX_REQUEST_BODY_BYTES` defaults to `30 MiB` and `SANDBOX_FILE_MAX_BYTES_FOR_DOWNLOAD` defaults to `20 MiB`. **Resolution:** User uploads go to Genesis Backend (`50 MB` limit), never through TrueForge request bodies; Genesis MCP passes file excerpts/paths rather than raw `50 MB` blobs; and `SANDBOX_FILE_MAX_BYTES_FOR_DOWNLOAD=52428800` (or direct `@daytona/sdk` download) is configured in Stage 4/6 for large simulation outputs.
2. **`qwen2.5-coder:7b` Native Tool-Call Failure:** Resolved by keeping `qwen2.5-coder:7b` for NEWTON with `response_format: { type: "json_object" }` + Zod validation + backend Daytona execution controller (verified `3/3` in Process 0.5).
3. **`gemma4:e4b` (`GAUSS`) Tool-Calling Unverified:** Process 0.5 tested `gemma4:e4b` chat inference (`OK`), not tool calling. **Resolution:** Stage 4 will verify `gemma4:e4b` tool calling and default GAUSS to the same deterministic structured JSON contract -> backend Python FastAPI / Daytona dispatch pattern if native tool calling proves flaky.
4. **Audio Transcription Engine Missing:** Stage 5 & Section 7A require English-only audio transcription gated by the global scheduler, but no Whisper engine is installed yet. **Resolution:** Explicitly select and install `faster-whisper` (or `whisper.cpp`) inside the Stage 5 Python `uv` environment, invoked exclusively under a `global-inference-queue` lease.
5. **Hosted TrueForge Secret Re-Entry:** Standalone SQLite secrets do not auto-migrate to PostgreSQL `STANDALONE=false`. **Resolution:** Stage 4 includes an explicit credential provisioning step using `.env` and TrueForge Settings API.
