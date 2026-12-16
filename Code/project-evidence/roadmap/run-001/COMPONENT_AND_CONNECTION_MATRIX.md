# Genesis Research Lab — Component and Connection Matrix

**Document ID:** `ROADMAP-RUN-001 / COMPONENT_AND_CONNECTION_MATRIX`

---

## 1. Component Ownership Matrix

| Component | Runtime / Package | Primary Ownership | Never Permitted To |
| :--- | :--- | :--- | :--- |
| **Next.js Frontend** (`apps/web`) | Next.js `16.5.1`, React `19.3.1`, Tailwind, shadcn/ui | UI rendering, theme, local form state, SSE client (`Last-Event-ID`) | Connect directly to PostgreSQL, Redis, TrueForge, Ollama, or Daytona; enforce security solely in UI |
| **Genesis Backend API** (`apps/api`) | Node `>=22.14`, Hono `5`, Better Auth, Drizzle, Zod | Auth/sessions, RBAC, project isolation, file uploads (`<=50 MB`), orchestrator, Global Inference Queue, SSE persistence/replay | Execute LLM-generated Python on Mac host; store raw secrets in logs |
| **PostgreSQL 17 + `pgvector`** | Docker (`pgvector/pgvector:pg17`) | Genesis schemas (`auth`, `app`, `research`, `collaboration`, `knowledge`, `orchestration`, `audit`) + isolated `trueforge` schema | Mix TrueForge internal tables with Genesis application tables |
| **Redis 7 + BullMQ** | Docker (`redis:7-alpine`) | TrueForge peering (DB `1`) + Genesis queues (`global-inference-queue` `concurrency: 1`, `ingestion-preprocess-queue`) & Pub/Sub (DB `0`) | Serve as primary durable source of truth (PostgreSQL owns durability) |
| **File / Object Storage** | Local volume (dev) / S3-compatible interface | Binary uploads (`<=50 MB`), Daytona simulation outputs, final report artifacts (with SHA-256 checksums) | Expose private project blobs across projects or unauthenticated URLs |
| **TrueForge Hosted Runtime** | `@truefoundry/trueforge@0.189.0` (`main.js` + `controller-main.js`) | Agent manifests, session/turn execution, MCP routing, approval pause/resume, Daytona bridge | Spawn dynamic sub-agents (`dynamic_sub_agents.enabled = false`), bypass Genesis Global Inference Queue |
| **Ollama** | Ollama `0.40.16` (`:11434` / `host.docker.internal:11434`) | Local model inference (`qwen3.5:4b`, `qwen2.5-coder:7b`, `gemma4:e4b`) and `qwen3-embedding:0.6b` (`1024`-dim) | Execute >1 inference concurrently |
| **Genesis MCP** (`packages/mcp-genesis`) | Node + `@modelcontextprotocol/server` (Streamable HTTP) | Scoped project context, `pgvector` retrieval, checkpoint/handoff read/write tools for the 7 agents | Bypass `project_id` scoping or expose private uploads from other projects |
| **Academic MCP** (`packages/mcp-academic`) | Node/Python Streamable HTTP MCP | Academic publication discovery, DOI resolution, metadata & citation verification for `ATLAS` | Mutate Genesis project state directly |
| **Daytona Sandbox** | `@daytona/sdk` / TrueForge `trueforge-sandbox-env` | Isolated container execution of NEWTON/GAUSS simulation scripts and artifact generation (`/tmp/...`) | Share Mac host filesystem or leak host env secrets |
| **Python Scientific Services** (`apps/sci-service`) | Python `3.12` (`uv`), FastAPI, NumPy, Pandas, SciPy, SymPy, Matplotlib | Deterministic numerical/statistical checks, document/dataset extraction, OCR, English audio transcription | Execute arbitrary LLM-generated code on host or call Ollama outside Global Inference Queue |

---

## 2. Connection & Protocol Matrix

| # | Source -> Target | Direction & Protocol | Sync vs. Async | Auth & Permission Enforcement | Error Propagation | Stage Activated |
| :---: | :--- | :--- | :--- | :--- | :--- | :---: |
| 1 | Browser -> Next.js (`apps/web`) | Bidirectional HTTPS / Cookies | Sync HTTP | Session cookie checked on SSR & backend API calls | Friendly UI states; redirects to login on `401` | Stage 3 |
| 2 | Next.js / Browser -> Genesis Backend (`apps/api`) | HTTPS REST (`JSON` + `Zod`) & `SSE` (`GET`) | Sync REST + Persistent SSE | Better Auth session + Hono RBAC (`owner`/`admin`/`researcher`/`viewer`) + CORS | `{ code, error, details }`; SSE reconnect replays via `Last-Event-ID` | Stage 2 / Stage 3 |
| 3 | Genesis Backend -> PostgreSQL 17 | TCP (`pg` + Drizzle ORM) | Sync transactional | Least-privilege DB credentials; explicit `project_id` / `visibility` filters | Transaction rollback; typed DB error mapped to HTTP status | Stage 2 |
| 4 | Genesis Backend -> Redis 7 / BullMQ | TCP (`ioredis` + `bullmq`, DB `0`) | Async queue + Pub/Sub | Localhost-bound `127.0.0.1` + optional Redis AUTH | BullMQ retries with backoff; terminal failures logged to `orchestration` & `audit` | Stage 2 |
| 5 | Genesis Backend -> File Storage | Local FS / S3 API | Sync streaming I/O | RBAC checked by Backend before signed/streamed read or `<=50 MB` write | Size/MIME rejection (`400`/`413`); SHA-256 mismatch raises integrity error | Stage 2 |
| 6 | Global Inference Worker -> TrueForge Hosted | HTTP REST + SSE (`@truefoundry/trueforge-sdk`) | Sync per queued job (global `concurrency: 1`) | `TRUEFORGE_API_KEY` header; TrueForge `NETWORK_POLICY_ENABLED=true` | `paused` -> `orchestration.approvals`; errors persisted to checkpoint | Stage 4 |
| 7 | Global Inference Worker -> Ollama | HTTP `POST /v1/embeddings` | Sync per queued job (global `concurrency: 1`) | Localhost / `host.docker.internal` only | Non-200 / timeout retried via BullMQ backoff; never parallelized | Stage 4 / Stage 5 |
| 8 | TrueForge Hosted -> PostgreSQL & Redis | TCP (`trueforge` schema + Redis DB `1`) | Sync DB + Async Pub/Sub | TrueForge DB/Redis creds isolated from Genesis schemas/DB `0` | TrueForge internal error surfaced via SDK HTTP/SSE error events | Stage 4 |
| 9 | TrueForge Hosted -> Ollama | HTTP `POST /v1/chat/completions` (`ollama-local`) | Sync inside queued turn | `OUTBOUND_URL_ALLOWED_HOSTS` allowlist | Returned as TrueForge `turn.error` to Global Inference Worker | Stage 4 |
| 10 | TrueForge Agents -> Genesis MCP | Streamable HTTP (`POST /mcp`) | Sync tool call inside turn | Internal service bearer header + `session_id` -> `project_id` binding | MCP `isError: true` returned cleanly to agent | Stage 4 |
| 11 | TrueForge (`ATLAS`) -> Academic MCP / DeepWiki / Exa / Parallel | Streamable HTTP / Built-in Parallel | Sync tool call inside turn | Server-side API keys / OAuth in TrueForge Settings (`NETWORK_POLICY_ENABLED=true`) | Tool errors returned to agent; `github`/`linear` excluded from critical path | Stage 4 / Stage 5 |
| 12 | Genesis Backend -> Python Scientific Services | HTTP REST (`JSON`, `AbortSignal.timeout`) | Sync bounded RPC (long jobs queued in BullMQ) | Internal localhost/Docker network + Pydantic validation | `422` validation errors & timeouts caught and recorded in run history | Stage 5 / Stage 6 |
| 13 | Genesis Execution Controller -> Daytona | `@daytona/sdk` / TrueForge Daytona bridge | Sync per execution step (isolated sandbox) | `DAYTONA_API_KEY` / TrueForge provider; **never Mac host** | Non-zero exit code + `stderr` fed back to NEWTON debug loop; artifacts downloaded via absolute path (`/tmp/...`) | Stage 6 |

---

## 3. Connection Rollout by Stage

- **Stage 1:** Docker Compose definitions (`PostgreSQL 17`, `Redis 7`), local `uv` Python environment, TS workspace links (healthcheck verification only).
- **Stage 2:** Connections **#2** (API endpoints), **#3** (7 Genesis schemas), **#4** (Redis/BullMQ), **#5** (50 MB file storage).
- **Stage 3:** Connections **#1** & **#2** fully wired from Next.js 16 UI to live Stage 2 REST + SSE APIs.
- **Stage 4:** Connections **#6**, **#7** (embedding test), **#8**, **#9**, **#10** (Genesis MCP), plus built-in Parallel `web_search` and Daytona provider wiring.
- **Stage 5:** Connections **#7** (live embedding & transcription queue), **#11** (`Academic MCP`, `deepwiki`, `exa`), **#12** (`apps/sci-service` extraction/OCR/transcription).
- **Stage 6:** Connection **#13** (Daytona Execution Controller for NEWTON & GAUSS) + full closed-loop orchestration across **#1–#13**.
- **Stage 7:** Full concurrent/E2E verification across all connections **#1–#13**.
