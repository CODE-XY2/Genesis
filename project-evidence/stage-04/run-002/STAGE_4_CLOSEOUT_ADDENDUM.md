# GENESIS RESEARCH LAB — STAGE 4 CLOSEOUT ADDENDUM

**Run Directory:** `project-evidence/stage-04/run-002/` (preserving `project-evidence/stage-04/run-001/` untouched)
**Date:** 2026-12-12
**Git Baseline Verified:** `main` at `ec8ed99` (clean working tree prior to Part A checks)

## 1. Credential & Environment Check (Values Never Logged)

| Credential Name | `.env` Status | Length | Hosted `:8791` Status | Standalone `:8790` Read-Only REST Status |
|---|---|---|---|---|
| `DAYTONA_API_KEY` | Placeholder (`replace-...`) | 28 | Sandbox provider `UNCONFIGURED` | Present (masked `dtn-***REDACTED***-369`, plaintext unexposed by API) |
| `PARALLEL_API_KEY` | Placeholder (`replace-...`) | 29 | Web search provider `UNCONFIGURED` | Present (masked `ohs-***REDACTED***-iG8`, plaintext unexposed by API) |
| `TRUEFORGE_API_KEY` | Configured | 40 | Authenticated | N/A |
| `GENESIS_MCP_AUTH_TOKEN` | Configured | 40 | Authenticated | N/A |

## 2. Retest Commands & Actual Outcomes

**Command Executed:**
```bash
node tests/stage-4/part-a-remediation.test.mjs
```
**Raw JSON & Logs:**
- [part-a-c07-c13-check.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-002/logs/part-a-c07-c13-check.json)
- [hosted-trueforge.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-002/logs/hosted-trueforge.log)

### C-07 — Daytona (`PARTIAL`)
- **Verified:**
  - `validateNewtonArtifactForExecution` rejects unsafe host paths (`/etc/passwd`, `/Users/`, `../`).
  - `GenesisDaytonaExecutor.isCredentialConfigured()` accurately detects placeholder `DAYTONA_API_KEY` (`false`).
  - `GenesisDaytonaExecutor.executeCodeArtifact()` fails closed with HTTP `503 SERVICE_UNAVAILABLE` (`"Configure a real DAYTONA_API_KEY in .env to run hosted Daytona sandboxes; host execution is prohibited."`). No Mac host execution fallback occurs.
- **Unverified / Blocked:** Live `@daytona/sdk` remote sandbox creation, Python execution inside sandbox, artifact download, SHA-256 verification, and sandbox deletion.
- **Required Owner Action (Prerequisite for live Stage 6 execution):** Provide real `DAYTONA_API_KEY` in `.env` (not needed to unblock Stage 5).

### C-13 — Parallel, Exa & DeepWiki (`PARTIAL` overall)
- **Exa (`PASS`):** Registered in hosted `:8791` (`web_search_exa`, `web_fetch_exa`). Direct live MCP call (`web_search_exa` for `"ISO 9806 solar collector test standard"`) succeeded (`3064` bytes, `isError: false`).
- **DeepWiki (`PASS`):** Registered in hosted `:8791` (`ask_wiki_question`, `read_wiki_contents`, `read_wiki_structure`). Direct live MCP call (`read_wiki_structure` on `honojs/hono`) succeeded (`1771` bytes, `isError: false`).
- **Parallel (`PARTIAL`):**
  - Free-tier remote MCP (`https://search.parallel.ai/mcp`) registered (`web_search`, `web_fetch`, `send_feedback`) and live `web_search` probe succeeded (`28853` bytes, `isError: false`).
  - Built-in TrueForge Parallel web-search provider on `:8791` and authenticated Parallel REST API remain **unverified/blocked** because `PARALLEL_API_KEY` in `.env` is still a placeholder.
- **Required Owner Action:** Provide real `PARALLEL_API_KEY` in `.env` for authenticated Parallel API + hosted TrueForge built-in web search without anonymous free-tier rate limits.
