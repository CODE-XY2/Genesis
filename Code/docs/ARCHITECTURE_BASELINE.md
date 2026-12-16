# Genesis Research Lab — Stage 1 Architecture Baseline

**Authoritative Authorities & Precedence:**
1. Master Project Context Directive + Process 0 / 0.5 Verified Evidence + Stage 1 Authorisation Directive
2. `docs/reference-pdfs/Genesis_Research_Lab_Architecture_Memory_Handover.pdf` (15 pages — Technical Architecture & Memory Authority)
3. `docs/reference-pdfs/Genesis_Research_Lab_Frontend_Specification.pdf` (20 pages — UI/UX Visual & Interaction Authority, with active-model compact status amendment)

---

## 1. Hard Architectural Invariants

1. **Global Single Local Model Inference (`GLOBAL_INFERENCE_CONCURRENCY = 1`):** All Qwen, Gemma, embedding (`qwen3-embedding:0.6b`), vision, and English-only Whisper operations serialize through one global BullMQ/Redis queue. Parallel local sub-agent spawning in TrueForge remains disabled (`dynamic_sub_agents.enabled=false`).
2. **Backend-Mediated Security:** The browser communicates strictly with the Genesis Hono backend (`apps/api`). It never calls TrueForge, Ollama, PostgreSQL, Redis, or Daytona directly.
3. **NEWTON / Daytona Code-Artifact Execution:** Due to verified unreliable native tool-call formatting on `qwen2.5-coder:7b` (Process 0.5), `NEWTON` outputs strict `NewtonCodeArtifact` JSON validated with Zod. The backend execution controller dispatches validated code to Daytona and retrieves outputs with SHA-256 verification. Generated scientific code never runs on the Mac host.
4. **Isolated Git Boundary:** `genesis-research-lab` maintains its own `.git` repository root inside `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab`, leaving the parent `CodexBase` Git repository untouched.
5. **Preserved Local Tooling:** System Python (`/usr/bin/python3` 3.9.6) and the existing TrueForge standalone SQLite instance on port `8790` remain untouched.

---

## 2. Reconciled Database & Redis Topology

One PostgreSQL 17 (`pgvector`) instance hosts two isolated databases initialized by `infra/docker/init-databases.sql`:

| Database | Owner | Logical Schemas | Status in Stage 1 |
|---|---|---|---|
| `genesis_app` | Genesis Backend (`Drizzle ORM`) | `auth`, `research`, `collaboration`, `knowledge`, `orchestration`, `audit` | Boundary & schema list verified; migrations start in Stage 2 |
| `trueforge` | TrueForge Hosted Runtime (`0.189.0`) | `trueforge` | Hosted env & DB initialization template verified |

**Reconciled Discrepancy:** Stage 1 PDF page 7 mentioned 7 logical schemas (including `app`). Following Section 3 of the Stage 1 Authorisation Directive, `genesis_app` uses strictly **6 logical schemas** (`auth`, `research`, `collaboration`, `knowledge`, `orchestration`, `audit`), with **no** seventh `app` schema.

**Redis Isolation:** Shared Redis 7 partitions Genesis BullMQ queues (`redis://127.0.0.1:6379/0`) from TrueForge hosted runtime state (`redis://127.0.0.1:6379/1`).

---

## 3. Canonical Service & Integration Connection Registry (`C-01`–`C-13`)

| ID | Edge / Interface | Protocol & Target Boundary | Owner | Stage Introduced | Stage 1 Verification Scope |
|---|---|---|---|---|---|
| `C-01` | Browser (`apps/web`) -> API (`apps/api`) | HTTPS / JSON + SSE (`NEXT_PUBLIC_API_URL`) | `@genesis/web`, `@genesis/api` | Stage 1 boundary, Stage 2–3 functional | Next.js build + Hono `/health` & `/api/v1/meta/boundaries` + shared `@genesis/contracts` |
| `C-02` | API (`apps/api`) -> Better Auth | HTTP handlers + PG `auth` schema | `@genesis/api`, `@genesis/database` | Stage 2 | `better-auth` dependency resolved; DB tables deferred |
| `C-03` | API (`apps/api`) -> PostgreSQL (`genesis_app`) | `drizzle-orm` + `pg` + `pgvector` | `@genesis/database` | Stage 2 | PG 17 compose template validated (`config --quiet`); `@genesis/database` compiled |
| `C-04` | API (`apps/api`) -> Redis / BullMQ | Redis DB `0`, global concurrency `1` | `apps/api`, `services/orchestrator` | Stage 2 & Stage 4 | `GLOBAL_INFERENCE_CONCURRENCY=1` constant & Redis compose template verified |
| `C-05` | API / Ingestion -> Object/File Storage | `FILE_STORAGE_ROOT`, 50 MB limit, SHA-256 | `@genesis/shared`, `services/ingestion` | Stage 2 & Stage 5 | `MAX_UPLOAD_FILE_BYTES=52428800`, `sha256Hex`, `buildOpaqueArtifactKey` unit tested |
| `C-06` | API -> Scientific Service (`services/scientific`) | HTTP/JSON (`SCI_SERVICE_URL`), FastAPI + Pydantic v2 | `services/scientific`, `@genesis/contracts` | Stage 1 boundary, Stage 6 analysis | FastAPI `/health` + `/contracts/status` + Zod<->Pydantic JSON Schema parity test |
| `C-07` | Orchestrator -> TrueForge Hosted Runtime | `@truefoundry/trueforge-sdk` (`TRUEFORGE_BASE_URL`) | `services/orchestrator` | Stage 4 | `infra/trueforge/hosted.env.example` + Compose services profile validated |
| `C-08` | TrueForge / Orchestrator -> Ollama | `OLLAMA_BASE_URL` / `OLLAMA_DOCKER_BASE_URL` | TrueForge + Global Scheduler | Stage 4 | Env URL conventions + Process 0.5 inventory recorded (`http://localhost:11434`) |
| `C-09` | TrueForge Hosted -> Genesis MCP Server | Streamable HTTP (`GENESIS_MCP_URL`) + allowlist | `services/orchestrator` | Stage 4 | `OUTBOUND_URL_ALLOWED_HOSTS` & `GENESIS_MCP_URL` env convention verified |
| `C-10` | Backend Controller -> Daytona Sandbox | Daytona SDK/API (`NEWTON` `NewtonCodeArtifact`) | Execution Controller | Stage 4 & Stage 6 | `NewtonCodeArtifactSchema` contract parity verified; Daytona execution deferred |
| `C-11` | TrueForge -> Built-in Parallel / External MCPs | Parallel Search, Exa, DeepWiki, Academic MCP | `ATLAS` / Stage 5 | Stage 5 | Env conventions & `ATLAS` contract fields defined |
| `C-12` | Ingestion -> OCR / Docling / Unstructured / Whisper | `services/ingestion`, `services/transcription` | Stage 5 workers | Stage 5 | Directory boundaries & READMEs established |
| `C-13` | PG Vector Knowledge + Native Memory (`knowledge`) | PG 17 `pgvector` (1024-dim verified at Stage 2/4/5) | `@genesis/database` | Stage 2 & Stage 5 | `knowledge` logical schema declared; no Zep dependencies |

---

## 4. Seven-Agent Authority Matrix (No Agents Created in Stage 1)

Exact Process 0.5 verified TrueForge model IDs reserved for Stage 4:
- `GENESIS`, `ATLAS`, `HYPATIA`, `ARCHIMEDES`, `DA_VINCI`: `ollama-local/qwen-3-5-4b`
- `NEWTON`: `ollama-local/qwen-2-5-coder-7b` (structured code artifact workflow)
- `GAUSS`: `ollama-local/gemma-4-e-4b`
- Embeddings only: `qwen3-embedding:0.6b`

---

## 5. Architecture Discrepancy & Decision Register (Stage 1)

| Topic | Document Source A | Document Source B | Stage 1 Resolution |
|---|---|---|---|
| PG Logical Schemas | Stage 1 PDF p. 7 lists 7 schemas (incl. `app`) | Prompt §3 specifies 6 schemas (`knowledge`, `orchestration`, `research`, `collaboration`, `auth`, `audit`), no `app` schema | Strictly 6 logical schemas encoded in `@genesis/database` |
| Active Model UI Badge | Frontend PDF p. 20 technical footer | Prompt §4 amendment: display active local model cleanly | Documented amendment: compact technical status badge without ports or raw provider IDs |
| Memory Subsystem | Earlier mentions of Zep in background notes | Architecture Handover PDF p. 8 (`MEM-01`–`MEM-08`): Zep-free PG/`pgvector` Native Memory | Zero Zep dependencies; PG `knowledge` schema owns project & universal memory |
| NEWTON Code Execution | Standard tool-calling pattern | Process 0.5 failure report + Handover PDF | Strict `NewtonCodeArtifactSchema` JSON + backend Daytona execution controller |
