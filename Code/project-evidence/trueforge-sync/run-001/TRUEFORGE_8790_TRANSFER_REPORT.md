# GENESIS RESEARCH LAB — TRUEFORGE `:8791` TO `:8790` SEVEN-AGENT TRANSFER REPORT

**Run Folder:** `project-evidence/trueforge-sync/run-001/`
**Timestamp:** `2026-12-12T10:31:15Z`
**Source Endpoint:** Hosted TrueForge (`http://127.0.0.1:8791`)
**Destination Endpoint:** Standalone TrueForge (`http://localhost:8790`)

---

## 1. Source & Destination Runtime Versions & Capabilities

| Runtime | Endpoint | TrueForge Version | Capabilities Snapshot |
|---|---|---|---|
| Source (Hosted) | `http://127.0.0.1:8791` | `0.189.0` | `ollama-local` configured (`4` models); MCPs: `deepwiki`, `exa`, `genesis-mcp`, `parallel-web`; `sandbox.enabled=false`, `skill.enabled=false`, `webSearch.enabled=false` |
| Destination (Standalone) | `http://localhost:8790` | `0.189.0` | `ollama-local` configured (`4` models matching `:8791`) + `openai`; MCPs: `deepwiki`, `exa`, `github`, `linear`, `parallel-web`, `sentry`; `sandbox.enabled=true`, `skill.enabled=true`, `webSearch.enabled=true` |

---

## 2. Backup Locations & Recovery Instructions

Official TrueForge API/SDK JSON backups were created cleanly without touching internal SQLite/PostgreSQL tables directly:
- Pre-transfer standalone `:8790` registry, providers, capabilities, and existing agent snapshot:
  - [standalone-8790-backup-before.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/trueforge-sync/run-001/backups/standalone-8790-backup-before.json)
- Post-transfer standalone `:8790` full agent list snapshot:
  - [standalone-8790-backup-after.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/trueforge-sync/run-001/backups/standalone-8790-backup-after.json)
- Hosted `:8791` source export snapshot:
  - [hosted-8791-agents-full.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/trueforge-sync/run-001/backups/hosted-8791-agents-full.json)

**Recovery Instructions:**
To restore standalone `:8790` to its exact pre-transfer state (`1` agent: `genesis-academic-research-mcp`), delete the `7` transferred agent IDs via `client.agents.delete(id)` on `http://localhost:8790` (listed in Section 3 below), leaving `01m9kcack39jkjpt14g22y858x` intact.

---

## 3. Seven-Agent Transfer Matrix & Original vs Destination IDs

| Agent Name | Model Assigned (Exact Tag) | Source ID (`:8791`) | Destination ID (`:8790`) | Config Parity |
|---|---|---|---|---|
| `genesis` | `ollama-local/qwen-3-5-4b` (`qwen3.5:4b`) | `01m9mrp3x4k2hba6mwz4rh7xt7` | `01m9mwgy9y58zmxncsgx14cccg` | Exact prompt/description/model/budget; `genesis-mcp` omitted |
| `atlas` | `ollama-local/qwen-3-5-4b` (`qwen3.5:4b`) | `01m9mrp3xabdcmf7xmrpm08pv5` | `01m9mwgya6m3gxn2nnfsza0gwd` | Exact prompt/description/model/budget; kept `parallel-web` + `exa`; `genesis-mcp` omitted |
| `hypatia` | `ollama-local/qwen-3-5-4b` (`qwen3.5:4b`) | `01m9mrp3xdmc2ar8p60e49yg5d` | `01m9mwgyab9w3jh28ebqx4543p` | Exact prompt/description/model/budget; `genesis-mcp` omitted |
| `archimedes` | `ollama-local/qwen-3-5-4b` (`qwen3.5:4b`) | `01m9mrp3xht34e3y1c4dagzzp7` | `01m9mwgyaewwxqzjz0nvydnc87` | Exact prompt/description/model/budget; `genesis-mcp` omitted |
| `newton` | `ollama-local/qwen-2-5-coder-7b` (`qwen2.5-coder:7b`) | `01m9mrp3xkdnnnvebg5tn0vph5` | `01m9mwgyagc3xy90d4ms82nw59` | Exact prompt/description/model/budget; `genesis-mcp` omitted |
| `gauss` | `ollama-local/gemma-4-e-4b` (`gemma4:e4b`) | `01m9mrp3xp5q0bz80w860ww5pb` | `01m9mwgyakd49ez87zg0cx4crr` | Exact prompt/description/model/budget; `genesis-mcp` omitted |
| `da-vinci` | `ollama-local/qwen-3-5-4b` (`qwen3.5:4b`) | `01m9mrp3xsep5bazjrgqd490g8` | `01m9mwgyap8zy6h9174vka49rj` | Exact prompt/description/model/budget; `genesis-mcp` omitted |

**Pre-existing Unrelated Agent Preserved Untouched:** `genesis-academic-research-mcp` (`01m9kcack39jkjpt14g22y858x`, model `ollama-local/qwen-2-5-coder-7b`). Total agents on `:8790` = **8**, with zero duplicates.
`qwen3-embedding:0.6b` (`ollama-local/qwen-3-embedding-0-6b`) remained separate and was NOT registered as an eighth agent.

---

## 4. Model, Provider & Configuration Comparison

Raw comparison artifact: [transfer-comparison.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/trueforge-sync/run-001/logs/transfer-comparison.json)

- **Provider/Model Identifiers:** Standalone `:8790` already exposed identical `ollama-local` model names (`qwen-3-5-4b`, `qwen-2-5-coder-7b`, `gemma-4-e-4b`); zero provider ID remapping or model substitution was needed.
- **Prompts & Descriptions:** `instructionsExactMatch = true` and `descriptionExactMatch = true` across all 7 agents.
- **Model Parameters & Budgets:** `maxCompletionTokens: 2048`, `iterationLimit: 8`, `contextManagement: { compaction: { enabled: true }, largeToolResponse: { enabled: true } }`, `sandbox: { enabled: false, fileDownloads: false }`, `generativeUi: { enabled: false }`, `askUserQuestions: { enabled: false }`, `webSearch: { enabled: false }`, `memory: { enabled: false }`.
- **Dynamic Sub-Agents:** `dynamicSubAgents: { enabled: false }` verified on all 7 copied agents.
- **Skills:** `skills: []` preserved matching Stage 4 `:8791` agent manifests.

---

## 5. Individual Sequential Turn Verification on `:8790`

Executed strictly **one agent turn at a time** (concurrency = 1) using `GenesisTrueForgeAdapter` against `http://localhost:8790`, validating output JSON with `parseAndValidateAgentStructuredOutput`, then deleting temporary probe sessions:

| Agent | Model | Turn Status | Schema Validated | Elapsed (ms) | Output Bytes |
|---|---|---|---|---|---|
| `genesis` | `ollama-local/qwen-3-5-4b` | `done` | `true` (`genesis.plan.v1`) | `9359` | `294` |
| `atlas` | `ollama-local/qwen-3-5-4b` | `done` | `true` (`atlas.discovery.v1`) | `14158` | `608` |
| `hypatia` | `ollama-local/qwen-3-5-4b` | `done` | `true` (`hypatia.evaluation.v1`) | `11294` | `844` |
| `archimedes` | `ollama-local/qwen-3-5-4b` | `done` | `true` (`archimedes.methodology.v1`) | `7740` | `341` |
| `newton` | `ollama-local/qwen-2-5-coder-7b` | `done` | `true` (`python_simulation`) | `7162` | `358` |
| `gauss` | `ollama-local/gemma-4-e-4b` | `done` | `true` (`gauss.analysis.v1`) | `11460` | `310` |
| `da-vinci` | `ollama-local/qwen-3-5-4b` | `done` | `true` (`da_vinci.deliverable.v1`) | `9727` | `312` |

Raw turn log: [standalone-8790-turn-tests.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/trueforge-sync/run-001/logs/standalone-8790-turn-tests.json).

---

## 6. UI Display & Source `:8791` Immutability Verification

- **Standalone UI (`http://localhost:8790`):** Chromium verification ([ui-and-8791-verify.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/trueforge-sync/run-001/logs/ui-and-8791-verify.json)) confirmed `Agents (8)` and all 7 transferred agents (`genesis`, `atlas`, `hypatia`, `archimedes`, `newton`, `gauss`, `da-vinci`) rendered alongside `genesis-academic-research-mcp`. Screenshot: [standalone-8790-agents-ui.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/trueforge-sync/run-001/screenshots/standalone-8790-agents-ui.png).
- **Source `:8791` Unchanged:** Hosted `:8791` was re-queried read-only after transfer and asserted deep equality (`hosted8791Unchanged: true`) against [hosted-8791-agents-full.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/trueforge-sync/run-001/backups/hosted-8791-agents-full.json), then shut down cleanly.

---

## 7. Unsupported, Omitted, or Environment-Scoped Settings

1. **`genesis-mcp` (`http://127.0.0.1:3002/mcp`) omitted on `:8790`:** `genesis-mcp` is an authenticated Genesis runtime MCP server (`GENESIS_MCP_AUTH_TOKEN`, `:3002`) registered only on hosted `:8791` and intentionally NOT present in standalone `:8790`. Per security boundaries (no copying of internal tokens/runtime secrets) and honest compatibility rules, `genesis-mcp` was excluded from `:8790`'s agent `mcpServers` arrays while `atlas` retained `parallel-web` and `exa` (`2 MCP`) which already exist on `:8790`.
2. **Hosted user-subject scoping (`assumeUser`)**: Standalone `:8790` operates under `trueforge-default` single-tenant standalone ownership rather than hosted PostgreSQL multi-tenant isolation.
