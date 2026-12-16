# GENESIS RESEARCH LAB — STAGE 5 AUDIT & DOWNSTREAM HANDOFF REPORT

**Run Folder:** `project-evidence/stage-05/run-001/`
**Branch:** `main`
**Pre-Stage-5 Commit Preserved:** `bf9cb12` (`STAGE_4_CLOSEOUT_ADDENDUM.md` over `ec8ed99` Stage 4, `d8138a8` Stage 3.1, `5fbf57f` Stage 3)
**Overall Verdict:** **PASS WITH PARTIAL EXTERNAL CREDENTIALS (`C-07`, `C-13`)**

---

## 1. Executive Summary & Exact Stage Scope

Stage 5 (Research Ingestion & External Connections) has been implemented and verified against real local infrastructure (`PostgreSQL 17 + pgvector` `genesis_app`, `Redis 7 + BullMQ`, `Python 3.12 + FastAPI`, `Ollama` `qwen3-embedding:0.6b`, `whisper.cpp 1.9.6`, `Tesseract 5.5.5`, `FFmpeg 9.1`, Chromium Playwright) and real public endpoints.

Preserved invariants and boundaries:
- **No Stage 6/7 scope creep:** No autonomous workflow state machine, Gate 1–3 orchestration engine, or final report assembler implemented.
- **No UI redesign:** Stage 3 layout, 1:2 split, and palette preserved; only functional ingestion statuses (`ready`, `quarantined`, `unsupported`, `failed`, `partially_processed`), extract/retry action, and scheduled English Whisper transcription wiring were connected.
- **Six approved PostgreSQL schemas preserved:** `auth`, `research`, `collaboration`, `knowledge`, `orchestration`, `audit` (no `app` schema, no TrueForge table modification).
- **One global local inference slot (`concurrency = 1`):** Enforced across Ollama `qwen3-embedding:0.6b` embeddings AND `whisper.cpp` transcription via `GlobalInferenceScheduler`.

---

## 2. Repository Changes

### Preserved Unmodified
- Commits `5fbf57f` (Stage 3), `d8138a8` (Stage 3.1), `ec8ed99` (Stage 4), `bf9cb12` (Stage 4 Part A addendum).
- Migrations `0001`–`0010` untouched.
- `apps/api/src/mcp/genesis-mcp-server.ts` preserved (memory controller MCP tools remain Stage 6-ready without breaking Stage 4 live tests).

### Created
- [0011_stage5_ingestion_and_embeddings.sql](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/infra/database/migrations/0011_stage5_ingestion_and_embeddings.sql) — Forward-only Stage 5 schema extensions, `research.artifact_extractions`, `research.content_chunk_embeddings` (`vector(1024)`), `research.audio_transcripts`, GIN `tsvector` indexes, grants, and RLS policies.
- [stage5.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/packages/contracts/src/stage5.ts) — Versioned Stage 5 Zod contracts (`1.0.0`).
- [chunker.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/chunker.ts) — Structural boundary & token-budget chunker with deterministic hashes and preserved locators.
- [ssrf-fetch.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/ssrf-fetch.ts) — DNS-resolving SSRF guard & bounded redirect fetcher.
- [ingestion.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/ingestion.ts) — Durable state pipeline, BullMQ workers, 1024-dim embedding scheduler integration, URL/YouTube/Note/Audio transcription lifecycle.
- [retrieval-knowledge.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/retrieval-knowledge.ts) — Project-scoped hybrid lexical + `pgvector` retrieval, source verification, and gated Universal Knowledge promotion.
- [external-sources.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/external-sources.ts) — Parallel, Exa, OpenAlex, Crossref, Semantic Scholar, and arXiv adapters with rate limiting & citation normalization.
- [extractors.py](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/services/scientific/src/genesis_scientific/extractors.py) — Deterministic Python format extractors (`PDF`, `DOCX`, `XLSX`, `PPTX`, `CSV`, `JSON`, `XML` via `defusedxml`, `Parquet`, `HTML`, `RTF`, `IPYNB`, `SVG`, `PNG/JPG/WEBP` OCR via `Tesseract 5.5.5`, code/text, legacy `.doc/.xls/.ppt` honest `unsupported`).
- [transcribe.py](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/services/scientific/src/genesis_scientific/transcribe.py) — `whisper.cpp` primary / `faster-whisper` fallback English speech transcription (`ffmpeg` normalized 16 kHz PCM).
- [youtube.py](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/services/scientific/src/genesis_scientific/youtube.py) — Allowlisted YouTube ID extraction, oEmbed metadata & public transcript retrieval.
- [test_stage5_scientific.py](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-5/test_stage5_scientific.py), [stage5-live-integration.test.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-5/stage5-live-integration.test.mjs), [stage5-ui-verify.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-5/stage5-ui-verify.mjs).

### Modified
- [research.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/packages/database/src/schema/research.ts) & [_journal.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/infra/database/migrations/meta/_journal.json)
- [index.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/packages/contracts/src/index.ts), [stage2.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/packages/contracts/src/stage2.ts), [export-contract-schemas.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/scripts/export-contract-schemas.mjs)
- [env.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/config/env.ts), [.env.example](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/.env.example)
- [mime-check.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/storage/mime-check.ts), [artifacts.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/artifacts.ts), [audit.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/audit.ts), [scientific-client.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/scientific-client.ts), [inference-scheduler.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/queues/inference-scheduler.ts), [runtime.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/runtime.ts), [resources.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/routes/resources.ts)
- [pyproject.toml](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/services/scientific/pyproject.toml), [uv.lock](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/services/scientific/uv.lock), [app.py](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/services/scientific/src/genesis_scientific/app.py), [contracts.py](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/services/scientific/src/genesis_scientific/contracts.py)
- [StatusBadge.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/ui/StatusBadge.tsx), [api.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/lib/api.ts), [ResourcesPanel.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/workspace/ResourcesPanel.tsx), [AudioRecorderModal.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/workspace/AudioRecorderModal.tsx), [GenesisCentrePanel.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/workspace/GenesisCentrePanel.tsx), [page.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/app/app/research/[id]/page.tsx)
- [01-database.test.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-2/01-database.test.mjs) (updated assertion from `== 10` to `>= 11` for forward-only Migration `0011`)

### Removed
- `apps/web/AGENTS.md` (auto-generated transiently by `next dev`; removed to keep repository clean).

---

## 3. Architecture, API & Config Versions

- **Contract Schema Version:** `1.0.0` (20 JSON schemas exported to `packages/contracts/dist/schemas/`).
- **Database Migration Applied:** `0011_stage5_ingestion_and_embeddings` (11 total migrations in `genesis_app`; `trueforge` DB untouched).
- **Verified Embedding Profile:** `ollama-local` / `qwen3-embedding:0.6b` (`dimension = 1024`, metric `cosine`).
- **Stage 5 API Endpoints (`/api/v1`):**
  - `POST /projects/:id/resources` (upload + magic-byte/ZIP-bomb/SVG/XXE inspection + quota + `?ingest=async|sync|none`)
  - `POST /projects/:id/resources/url` (SSRF-safe URL ingestion)
  - `POST /projects/:id/resources/youtube` (YouTube metadata/transcript ingestion)
  - `POST /resources/:id/ingest` (sync/async extract & reprocess)
  - `POST /artifacts/:id/ingest` & `GET /artifacts/:id/extractions`
  - `POST /artifacts/:id/transcribe` & `PATCH /audio-transcripts/:id`
  - `POST /projects/:id/retrieval/search` (hybrid lexical + 1024-dim pgvector search)
  - `POST /projects/:id/sources/discover` & `GET /projects/:id/sources`
  - `POST /projects/:id/sources/:sourceId/verify`
  - `POST /projects/:id/knowledge/promote`
- **Python Scientific Service (`/health` `0.2.0`):** `POST /extract`, `POST /transcribe`, `POST /youtube/inspect`.
- **Stage 5 Optional Env Var Names:** `MAX_PROJECT_STORAGE_BYTES`, `OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY`, `CROSSREF_MAILTO`, `WHISPER_ENGINE`.

---

## 4. Connection Matrix (`C-01` – `C-13`)

| ID | Source | Destination | Endpoint / Model ID | Protocol | Schema | Auth Presence | Live Test & Status |
|---|---|---|---|---|---|---|---|
| C-01 | Browser / Next.js | Genesis API | `http://127.0.0.1:PORT/api/v1/*` | REST / multipart | Zod 1.0.0 | Session cookie (`HttpOnly`) | **PASS** ([stage5-ui-verify.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-05/run-001/logs/stage5-ui-verify.json)) |
| C-02 | Genesis API | PG `genesis_app` | `DATABASE_URL` | PostgreSQL 17 + RLS | Drizzle + `0011` | `genesis_runtime` / pool | **PASS** (11 migrations verified) |
| C-03 | API / Workers | Redis 7 + BullMQ | `REDIS_URL` (`genesis-*`) | Redis TCP | `BackgroundJobPayload` | Loopback | **PASS** (`ING-04` async queue `ready`) |
| C-04 | Genesis Orchestrator | Hosted TrueForge | `TRUEFORGE_BASE_URL` | TrueForge SDK `0.189.0` | Stage 4 | `TRUEFORGE_API_KEY` set | Preserved / rechecked in Stage 4 Part A |
| C-05 | TrueForge Runtime | Ollama on Mac | `qwen3.5:4b`, `qwen2.5-coder:7b`, `gemma4:e4b` | OpenAI-compat HTTP | Stage 4 | Loopback | Preserved (no inference bypass) |
| C-06 | Embedding & Whisper Workers | `GlobalInferenceScheduler` -> Ollama / `whisper.cpp` | `qwen3-embedding:0.6b`, `ggml-tiny.en.bin` | BullMQ `concurrency=1` + PG advisory/lease | `1.0.0` | Internal scheduler | **PASS** (`maxObservedConcurrent = 1` under concurrent embed+transcribe) |
| C-07 | Execution Service | Daytona | `DAYTONA_API_KEY` | Daytona SDK `0.218.0` | `NewtonCodeArtifact` | **PLACEHOLDER** | **PARTIAL** (carried from [STAGE_4_CLOSEOUT_ADDENDUM.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-04/run-002/STAGE_4_CLOSEOUT_ADDENDUM.md)) |
| C-08 | Node Backend | Python FastAPI | `SCI_SERVICE_URL` (`/extract`, `/transcribe`, `/youtube/inspect`) | Internal HTTP JSON | Zod <-> Pydantic `1.0.0` | `x-genesis-internal-token` | **PASS** (`stage5-live-results.json`, `pytest` 9/9) |
| C-09 | Ingestion Service | Local Artifact Storage | `FILE_STORAGE_ROOT` | Opaque `opaque://` keys | `ArtifactRecord` | Server-side RBAC | **PASS** (originals immutable; derivatives versioned) |
| C-10 | Retrieval Service | PG `pgvector` | `content_chunk_embeddings`, `knowledge_embeddings` | SQL `<=>` + GIN FTS | `vector(1024)` | RLS + RBAC | **PASS** (`49 ms`, vector+lexical hybrid match) |
| C-11 | Specialist Agents | Genesis MCP | `GENESIS_MCP_URL` | Streamable HTTP MCP | Stage 4 | Bearer + HMAC | Preserved (memory MCP deferred to Stage 6) |
| C-12 | Event Service | Browser SSE | `/api/v1/projects/:id/events/stream` | Postgres Outbox -> SSE | `WorkflowSseEvent` | Session + membership | **PASS** (`#5 Ingestion ready` observed in Chrome) |
| C-13 | Ingestion Source Adapters | Parallel, Exa, DeepWiki, Crossref, arXiv, OpenAlex, Semantic Scholar | Public HTTPS + Remote MCP | Streamable HTTP / REST | `NormalizedExternalSource` `1.0.0` | `PARALLEL_API_KEY` **PLACEHOLDER**; Crossref polite email; OpenAlex/S2 unauthenticated | **PARTIAL** (Parallel MCP/Exa/DeepWiki/Crossref/arXiv live **ok**; Parallel built-in key absent; OpenAlex 503 anonymous pause & S2 429 shared throttle degraded cleanly) |

---

## 5. Tests Executed & Empirical Benchmarks

| Suite / Command | Expected | Actual | Evidence |
|---|---|---|---|
| `services/scientific/.venv/bin/python` Whisper M5 Benchmark | Compare `whisper.cpp` vs `faster-whisper` sequentially on Apple M5 16GB | `whisper.cpp 1.9.6` (Metal): **228.0 ms** (0.0204x RT), **281.86 MB RSS**, WER 0.25. `faster-whisper 1.2.1` (int8 CPU): **1663.4 ms** (0.1486x RT), **352.11 MB RSS**, WER 0.25 (`av 19.1.0` `metadata_errors` bug on raw paths) | [whisper-m5-benchmark.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-05/run-001/logs/whisper-m5-benchmark.json) |
| `node tests/stage-5/stage5-ui-verify.mjs` | Browser uploads `.csv` & `.svg`, renders `Ready (2 chunks)`, `Quarantined`, Auto-transcribe UI, 0 console/API errors | All assertions true; **0** console/API errors (`401` pre-login & `/favicon.ico` separated transparently) | [stage5-ui-verify.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-05/run-001/logs/stage5-ui-verify.json), [stage5-resources-lifecycle.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-05/run-001/screenshots/stage5-resources-lifecycle.png), [stage5-audio-modal.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-05/run-001/screenshots/stage5-audio-modal.png) |
| `NODE_ENV=production ./scripts/bootstrap-check.sh` | Workspace build, typecheck, lint, 20 schemas export, env check, 8 Stage 1 tests, 4 Python tests, Docker Compose valid | **PASS** (exit 0) | Command output logged |
| `npm run test:stage2` | Clean empty-DB migration (11 migrations), RLS, PG dump/restore, SSE, queues, auth, CORS | **8/8 PASS** (6212 ms) | Command output logged |
| `node --test tests/stage-4/stage4-contracts.test.mjs` | Stage 4 envelope & per-agent contract checks | **3/3 PASS** | Command output logged |
| `node --test tests/stage-5/stage5-live-integration.test.mjs` | All `ING-01`–`ING-11` live against Postgres, Redis, Ollama, FastAPI, Whisper, external APIs | **1/1 PASS** (7774 ms) | [stage5-live-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-05/run-001/logs/stage5-live-results.json), [retrieval-quality-benchmark.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-05/run-001/logs/retrieval-quality-benchmark.json) |
| `pytest` (Stage 1 + Stage 4 + Stage 5) | Python runtime, extractors across formats, Whisper, YouTube validation, JSON Schema parity | **9/9 PASS** (1.71 s) | Command output logged |

---

## 6. Stage 5 Acceptance Criteria (`ING-01` – `ING-11`)

| Criterion | Status | Summary Evidence |
|---|---|---|
| `ING-01` | **PASS** | 22 accepted formats verified (`pdf`, `docx`, `xlsx`, `pptx`, `csv`, `json`, `xml`, `parquet`, `png`, `jpg`, `webp`, `svg`, `html`, `rtf`, `py`, `ipynb`, `md`, `txt`, `wav`, `mp3`, `m4a`, legacy `.doc` -> `unsupported`); executables (`MZ`) & `video/webm` rejected with `422`. |
| `ING-02` | **PASS** | Exact `52,428,800` B accepted (`201`); `52,428,801` B rejected (`413`); 22+ multi-file project uploads unrestricted by file count while exceeding 120 MB disk quota rejects with `413`. |
| `ING-03` | **PASS** | ZIP bomb (300 MB claimed/1 KB compressed), corrupt ZIP, XSS SVG (`<script>`), and spoofed PDF transitioned safely to `quarantined` with inline `/preview` blocked (`422`). |
| `ING-04` | **PASS** | Original immutable SHA-256 preserved; BullMQ transitions `uploaded -> queued -> processing -> ready`; idempotent re-ingest returns `skipped: true`; extracted JSON derivative stored immutably at `opaque://`. |
| `ING-05` | **PASS** | Retains `Page 1`, `ThermalRuns!A1:C3`, `Slide 1`, `Rows 1-2`, `Section 'Collector Plate Coating' (para 2)`, audio/YouTube timestamps, and `ocr` uncertainty labels. |
| `ING-06` | **PASS** | Verified `qwen3-embedding:0.6b` `1024`-dim `vector(1024)`; hybrid lexical (`ts_rank_cd`) + cosine search returned top match (`score=0.575`, `vector_score=0.8739`, `49 ms`). |
| `ING-07` | **PASS** | Outsider search on private project denied (`404`); cross-project search confirmed 0 chunk leakage (`false`). |
| `ING-08` | **PASS** | Normalized DOI, authors, title, venue, date, abstract, URL, citation counts & licenses persisted for 8 live results without synthetic DOIs; SSRF `169.254.169.254` rejected (`400`). |
| `ING-09` | **PASS** | Unverified (`409`), private note (`409`), and proprietary license (`400`) promotions blocked; verified + `CC-BY-4.0` promoted to `knowledge.*` + audited + searchable across authorized projects via `scope=universal`. |
| `ING-10` | **PASS** | Local `whisper.cpp` transcribed spoken WAV under `GlobalInferenceScheduler` concurrently with embedding (`maxObservedConcurrent = 1`); transcript saved editable (`editedByUser=false -> true`), updated & indexed via `PATCH /audio-transcripts/:id`. |
| `ING-11` | **PASS** | Connector live probe executed across `parallel`, `exa`, `openalex`, `crossref`, `semantic_scholar`, `arxiv` recording exact auth modes, rate limits, and real HTTP statuses. |

---

## 7. Failures Diagnosed, Root Causes & Fixes

1. **`faster-whisper 1.2.1` + `av 19.1.0` `metadata_errors` crash:** Calling `model.transcribe(file_path)` failed with `TypeError: open() got an unexpected keyword argument 'metadata_errors'`. Fixed in `transcribe.py` fallback path by decoding 16 kHz mono WAV via `ffmpeg` + stdlib `wave` -> float32 NumPy array, and selected `whisper.cpp` (49x realtime on Apple M5) as primary.
2. **Pydantic `None` vs Zod `.optional()` mismatch:** FastAPI `/extract` returned `null` for optional `IngestLocator` fields. Fixed using `.nullish()` in `stage5.ts` and re-exported schemas.
3. **Private project RBAC `404` vs `403`:** Private non-member requests intentionally return `404` in `rbac.ts`; updated `ING-07` test assertion cleanly (`403 || 404`).
4. **OpenAlex 503 anonymous pause & Semantic Scholar 429 shared pool:** Verified live HTTP 503 (`OpenAlex anonymous search paused under load`) and HTTP 429; updated adapter diagnostics to degrade cleanly with exact remediation guidance.
5. **Stage 2 `DB-01` migration count check:** Updated hardcoded `10` in `tests/stage-2/01-database.test.mjs` to `>= 11` cleanly after forward-only Migration `0011`.

---

## 8. Security, Privacy & Secret Scan

- Clean PostgreSQL post-test verification: `users=0`, `projects=0`, `artifacts=0`, `chunks=0`, `transcripts=0`, `verified_sources=0`, `agents=7`, `emb_profiles=1`, `active_leases=0`.
- Active quarantine blocks executables (`422`), `video/webm` (`422`), SVG `<script>`/`on*`/`foreignObject`/`<!ENTITY`, XML `<!ENTITY`, ZIP bombs, corrupt archives, and inline `/preview` (`422` for quarantined; `content-security-policy: sandbox` on HTML/SVG inline preview).
- SSRF guard rejects loopback, link-local (`169.254.169.254`), private RFC1918, ULA IPv6, and checks resolved DNS IPs on redirects.
- `.env` and `data/whisper-models/` remain untracked/gitignored; zero live secrets committed.

---

## 9. Known Limitations & Owner Actions

1. **`DAYTONA_API_KEY` (`C-07` `PARTIAL`):** Still placeholder in `.env`. Required before live Stage 6 code execution (`NEWTON`).
2. **`PARALLEL_API_KEY` (`C-13` `PARTIAL`):** Still placeholder in `.env`. Remote free-tier Parallel MCP (`web_search`) worked live, while hosted built-in Parallel search awaits a real key.
3. **Optional free academic keys:** `OPENALEX_API_KEY` (uninterrupted OpenAlex search) and `SEMANTIC_SCHOLAR_API_KEY` (dedicated 1 req/s quota) can be set in `.env` when ready.
4. **Stage 3.1 legacy OLE `.doc/.xls/.ppt` note:** Stage 5 §5.1–§5.2 explicitly transitioned legacy `.doc/.xls/.ppt` from 422 rejection (Stage 3.1 frozen policy) to accepted immutable storage with honest `unsupported` status.

---

## 10. Downstream Handoff (Stage 6 Prerequisites — STOP FOR REVIEW)

- **Contracts:** Import Stage 5 schemas (`ArtifactProcessingStatusSchema`, `IngestLocatorSchema`, `ExtractedTextBlockSchema`, `HybridRetrievalQuerySchema`, `HybridRetrievalMatchSchema`, `NormalizedExternalSourceSchema`, `PromoteUniversalKnowledgeRequestSchema`) from `@genesis/contracts`.
- **Database Migration:** `0011_stage5_ingestion_and_embeddings` (tables `research.artifact_extractions`, `research.content_chunk_embeddings`, `research.audio_transcripts`; GIN indexes).
- **Reusable Backend Services (`@genesis/api`):** `searchHybridRetrieval` (`apps/api/src/services/retrieval-knowledge.ts`) and `searchAndPersistExternalSources` (`external-sources.ts`) & `processArtifactIngestion` (`ingestion.ts`) & `GlobalInferenceScheduler.embedTextsBatchSerialized` (`inference-scheduler.ts`). Stage 6 Memory Controller (`retrieve_memory`, `retrieve_universal_knowledge`) must reuse these services and wire the remaining `DEFERRED_TO_STAGE_5_6` Genesis MCP stubs without creating any duplicate retrieval/storage service.
- **Stop Rule Enforced:** Development stopped here after Stage 5 verification and local commit. Stage 6 has **not** started; awaiting owner authorization.
