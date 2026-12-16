# GENESIS RESEARCH LAB — STAGE 4 AUDIT REPORT
## TrueForge & AI-Agent Configuration

**Run ID:** `project-evidence/stage-04/run-001`
**Previous Completed Commits Preserved:** `5fbf57f` (Stage 3 frontend), `d8138a8` (Stage 3.1 hardening)
**Scope:** Stage 4 — Hosted TrueForge Integration, Seven Saved Agents, Versioned Communication/Feedback Contracts, Authenticated Genesis MCP, Global Single-Inference Scheduler, Native Tool Approval, Daytona Controller & External Search Verification.

---

## 1. Executive Summary and Exact Scope

Stage 4 integrated Genesis Research Lab with the live hosted **TrueForge `0.189.0`** runtime (`STANDALONE=false`, port `8791`, isolated PostgreSQL `trueforge` database/schema with 28 TrueForge-managed tables, Redis DB `1`), configured strictly **seven** saved conversational AI agents backed by verified local **Ollama `0.40.16`** models, added versioned inter-agent communication/feedback/output contracts with Python Pydantic v2 parity, implemented the authenticated Streamable HTTP **Genesis MCP** server (`127.0.0.1:3002/mcp`), enforced a **global concurrency-1 local inference scheduler** combining BullMQ + PostgreSQL distributed lease fencing, verified native TrueForge **Tool Approval** (`allow`, `deny`, and pending no-op), preserved Daytona-only code execution boundaries, and verified external search connectors.

Standalone SQLite TrueForge (`http://localhost:8790`) was preserved completely untouched as rollback. Genesis database schema isolation (six approved schemas: `auth`, `research`, `collaboration`, `knowledge`, `orchestration`, `audit`; zero `app` schema) was preserved with zero Stage 2 migration changes.

---

## 2. Repository Changes

### Created Files
- `packages/contracts/src/agent-prompts.ts` — Versioned (`1.0.0`) role-specific system instructions for all 7 agents.
- `packages/contracts/src/stage4.ts` — `TrueForgeAgentSlugSchema`, `GENESIS_AGENT_SPEC_CATALOG`, `VERIFIED_EMBEDDING_PROFILE` (`1024`-dim), `FeedbackReviewEnvelopeSchema`, 7 per-agent strict output Zod schemas, and 16 Genesis MCP tool Zod contracts.
- `docs/agents/01-GENESIS.md` .. `07-DA_VINCI.md` — Standalone version-controlled system instruction specifications (mirrored under `project-evidence/stage-04/run-001/prompts/`).
- [trueforge-adapter.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/trueforge-adapter.ts) — Typed `@truefoundry/trueforge-sdk@0.189.0` adapter covering health, providers, MCP servers/tools, idempotent 7-agent upsert (`dynamicSubAgents.enabled=false`), sessions, non-streaming/SSE streaming turns with `assumeUser: "session-creator"`, native `user.tool_approval` (`allow`/`deny`) submission, `waitAfterApprovalDecision`, and secret redaction.
- [inference-scheduler.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/queues/inference-scheduler.ts) — `GlobalInferenceScheduler`: BullMQ `genesis-global-inference` (`concurrency: 1`) + PG `orchestration.runtime_leases` atomic lock (`pg_advisory_xact_lock`, monotonic `fencingToken`, TTL heartbeat, stale-lease crash recovery, serialized `embedTextSerialized`).
- [agent-runtime.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/agent-runtime.ts) — `syncSevenAgentsWithRegistry`, `executeAgentTurnSerialized`, `reconcileInterruptedInvocation`, `recordGenesisFeedbackDecision`, `listGenesisAgentRegistry`.
- [daytona-executor.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/daytona-executor.ts) — `GenesisDaytonaExecutor` wrapping `@daytona/sdk@0.218.0`, gated by `authorise_execution` RBAC, `NewtonCodeArtifactSchema`, unsafe-pattern rejection, SHA-256 verification, and zero host execution fallback.
- [genesis-mcp-server.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/mcp/genesis-mcp-server.ts) — Authenticated Streamable HTTP `GenesisMcpHttpService` (`@modelcontextprotocol/sdk@1.32.2`) exposing 9 active workflow tools + 7 memory contracts (`get_workflow_checkpoint` live, 6 Stage 5/6 memory tools guarded `DEFERRED_TO_STAGE_5_6`).
- [configure-trueforge-hosted.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/scripts/configure-trueforge-hosted.mjs) — Idempotent Stage 4 hosted TrueForge & `agent_registry` setup script.
- [stage4-contracts.test.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-4/stage4-contracts.test.mjs), [test_stage4_contracts.py](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-4/test_stage4_contracts.py), [stage4-live-integration.test.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-4/stage4-live-integration.test.mjs) — Contract, Pydantic parity, and live integration suites.
- `project-evidence/stage-04/run-001/*` — Baseline inventory, exported schemas, checksums, live results JSON, and logs.

### Modified Files
- [package.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/package.json) & root `package-lock.json` — Added `@truefoundry/trueforge-sdk@0.189.0`, `@modelcontextprotocol/sdk@1.32.2`, `@daytona/sdk@0.218.0`.
- [core.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/packages/contracts/src/core.ts) & [index.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/packages/contracts/src/index.ts) — Moved core envelope schemas into `core.ts` to eliminate circular ESM evaluation and re-exported Stage 4 contracts cleanly.
- [export-contract-schemas.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/scripts/export-contract-schemas.mjs) — Added the 7 Stage 4 output/feedback JSON Schema exports (`13` schemas total).
- [contracts.py](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/services/scientific/src/genesis_scientific/contracts.py) — Added Pydantic v2 mirrors (`AgentHandoffEnvelope`, `AgentResultEnvelope`, `FeedbackReviewEnvelope`, `NewtonCodeArtifact`, `GaussAnalysisOutput`).
- [env.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/config/env.ts) — Added validated optional/defaulted Stage 4 URL/token env keys (`TRUEFORGE_BASE_URL`, `GENESIS_MCP_URL`, `OLLAMA_*`, `DAYTONA_API_KEY`, `PARALLEL_API_KEY`, etc.).
- [runtime.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/runtime.ts) & [system.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/routes/system.ts) — Wired `inferenceScheduler`, `trueforge`, `daytona` into runtime lifecycle and exposed authenticated read-only `/api/v1/system/agents` and `/api/v1/system/inference-scheduler`.
- [events.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/routes/events.ts) — Fixed pre-existing `heartbeatTimer` TDZ `ReferenceError` during premature SSE client aborts without changing API schemas or migrations.
- [01-database.test.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-2/01-database.test.mjs) — Updated `DB-01` `trueforge` isolation assertion from hardcoded `0` tables to `beforeCount === afterCount && zero Genesis schemas` so hosted TrueForge's 28 tables in `trueforge` coexist cleanly across Stage 2 regressions.

### Preserved / Removed
- Preserved commits `5fbf57f` (Stage 3) and `d8138a8` (Stage 3.1) untouched; zero Stage 2 migrations altered (`0001`–`0010`); zero files removed.

---

## 3. Architecture and Component Versions

| Component | Verified Version | Runtime Mode / Role |
|---|---|---|
| TrueForge Server & CLI | `0.189.0` | Hosted mode (`STANDALONE=false`) on `127.0.0.1:8791`; standalone `:8790` preserved untouched |
| `@truefoundry/trueforge-sdk` | `0.189.0` | Typed SDK used exclusively by backend `GenesisTrueForgeAdapter` |
| `@modelcontextprotocol/sdk` | `1.32.2` | Authenticated Streamable HTTP server (`genesis-mcp`) + verification clients |
| `@daytona/sdk` | `0.218.0` | Typed sandbox execution controller in `GenesisDaytonaExecutor` |
| Ollama Runtime | `0.40.16` | `127.0.0.1:11434`, serialized 1-slot local model + `1024`-dim embedding execution |
| Node / Hono / Drizzle / Zod | Node `26.9.0`, Hono `5.0.1`, Drizzle `0.45.4`, Zod `4.6.7` | Backend contracts, scheduler, RBAC, and DB registry |
| PostgreSQL + pgvector & Redis | PG `17`, `pgvector`, Redis `7` | Separate DBs (`genesis_app` vs `trueforge`) and Redis DB `0` vs DB `1` |
| Contract Schema Version | `1.0.0` | `13` JSON Schemas exported + Pydantic v2 parity verified |

---

## 4. Seven-Agent Matrix and Model/Provider Verification

`TrueForge NameSchema` (`^[a-z][a-z0-9-]{0,62}[a-z0-9]$`) requires lowercase hyphenated resource names. All 7 canonical Genesis agents map 1-to-1 and are persisted idempotently in both TrueForge `:8791` and PG `orchestration.agent_registry`:

| Canonical Key | TrueForge Name | Saved TrueForge ID | Model Identifier (`ollama-local`) | Ollama Tag | Output Schema | Context Budget | Dynamic Sub-Agents | Status |
|---|---|---|---|---|---|---|---|---|
| `GENESIS` | `genesis` | `01m9mrp3x4k2hba6mwz4rh7xt7` | `ollama-local/qwen-3-5-4b` | `qwen3.5:4b` | `genesis.plan.v1` | `6144 / 8129` | `false` | Verified |
| `ATLAS` | `atlas` | `01m9mrp3xabdcmf7xmrpm08pv5` | `ollama-local/qwen-3-5-4b` | `qwen3.5:4b` | `atlas.discovery.v1` | `6144 / 8129` | `false` | Verified |
| `HYPATIA` | `hypatia` | `01m9mrp3xdmc2ar8p60e49yg5d` | `ollama-local/qwen-3-5-4b` | `qwen3.5:4b` | `hypatia.evaluation.v1` | `6144 / 8129` | `false` | Verified |
| `ARCHIMEDES` | `archimedes` | `01m9mrp3xht34e3y1c4dagzzp7` | `ollama-local/qwen-3-5-4b` | `qwen3.5:4b` | `archimedes.methodology.v1` | `6144 / 8129` | `false` | Verified |
| `NEWTON` | `newton` | `01m9mrp3xkdnnnvebg5tn0vph5` | `ollama-local/qwen-2-5-coder-7b` | `qwen2.5-coder:7b` | `newton.code_artifact.v1` | `6144 / 8192` | `false` | Verified |
| `GAUSS` | `gauss` | `01m9mrp3xp5q0bz80w860ww5pb` | `ollama-local/gemma-4-e-4b` | `gemma4:e4b` | `gauss.analysis.v1` | `6144 / 8192` | `false` | Verified |
| `DA_VINCI` | `da-vinci` | `01m9mrp3xsep5bazjrgqd490g8` | `ollama-local/qwen-3-5-4b` | `qwen3.5:4b` | `da_vinci.deliverable.v1` | `6144 / 8129` | `false` | Verified |

**Separate Embedding Model (Non-Agent):** `ollama-local/qwen-3-embedding-0-6b` (`qwen3-embedding:0.6b`), verified live returning **1024-dimensional** vectors inside `GlobalInferenceScheduler` (`embedTextSerialized`), strictly absent from `agent_registry` and TrueForge `/api/v1/agents`.

---

## 5. Tool/Skill Permissions and Feedback Protocol

- **Least-Privilege MCP Allowlists:**
  - `GENESIS`: 9 workflow tools + `get_workflow_checkpoint`; no dev skills.
  - `ATLAS`: `get_research_context`, `get_current_task`, `get_verified_sources`, `report_progress`, `submit_agent_result`; external `parallel-web` (`web_search`, `web_fetch`; `send_feedback` disabled) and `exa` (`web_search_exa`, `web_fetch_exa`).
  - `HYPATIA`: `get_research_context`, `get_current_task`, `get_verified_sources`, `get_previous_results`, `report_progress`, `submit_agent_result`, `get_workflow_checkpoint`.
  - `ARCHIMEDES`: specification-only MCP subset (`get_research_context`, `get_current_task`, `get_verified_sources`, `get_previous_results`, `report_progress`, `submit_agent_result`); zero execution tools.
  - `NEWTON`: `get_research_context`, `get_current_task`, `get_previous_results`, `report_progress`, `submit_agent_result`, `save_artifact_reference`; code executes exclusively through backend controller (`GenesisDaytonaExecutor`).
  - `GAUSS`: `get_research_context`, `get_current_task`, `get_previous_results`, `report_progress`, `submit_agent_result`, `save_artifact_reference`.
  - `DA_VINCI`: `get_research_context`, `get_current_task`, `get_verified_sources`, `get_previous_results`, `report_progress`, `submit_agent_result`, `save_artifact_reference`.
  - **Audited TrueForge Skills (`[]` assigned):** Inspected `jupyter-notebook`, `mcp-builder`, `skill-creator`, `web-artifacts-builder`, `wiki-architect`, `wiki-qa`; excluded development skills and left research agents with `skills: []` so computation stays controlled by backend boundaries. Unconnected `linear` remains excluded.
- **Feedback Protocol:** `FeedbackReviewEnvelopeSchema` enforces `reviewer_agent_id: "GENESIS"` (specialist-to-specialist reviews rejected by schema and `recordGenesisFeedbackDecision`), bounded `revision_attempt / max_revisions`, evidence-linked findings, and explicit disposition (`accept | revise | blocked | escalate`).

---

## 6. Connection Matrix (Affected C-IDs)

| C-ID | Source -> Destination | Endpoint / Identifier (Non-Secret) | Protocol & Schema | Auth | Test / Verification | Result | Evidence |
|---|---|---|---|---|---|---|---|
| `C-02` | API -> PG `genesis_app` | `POSTGRES_HOST:5432/genesis_app` | Postgres / Drizzle (`orchestration.*`) | SCRAM-SHA-256 | `stage4-live-integration.test.mjs`, `test:stage2` | **PASS** | [stage2-regression.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/stage2-regression.log) |
| `C-03` | API -> Redis 7 + BullMQ | `REDIS_HOST:6379/0` (`genesis` prefix) | Redis / BullMQ (`concurrency: 1`) | Loopback private | `stage4-live-integration.test.mjs`, `test:stage2` | **PASS** | [stage4-live-integration.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/artifacts/stage4-live-results.json) |
| `C-04` | Genesis Adapter -> TrueForge | `http://127.0.0.1:8791` (`0.189.0`) | HTTP+SSE SDK + `assume-user` | Bearer `TRUEFORGE_API_KEY` | Live 7-agent config, turns, reconciliation, approval | **PASS** | [stage4-live-integration.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/stage4-live-integration.log) |
| `C-05` | TrueForge -> Ollama Host | `http://127.0.0.1:11434/v1` | OpenAI-compat HTTP | Local loopback | Live inference for all 7 agents (`AI-02`) | **PASS** | [stage4-live-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/artifacts/stage4-live-results.json) |
| `C-06` | Embedding / Turn Requesters -> Scheduler -> Ollama | `GLOBAL_INFERENCE_CONCURRENCY=1` | BullMQ + `runtime_leases` fencing | Server runtime | Simultaneous `GAUSS` turn + 2x `embedTextSerialized` | **PASS** | [stage4-live-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/artifacts/stage4-live-results.json) |
| `C-07` | Execution Controller -> Daytona | `@daytona/sdk@0.218.0` | HTTPS SDK | `DAYTONA_API_KEY` (placeholder in `.env`) | Schema validation + host-path rejection PASS; live VM deferred pending key | **PARTIAL** | [stage4-live-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/artifacts/stage4-live-results.json) |
| `C-11` | Specialist Agents -> Genesis MCP | `http://127.0.0.1:3002/mcp` | Streamable HTTP MCP | Bearer + HMAC `X-Genesis-Context` | Auth, anti-spoof, RBAC, allowlists (`AI-03`, `AI-07`, `AI-08`) | **PASS** | [stage4-live-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/artifacts/stage4-live-results.json) |
| `C-13` | ATLAS -> Parallel & Exa | `mcp.exa.ai`, `search.parallel.ai`, `mcp.deepwiki.com` | Streamable HTTP MCP / WebSearch | Anonymous Exa OK; `PARALLEL_API_KEY` placeholder in `.env` | Exa live call returned 5514B; Parallel free-tier rate-limited | **PARTIAL** | [stage4-live-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/artifacts/stage4-live-results.json) |

*Inherited unmodified edges (`C-01`, `C-08`, `C-09`, `C-10`, `C-12`):* Rechecked via Stage 2 `test:stage2`, Stage 3 `e2e-browser-audit.mjs`, and Stage 3.1 `verify-hardening.mjs` regressions — all passing.

---

## 7. Tests Executed and Verification Summary

| Suite / Command | Outcome | Scope Verified | Evidence |
|---|---|---|---|
| `npm run typecheck && npm run lint && NODE_ENV=production npm run build` | **PASS** | All 5 workspaces (`shared`, `contracts`, `database`, `api`, `web`) | [typecheck.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/typecheck.log), [build.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/build.log) |
| `npm run verify:env && npm run contracts:export` | **PASS** | 44 env keys verified; 13 JSON Schemas exported | [verify-env.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/verify-env.log), [contracts-export.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/contracts-export.log) |
| `npm run sci:check` + `pytest tests/stage-4/test_stage4_contracts.py` | **PASS** | `4/4` Stage 1 + `2/2` Stage 4 Pydantic v2 parity tests | [sci-check.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/sci-check.log), [stage4-python-parity.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/stage4-python-parity.log) |
| `npm test` + `node --test tests/stage-4/stage4-contracts.test.mjs` | **PASS** | `8/8` Stage 1 + `3/3` Stage 4 Zod/feedback/output schema checks | [stage1-test.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/stage1-test.log), [stage4-contracts.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/stage4-contracts.log) |
| `node --test tests/stage-4/stage4-live-integration.test.mjs` | **PASS** | Live `AI-01`..`AI-10` against hosted `:8791`, MCP `:3002`, Ollama `:11434`, PG+Redis | [stage4-live-integration.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/stage4-live-integration.log), [stage4-live-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/artifacts/stage4-live-results.json) |
| `npm run test:stage2` | **PASS** | `8/8` Stage 2 DB, RBAC, Auth, Outbox, Backup/Restore, CORS tests | [stage2-regression.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/stage2-regression.log) |
| `node tests/stage-3/e2e-browser-audit.mjs` + `node tests/stage-3.1/verify-hardening.mjs` | **PASS** | `CRITERIA_PASSED=30` + `STAGE_3_1_HARDENING_PASS` | [stage3-e2e.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/stage3-e2e.log), [stage31-hardening.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-001/logs/stage31-hardening.log) |

---

## 8. Acceptance Criteria Matrix (`AI-01` through `AI-10`)

| ID | Criterion | Classification | Observed Evidence |
|---|---|---|---|
| `AI-01` | Exactly seven saved agents; correct model mapping and saved IDs | **PASS** | Idempotent 2x sync produced strictly 7 agents in hosted TrueForge `:8791` and PG `agent_registry`; embedding stays separate (`1024` dim) |
| `AI-02` | Each agent produces a representative schema-valid result | **PASS** | All 7 models (`qwen3.5:4b`, `qwen2.5-coder:7b`, `gemma4:e4b`) passed `parseAndValidateAgentStructuredOutput` over live TrueForge turns |
| `AI-03` | Disallowed tools cannot be invoked | **PASS** | `ARCHIMEDES` calling `save_artifact_reference` denied (`TOOL_NOT_ALLOWED_FOR_AGENT`); deferred memory tool rejected (`DEFERRED_TO_STAGE_5_6`); zero dev skills attached |
| `AI-04` | TrueForge session/turn IDs and event cursors persist and reconcile | **PASS** | `agentInvocations` saved `trueforgeSessionId`, `turnId`, `eventCursor`; `reconcileInterruptedInvocation` reconciled interrupted run without duplicate turns |
| `AI-05` | Global inference concurrency never exceeds one across queued model jobs | **PASS** | Overlapping `GAUSS` turn + 2x `embedTextSerialized` (`1024`-dim) executed with `maxObservedConcurrent = 1` and strictly disjoint intervals |
| `AI-06` | No independent or uncontrolled dynamic sub-agent fan-out | **PASS** | All 7 persisted TrueForge manifests verified with `dynamicSubAgents.enabled === false` |
| `AI-07` | Genesis MCP authentication and project-scoped tools work; isolation attacks fail | **PASS** | Verified missing bearer `401`, invalid bearer `401`, expired `X-Genesis-Context` `403`, anti-spoofing `SCOPE_SPOOFING_DENIED`, cross-project block, and valid authorised tool calls |
| `AI-08` | Actual native TrueForge Tool Approval approve/reject behaviour verified | **PASS** | Hosted TrueForge `:8791` native `tool.approval_required` + `user.tool_approval`: pending -> 0 executions, `allow` -> `done` + 1 execution, `deny` -> `done` + 0 executions |
| `AI-09` | NEWTON structured JSON code artifact is reliably validated; no native tool-call dependency | **PASS** | Live `qwen2.5-coder:7b` turn produced valid `NewtonCodeArtifact`; host `/etc/shadow` & `..` traversal rejected; note `C-07` live Daytona execution awaits real `DAYTONA_API_KEY` |
| `AI-10` | Process restart and stale-lease recovery do not permit overlapping inference | **PASS** | Expired lease fenced off cleanly at `fencingToken + 1`; stale holder `releaseLease()` returned `false` |

---

## 9. Issues Encountered, Root Causes, Fixes & Secret Scan

1. **Hosted TrueForge Migration Skip under `NODE_ENV=development`:** Hosted `:8791` skipped its 69 PostgreSQL migrations when `.env` exported `NODE_ENV=development`, causing HTTP `500` (`relation "model_provider" does not exist`). Fixed by launching hosted TrueForge with `NODE_ENV=production` and stripping `REDIS_HOST`/`REDIS_PORT`/`DATABASE_URL` so Postgres+Redis `/1` bind cleanly.
2. **Hosted TrueForge Service Key Impersonation Header:** Hosted `:8791` returned `400 Missing assume-user header` on `createTurn`. Added `assumeUser: "session-creator"` and `{ headers: { "assume-user": "session-creator" } }` across `GenesisTrueForgeAdapter` turn/event/cancel calls.
3. **Approval Polling Race (`waitAfterApprovalDecision`):** `createTurnEvents(deny)` queues resumption asynchronously, causing an immediate poll to read the prior `"paused"` state. Implemented `waitAfterApprovalDecision(sessionId, turnId, prevEventId)` waiting until terminal status or a newer approval event ID.
4. **ATLAS `coverage_gaps` / `provider` Schema Strictness:** Live `qwen3.5:4b` emitted rich gap objects (`{ gap_id, description, severity }`) and publisher strings in `ATLAS`. Updated `AtlasDiscoveryOutputSchema` accordingly and regenerated all 13 JSON Schemas.
5. **Pre-existing SSE `heartbeatTimer` TDZ Bug ([events.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/routes/events.ts#L56)):** Initialized `let heartbeatTimer` before `stream.onAbort` to prevent crashes on early disconnect.
6. **Secret Scan:** Scanned all Stage 4 source, prompt, script, test, and evidence files — **NO_SECRETS_FOUND**; `stage4-live-results.json` and audit helpers apply `redactSecrets()`.

---

## 10. Known Limitations & Required Owner Actions

1. **`DAYTONA_API_KEY` (`C-07` Live Execution):** Workspace `.env` currently holds the placeholder `replace-with-daytona-api-key` (`:8790` masks stored API keys and its SQLite DB is off-limits). Before running live Stage 5/6 Daytona sandbox simulations via `@daytona/sdk` (`C-07`), the owner should place the real `DAYTONA_API_KEY` into local `.env` (never committed to Git).
2. **`PARALLEL_API_KEY` (`C-13` Dedicated Search Quota):** Workspace `.env` holds `replace-with-parallel-api-key`, so hosted `:8791` uses `exa` (`web_search_exa`) reliably while anonymous `parallel-web` MCP is rate-limited (`-32000`) and built-in `parallel` search provider requires a real `PARALLEL_API_KEY` in `.env`.
3. **Hosted TrueForge Daemon Persistence:** During Stage 4 verification, hosted TrueForge `:8791` was started cleanly by the test harness and persisted all 7 agent definitions in PostgreSQL database `trueforge` (schema `trueforge`). Stage 5/6 runtime startup or `scripts/configure-trueforge-hosted.mjs` reuses that persisted DB cleanly.

---

## 11. Downstream Handoff for Stage 5 and Stage 6

Stage 5 (Ingestion, Knowledge Retrieval, Audio Transcription) and Stage 6 (Dynamic Workflow State Machine, Human Gates, Memory Policy) must reuse these Stage 4 interfaces directly rather than recreating them:

- **Contracts Package (`@genesis/contracts`):**
  - `AgentHandoffEnvelopeSchema`, `AgentResultEnvelopeSchema`, `FeedbackReviewEnvelopeSchema`, `NewtonCodeArtifactSchema`
  - `GENESIS_AGENT_SPEC_CATALOG`, `GENESIS_AGENT_LIST`, `VERIFIED_EMBEDDING_PROFILE`, `AGENT_STRUCTURED_OUTPUT_SCHEMAS`, `parseAndValidateAgentStructuredOutput`
  - `GENESIS_MCP_WORKFLOW_TOOLS` (9) and `GENESIS_MCP_MEMORY_CONTRACT_TOOLS` (7; `DEFERRED_STAGE_5_6_MEMORY_TOOLS` guarded until Stage 5/6 activation)
- **Pydantic Mirrors (`services/scientific/src/genesis_scientific/contracts.py`):** Synchronized `1.0.0` models.
- **Database Schema (`orchestration`):** `agent_registry` (exact 7 rows verified), `agent_invocations`, `runtime_leases`, `workflow_runs`, `workflow_steps`, `workflow_checkpoints`, `human_interactions`, `project_events` (no new Stage 4 migrations needed; latest migration remains `0010_active_run_uniqueness.sql`).
- **Backend Services & Routes:**
  - Adapter: `apps/api/src/services/trueforge-adapter.ts` (`GenesisTrueForgeAdapter`)
  - Agent Orchestration Runtime Hooks: `apps/api/src/services/agent-runtime.ts`
  - Global Single-Slot Scheduler: `apps/api/src/queues/inference-scheduler.ts` (`GlobalInferenceScheduler`, `embedTextSerialized`, `runWithGlobalInferenceLease`) — Stage 5 ingestion embeddings and transcription **must** route exclusively through `GlobalInferenceScheduler`.
  - Authenticated MCP Server: `apps/api/src/mcp/genesis-mcp-server.ts` (`GenesisMcpHttpService` at `GENESIS_MCP_URL`, headers `Authorization: Bearer <GENESIS_MCP_AUTH_TOKEN>` + signed `X-Genesis-Context`).
  - Daytona Execution Boundary: `apps/api/src/services/daytona-executor.ts` (`GenesisDaytonaExecutor`).
  - Authenticated System Status Routes: `/api/v1/system/agents`, `/api/v1/system/inference-scheduler`.
- **Environment Variable Names:** `TRUEFORGE_BASE_URL`, `TRUEFORGE_API_KEY`, `TRUEFORGE_POSTGRES_DB`, `TRUEFORGE_POSTGRES_SCHEMA`, `TRUEFORGE_REDIS_URL`, `GENESIS_MCP_URL`, `GENESIS_MCP_AUTH_TOKEN`, `OLLAMA_BASE_URL`, `OLLAMA_EMBEDDING_MODEL`, `GLOBAL_INFERENCE_CONCURRENCY`, `DAYTONA_API_KEY`, `PARALLEL_API_KEY`.

**Stop Status:** Stage 4 complete and ready for project-owner review. Stage 5 will begin only upon explicit owner authorisation.
