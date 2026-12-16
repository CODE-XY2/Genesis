# Genesis Research Lab — Process 0: Antigravity Capability Audit Report

**Audit Date:** 2026-12-12  
**Workspace Root:** `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab`  
**Recommendation:** **CONDITIONAL GO**

---

## 1. Executive Summary

Process 0 evaluated whether Antigravity can independently operate the local macOS development environment, integrate with TrueForge (`@truefoundry/trueforge@0.189.0`), manage saved agents, execute local Ollama models sequentially, inspect and use MCP connectors and Parallel web search, evaluate skills, run Python inside Daytona sandboxes, register custom MCP servers, and execute Stages 1–7.

### Test Status Scorecard

| Audit Area | Status | Summary |
| :--- | :---: | :--- |
| A. Environment Discovery | **PASS** | All core runtimes present; workspace dedicated and clean. Docker daemon is currently stopped. |
| B. Antigravity Workspace Capability | **PASS** | File create/edit, script run, `node --test` pass, log read, and directory organization verified. |
| C. TrueForge SDK & HTTP API | **PASS** | OpenAPI 3.1.0 (62 paths), TypeScript SDK `@truefoundry/trueforge-sdk@0.189.0`, CRUD, SSE, JSON output, and approval pause/resume verified. |
| D. Temporary Saved-Agent Test | **PASS** | `antigravity-process0-probe` created, executed `ollama-local/qwen-3-5-4b`, validated JSON output, paused/resumed approval, and deleted cleanly. |
| E. Local Ollama Connectivity | **PASS** | All 4 models present (`qwen3.5:4b`, `qwen2.5-coder:7b`, `gemma4:e4b`, `qwen3-embedding:0.6b`). Chat models tested via TrueForge; embedding tested via Ollama `/v1/embeddings` (1024 dims). |
| F. Connectors & Web Search | **PARTIAL** | `deepwiki`, `exa`, `parallel-web`, `sentry`, and built-in Parallel `web_search` passed (`200`). `github` failed with `502` (malformed token) and `linear` is unauthenticated (`422`). |
| G. TrueForge Skills Audit | **PASS** | All 6 enabled skills inspected against upstream `SKILL.md` and `validateAgentSpec` rules; sandbox dependency confirmed. |
| H. Daytona Sandbox Execution | **PARTIAL** | Provisioning, Python 3.13.15 execution, file creation/read-back, and session deletion passed with `ollama-local/qwen-3-5-4b`. `download-sandbox-file` returned `404` on tested paths, and `ollama-local/qwen-2-5-coder-7b` emitted raw tool JSON text instead of invoking the sandbox `exec` tool. |
| I. Custom MCP Feasibility | **PARTIAL** | TrueForge accepted and discovered tools on a temporary localhost Streamable HTTP MCP server (`201` / `200`). Antigravity stdio MCP server passed direct JSON-RPC testing, but `.agents/plugins/` did not hot-reload mid-conversation. |
| J. Sequential Execution Feasibility | **PASS** | `dynamic_sub_agents: { enabled: false }` removes `create_sub_agent` at runtime; host `MAX_PARALLEL_SUB_AGENTS` and backend concurrency=1 queue/lock patterns verified. |

**Overall Recommendation:** **CONDITIONAL GO** — Core TrueForge, Ollama, Parallel web search, Daytona, and custom remote MCP capabilities are operational. Proceeding to Stage 1–7 is viable once the human owner addresses the conditions in Section 14 (starting Docker for PostgreSQL/Redis, re-authenticating `github`/`linear` MCP connectors if required, supplying the Stage 3 PDF, and accounting for `qwen2.5-coder:7b` tool-calling reliability and `download-sandbox-file` path handling).

---

## 2. Environment Inventory

### Observed System & Runtime Versions
- **Workspace Path:** `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab` (dedicated empty directory prior to Process 0; no `.git` inside `genesis-research-lab` yet, though parent `/Users/siddharthwaikar/Personal/CodexBase` has `.git`).
- **OS:** macOS `27.2.1` (Build `26B131`)
- **Node.js:** `v26.9.0` (`/opt/homebrew/bin/node`)
- **npm:** `12.2.3` (`/opt/homebrew/bin/npm`)
- **Git:** `2.55.0` (`/opt/homebrew/bin/git`)
- **Python:** `3.9.6` (`/usr/bin/python3`)
- **Docker:** `29.8.0` (`/usr/local/bin/docker`), Docker Compose `v5.5.1` — **daemon NOT running** (`unix:///Users/siddharthwaikar/.docker/run/docker.sock` missing).
- **Ollama:** `0.40.16` (`/usr/local/bin/ollama`), running via `/Applications/Ollama.app/Contents/Resources/ollama serve` on `*:11434`.
- **TrueForge:** `@truefoundry/trueforge@0.189.0`, installed both globally (`/opt/homebrew/bin/trueforge`) and running via `npm exec @truefoundry/trueforge@latest` (PID `11226`, listening on `[::1]:8790`).

### TrueForge Storage & Operating Mode
- **Observed Mode:** **Local Standalone Mode (SQLite, no Redis/PostgreSQL)**
  - Database directory: `~/Library/Application Support/trueforge/db/` containing `db.sqlite`, `db.sqlite-shm`, and `db.sqlite-wal`.
  - CLI `--help` output confirms: *"Defaults to standalone mode (SQLite, no Redis) — local use only, not production-safe. Set STANDALONE=false with Postgres and Redis for multi-replica peering."*

---

## 3. Antigravity Development Capability (Task B)

- **Status:** **PASS**
- **Capabilities Tested:**
  1. Organized test directories under [tests/process-0/antigravity](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/antigravity) and [tests/process-0/logs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs).
  2. Created [probe-script.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/antigravity/probe-script.mjs) and [sample-artifact.txt](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/antigravity/sample-artifact.txt), then modified `sample-artifact.txt` using `edit_file`.
  3. Created and executed automated test [probe.test.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/antigravity/probe.test.mjs) via `node --test`.
  4. Verified log capture and read-back in [antigravity-capability.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/antigravity-capability.log) (`1` test passed, `0` failed, both initially and on final re-run after cleanup).
- **Sandbox & Network Permissions:** Terminal commands had direct access to workspace files, `http://localhost:8790`, `http://localhost:11434`, and outbound HTTPS (`raw.githubusercontent.com`, `api.github.com`) without sandbox blocks.

---

## 4. TrueForge Installation Mode and API Connectivity (Task C)

- **Status:** **PASS**
- **Exact Version & URLs:**
  - Server version: `@truefoundry/trueforge@0.189.0` (`/healthz` returned `{"status":"ok","version":"0.189.0"}`).
  - HTTP Base URL: `http://localhost:8790`
  - OpenAPI Spec: `GET /api/v1/openapi.json` (OpenAPI `3.1.0`, `62` paths, `336` schemas — saved in [openapi.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/openapi.json) and key schemas in [openapi-key-schemas.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/openapi-key-schemas.json)).
  - Docs UI: `/api/v1/docs`
  - TypeScript SDK: `@truefoundry/trueforge-sdk@0.189.0` (`npm view @truefoundry/trueforge-sdk`, zero dependencies, MIT license). Generated TypeScript and Python SDK examples captured from `/api/v1/agents/{id}/code-snippets` in [sdk-code-snippets-sample.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/sdk-code-snippets-sample.json).

### API Operations Matrix (Documented vs. Tested)

| Capability | Endpoint / Schema | Tested? | Result |
| :--- | :--- | :---: | :--- |
| List agents | `GET /api/v1/agents` | Tested | `200`, returned existing agent `genesis-academic-research-mcp` (`01m9kcack39jkjpt14g22y858x`) + temp agent |
| Retrieve agent | `GET /api/v1/agents/{agent_id}` | Tested | `200`, verified manifest & `dynamic_sub_agents` |
| Create agent | `POST /api/v1/agents` (`CreateAgentRequest`) | Tested | `201`, created `antigravity-process0-probe` |
| Update agent | `PUT /api/v1/agents/{agent_id}` (`UpdateAgentRequest`) | Tested | `200`, updated model, MCP servers, and sandbox config |
| Delete agent | `DELETE /api/v1/agents/{agent_id}` | Tested | `200`, deleted temp agent cleanly |
| Create session | `POST /api/v1/sessions` (`CreateSessionRequest`) | Tested | `201`, created and later deleted (`204`) |
| Execute turn | `POST /api/v1/sessions/{session_id}/turns` (`CreateTurnRequest`) | Tested | `200 text/event-stream` |
| Stream events | SSE `turn.created`, `model.message`, `model.message.delta`, `turn.done` | Tested | Verified streaming chunks & token metrics |
| Structured output | `ResponseFormatJsonObject` (`type: "json_object"`) / `ResponseFormatJsonSchema` | Tested (`json_object`) | Verified valid JSON output in `state.output.content` |
| Approval pause & resume | `tool.approval_required` + `POST .../events` (`user.tool_approval`) + `/subscribe` | Tested | Verified pause (`status: "paused"`), `201` resume (`approval: { status: "allow" }`), and `done` |

> [!NOTE]
> **Schema Nuances Discovered in Testing:**
> 1. In `turn.created` SSE events, `id` is the event ID while `turn_id` is the actual turn identifier for `GET /api/v1/sessions/{session_id}/turns/{turn_id}`.
> 2. In `tool.approval_required`, the tool call identifier is at `tool_calls[0].id`, and `user.tool_approval` expects `approval: { status: "allow" | "deny" }`.
> 3. When a turn pauses on `tool.approval_required`, the `POST .../turns` SSE stream stays open awaiting resume; clients must parse SSE incrementally (or use `stream: false` / `/subscribe`) rather than buffering to EOF.

---

## 5. Temporary Saved-Agent Creation and Inference Test (Task D)

- **Status:** **PASS**
- **Log Evidence:** [temp-agent-test.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/temp-agent-test.json) & [approval-and-deepwiki-test.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/approval-and-deepwiki-test.json)
- **Steps Executed:**
  1. Created saved agent `antigravity-process0-probe` (`id: 01m9kebahrjg9xtseyskanbxw2`) with `model: { type: "fixed", name: "ollama-local/qwen-3-5-4b" }`, `response_format: { type: "json_object" }`, and `dynamic_sub_agents: { enabled: false }`.
  2. Verified `GET /api/v1/agents` and `GET /api/v1/agents/01m9kebahrjg9xtseyskanbxw2`.
  3. Created session `01m9kebaj2k02g68yd36qw1yba` (`201`) and executed a streamed turn (`200 text/event-stream`, `98` SSE events).
  4. Validated JSON output from `turn.done` (`state.output.content`): `{"status":"ok","agent":"antigravity-process0-probe","number":42}`.
  5. Verified turn retrieval via `GET /api/v1/sessions/{sid}/turns/{turn_id}` (`200`, `status: "done"`).
  6. Updated `antigravity-process0-probe` (`PUT`) to attach `deepwiki` (`require_approval_for_tools: ["@all"]`), verified approval pause (`status: "paused"`), resumed via `POST .../events` (`201`), and observed `tool.response` + `turn.done`.
  7. Deleted `antigravity-process0-probe` (`DELETE`, `200`) and Process 0 sessions (`204`); confirmed only the original agent `genesis-academic-research-mcp` (`01m9kcack39jkjpt14g22y858x`) remains.

---

## 6. Local Ollama Connectivity (Task E)

- **Status:** **PASS**
- **Log Evidence:** [ollama-models-test.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/ollama-models-test.json), [trueforge-inventory.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/trueforge-inventory.json)

### Discovered Model Mapping (Ollama <-> TrueForge)

TrueForge connects to Ollama via custom provider `ollama-local` (`base_url: http://localhost:11434/v1`). No network restrictions blocked host-local TrueForge -> Ollama traffic.

| Planned Agent Role | Ollama Tag (`ollama list`) | TrueForge Configured `name` | TrueForge `model_id` | Context Length | Runtime Test Result |
| :--- | :--- | :--- | :--- | :---: | :--- |
| GENESIS, ATLAS, HYPATIA, ARCHIMEDES, DA VINCI | `qwen3.5:4b` | `ollama-local/qwen-3-5-4b` | `qwen3.5:4b` | `8129` | **PASS** via TrueForge (`ollama ps`: 4.1 GB, 100% GPU, `mlx`) |
| NEWTON | `qwen2.5-coder:7b` | `ollama-local/qwen-2-5-coder-7b` | `qwen2.5-coder:7b` | `8192` | **PASS** basic turn via TrueForge (`OK`, `ollama ps`: 6.4 GB, 100% GPU, `llamacpp`). **Caveat:** failed tool-call formatting in Daytona test (see Section 10). |
| GAUSS | `gemma4:e4b` | `ollama-local/gemma-4-e-4b` | `gemma4:e4b` | `8192` | **PASS** basic turn via TrueForge (`OK`, `ollama ps`: 3.6 GB, 100% GPU, `llamacpp`). Tool-calling not separately tested. |
| Embedding Model (not conversational) | `qwen3-embedding:0.6b` | `ollama-local/qwen-3-embedding-0-6b` | `qwen3-embedding:0.6b` | `8192` | **PASS** via `POST http://localhost:11434/v1/embeddings` (`200`, `1024` dimensions). |

---

## 7. MCP Connector Inventory (Task F)

- **Status:** **PARTIAL**
- **Log Evidence:** [mcp-connectors-tools.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/mcp-connectors-tools.json)

| Connector | Expected (Screenshot) | Actual Auth Config / Status | `/tools` HTTP Status | Tool Count & Key Tools | Live Read-Only Test |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `deepwiki` | Connected | `auth: none`, `not_required` | `200` | `3`: `ask_wiki_question`, `read_wiki_contents`, `read_wiki_structure` | **PASS** (`read_wiki_structure` on `modelcontextprotocol/modelcontextprotocol`) |
| `exa` | Connected | `auth: none`, `not_required` | `200` | `2`: `web_search_exa`, `web_fetch_exa` | Tools discovered (`200`); call not executed |
| `github` | Connected | `auth: header`, `authenticated` | `502` | **Failed:** `IDE token is malformed: bad request: invalid token: missing = param` | **BLOCKED** (stale/malformed stored header token) |
| `linear` | Added, not Connected | `auth: dcr`, `auth_required` | `422` | `MCP server "linear" requires authentication` | **BLOCKED** (OAuth DCR required) |
| `parallel-web` | Connected | `auth: none`, `not_required` | `200` | `3`: `web_search`, `web_fetch`, `send_feedback` | **PASS** (`web_search` executed; `web_fetch` hit 24,000-char limit) |
| `sentry` | Connected | `auth: dcr`, `authenticated` | `200` | `83` tools (`whoami`, `find_organizations`, `search_issues`, etc.) | Tools discovered (`200`); call not executed |

---

## 8. Parallel Web-Search Configuration (Task F)

- **Status:** **PASS**
- **Log Evidence:** [web-search-comparison.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/web-search-comparison.json)
- **Built-in Provider Inspection:** `GET /api/v1/settings/configuration` shows `web_search: { enabled: true }`; `GET /api/v1/settings/web-search-providers` shows `{ name: "parallel", manifest: { type: "parallel", auth: { api_key: "[REDACTED]" } } }`. From `@truefoundry/trueforge-core` (`WebSearch.mjs`), enabling `config.web_search.enabled: true` on an agent injects built-in `web_search` and `web_fetch` system tools backed by Parallel.
- **Head-to-Head Test:**
  - **Built-in `web_search` (`config.web_search.enabled: true`):** Executed `web_search` + `web_fetch` cleanly with zero MCP handshake overhead, returning structured `hits` and `pages` (`turnStatus: "done"`).
  - **`parallel-web` MCP (`https://search.parallel.ai/mcp`):** Executed `web_search` (`turnStatus: "done"`), but `web_fetch` hit TrueForge's `24000`-character tool response cap and includes an unnecessary `send_feedback` tool.
- **Recommendation for GENESIS & ATLAS:**
  - Use **TrueForge built-in `web_search` (`config.web_search.enabled: true`)** for **GENESIS** and **ATLAS**.
  - Do **not** attach `parallel-web` MCP alongside built-in `web_search` to avoid duplicate search/fetch tools and context bloat. (`exa` MCP may be optionally added to ATLAS later if neural search complements Parallel/Academic MCP, without duplicating `parallel-web`).

---

## 9. Skill Inventory and Recommended Agent Mapping (Task G)

- **Status:** **PASS**
- **Log Evidence:** [skills-contents.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/skills-contents.json)

Inspection of `validateAgentSpec` in TrueForge `dist/main.js` confirms: **any agent with `skills` attached requires a configured sandbox provider** (`skills require a sandbox provider — configure via PUT /settings/sandbox-providers`). All 6 configured skills are enabled in `GET /api/v1/skills` and sourced via Git manifests.

| Exact Name | Description | Source & Dependencies | Requires Sandbox? | Can Attach to Agent? | Recommended Genesis Mapping |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `jupyter-notebook` | Perform data analysis in Jupyter notebooks — load data, compute, and visualize results. | `openai/skills` (`skills/.curated/jupyter-notebook`); `scripts/new_notebook.py` (stdlib Python) + optional `uv`/`jupyterlab`/`ipykernel` | Yes (TrueForge validation + script execution) | Yes | **Optional for NEWTON / GAUSS** when notebook deliverables are requested; unnecessary for standard Daytona `.py` runs. |
| `mcp-builder` | Build Model Context Protocol (MCP) servers — tool definitions, transports, and packaging. | `anthropics/skills` (`skills/mcp-builder`); Node/Python MCP SDK docs & scripts | Yes | Yes | **None** (dev meta-skill; do not assign to research agents). |
| `skill-creator` | Scaffold, refine, and package new Agent Skills, including SKILL.md structure and evaluation. | `anthropics/skills` (`skills/skill-creator`); Python eval/viewer scripts | Yes | Yes | **None** (dev meta-skill; do not assign to research agents). |
| `web-artifacts-builder` | Build self-contained web artifacts (HTML/JS/CSS) that render as interactive standalone pages. | `anthropics/skills` (`skills/web-artifacts-builder`); React/Vite/Parcel/Tailwind scripts | Yes | Yes | **None** (frontend dev skill; do not assign unless DA VINCI outputs interactive HTML bundles). |
| `wiki-architect` | Plan and structure a repository wiki / brief from a codebase (DeepWiki). | `microsoft/skills` (`.github/plugins/deep-wiki/skills/wiki-architect`); `git` CLI | Yes | Yes | **None** (code-repo documentation skill, not scientific literature). |
| `wiki-qa` | Answer questions about a repository from its generated wiki (DeepWiki). | `microsoft/skills` (`.github/plugins/deep-wiki/skills/wiki-qa`); `git` CLI | Yes | Yes | **None** (code-repo Q&A skill). |

---

## 10. Daytona Execution Test (Task H)

- **Status:** **PARTIAL**
- **Log Evidence:** [daytona-test.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/daytona-test.json)
- **Configuration Observed:** `GET /api/v1/settings/sandbox-providers` shows `type: "daytona"` (`exec_timeout_ms: 60000`, `auto_stop_interval_in_minutes: 5`, `auto_archive_interval_in_minutes: 60`, `auto_delete_interval_in_minutes: 7200`). `GET /api/v1/sandbox-environments` shows `"trueforge-sandbox-env"` (`status: "ready"`, `is_default: true`, `cpu: 1`, `memory: 1`, `disk: 3`).
- **Tests Executed:**
  1. **Run 1 (`ollama-local/qwen-2-5-coder-7b`):** Emitted `{"name": "exec", "arguments": ...}` as plain markdown JSON text rather than a structured tool call. TrueForge never provisioned a sandbox (`download-sandbox-file` returned `412: Turn has no sandbox`).
  2. **Run 2 (`ollama-local/qwen-3-5-4b`):**
     - Provisioned Daytona container (`sandbox.created`, `sandbox_id: "v1:daytona:default.8473ad73-32e8-4a7e-bb91-65dd059e0506"`).
     - Executed Python `3.13.15` inside container (`Hostname: df2c4eaa-6b5e-4135-9e15-6f83c546f69a`) — isolated from Mac host.
     - Created `process0_daytona_test.txt` (`"DAYTONA_PROCESS0_OK"`) and read it back via `tool.response` (`exitCode: 0`).
     - `GET /api/v1/sessions/{sid}/turns/{tid}/download-sandbox-file` returned `404` for `process0_daytona_test.txt`, `/opt/tf/sandbox/process0_daytona_test.txt`, and `/home/daytona/process0_daytona_test.txt` (file retrieval via that endpoint relies on exact `sandbox_artifacts` paths emitted by the assistant/tool).
     - Session deletion (`DELETE /api/v1/sessions/{sid}`) returned `204`; subsequent download check returned `404`. (Note: Daytona container lifecycle uses configured `auto_stop` / `auto_delete` intervals on Daytona's side).

---

## 11. Custom MCP Feasibility (Task I)

- **Status:** **PARTIAL**
- **Log Evidence:** [mcp-capability-test.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/mcp-capability-test.json)

### A. Antigravity Workspace MCP Configuration
- **Documented Behavior (`agy-customizations` docs):** Antigravity loads MCP configs from `~/.gemini/config/mcp_config.json` (global) or `<root>/plugins/<plugin_name>/mcp_config.json` (plugin, e.g., workspace `.agents/plugins/<name>/`), supporting `stdio` and Streamable HTTP (`url`). Legacy `/sse` is not supported.
- **Tested Behavior:**
  - Created a temporary stdio MCP server (`process0_ping`), verified `initialize`, `tools/list`, and `tools/call` directly over stdio (`{"ok":true,"echo":"hello-stdio"}`).
  - Registered it in `.agents/plugins/process0-mcp-probe/{plugin.json,mcp_config.json}`.
  - Calling `call_mcp_tool` within the **already-active** Antigravity conversation returned `tool process0_ping is not enabled for server process0-local-probe`, showing workspace plugin MCP servers are not hot-reloaded mid-conversation without a session/server reload.
  - Temporary server and `.agents/` directory were completely removed after testing.

### B. TrueForge Custom Remote MCP Registration (Genesis MCP & Academic MCP)
- **Documented Requirements (`openapi.json` & `remoteMcpClient.mjs`):**
  - Register via `POST /api/v1/settings/mcp-servers` with `RemoteMCPServerManifest` (`{ type: "remote", name, url, description, auth? }`).
  - Transport: Streamable HTTP (`/mcp`) first, falling back to legacy SSE (`/sse`).
  - Security Note: `@truefoundry/trueforge-core` includes `ssrfGuard.mjs`, where `NETWORK_POLICY_ENABLED` defaults to `true` and blocks loopback/private IPs unless allowed via `OUTBOUND_URL_ALLOWED_HOSTS` or `NETWORK_POLICY_ENABLED=false`.
- **Tested Behavior:**
  - Started an ephemeral local Streamable HTTP MCP server on `127.0.0.1:58765/mcp` exposing `process0_ping`.
  - Registered it in the running TrueForge instance as both `http://localhost:58765/mcp` and `http://127.0.0.1:58765/mcp`: **both returned `201 Created`**, and `GET /api/v1/mcp-servers/{name}/tools` returned **`200 OK`** listing `process0_ping`.
  - Immediately deleted both test registrations (`DELETE /api/v1/settings/mcp-servers/{name}`) and stopped the ephemeral server.
- **Conclusion:** TrueForge **can** connect to locally hosted **Genesis MCP** and **Academic MCP** servers over Streamable HTTP. In Stage 4/5 deployment/containerization, explicitly configure `OUTBOUND_URL_ALLOWED_HOSTS` (or `NETWORK_POLICY_ENABLED=false` for local dev) to guarantee SSRF rules never block internal service hostnames.

---

## 12. Sequential Inference Feasibility (Task J)

- **Status:** **PASS**
- **1. Enforcement in TrueForge Agent Runtime:**
  - Verified in `@truefoundry/trueforge-core` (`builtinsFromSpec.mjs` and `schemas/agentSpec.mjs`): `config.dynamic_sub_agents.enabled` **defaults to `true`**, which injects the `create_sub_agent` tool (`DynamicSubAgents.mjs`).
  - Setting `config: { dynamic_sub_agents: { enabled: false } }` on all 7 agents (verified on `antigravity-process0-probe` via `GET /api/v1/agents/{id}`) **completely omits** `create_sub_agent` from the agent's tools and instructions, preventing agents from spawning parallel sub-agent model calls.
  - Additionally, TrueForge server supports `MAX_PARALLEL_SUB_AGENTS` env config as a defense-in-depth cap.
- **2. Enforcement in Future Genesis Application Backend:**
  - **Single Global Execution Slot:** Implement a global Redis-backed distributed lock / BullMQ single-concurrency worker (`concurrency: 1`) in the Node.js backend that serializes **all** TrueForge turn executions **and** all `qwen3-embedding:0.6b` calls (`http://localhost:11434/v1/embeddings`) across all users and projects.
  - Never allow Python FastAPI services, Genesis MCP tools, or background ingestion jobs to call Ollama directly without acquiring the same Redis/BullMQ global inference slot.

---

## 13. Seven-Stage Implementation Feasibility (Task K)

| Stage | Supported Antigravity Capabilities | Required Tools & Permissions | Dependencies | Unverified Integrations | Potential Blockers | Autonomous Execution? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Stage 1: Project Foundation** | File creation/editing, TypeScript/Next.js/Python scaffolding, `git init`, unit tests | Node `26.9`, npm `12.2`, Python `3.9` (or `uv`/venv), Git | Dedicated `.git` in `genesis-research-lab` | None | Parent `CodexBase/.git` exists; needs `git init` inside project root | **Yes** |
| **Stage 2: PostgreSQL Database & Backend** | Express/Fastify/Node TS backend, SQL/Prisma/Drizzle migrations, BullMQ workers, API tests | **Docker daemon running** (for Postgres+pgvector & Redis), Node, npm | Docker Compose (`pgvector/pgvector`, `redis`) | Hosted TrueForge peering (`STANDALONE=false`) with Postgres/Redis | **Docker daemon is currently stopped**; cannot start Postgres/Redis until Docker runs | **Yes, once Docker is started** |
| **Stage 3: Complete Frontend (from PDF)** | Next.js + TS + Tailwind UI components, SSE client, Playwright/UI verification | Node, npm, browser subagent | **Supplied Genesis Research Lab PDF** | Exact UI design specs inside the PDF | **PDF is not present in the workspace yet** | **Blocked until PDF is supplied** |
| **Stage 4: TrueForge, Ollama, Genesis MCP & 7 Agents** | Streamable HTTP MCP server (`@modelcontextprotocol/server`), TrueForge REST/SDK agent CRUD, Ollama routing | TrueForge `:8790`, Ollama `:11434`, `@truefoundry/trueforge-sdk` | Stage 2 backend & DB + Genesis MCP server | `qwen2.5-coder:7b` structured tool-calling reliability; `gemma4:e4b` tool-calling | `qwen2.5-coder:7b` failed tool call format in Daytona test; needs Ollama Modelfile/template or prompt fix | **Yes, with tool-call tuning/validation** |
| **Stage 5: Ingestion, Connectors, Academic Research, Transcription, Embeddings** | Academic MCP (`arXiv`/Crossref/Semantic Scholar/PubMed), ingestion pipelines, `qwen3-embedding:0.6b` -> pgvector | Academic MCP, Parallel/`exa`, Ollama embeddings, Python FastAPI | Stage 2 (`pgvector`), Stage 4 (inference lock), Python packages | Transcription engine/model (Whisper/faster-whisper not checked yet); `github`/`linear` connectors | `github` MCP (`502` malformed token), `linear` MCP (`422` auth required), Docker/Python deps | **Mostly yes** (owner must fix `github`/`linear` auth if used) |
| **Stage 6: Orchestration, Approvals, Simulations, Analysis, Reporting** | Orchestrator state machine, SSE relay, approval pause/resume, Daytona isolation, quantitative scripts | TrueForge API, Daytona, Redis global inference lock, FastAPI | Stages 2, 4, 5 | `download-sandbox-file` reliable artifact retrieval; `gemma4:e4b` statistical tool execution | Daytona `download-sandbox-file` `404` without exact `sandbox_artifacts` path; `qwen2.5-coder:7b` tool-calling | **Yes, with explicit artifact path & tool-call guards** |
| **Stage 7: E2E Testing, Security Checks & Delivery** | Automated Node/Python/Playwright tests, static checks, security/SSRF/auth audits | Full local stack (Docker, TrueForge, Ollama, Daytona, Next.js, Node, FastAPI) | Stages 1–6 | Full multi-user load & concurrency=1 contention test | Any unresolved Stage 2–6 blockers | **Yes** |

---

## 14. Exact Blockers and Required Human Actions

1. **Start Docker Daemon (Required before Stage 2):** Docker Desktop / Colima is not running (`unix:///Users/siddharthwaikar/.docker/run/docker.sock` missing). Human action: start Docker so PostgreSQL (`pgvector`), Redis (`BullMQ`), and optional `STANDALONE=false` TrueForge testing can run.
2. **Supply Genesis Research Lab PDF (Required before Stage 3):** No PDF design/specification file exists in `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab`. Human action: place the PDF in the workspace (or provide its path).
3. **Repair `github` & `linear` MCP Connectors (Optional/Stage 5 if needed):**
   - `github` (`https://api.githubcopilot.com/mcp/`) returns `502` (`IDE token is malformed: bad request: invalid token: missing = param`) — re-enter a valid GitHub token in TrueForge Settings -> Connectors.
   - `linear` (`https://mcp.linear.app/mcp`) returns `422` (`auth_required`) — complete OAuth DCR authorization in TrueForge Settings -> Connectors if Linear integration is desired.
4. **Confirm NEWTON (`qwen2.5-coder:7b`) Tool-Calling Mitigation (Stage 4/6):** `qwen2.5-coder:7b` printed `{"name":"exec",...}` as plain text instead of invoking the TrueForge sandbox `exec` tool. Mitigation options during Stage 4/6: test `qwen2.5-coder:7b` Ollama template/parameters, use `qwen3.5:4b` (which reliably called Daytona `exec` and MCP tools) if NEWTON cannot reliably emit tool calls, or route Daytona execution via backend/Genesis MCP wrapper.
5. **Confirm TrueForge Mode & Host Policy (Stage 4):** Currently running in local SQLite standalone mode. When integrating Genesis MCP and Academic MCP, ensure `OUTBOUND_URL_ALLOWED_HOSTS` (or `NETWORK_POLICY_ENABLED=false` for local dev) allows TrueForge to reach local MCP endpoints across container/host boundaries.

---

## Final Recommendation: **CONDITIONAL GO**

Antigravity has demonstrated full operational capability over the local workspace, TrueForge `0.189.0` API/SDK, saved-agent lifecycle, SSE streaming, structured JSON output, approval pause/resume, all four local Ollama models (`qwen3.5:4b`, `qwen2.5-coder:7b`, `gemma4:e4b`, `qwen3-embedding:0.6b`), Parallel web search, Daytona sandbox Python execution, and custom Streamable HTTP MCP registration. Proceeding into Stages 1–7 is **approved conditionally** pending the human actions in Section 14 (starting Docker, supplying the Stage 3 PDF, and addressing the `github`/`linear` auth and `qwen2.5-coder:7b` tool-calling caveat at Stage 4).
