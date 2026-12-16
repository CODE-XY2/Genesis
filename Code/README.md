<div align="center">

<br />

<img src="docs/assets/genesis-mark.svg" alt="Genesis Scientific Research Emblem" width="92" height="92" />

<br /><br />

<img src="docs/assets/genesis-wordmark.svg" alt="GENESIS — Dimensional Emerald Wordmark" width="660" />

### Autonomous Scientific Research Lab

*A general-purpose, human-supervised scientific research platform combining structured multi-agent orchestration, isolated Daytona cloud execution, deterministic Python analysis, and SHA-256 verifiable provenance.*

<br />

[![Next.js](https://img.shields.io/badge/Next.js-16.5-07110D?style=flat-square&logo=next.js&logoColor=34D399)](https://nextjs.org/)
[![Hono](https://img.shields.io/badge/Hono-5-07110D?style=flat-square&logo=hono&logoColor=34D399)](https://hono.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-07110D?style=flat-square&logo=typescript&logoColor=34D399)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17_+_pgvector-07110D?style=flat-square&logo=postgresql&logoColor=34D399)](https://www.postgresql.org/)
[![FastAPI](https://img.shields.io/badge/Python_3.12-FastAPI-07110D?style=flat-square&logo=fastapi&logoColor=34D399)](https://fastapi.tiangolo.com/)
[![Redis](https://img.shields.io/badge/Redis-7_+_BullMQ-07110D?style=flat-square&logo=redis&logoColor=34D399)](https://redis.io/)
[![Daytona](https://img.shields.io/badge/Sandbox-Daytona_SDK_0.218-07110D?style=flat-square&logoColor=34D399)](https://www.daytona.io/)

<br />

[Architecture](#3-system-architecture) •
[Live Demo Case](#13-reproducible-scientific-demonstration) •
[Installation](#9-quick-start-installation) •
[Startup Commands](#10-exact-startup--shutdown-commands) •
[Documentation](#17-audit--demonstration-documentation)

<br />

<img src="docs/assets/genesis-overview.gif" alt="Genesis Research Lab Landing Animation — Sphere to DNA to Flask to Orbital Atom" width="840" />

*Live WebGL capture of the Genesis Research Lab homepage transitioning smoothly across Sphere → 30° DNA Double Helix → Laboratory Flasks → Independent 3-Ring Atomic Orbitals.*

</div>

---

## 1. Project Overview

**Genesis Research Lab** (**BOS Genesis**) enables scientists, engineers, and technical reviewers to conduct structured, reproducible investigations across any discipline without hard-coding workflows to a single domain. Rather than operating as an unconstrained chat wrapper, Genesis enforces versioned planning contracts, explicit human approval gates, isolated sandboxed code execution, deterministic numerical validation, and cryptographic SHA-256 lineage across every dataset, source, and deliverable.

---

## 2. Key Capabilities

- **Multi-Source Ingestion:** Parses PDF, DOCX, XLSX, PPTX, Parquet, CSV/TSV, JSON, XML, HTML, Jupyter notebooks, SVG, images (OCR), notes, and public web references (50 MB per-file baseline limit).
- **Domain-Independent Orchestration:** Dynamically routes or skips specialist steps depending on project goals (literature-only synthesis vs. simulation-backed experimentation).
- **Isolated Code Execution (Zero Host Fallback):** Executes all AI-generated Python scripts exclusively inside ephemeral **Daytona** cloud containers (`checkReadiness()` preflight, path-traversal guards, idempotency keys, SHA-256 artifact retrieval).
- **Deterministic Quantitative Verification:** Runs NumPy, SciPy, Pandas, SymPy, and Matplotlib statistical sweeps inside the dedicated Python FastAPI service (`127.0.0.1:8001`).
- **Single-Inference Mutual Exclusion:** Enforces `GLOBAL_INFERENCE_CONCURRENCY=1` across all local chat turns, `qwen3-embedding:0.6b` vector indexing, and audio tasks via Redis + BullMQ.
- **Genesis Native Memory:** Combines non-destructive versioned research findings (`supersedesId`), rolling session compaction, and `1024`-dim `pgvector` hybrid retrieval.
- **Real-Time Telemetry:** Persists workspace events in PostgreSQL outbox tables and streams live progress with `Last-Event-ID` SSE replay.

---

## 3. System Architecture

```mermaid
flowchart LR
    U["Researcher Browser<br/>Next.js 16 (:3000)"] -->|HTTPS / REST / SSE| API["Genesis Backend API<br/>Hono 5 + Better Auth (:3001)"]
    API -->|Drizzle ORM| PG[("PostgreSQL 17 + pgvector<br/>genesis_app (:5432)")]
    API -->|BullMQ + Inference Lock| RD[("Redis 7<br/>DB 0 Genesis / DB 1 TF (:6379)")]
    API -->|Agent Handoffs + Approvals| TF["Hosted TrueForge<br/>Runtime (:8791)"]
    TF -->|MCP Tool Calls (Bearer)| MCP["Genesis MCP Server<br/>(:3002/mcp)"]
    TF -->|Local Inference| OL["Ollama Runtime<br/>4 Local Models (:11434)"]
    API -->|Code Validation + Run| DY["Daytona Cloud Sandbox<br/>app.daytona.io"]
    API -->|Extract + Compute| PY["Python 3.12 FastAPI<br/>Scientific Service (:8001)"]
    TF -.->|Separate DB| TFDB[("PostgreSQL<br/>trueforge DB")]
```

---

## 4. Seven-Agent Architecture

Genesis configures seven canonical specialists in Hosted TrueForge (`dynamicSubAgents.enabled: false`), serialized strictly through `GlobalInferenceScheduler`:

| Agent | Canonical Key | Local Ollama Model | Primary Responsibility |
|---|---|---|---|
| **GENESIS** | `genesis` | `qwen3.5:4b` | Central controller, Master Research Plan synthesis, routing, checkpoint recovery |
| **ATLAS** | `atlas` | `qwen3.5:4b` | Literature search, citation capture, source verification |
| **HYPATIA** | `hypatia` | `qwen3.5:4b` | Evidence evaluation, contradiction & gap detection, Gate 2 checks |
| **ARCHIMEDES** | `archimedes` | `qwen3.5:4b` | Experimental protocol design & simulation specifications |
| **NEWTON** | `newton` | `qwen2.5-coder:7b` | Validated `newton.code_artifact.v1` Python code for Daytona execution |
| **GAUSS** | `gauss` | `gemma4:e4b` | Quantitative statistics, linear regression, sensitivity bounds via FastAPI |
| **DA VINCI** | `da-vinci` | `qwen3.5:4b` | Executive brief, full HTML/Markdown report, CSV metrics & bundle synthesis |

> *Note: `qwen3-embedding:0.6b` operates purely as a dedicated vector-embedding worker inside the global single-inference scheduler, not an eighth conversational agent.*

---

## 5. Research Lifecycle & Workflow Flowcharts

### Seven-Agent Execution Pipeline

```mermaid
flowchart LR
    P["Project & Sources"] --> G["GENESIS<br/>Master Plan"]
    G --> G1{"Gate 1<br/>Approve Plan"}
    G1 -->|Approve| A["ATLAS<br/>Sources"]
    A --> H["HYPATIA<br/>Gaps & Hypotheses"]
    H --> AR["ARCHIMEDES<br/>Methodology"]
    AR --> N["NEWTON<br/>Validate Python"]
    N --> D["Daytona VM<br/>Execute & SHA-256"]
    D --> GA["GAUSS + FastAPI<br/>Stats & Regression"]
    GA --> DV["DA VINCI<br/>Reports & Bundle"]
    DV --> G3{"Gate 3<br/>Final Sign-Off"}
    G3 -->|Approve| DONE["Completed Package<br/>Download + Audit Log"]
```

### Human Approval & Checkpoint Recovery Flow

```mermaid
flowchart TD
    RUN["Workflow Step Execution"] --> CHECK{"Preflight & Evidence OK?"}
    CHECK -->|Missing Inputs| G2["Pause: Gate 2 (awaiting_input)<br/>Save Checkpoint Snapshot"]
    CHECK -->|Daytona / Dependency Blocked| PAUSE["Pause Run (paused)<br/>Preserve Checkpoint & Outputs"]
    PAUSE --> RECOVER["Click Recover Run -> Reset Pending Step<br/>(attemptNo + 1; skip completed stages)"]
    G2 --> RESUME["Researcher Answers -> /runs/:id/resume"]
    RESUME --> RUN
    RECOVER --> RUN
    CHECK -->|All Stages Succeeded| G3["Open Gate 3 (awaiting_approval)"]
    G3 -->|Reopen Stage| REOPEN["POST /runs/:id/reopen-stage"]
    REOPEN --> RUN
    G3 -->|Approve| COMPLETE["completed (Immutable Audit Record)"]
```

---

## 6. Human Approval Gates

1. **Gate 1 (`plan_approval`):** Locks autonomous execution until an authorized project owner/reviewer approves `master.research_plan.v1`.
2. **Gate 2 (`human_input`):** Pauses execution when missing parameters or domain ambiguities are identified, saving `workflow_checkpoints` and resuming cleanly without re-running completed stages.
3. **Gate 3 (`final_deliverable`):** Pauses after `DA VINCI` produces deliverables so reviewers can inspect previewable reports, reopen individual stages (`reopen-stage`), or approve completion.

---

## 7. Technology Stack

| Subsystem | Approved Implementation |
|---|---|
| **Frontend** | Next.js `16.5.1` (Turbopack), React, TypeScript, Tailwind CSS, Three.js |
| **Backend** | Node.js `>=22.14.0`, Hono 5, Better Auth (`scrypt`, `httpOnly`), Drizzle ORM, Zod v4 |
| **Databases & Memory** | PostgreSQL 17, `pgvector` (`1.0.0`, 1024-dim cosine), 6 schemas (`auth`, `collaboration`, `knowledge`, `orchestration`, `research`, `audit`) |
| **Queues & Scheduling** | Redis 7, BullMQ, `GlobalInferenceScheduler` (`GLOBAL_INFERENCE_CONCURRENCY=1`) |
| **Agent Orchestration** | TrueForge (`@truefoundry/trueforge@0.189.0`, `STANDALONE=false`), `@modelcontextprotocol/sdk` |
| **Local Models** | Ollama (`qwen3.5:4b`, `qwen2.5-coder:7b`, `gemma4:e4b`, `qwen3-embedding:0.6b`) |
| **Scientific & Sandbox** | Python `3.12.13`, FastAPI `0.168.0`, NumPy, Pandas, SciPy, SymPy, Matplotlib, Daytona SDK `@daytona/sdk@0.218.0` |

---

## 8. Security & Execution Boundaries

- **Fail-Closed Sandbox Execution:** `GenesisDaytonaExecutor` performs `checkReadiness()` preflight, blocks directory traversal (`..`) and host paths, deduplicates retries via idempotency keys, and stops/deletes every temporary container in `finally` — never falling back to the local host shell.
- **Database Separation:** Genesis owns `genesis_app` (`0001`–`0012` migrations across 6 logical schemas); Hosted TrueForge owns the separate `trueforge` PostgreSQL database and Redis DB `1`.
- **Network & Input Protections:** SSRF resolver blocks loopback (`127.0.0.1`, `localhost`), RFC1918, and cloud metadata (`169.254.169.254`) targets; multipart upload enforces 50 MB size limits and rejects executable MIME types (`422`); private project isolation conceals unauthorized UUIDs (`404`); `/app/*`, `/login`, `/signup`, and `/forgot-password` emit `X-Robots-Tag: noindex, nofollow, noarchive`.
- **Fail-Closed Admin Boundary:** System diagnostics (`GET /api/v1/system/admin/overview`) reject all non-allowlisted accounts (`403 FORBIDDEN`) unless explicitly listed in server-side `GENESIS_ADMIN_EMAILS`.
- **Production Cookie & Header Hygiene:** `useSecureCookies` follows `BETTER_AUTH_URL.startsWith("https://")` (HTTPS enforcement in production, loopback-compatible locally); `/ready` redacts internal driver strings in `NODE_ENV=production`.

---

## 9. Quick-Start Installation

### Prerequisites

- **Primary verified platform:** macOS Apple Silicon (`arm64`)
- **Node.js** `>=22.14.0` and **npm** `>=10.0.0`
- **Docker Desktop** (Docker Compose v2)
- **Python 3.12**
- **Ollama** (`ollama pull` access)
- **TrueForge CLI** (`npm install -g @truefoundry/trueforge@0.189.0` or workspace resolution)
- **Daytona API Key** (`https://app.daytona.io/api`)

### Startup Dependency Sequence

```mermaid
flowchart LR
    ENV[".env Verified<br/>npm run verify:env"] --> DK["1. Docker PG (:5432)<br/>& Redis (:6379)"]
    DK --> MIG["2. Migrations<br/>npm run db:migrate"]
    MIG --> OL["3. Ollama Runtime<br/>4 Models Ready"]
    OL --> TF["4. TrueForge (:8791)"]
    TF --> PY["5. Python Scientific<br/>/compute Verified (:8001)"]
    PY --> API["6. Genesis API (:3001)"]
    API --> WEB["7. Next.js Web (:3000)"]
```

### Fresh Setup Steps

*(Note: Verified step-by-step on the local workstation environment; a separate blank-directory clean-clone run has not been executed.)*

1. **Clone the repository and enter the directory:**
   ```bash
   git clone https://github.com/SidzArt/genesis-research-lab.git
   cd genesis-research-lab
   ```
2. **Install Node workspace dependencies:**
   ```bash
   npm install
   ```
3. **Create and configure local `.env` from `.env.example` (never commit `.env`):**
   ```bash
   cp .env.example .env
   ```
   Populate `BETTER_AUTH_SECRET` (>=32 chars), `POSTGRES_PASSWORD`, `DATABASE_URL`, `TRUEFORGE_API_KEY`, `GENESIS_MCP_AUTH_TOKEN`, and your real `DAYTONA_API_KEY`.
4. **Start PostgreSQL 17 + `pgvector` & Redis 7 infrastructure:**
   ```bash
   docker compose -f infra/docker/docker-compose.yml up -d
   ```
5. **Apply Genesis database migrations and verify status:**
   ```bash
   npm run db:migrate
   npm run db:status
   ```
6. **Set up the isolated Python 3.12 Scientific Service environment:**
   ```bash
   cd services/scientific
   python3.12 -m venv .venv
   source .venv/bin/activate
   pip install -e .
   cd ../..
   ```
7. **Pull required Ollama models:**
   ```bash
   ollama pull qwen3.5:4b
   ollama pull qwen2.5-coder:7b
   ollama pull gemma4:e4b
   ollama pull qwen3-embedding:0.6b
   ```
8. **Verify environment, build production bundles, and run startup preflight:**
   ```bash
   npm run verify:env
   NODE_ENV=production npm run build
   bash scripts/genesis-start.sh --check-only
   ```

---

## 10. Exact Startup & Shutdown Commands

Run from `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab` (or your cloned `genesis-research-lab` directory):

### Start Genesis

- **Terminal command (starts all services + opens browser cleanly):**
  ```bash
  bash scripts/genesis-start.sh --open
  # Or via npm script (without auto-opening browser):
  npm run start:lab
  ```
- **macOS Finder Double-Click:** Double-click [`OPEN_GENESIS.command`](OPEN_GENESIS.command) in the project root.

### Shutdown & Verify Port Release

```bash
# Stop Genesis application services only (web, api, scientific, hosted trueforge):
npm run stop:lab

# Optional: stop application services AND Docker Postgres/Redis containers:
bash scripts/genesis-stop.sh --with-infra

# Confirm Genesis ports are released:
lsof -iTCP:3000,3001,8001,8791 -sTCP:LISTEN -P -n
```

---

## 11. Final Access URL & Configured Ports

| Service | Address | Owner |
|---|---|---|
| **Genesis Web UI (Access URL)** | `http://127.0.0.1:3000` | Next.js (`@genesis/web`) |
| **Genesis Backend API** | `http://127.0.0.1:3001` (`/health`, `/ready`) | Hono 5 (`@genesis/api`) |
| **Python Scientific Service** | `http://127.0.0.1:8001` (`/contracts/status`, `/compute/analyze-dataset`) | FastAPI (`services/scientific`) |
| **Hosted TrueForge Runtime** | `http://127.0.0.1:8791` *(standalone `:8790` left untouched)* | TrueForge (`STANDALONE=false`) |
| **PostgreSQL 17 + pgvector** | `127.0.0.1:5432` | Docker (`genesis_postgres`) |
| **Redis 7 + BullMQ** | `127.0.0.1:6379` | Docker (`genesis_redis`) |
| **Ollama Local Runtime** | `http://localhost:11434` | Local Ollama |

---

## 12. Astra Demonstration Researcher Account

A dedicated standard **Researcher** account (`Astra`) is provisioned through Better Auth and PostgreSQL with isolated project access (non-admin; blocked from `/api/v1/system/admin/*`). Credentials are generated locally into git-ignored `.genesis-astra.local` (`chmod 0600`) and never stored in Git:

- **Login URL:** `http://127.0.0.1:3000/login`
- **Display Name:** `Astra`
- **Email:** `astra@genesis.local`
- **Role:** `Researcher`

Retrieve or rotate the locally generated password:

```bash
# Provision Astra & [Demo] seed dataset if not already created:
npm run astra:provision

# Display current local email & generated password:
npm run astra:show

# Generate a strong new password and invalidate prior sessions:
npm run astra:reset
```

---

## 13. Reproducible Scientific Demonstration

Follow the full presentation script in [`docs/demo/GENESIS_DEMO_TEST_CASE.md`](docs/demo/GENESIS_DEMO_TEST_CASE.md) using the synthetic dataset [`docs/demo/solar-collector-efficiency.csv`](docs/demo/solar-collector-efficiency.csv):

**Sequence:** `Login -> Create Project -> Upload CSV -> Generate Master Plan -> Gate 1 Approve -> Execute Approved Run (ATLAS -> HYPATIA -> ARCHIMEDES -> NEWTON -> Live Daytona -> GAUSS -> DA VINCI) -> Gate 3 Approve -> Download Deliverables`

- **Observed synthetic regression (`irradiance_wm2` vs `outlet_temp_c`):** `slope = 0.0144 °C/(W/m2)`, `intercept = 36.56 °C`, `R^2 = 0.9946`, `p = 0.0001674`.
- **Observed Daytona simulation sweep (`irradiance_wm2` vs `thermal_efficiency`):** `mean efficiency = 0.665` (`[0.61 .. 0.72]`), `irradiance mean = 800.0 W/m2`.

---

## 14. Test Case & Sample Dataset Links

- **Step-by-Step Test Case:** [`docs/demo/GENESIS_DEMO_TEST_CASE.md`](docs/demo/GENESIS_DEMO_TEST_CASE.md)
- **Synthetic Sample CSV:** [`docs/demo/solar-collector-efficiency.csv`](docs/demo/solar-collector-efficiency.csv)
- **Full Presenter Runbook:** [`project-evidence/final-audit/GENESIS_DEMONSTRATION_RUNBOOK.md`](project-evidence/final-audit/GENESIS_DEMONSTRATION_RUNBOOK.md)

---

## 15. API & Service Overview

<details>
<summary>Expand API route groups and Scientific Service endpoints</summary>

- **System & Auth (`/health`, `/ready`, `/api/auth/*`, `/api/v1/meta/boundaries`):** Health/readiness checks, Better Auth email/password sessions.
- **Profile & Preferences (`/api/v1/me`, `/profile`, `/preferences`, `/projects`):** User profile, saved layout/theme preferences, personal project listing.
- **Projects & Collaboration (`/api/v1/projects/*`, `/access-requests/*`, `/invitations/*`):** CRUD, RBAC memberships (`owner`, `co_owner`, `reviewer`, `contributor`, `viewer`), invitations, ownership transfer.
- **Resources & Artifacts (`/resources`, `/resources/url`, `/resources/note`, `/artifacts/:id/download|preview`):** 50 MB multipart ingestion, SSRF-guarded URL fetch, opaque storage keys, SHA-256 checksums, versioning.
- **Orchestration & Memory (`/plans/generate`, `/plans/:id/decide`, `/runs/:id/start|resume|retry|cancel|reopen-stage|gate3/decide`, `/memory/*`, `/events`):** Gates 1–3, checkpoints, SSE `Last-Event-ID` replay, hybrid `pgvector` memory search.
- **System Operations (`/api/v1/system/daytona/health`, `/scientific/status`, `/agents`, `/inference-scheduler`, `/admin/overview`):** Daytona readiness, scientific status, single-inference lease inspection, fail-closed admin overview.
- **Python Scientific (`127.0.0.1:8001`):** `/health`, `/ready`, `/contracts/status`, `/extract`, `/transcribe`, `/youtube/inspect`, `/analyze`, `/compute/analyze-dataset`.

</details>

---

## 16. Troubleshooting

- **Stale service on `:8001`:** `scripts/genesis-start.sh` verifies `/contracts/status` and `/compute/analyze-dataset` on `:8001`, restarting stale Genesis `genesis_scientific.app` processes automatically while blocking unrelated non-Genesis port conflicts. Run `npm run stop:lab && npm run start:lab`.
- **Daytona `Setup Required` / run paused:** Verify `DAYTONA_API_KEY` in `.env`, restart API, click **Recover Run** then **Execute Approved Run** (completed prior steps remain preserved).
- **Missing Ollama models:** Run `ollama list` and pull missing tags (`qwen3.5:4b`, `qwen2.5-coder:7b`, `gemma4:e4b`, `qwen3-embedding:0.6b`).
- **Session redirect loop on login:** Ensure browser URL is `http://127.0.0.1:3000` (matching `CORS_ORIGIN`) and `BETTER_AUTH_URL=http://127.0.0.1:3001`.

---

## 17. Audit & Demonstration Documentation

- [`project-evidence/final-audit/GENESIS_COMPLETE_SYSTEM_AUDIT.md`](project-evidence/final-audit/GENESIS_COMPLETE_SYSTEM_AUDIT.md) — 22-section complete architecture & live service audit
- [`project-evidence/final-audit/GENESIS_DEMONSTRATION_RUNBOOK.md`](project-evidence/final-audit/GENESIS_DEMONSTRATION_RUNBOOK.md) — Presenter runbook & failure recovery playbook
- [`project-evidence/stage-07/run-001/FINAL_RELEASE_REPORT.md`](project-evidence/stage-07/run-001/FINAL_RELEASE_REPORT.md) — Stage 7 security, web, Astra & packaging summary
- [`docs/ARCHITECTURE_BASELINE.md`](docs/ARCHITECTURE_BASELINE.md) & [`docs/DATABASE_AND_BACKEND_GUIDE.md`](docs/DATABASE_AND_BACKEND_GUIDE.md)

---

## 18. Packaging Notes

- **Apple Silicon macOS (`.app` / `.dmg`):** Run `bash packaging/macos/build-macos-app.sh` to create git-ignored `dist-packages/Genesis Research Lab.app` and `dist-packages/Genesis-Research-Lab-0.1.0-arm64.dmg`. *Built unsigned/unnotarized; right-click -> Open on first Gatekeeper launch.*
- **Windows Launcher (`packaging/windows/`):** PowerShell/Batch wrappers (`genesis-launcher.ps1`, `genesis-launcher.bat`) and `build-windows-exe.ps1` are included for Windows 10/11 environments *(marked **NOT TESTED** on the macOS host)*.

---

## 19. Repository Structure & Maintenance Notes

<details>
<summary>Expand workspace directory layout & advisory notes</summary>

```text
genesis-research-lab/
├── apps/
│   ├── api/                 # Hono 5 backend API, Better Auth, orchestrator, Daytona & MCP
│   └── web/                 # Next.js 16 frontend & Three.js particle stage
├── packages/
│   ├── contracts/           # Zod v4 schemas + exported JSON Schema contracts
│   ├── database/            # Drizzle ORM schemas (6 PostgreSQL schemas)
│   └── shared/              # Hashing, redaction, constants
├── services/
│   └── scientific/          # Python 3.12 FastAPI computation & extraction service
├── docs/
│   ├── assets/              # genesis-mark.svg, genesis-wordmark.svg, genesis-logo.svg, genesis-overview.gif
│   ├── demo/                # GENESIS_DEMO_TEST_CASE.md & solar-collector-efficiency.csv
│   └── reference-pdfs/      # Original specification documents
├── infra/                   # Docker Compose, PG init SQL, migrations, hosted TrueForge templates
├── packaging/               # macOS .app/.dmg builder & Windows scripts
├── scripts/                 # genesis-start.sh, genesis-stop.sh, astra-account.mjs, verify-env.mjs
├── OPEN_GENESIS.command     # Double-clickable macOS Terminal launcher
└── project-evidence/        # Stage 1-7 & final audit reports/screenshots
```

- **Dependency audit status (`npm audit`):** `0 critical`, `2 high` in transitive `tar` under pinned `@daytona/sdk@0.218.0`, and `4 moderate` dev-only `esbuild`/`drizzle-kit` advisories.

</details>




# to start the servises
# bash scripts/genesis-start.sh --open

# Start all services without opening the browser
# npm run start:lab

# Stop background services later
# npm run stop:lab
