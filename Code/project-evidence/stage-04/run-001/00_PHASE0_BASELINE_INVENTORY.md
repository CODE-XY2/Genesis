# GENESIS RESEARCH LAB — STAGE 4 PHASE 0 BASELINE INVENTORY & DISCREPANCY REPORT
**Run ID:** `project-evidence/stage-04/run-001`
**Verified Timestamp:** Live inspection prior to Stage 4 configuration changes

---

## 1. Git & Workspace State

- **Workspace root:** `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab`
- **Branch & HEAD:** `main` at `d8138a8` (`fix(web): complete Stage 3.1 input, audio and preview hardening`)
- **Stage 3 Baseline (preserved):** `5fbf57f` (`feat(web): complete Genesis Stage 3 frontend`)
- **Remote `origin/main`:** `40ea63b` (not pushed; working tree clean before Stage 4 edits)
- **Parent `CodexBase` repository:** Separate and untouched.

## 2. Live Infrastructure & Runtime Inventory

- **Docker Containers:**
  - `genesis_postgres` (`pgvector/pgvector:pg17`): Up & healthy on `127.0.0.1:5432`
  - `genesis_redis` (`redis:7-alpine`): Up & healthy on `127.0.0.1:6379`
- **PostgreSQL Databases:**
  - `genesis_app`: Holds Stage 2 schemas (`auth`, `collaboration`, `knowledge`, `orchestration`, `research`, `audit`; **no `app` schema**; `orchestration.agent_registry` currently `0` rows).
  - `trueforge`: Database exists, `trueforge` schema currently `0` tables (awaiting hosted TrueForge migration on first startup).
- **Ollama (`0.40.16` on `127.0.0.1:11434`):**
  - `qwen3.5:4b` (`nvfp4`) — available
  - `qwen2.5-coder:7b` (`Q4_K_M`, 7.6B) — available
  - `gemma4:e4b` (`Q4_K_M`, 8.0B) — available
  - `qwen3-embedding:0.6b` (`Q8_0`, 595.78M) — live `/api/embed` returns **1024-dimensional** embeddings (`count: 1`).
- **TrueForge (`@truefoundry/trueforge@0.189.0`):**
  - Installed globally at `/opt/homebrew/lib/node_modules/@truefoundry/trueforge` with `@truefoundry/trueforge-sdk@0.189.0`, `@modelcontextprotocol/sdk@1.32.2`, `@daytona/sdk@0.218.0`.
  - Standalone instance (`http://localhost:8790`) running in SQLite mode (`[trueforge-default]`), with 1 non-Genesis test agent (`genesis-academic-research-mcp`), preserved untouched as rollback.
  - Hosted TrueForge (`STANDALONE=false`, port `8791`, `trueforge` PostgreSQL + Redis `/1`) not yet started persistently for Stage 4 (`http://127.0.0.1:8791`).
- **TrueForge `ResourceName` Constraint Found in Runtime Source:**
  - `NameSchema`: `/^[a-z][a-z0-9-]{0,62}[a-z0-9]$/` (lowercase ASCII + hyphens only, 2–64 chars).
  - Therefore canonical Genesis agent keys (`GENESIS`, `ATLAS`, `HYPATIA`, `ARCHIMEDES`, `NEWTON`, `GAUSS`, `DA_VINCI`) map 1-to-1 to TrueForge saved names (`genesis`, `atlas`, `hypatia`, `archimedes`, `newton`, `gauss`, `da-vinci`) recorded explicitly in `orchestration.agent_registry`.
- **TrueForge `AgentSpec` & `DynamicSubAgentsConfig` Verified in SDK `0.189.0`:**
  - Exact SDK config path: `manifest.config.dynamicSubAgents: { enabled: false }` (serializes to `dynamic_sub_agents: { enabled: false }`).
  - Exact native approval flow: `tool.approval_required` turn event -> `sessions.createTurnEvents` with `{ type: "user.tool_approval", thread_id, tool_call_id, approval: { status: "allow" | "deny" } }`.
- **MCP Connectors & Skills Live Verification (`localhost:8790` + Direct Streamable HTTP):**
  - `exa` (`https://mcp.exa.ai/mcp`): Connected live (`web_search_exa`, `web_fetch_exa`), **5625 chars returned**, no auth key required.
  - `deepwiki` (`https://mcp.deepwiki.com/mcp`): Connected live (`read_wiki_structure`, `read_wiki_contents`, `ask_wiki_question`), **1668 chars returned**.
  - `parallel-web` (`https://search.parallel.ai/mcp`): Reachable (`web_search`, `web_fetch`, `send_feedback`), currently returns `-32000 free-tier rate limit` without authenticated Parallel key/OAuth.
  - `github` & `sentry`: Authenticated inside standalone `:8790`; `linear`: `auth_required` (kept disabled/unconnected per instruction).
  - Skills registered: `jupyter-notebook`, `mcp-builder`, `skill-creator`, `web-artifacts-builder`, `wiki-architect`, `wiki-qa`. Per least-privilege & backend-controlled execution rules, development skills (`mcp-builder`, `skill-creator`, `web-artifacts-builder`) must **not** be assigned to research agents; code/scientific execution routes through Genesis backend -> Daytona/FastAPI rather than TrueForge sandbox skills.
- **Discrepancies / Gaps Found:**
  1. **`.env` Placeholders for Daytona & Parallel:** `DAYTONA_API_KEY` and `PARALLEL_API_KEY` in workspace `.env` contain `replace-with-*` placeholders, while `TRUEFORGE_API_KEY`, `GENESIS_MCP_AUTH_TOKEN`, and `ACADEMIC_MCP_AUTH_TOKEN` contain 40-char active tokens. Standalone `:8790` masks `api_key` values in REST responses and its SQLite DB must not be directly read. Consequence: `C-07` (`@daytona/sdk` Execution Service) and dedicated-key `parallel` web-search provider on hosted `:8791` can be wired completely in code and config, while live external Daytona VM creation & dedicated Parallel quota calls remain `PARTIAL`/`BLOCKED` until real API keys are placed into `.env` (outside Git). Exa MCP + DeepWiki MCP work live immediately.
  2. **Pre-existing Stage 2 SSE Cleanup Race (`apps/api/src/routes/events.ts:79`):** `cleanup()` references `heartbeatTimer` in TDZ if client aborts SSE before `subscribe()`/`replay` finishes. Patching TDZ declaration cleanly (without altering API contracts or DB migrations) prevents `@genesis/api` process crashes during Stage 4 turn cancellation/disconnect tests.
  3. **Existing Contracts & Scheduler Readiness:** `packages/contracts/src/index.ts` already defines `AgentHandoffEnvelopeSchema`, `AgentResultEnvelopeSchema`, `NewtonCodeArtifactSchema`; Stage 4 adds `FeedbackReviewEnvelopeSchema`, per-agent output schemas, agent registry catalog definitions, and Genesis MCP schemas. `apps/api/src/queues/scheduler.ts` already declares `GLOBAL_INFERENCE_QUEUE_NAME` (`concurrency = 1` reserved) and `runtime_leases` table exists in PostgreSQL.
