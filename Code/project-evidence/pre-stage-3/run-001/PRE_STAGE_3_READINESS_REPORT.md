# Genesis Research Lab — Pre-Stage 3 Complete Integration & Readiness Audit (`run-001`)

**Audit Date:** 2026-12-12  
**Run ID:** `run-001` (`project-evidence/pre-stage-3/run-001/`)  
**Workspace / Isolated Git Root:** `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab`  
**Git Branch & HEAD Commit (Untouched Baseline):** `main` (`8f7a7cb29a24af6a3f64fc50dbbb39d63939418d`, zero Git write operations performed)  
**Final Recommendation:** **GO FOR STAGE 3** *(subject to committing the verified working-tree corrective fixes below before or at Stage 3 branch start)*

---

## 1. Executive Summary

A live, non-mocked integration and readiness audit was executed across all Stage 1 and Stage 2 subsystems against running PostgreSQL 17 (`pgvector 1.0.0`), Redis 7, BullMQ workers, Better Auth `1.7.30`, Ollama (`qwen3-embedding:0.6b`), Hono 5 (`:3001`), and Python 3.12 FastAPI (`:8001`).

**Audit Outcome:** Every Stage 1 and Stage 2 backend requirement now passes against live infrastructure. **Three genuine Stage 2 defects** exposed during the audit were fixed in the working tree and re-tested cleanly:
1. **Unenforced Single-Active-Run Concurrency Invariant (§13):** Added partial unique index migration `0010_active_run_uniqueness.sql` + `DrizzleQueryError.cause.code === "23505"` translation in `apps/api/src/services/research.ts` (`Promise.all` concurrent `POST /runs` now reliably produces `201 + 409 CONFLICT`).
2. **Startup `.env` Resolution Failure Under `npm run start -w @genesis/api` (§12):** Fixed upward `.env` resolution in `apps/api/src/config/env.ts` (where `apps/api/dist/config/` was 4 levels below repo root instead of 3) and `packages/database/src/migrate-cli.ts`, then verified clean simultaneous startup on documented ports `:3001` + `:8001`, `SIGTERM` shutdown, and restart recovery.
3. **Frontend-Required Endpoint & Localhost CORS Gaps (§5 & §10):** Added `PATCH /api/v1/me`, `GET /api/v1/projects/:id/access-requests`, `GET /api/v1/projects/:id/invitations`, `GET /api/v1/projects/:id/runs`, `GET /api/v1/artifacts` (cross-project `/app/storage` index), `DELETE /api/v1/resources/:id`, updated `/api/v1/meta/boundaries`, and allowed `http://localhost:3000` alongside `http://127.0.0.1:3000` in non-production CORS with `exposeHeaders: ["X-Request-Id", "X-Genesis-Artifact-Sha256"]`.

No Stage 3 UI code, Stage 4 TrueForge/MCP setup, Stage 5 ingestion pipelines, or Stage 6 autonomous orchestration logic was implemented.

---

## 2. Starting Repository State

Recorded in [01-starting-state.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-stage-3/run-001/inspection/01-starting-state.log):
- **Isolated Git Root:** `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab`, branch `main`, starting `HEAD` `8f7a7cb`.
- **Stage 1–2 Evidence Preserved:** `project-evidence/stage-1/run-001`, `stage-1/run-002`, and `stage-2/run-001` untouched.
- **Parent `CodexBase` Repository:** Unmodified (`e6728e84468ab1e62f36a029a2e28f7cd8eadc28`, `genesis-research-lab/` untracked).
- **Initial Docker / DB / Redis State:** `genesis_postgres` (`pg17`) and `genesis_redis` (`7-alpine`) healthy; `campusmind-db` untouched (`Exited`); `genesis_app` had `0` users, `0` projects, and `9` initial migrations prior to adding `0010`.

---

## 3. Stage 1 Regression Results — **PASS**

Verified after the final corrective edit ([04-lifecycle-and-final-regression.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-stage-3/run-001/logs/04-lifecycle-and-final-regression.log), [01-stage1-regression.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-stage-3/run-001/logs/01-stage1-regression.log)):
- `npm run build` (`@genesis/shared`, `@genesis/contracts`, `@genesis/database`, `@genesis/api`, `@genesis/web` `Next.js 16.5.1` Turbopack): **PASS**.
- `npm run typecheck` & `npm run lint` across all 5 workspaces: **PASS**.
- `npm run contracts:export` (`6` schemas exported) & `npm run verify:env` (`44/44` keys valid, `GLOBAL_INFERENCE_CONCURRENCY=1`, `MAX_UPLOAD_FILE_BYTES=52428800`): **PASS**.
- `npm test` (`tests/stage-1/foundation.test.mjs`): **PASS (`8/8`)**.
- `npm run sci:check` (`tests/stage-1/test_scientific_foundation.py`, `Python 3.12.13`): **PASS (`4/4`)** *(with 1 non-blocking `StarletteDeprecationWarning` on `httpx`/`testclient`)*.
- `uv lock --check` & `uv sync --locked --group dev --dry-run`: **PASS**.
- `docker compose config --quiet` (both Compose files): **PASS**.
- Live Hono `/health`, `/api/v1/meta/boundaries` and FastAPI `/health`, `/contracts/status` over real TCP loopback: **PASS**.

---

## 4. Stage 2 Database Results — **PASS**

Verified via live `pgvector/pgvector:pg17` (`03-stage2-and-prestage3-suite.log`, `04-lifecycle-and-final-regression.log`):
- **6 Approved Schemas Only:** Confirmed `auth` (`6`), `collaboration` (`6`), `research` (`20`), `orchestration` (`18`), `knowledge` (`5`), `audit` (`3`) — total `58` tables, **zero** `app` schema, **zero** tables in separate `trueforge` DB.
- **Ordered Migrations (`10/10`):** `0001`–`0010` applied from scratch on empty temp DB (`DB-01`), re-run idempotently, and failed invalid migration rolled back atomically (`DB-01b`).
- **Constraints, Transactions & Append-Only Audit (`DB-02`):** Transaction rollback, duplicate active-owner constraint rejection, and `UPDATE`/`DELETE` privilege denial on `audit.audit_events` under `genesis_runtime` passed.
- **Live `pgvector 1.0.0` (`DB-03`):** Live `http://127.0.0.1:11434/api/embed` call on `qwen3-embedding:0.6b` returned `1024`-dim vectors; inserted into `orchestration.memory_embeddings` and verified cosine similarity `<=>` ranking.
- **Persistence Across Restart & Backup (`RESTORE-01`):** `docker compose restart postgres redis` + `pg_dump` -> `psql` restore into clean temp DB + storage SHA-256 check passed.

---

## 5. Authentication & Browser-Session Security Results — **PASS**

Tested over real HTTP with cookie-jar extraction + Better Auth `1.7.30` + PostgreSQL (`02-auth-rbac-api.test.mjs`, `05-pre-stage3-readiness.test.mjs`, `curl -c/-b` in `04-lifecycle-and-final-regression.log`):
- Email signup (`/api/auth/sign-up/email`), automatic profile/preferences creation, duplicate-email rejection (`409`/`422`), valid login, invalid password rejection (`401`), `GET /api/v1/me` session validation, `POST /api/auth/sign-out` session invalidation (`401`), expired session rejection (`401`), and unauthenticated API denial (`401`): **PASS**.
- Security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`), Better Auth `HttpOnly` + `SameSite=Lax` + `Path=/` cookies, CSRF trusted-origin checks, and rate limiting (`customRules` enabled cleanly): **PASS**.

---

## 6. RBAC and Project Isolation Results — **PASS**

Tested across 4+ synthetic users and multiple private/discoverable projects (`02-auth-rbac-api.test.mjs`):
- Roles tested: `owner`, `admin`, `researcher`, `viewer`, plus uninvited outsider.
- Verified: private projects excluded from `/projects/discover` & non-disclosing `404` on direct access; discoverable projects expose metadata projection only (`objective` hidden, `403` before approval); access requests (create, list, approve, reject); hashed invitations (create, list, accept); explicit `grant` & `deny` overrides with deny-precedence; admin prevented from owner deletion/removal; transactional ownership transfer; immediate revocation lockout; and PG kernel-level RLS isolation under pooled `SET LOCAL ROLE genesis_runtime`: **PASS**.

---

## 7. Storage Results — **PASS**

Tested over HTTP against `LocalFilesystemStorageAdapter` (`03-storage-queues-sse-python.test.mjs`, `05-pre-stage3-readiness.test.mjs`):
- Verified: PDF, CSV, and JSON multipart uploads; v2 versioning; opaque `opaque://projects/...` keys; SHA-256 integrity headers; authorized `/download` & `/preview`; cross-project `/artifacts` filtering/search; `/artifacts/:id` metadata & `/versions`; `/resources/:id` deletion; unauthorized access denial (`404`); ELF executable spoofing rejection (`422`); path-traversal (`../`, `/abs`) rejection; and actual `52,428,801` byte payload rejection (`413`): **PASS**.

---

## 8. Redis and BullMQ Results — **PASS**

Tested against real Redis 7 (`127.0.0.1:6379`) (`03-storage-queues-sse-python.test.mjs`):
- Verified: Redis `PING`, queue health, `system.noop` job execution & completion recorded in PG `orchestration.background_jobs`, missing-handler retries + exponential backoff failure recording, `isModelJob: true` bypass rejection enforcing `GLOBAL_INFERENCE_CONCURRENCY = 1`, Redis/Postgres container restart recovery, and worker graceful shutdown: **PASS**.
- **Limitation / Boundary Note:** Only `system.noop` is registered in Stage 2; Stage 4 implements the actual 1-slot local model worker (`genesis-global-inference`).

---

## 9. Event Persistence, Outbox & SSE Results — **PASS**

Tested over real HTTP `text/event-stream` (`03-storage-queues-sse-python.test.mjs`, `05-pre-stage3-readiness.test.mjs`):
- Verified atomic `orchestration.project_events` + `orchestration.outbox_records` insertion, Redis Pub/Sub `OutboxRelay`, unauthorized SSE stream rejection (`404`), live authenticated delivery of `project.created` & `run.created`, client disconnect/reconnect with `Last-Event-ID: 1` replay without duplicate event `1`, `/events/history` retrieval, `outbox_records` dispatched status transition, and outbox retention cleanup (`purgeDispatchedOlderThan`): **PASS**.

---

## 10. Complete Frontend-Required Endpoint Inventory (20-Page Frontend Spec Audit)

Mapped from `docs/reference-pdfs/Genesis_Research_Lab_Frontend_Specification.pdf` (pages 2–17) to verified HTTP routes:

| Group | Method & Route | Purpose (Frontend Spec) | Auth / Permission | Status Classification |
|---|---|---|---|---|
| **Auth** | `POST /api/auth/sign-up/email` | Sign Up tab (pp. 2, 6) | Public / CSRF Origin | **IMPLEMENTED AND TESTED** |
| **Auth** | `POST /api/auth/sign-in/email` | Log In tab (pp. 2, 6) | Public / CSRF Origin | **IMPLEMENTED AND TESTED** |
| **Auth** | `POST /api/auth/sign-out` | Account menu Log Out (p. 12) | Session cookie | **IMPLEMENTED AND TESTED** |
| **Auth** | `GET /api/auth/get-session` | Auth guard / session check | Session cookie | **IMPLEMENTED AND TESTED** (via `auth.api.getSession` & `/api/v1/me`; social OAuth providers deferred unless enabled) |
| **User** | `GET /api/v1/me` | Profile, settings & theme load (p. 12) | Session | **IMPLEMENTED AND TESTED** |
| **User** | `PATCH /api/v1/me` | Settings profile update (p. 12) | Session | **IMPLEMENTED AND TESTED** |
| **User** | `PATCH /api/v1/me/profile` | Profile details update (p. 12) | Session | **IMPLEMENTED AND TESTED** |
| **User** | `PATCH /api/v1/me/preferences` | Dark/Light/System, density & panel width persistence (pp. 8, 12) | Session | **IMPLEMENTED AND TESTED** |
| **User** | `GET /api/v1/me/projects` | Sidebar / Dashboard recent list (pp. 7, 12) | Session | **IMPLEMENTED AND TESTED** |
| **Projects** | `POST /api/v1/projects` | New Research creation (p. 7) | Session | **IMPLEMENTED AND TESTED** |
| **Projects** | `GET /api/v1/projects` | My Research searchable list (p. 7) | Session | **IMPLEMENTED AND TESTED** |
| **Projects** | `GET /api/v1/projects/discover` | Discoverable research list | Session | **IMPLEMENTED AND TESTED** |
| **Projects** | `GET /api/v1/projects/:id` | Workspace project state load (p. 8) | Session + `view_project` | **IMPLEMENTED AND TESTED** |
| **Projects** | `PATCH /api/v1/projects/:id` | Rename / edit objective (pp. 7–8) | Session + `edit_research_prompt` | **IMPLEMENTED AND TESTED** |
| **Projects** | `POST /api/v1/projects/:id/archive` | My Research archive action (p. 7) | Session + `manage_members` | **IMPLEMENTED AND TESTED** |
| **Projects** | `DELETE /api/v1/projects/:id` | My Research explicit soft-delete (p. 7) | Session + `delete_project` (Owner) | **IMPLEMENTED AND TESTED** |
| **Collab** | `GET /api/v1/projects/:id/members` | Project members & roles | Session + `manage_members` | **IMPLEMENTED AND TESTED** |
| **Collab** | `PATCH /api/v1/projects/:id/members/:userId` | Role & permission overrides | Session + `manage_members` | **IMPLEMENTED AND TESTED** |
| **Collab** | `DELETE /api/v1/projects/:id/members/:userId` | Remove project member | Session + `manage_members` | **IMPLEMENTED AND TESTED** |
| **Collab** | `POST /api/v1/projects/:id/access-requests` | Request access to discoverable project | Session | **IMPLEMENTED AND TESTED** |
| **Collab** | `GET /api/v1/projects/:id/access-requests` | List project access requests | Session + `manage_members` | **IMPLEMENTED AND TESTED** |
| **Collab** | `POST /api/v1/access-requests/:id/decision` | Approve / reject access request | Session + `manage_members` | **IMPLEMENTED AND TESTED** |
| **Collab** | `POST /api/v1/projects/:id/invitations` | Create project invitation | Session + `manage_members` | **IMPLEMENTED AND TESTED** |
| **Collab** | `GET /api/v1/projects/:id/invitations` | List project invitations | Session + `manage_members` | **IMPLEMENTED AND TESTED** |
| **Collab** | `POST /api/v1/invitations/accept` | Accept invitation token | Session | **IMPLEMENTED AND TESTED** |
| **Collab** | `POST /api/v1/projects/:id/transfer-ownership` | Transfer project owner | Session + `transfer_ownership` (Owner) | **IMPLEMENTED AND TESTED** |
| **Resources** | `POST /api/v1/projects/:id/resources` | Left panel 50 MB multipart upload (p. 9) | Session + `upload_sources` | **IMPLEMENTED AND TESTED** |
| **Resources** | `POST /api/v1/projects/:id/resources/url` | Left panel URL/YouTube input (p. 9) | Session + `upload_sources` | **IMPLEMENTED AND TESTED** |
| **Resources** | `POST /api/v1/projects/:id/resources/note` | Left panel note input (p. 9) | Session + `upload_sources` | **IMPLEMENTED AND TESTED** |
| **Resources** | `GET /api/v1/projects/:id/resources` | Left panel project resources (p. 9) | Session + `view_project` | **IMPLEMENTED AND TESTED** |
| **Resources** | `GET /api/v1/resources/:id/status` | Upload/processing status indicator (pp. 9, 15) | Session + `view_project` | **IMPLEMENTED AND TESTED** |
| **Resources** | `DELETE /api/v1/resources/:id` | Remove uploaded resource | Session + `upload_sources` | **IMPLEMENTED AND TESTED** |
| **Artifacts** | `GET /api/v1/artifacts` | Global `/app/storage` Data Storage index (p. 11) | Session (member-scoped) | **IMPLEMENTED AND TESTED** |
| **Artifacts** | `GET /api/v1/projects/:id/artifacts` | Right panel Outputs list (p. 9) | Session + `view_outputs` | **IMPLEMENTED AND TESTED** |
| **Artifacts** | `POST /api/v1/artifacts/:id/versions` | Append artifact version | Session + `upload_sources` | **IMPLEMENTED AND TESTED** |
| **Artifacts** | `GET /api/v1/artifacts/:id` | File metadata & checksum | Session + `view_outputs` | **IMPLEMENTED AND TESTED** |
| **Artifacts** | `GET /api/v1/artifacts/:id/versions` | File version history (pp. 10–11) | Session + `view_outputs` | **IMPLEMENTED AND TESTED** |
| **Artifacts** | `GET /api/v1/artifacts/:id/preview` | In-app FilePreviewModal stream (p. 10) | Session + `view_outputs` | **IMPLEMENTED AND TESTED** |
| **Artifacts** | `GET /api/v1/artifacts/:id/download` | Authorized artifact download (pp. 9–11) | Session + `export_outputs` | **IMPLEMENTED AND TESTED** |
| **Artifacts** | `DELETE /api/v1/artifacts/:id` | Delete artifact & blob (p. 11) | Session + `upload_sources` | **IMPLEMENTED AND TESTED** |
| **Research** | `POST /api/v1/projects/:id/plans` | Persist research plan draft/submission | Session + `edit_research_prompt` | **IMPLEMENTED AND TESTED** *(AI plan generation is Stage 4/6)* |
| **Research** | `GET /api/v1/projects/:id/plans` | Retrieve plan versions | Session + `view_project` | **IMPLEMENTED AND TESTED** |
| **Research** | `GET /api/v1/projects/:id/runs` | Project workflow run list (p. 7) | Session + `view_project` | **IMPLEMENTED AND TESTED** |
| **Research** | `POST /api/v1/projects/:id/runs` | Create workflow run foundation | Session + `start_research_run` | **IMPLEMENTED AND TESTED** |
| **Research** | `GET /api/v1/runs/:id` | Workspace stage header state (p. 9) | Session + `view_project` | **IMPLEMENTED AND TESTED** |
| **Research** | `GET /api/v1/runs/:id/steps` | Centre workspace step feed (p. 9) | Session + `view_project` | **IMPLEMENTED AND TESTED** |
| **Research** | `POST /api/v1/runs/:id/cancel` | Cancel run | Session + `start_research_run` | **IMPLEMENTED AND TESTED** |
| **Research** | `POST /api/v1/runs/:id/retry` | Retry recoverable failed/paused run | Session + `start_research_run` | **IMPLEMENTED AND TESTED** |
| **Research** | `GET /api/v1/projects/:id/pending-interactions` | Inline ApprovalCard feed (p. 9) | Session + `view_project` | **IMPLEMENTED AND TESTED** |
| **Research** | `POST /api/v1/interactions/:id/approve` | ApprovalCard Approve action (p. 9) | Session + role/override | **IMPLEMENTED AND TESTED** |
| **Research** | `POST /api/v1/interactions/:id/reject` | ApprovalCard Reject action (p. 9) | Session + role/override | **IMPLEMENTED AND TESTED** |
| **Research** | `POST /api/v1/interactions/:id/request-changes` | ApprovalCard Request changes action (p. 9) | Session + role/override | **IMPLEMENTED AND TESTED** |
| **Research** | `POST /api/v1/interactions/:id/answer` | Composer answer to Genesis gate (p. 9) | Session + `edit_research_prompt` | **IMPLEMENTED AND TESTED** |
| **Events** | `GET /api/v1/projects/:id/events` | Workspace SSE live stream (`Last-Event-ID`) | Session + `view_project` | **IMPLEMENTED AND TESTED** |
| **Events** | `GET /api/v1/projects/:id/events/history` | Activity feed initial load / replay (p. 9) | Session + `view_project` | **IMPLEMENTED AND TESTED** |
| **System** | `GET /health`, `GET /ready`, `GET /api/v1/meta/boundaries` | Health, readiness & boundaries | Public | **IMPLEMENTED AND TESTED** |
| **System** | `GET /api/v1/system/scientific/status`, `GET /api/v1/system/queues/health`, `POST /api/v1/system/queues/smoke` | Diagnostics & settings status (p. 12 amendment) | Session | **IMPLEMENTED AND TESTED** |
| **Deferred** | Agent chat composer execution (`POST .../messages`), audio upload/Whisper transcription, AI ingestion/URL parsing, autonomous run stepping, password-reset email delivery & OAuth social providers | Stage 4 / Stage 5 / Stage 6 runtime capabilities | N/A | **DEFERRED TO A LATER STAGE** *(Stage 3 can build the complete UI against existing endpoints and typed `@genesis/contracts` interfaces without blocking, rendering explicit unavailable/deferred states for Stage 4–6 actions per Spec p. 16.)* |

**Resolution of Stage 2 `/api/v1/plans` Discrepancy:** Inspected `apps/api/src/routes/research.ts` and verified `/api/v1/projects/:id/plans` (`POST` & `GET`) are mounted, reachable, and tested over HTTP; updated `apps/api/src/routes/system.ts` `/api/v1/meta/boundaries` `implementedRoutes` to list all concrete routes explicitly rather than wildcards.

---

## 11. Browser Compatibility Results — **PASS**

Verified via real HTTP `OPTIONS` preflight, `Origin: http://localhost:3000` & `http://127.0.0.1:3000`, `curl -c/-b` cookie jar, and Node `fetch` (`05-pre-stage3-readiness.test.mjs`, `04-lifecycle-and-final-regression.log`):
- `OPTIONS` preflight returns `204` with `Access-Control-Allow-Origin` echoed for allowed origins, `Access-Control-Allow-Credentials: true`, and `Access-Control-Allow-Headers` permitting `Content-Type, Authorization, X-Request-Id, Last-Event-ID`.
- Untrusted origin `https://evil.example.com` is rejected (no `Access-Control-Allow-Origin` grant).
- Cookie jar authentication (`HttpOnly; SameSite=Lax; Path=/`) persists seamlessly across `/api/auth/*`, `/api/v1/*`, multipart uploads, and `Last-Event-ID` SSE streams (`credentials: "include"` ready).

---

## 12. Node-to-Python Integration Results — **PASS**

Verified against simultaneously running `@genesis/api` (`:3001`) and FastAPI `uvicorn` (`:8001`) (`03-storage-queues-sse-python.test.mjs`, `04-lifecycle-and-final-regression.log`):
- Simultaneous startup on `:3001` & `:8001` without port conflicts: **PASS**.
- `GET /ready` checks both PG/Redis and live Python `/health` (`scientific_service.ok: true`): **PASS**.
- `GET /api/v1/system/scientific/status` forwards `x-request-id: audit-corr-001`, validates Pydantic response with Zod `ScientificServiceStatusSchema`, and propagates optional `SCI_INTERNAL_TOKEN`: **PASS**.
- Wrong `SCI_INTERNAL_TOKEN` returns HTTP `401` on FastAPI -> Node translates cleanly to `503 SERVICE_UNAVAILABLE`: **PASS**.
- Unreachable closed port triggers `AbortSignal.timeout` / `503 SERVICE_UNAVAILABLE`: **PASS**.

---

## 13. Full Service Startup & Shutdown Lifecycle Results — **PASS**

Executed in `04-lifecycle-and-final-regression.log`:
1. Started `genesis_postgres` (`:5432`) & `genesis_redis` (`:6379`) -> healthy.
2. Ran `npm run db:migrate` -> `10` migrations applied cleanly.
3. Started Python FastAPI (`:8001`) and Node API (`npm run start -w @genesis/api`, `:3001`) simultaneously -> `/ready` returned `200 ready`.
4. Signed up user with browser cookie jar, verified authenticated `/api/v1/system/scientific/status`.
5. Sent graceful `SIGTERM` to both processes -> exited cleanly.
6. Restarted both processes -> confirmed cookie session still authenticated (`GET /api/v1/me` `200`, `status: active`) against persisted PG `auth.session`.
7. Shut down cleanly and removed temporary `@example.test` probe user (`clean_users: 0`, `clean_projects: 0`).

---

## 14. Architecture Invariant Results

All 14 architectural invariants verified (**PASS** across Stage 1–2 boundaries; Stages 4–6 features confirmed absent/unstarted):
- Strictly 6 PG schemas (`0` `app` schema); `trueforge` DB separate (`0` tables); browser isolated to Genesis API; Better Auth owns identity; Genesis owns RBAC; PG is durable event store; Redis coordinates BullMQ/PubSub; SSE supports `Last-Event-ID`; local storage adapter enforces 50 MB (`52,428,800` bytes); `GLOBAL_INFERENCE_CONCURRENCY=1` bypass guard enforced; zero Stage 4/5/6 premature implementations.

---

## 15. Concurrent Workflow-Run Test Results — **PASS (FIXED DURING AUDIT)**

- **Initial Gap Found:** `orchestration.workflow_runs` lacked a DB partial unique index for active runs, and `DrizzleQueryError` wrapped PG `23505` inside `.cause.code`.
- **Corrective Fix:** Added `0010_active_run_uniqueness.sql` + `DrizzleQueryError.cause.code === "23505"` handling returning HTTP `409 CONFLICT`.
- **Verification (`05-pre-stage3-readiness.test.mjs`):** `Promise.all` firing two simultaneous `POST /api/v1/projects/:id/runs` requests (`concurrent-a` and `concurrent-b`) reliably returned **`[201, 409]`**. After cancelling the active run (`POST /runs/:id/cancel`), a new run creation succeeds cleanly (`201`).

---

## 16. Security Findings — **PASS**

- Zero secrets in workspace source, evidence, or Git history (`PASS` in secret scan; `.env` ignored & mode `0600`).
- Loopback port bindings (`127.0.0.1`), `HttpOnly`/`SameSite=Lax` cookies, non-superuser `genesis_runtime` RLS + append-only `audit.*`, magic-byte MIME validation rejecting spoofed executables, path-traversal prevention, and CORS allowlist all verified live.

---

## 17. Corrective Changes Made (Left Uncommitted in Working Tree per §16)

`git diff --stat` (`15` modified tracked files, `405 insertions(+)`, `58 deletions(-)`, plus `2` new source/test files + `project-evidence/pre-stage-3/run-001/`):
- **New DB Migration:** `infra/database/migrations/0010_active_run_uniqueness.sql`, `infra/database/migrations/meta/_journal.json`, `packages/database/src/schema/orchestration.ts` — unique active workflow run per project invariant.
- **Env Resolution Fix:** `apps/api/src/config/env.ts`, `packages/database/src/migrate-cli.ts` — upward `.env` discovery so `npm run start -w @genesis/api` loads workspace `.env` cleanly from `apps/api/dist/config/`.
- **Concurrency Error Mapping:** `apps/api/src/services/research.ts`, `apps/api/src/routes/research.ts` — `cause.code === "23505"` -> `409 CONFLICT`, plus `GET /api/v1/projects/:id/runs`.
- **Frontend Endpoint & CORS Alignment:** `apps/api/src/middleware/request-context.ts`, `apps/api/src/routes/{me,collaboration,resources,system}.ts`, `apps/api/src/services/{artifacts,projects}.ts`.
- **Test Updates & Audit Suite:** `tests/stage-2/01-database.test.mjs`, `tests/stage-2/03-storage-queues-sse-python.test.mjs`, `tests/stage-2/05-pre-stage3-readiness.test.mjs`.

---

## 18. Remaining Defects and Limitations

1. **Social OAuth & Password Reset Mailer:** Only email/password sign-up/in/out are configured in Stage 2; `/login` should render social buttons only when providers are configured (per Frontend Spec p. 6).
2. **`StarletteDeprecationWarning` & Dev `npm audit` Advisories:** Non-blocking `httpx`/`testclient` pytest warning and `drizzle-kit` dev-only `esbuild` transitive advisories remain unchanged.
3. **Global Inference Worker Execution / Agent Chat Composer:** Real agent messaging (`POST .../messages`), document extraction/OCR, Whisper transcription, and TrueForge/Daytona execution are **DEFERRED** to Stages 4–6 as planned.

---

## 19. Stage 3 Readiness Assessment — **GO FOR STAGE 3**

- All Stage 1 + Stage 2 regression tests, database migrations, browser-style CORS & cookie sessions, RBAC + PG RLS isolation, 50 MB versioned storage, BullMQ retries, SSE `Last-Event-ID` replay, concurrent active-run prevention, and Node ↔ FastAPI integration passed **after all corrective fixes**.
- **Prerequisite before Stage 3 Git work:** Review and commit the verified working-tree corrective changes when authorised (no Git write commands were executed in this audit).

---

## 20. Exact Commands to Start, Stop, Migrate, and Test

```bash
# 1. Start PostgreSQL 17 (pgvector) & Redis 7
docker compose --env-file .env -f infra/docker/docker-compose.yml up -d --wait

# 2. Apply migrations (0001..0010) & check status
npm run db:migrate && npm run db:status

# 3. Start backend services simultaneously
services/scientific/.venv/bin/uvicorn genesis_scientific.app:app --host 127.0.0.1 --port 8001
npm run start -w @genesis/api

# 4. Run full Stage 1 + Stage 2 + Pre-Stage 3 verification suites
./scripts/bootstrap-check.sh
npm run test:stage2

# 5. Stop Docker infrastructure (volumes preserved)
docker compose --env-file .env -f infra/docker/docker-compose.yml stop
```

---

## 21. Evidence File Index (`project-evidence/pre-stage-3/run-001/`)

- [01-starting-state.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-stage-3/run-001/inspection/01-starting-state.log)
- [01-stage1-regression.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-stage-3/run-001/logs/01-stage1-regression.log)
- [02-db-migrate-0010.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-stage-3/run-001/logs/02-db-migrate-0010.log)
- [03-stage2-and-prestage3-suite.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-stage-3/run-001/logs/03-stage2-and-prestage3-suite.log)
- [04-lifecycle-and-final-regression.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-stage-3/run-001/logs/04-lifecycle-and-final-regression.log)
- [05-python-service.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-stage-3/run-001/logs/05-python-service.log)
- [06-node-api.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-stage-3/run-001/logs/06-node-api.log)
- [working-tree-diff-stat.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-stage-3/run-001/verification/working-tree-diff-stat.log)
- [PRE_STAGE_3_READINESS_REPORT.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-stage-3/run-001/PRE_STAGE_3_READINESS_REPORT.md)
