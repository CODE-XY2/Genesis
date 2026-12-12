# GENESIS RESEARCH LAB — STAGE 6 INVENTORY & RECONCILIATION

**Run Directory:** `project-evidence/stage-06/run-001/`
**Date:** `2026-12-12`
**Baseline Git State:** Branch `main`, `HEAD` = `f206b71` (Stage 5 commit), preserving `5fbf57f` (Stage 3), `d8138a8` (Stage 3.1), `ec8ed99` (Stage 4), `bf9cb12` (Stage 4 closeout), plus untracked `project-evidence/trueforge-sync/`.

## 1. Authoritative TrueForge Runtime Reconciliation

| Property | Hosted Runtime (`http://127.0.0.1:8791`) | Standalone Runtime (`http://localhost:8790`) |
|---|---|---|
| TrueForge Version | `0.189.0` | `0.189.0` |
| Persistence | PostgreSQL `trueforge` + Redis DB `/1` | SQLite (`~/Library/Application Support/trueforge/db`) |
| 7 Canonical Genesis Agents Present | Yes (`genesis`, `atlas`, `hypatia`, `archimedes`, `newton`, `gauss`, `da-vinci`) | Yes (copied cleanly in `trueforge-sync/run-001`, preserving `genesis-academic-research-mcp`) |
| Authenticated `genesis-mcp` (`:3002`) | Registered & active | Intentionally omitted (runtime secret isolation) |
| **`TRUEFORGE_BASE_URL` Target** | **Selected authoritative Stage 6 runtime (`http://127.0.0.1:8791`)** | Separate rollback/standalone UI runtime |

`qwen3-embedding:0.6b` remains a separate embedding worker (`ollama-local/qwen-3-embedding-0-6b`, `1024`-dim); never registered as an 8th conversational agent.

## 2. Credential & Dependency Status (No Secrets Logged)

- `DAYTONA_API_KEY`: Still placeholder in `.env` -> Daytona execution controller enforces fail-closed `503` without host fallback; live sandbox execution (`DAY-01`) marked `BLOCKED` until real key is provided.
- `PARALLEL_API_KEY`: Still placeholder in `.env` -> Exa, DeepWiki, Crossref, arXiv, and anonymous Parallel MCP remain available for source discovery with explicit provenance.

## 3. Existing Database & Services Inventory

- Database `genesis_app`: 11 migrations (`0001`–`0011`) across 6 approved schemas (`auth`, `research`, `collaboration`, `knowledge`, `orchestration`, `audit`), no `app` schema, `trueforge` DB untouched.
- Orchestration tables (`0006`, `0007`, `0010`): `workflow_runs`, `workflow_steps`, `agent_invocations`, `workflow_checkpoints`, `human_interactions`, `conversation_threads`, `conversation_messages`, `memory_items`, `memory_embeddings` (`vector(1024)` + HNSW), `memory_links`, `memory_summaries`, `memory_feedback`, `audit.memory_access_logs`.
- Forward-only Migration `0012` planned to add `stage_quality_checkpoints`, `native_tool_approvals`, step telemetry columns, checkpoint metadata columns, FTS GIN indexes on memory/conversation tables, and RLS policies.
