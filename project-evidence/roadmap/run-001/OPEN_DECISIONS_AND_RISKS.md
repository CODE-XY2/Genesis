# Genesis Research Lab — Open Decisions and Risks

**Document ID:** `ROADMAP-RUN-001 / OPEN_DECISIONS_AND_RISKS`

---

## 1. Genuine Unresolved Decisions (Require Owner Input / Confirmation)

| ID | Topic | Context & Options | Target Stage |
| :---: | :--- | :--- | :---: |
| `OD-1` | **20-Page Frontend Specification PDF** | Referenced in Stage 3; not yet in workspace. Needed before Stage 3 UI coding starts. | Stage 3 |
| `OD-2` | **Local English Audio Transcription Engine** | Architecture mandates English-only audio transcription gated by the `concurrency: 1` Global Inference Scheduler, but no Whisper engine is installed yet. Recommended option: `faster-whisper` (Python `uv` in `apps/sci-service`) or `whisper.cpp` CLI, serialized via Redis/BullMQ alongside Ollama. | Stage 5 |
| `OD-3` | **Optional `github` (`502`) and `linear` (`422`) MCP Connectors** | Both are broken/unauthenticated in `:8790`. Confirm whether to skip them for the scientific research platform or re-authenticate them manually before Stage 5. | Stage 5 |
| `OD-4` | **Hosted TrueForge Credential Provisioning & Mode** | Decide whether Stage 4 hosted TrueForge runs natively on macOS (`node dist/main.js` + `dist/controller-main.js`) or inside Docker, and supply `TRUEFORGE_API_KEY`, Daytona API key, and Parallel API key for the hosted `.env`. | Stage 4 |
| `OD-5` | **Detailed Agent Prompts & Deliverable Templates** | Section 6 notes detailed system prompts, tool permissions, and I/O schemas will be supplied/refined at the AI stage; confirm if the owner will supply prompt/report template PDFs. | Stage 4 / Stage 6 |
| `OD-6` | **Solar Thermal Demonstration Seed Inputs** | Confirm whether the owner will supply specific solar thermal collector papers/datasets for Stage 7 E2E testing or wants Genesis to discover public literature autonomously. | Stage 7 |

---

## 2. Engineering Choices Handled by Antigravity (No Owner Input Needed)

- Monorepo package layout (`apps/web`, `apps/api`, `apps/sci-service`, `packages/shared`, `packages/mcp-genesis`, `packages/mcp-academic`) with `"type": "module"`, `"engines": { "node": ">=22.14.0" }`, and `turbopack.root`.
- Logical PostgreSQL schema separation (`auth`, `app`, `research`, `collaboration`, `knowledge`, `orchestration`, `audit` vs. TrueForge's `trueforge` schema) and Redis DB index separation (`DB 0` Genesis vs. `DB 1` TrueForge).
- Drizzle schema structures, Hono route conventions, Zod payload schemas, `Last-Event-ID` SSE replay cursors, and SHA-256 artifact checksum verification.
- File storage driver abstraction (`local` storage directory in dev, S3-compatible interface for future multi-user hosting).
- `dynamic_sub_agents: { enabled: false }` on all 7 agents and BullMQ `concurrency: 1` Global Inference Queue implementation.
- Raising `SANDBOX_FILE_MAX_BYTES_FOR_DOWNLOAD` from `20 MiB` to `52428800` (`50 MB`) or using `@daytona/sdk` directly for large simulation outputs.

---

## 3. Technical Risks & Mitigations

| Risk | Severity | Evidence / Cause | Mitigation Built Into Roadmap |
| :--- | :---: | :--- | :--- |
| **`qwen2.5-coder:7b` (`NEWTON`) native tool-call failure** | **High** (Mitigated) | Scored `0/5` across direct Ollama and TrueForge (`Q4_K_M` drops `<tool_call>` delimiters). | **Mitigated:** Structured `python_simulation` JSON (`json_object`) + Zod validation + backend Daytona Execution Controller (`3/3` verified in Process 0.5). |
| **`gemma4:e4b` (`GAUSS`) tool-calling unverified** | **Medium** | Only basic chat inference (`OK`) tested in Process 0.5; tool calling not yet benchmarked. | Test `gemma4:e4b` tool calling in Stage 4; if `< 5/5`, apply the same Structured JSON -> FastAPI/Daytona backend dispatch pattern used for NEWTON. |
| **Small local model context window (`8129` / `8192` tokens in TrueForge)** | **Medium** | Process 0 showed TrueForge configures `8129` ctx for `qwen-3-5-4b` and `8192` for `qwen-2-5-coder-7b` / `gemma-4-e-4b` (even though Ollama supports up to 32k–131k). | Keep `large_tool_response` & `compaction` enabled; pass concise provenance references/excerpts via Genesis MCP instead of raw `50 MB` files; keep `parallel-web` MCP disabled (`web_fetch` hit 24k limit). |
| **Daytona `download-sandbox-file` path sensitivity** | **Medium** (Mitigated) | Relative paths returned `404` because Daytona `cwd` is `/home/trueforge`. | Enforce explicit absolute paths (`/tmp/...`) in the Daytona Execution Controller (`200` verified in Process 0.5). |
| **Concurrent local model contention / OOM** | **High** | Ollama swaps/loads models up to `6.4 GB` (`qwen2.5-coder:7b`). | Strict BullMQ `concurrency: 1` Global Inference Queue across TrueForge turns, embeddings, vision, and Whisper; `dynamic_sub_agents.enabled = false` on all 7 agents. |
| **Docker Desktop CLI `status` false negative** | **Low** | `docker desktop status` reported `stopped` while engine `29.8.0` was running. | Health scripts check `docker info`, `docker ps`, and Compose service healthchecks directly. |
| **Parent `CodexBase/.git` boundary conflict** | **Low** (Mitigated) | Next.js 16 Turbopack warned about parent `CodexBase/.git`. | Stage 1 initializes dedicated `.git` in `genesis-research-lab` and sets `turbopack.root`. |
