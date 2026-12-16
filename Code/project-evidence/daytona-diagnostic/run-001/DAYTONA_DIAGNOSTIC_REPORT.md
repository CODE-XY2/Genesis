# GENESIS RESEARCH LAB — DAYTONA API & SANDBOX DIAGNOSTIC REPORT

**Evidence Directory:** `project-evidence/daytona-diagnostic/run-001/`
**Branch:** `main` (commit prepared separately on top of Stage 6 `bfab19b`; not pushed to GitHub)
**Installed SDK:** `@daytona/sdk@0.218.0`
**Default / Configured Endpoint:** `https://app.daytona.io/api` (now configurable via `DAYTONA_API_URL` and `DAYTONA_TARGET`)

---

## 1. Credential Availability & Security Posture

- **Genesis `.env` (`DAYTONA_API_KEY`):** **UNAVAILABLE / BLOCKED** — Still set to placeholder `replace-with-daytona-api-key` (length `28`, fails `isConfiguredCredential()`).
- **Host / Shell / Keychain (`~/.zshrc`, `~/.zprofile`, `~/.daytona`, Keychain, `daytona` CLI):** None found.
- **Standalone TrueForge (`http://localhost:8790`) Read-Only Inspection:** `tf.settings.sandboxProviders.get()` shows a masked Daytona provider entry (`type: "daytona"`, `"apiKey": "***REDACTED***"`), matching the masked identifier recorded in Stage 4 Closeout Addendum. Per security rules, secrets are never extracted from TrueForge's database or masked API responses.
- **Hosted TrueForge (`http://127.0.0.1:8791`):** No Daytona key set in process environment.

---

## 2. Direct Network, HTTP API & `@daytona/sdk@0.218.0` Probe Results

Executed via [daytona-direct-probe.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-6/daytona-direct-probe.mjs); raw redacted JSON saved to [direct-probe-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/daytona-diagnostic/run-001/direct-probe-results.json).

| Check | Status | Details Observed |
|---|---|---|
| DNS resolution (`app.daytona.io`) | **PASS** | Resolved IPv4: `52.85.118.7`, `52.85.118.36`, `52.85.118.122`, `52.85.118.121` |
| TLS handshake (`app.daytona.io:443`) | **PASS** | `TLSv1.3`, authorized cert `*.app.daytona.io` issued by `Amazon`, valid until `Feb 13 23:59:59 2027 GMT` |
| Direct HTTP unauthenticated `GET /api/sandbox` | **PASS** (expected 401) | HTTP `401` JSON `{"path":"/api/sandbox","statusCode":401,"error":"Unauthorized","message":"Invalid credentials"}` |
| Direct HTTP invalid Bearer probe | **PASS** (expected 401) | HTTP `401` JSON `"Invalid credentials"` |
| `@daytona/sdk@0.218.0` initialization & list probe | **PASS** (expected auth error) | Throws `DaytonaAuthenticationError` (`statusCode: 401`, `"Invalid credentials"`); zero SDK/endpoint mismatch |
| Live authenticated sandbox create / list / readiness | **BLOCKED** | Blocked: no real non-placeholder `DAYTONA_API_KEY` available in approved `.env` |
| Live Python exec / filesystem CRUD / upload-download SHA-256 / stop-delete cleanup | **BLOCKED** | Blocked pending valid `DAYTONA_API_KEY` |

---

## 3. Code Defects Discovered & Fixed in Genesis

Inspected [daytona-executor.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/daytona-executor.ts), [env.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/config/env.ts), [runtime.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/runtime.ts), [orchestrator.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/api/src/services/orchestrator.ts), and [.env.example](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/.env.example):

1. **Missing `DAYTONA_API_URL` & `DAYTONA_TARGET` configuration:** Added Zod-validated `DAYTONA_API_URL` (`default("https://app.daytona.io/api")`) and optional `DAYTONA_TARGET` in `env.ts`, `.env.example`, `runtime.ts`, and `GenesisDaytonaExecutor`.
2. **Incomplete path-traversal & secret-exfiltration guards:** Secondary `files[].path` entries and `expected_outputs[]` previously bypassed `/` and `..` checks in `validateNewtonArtifactForExecution`. Added strict normalized POSIX relative path validation (`SAFE_SANDBOX_REL_PATH_RE`), blocked shell metacharacters across all paths/entrypoint, and blocked `DAYTONA_API_KEY`/`BETTER_AUTH_SECRET`/`TRUEFORGE_API_KEY`/`DATABASE_URL`/`/proc/self/environ` references inside generated scripts.
3. **Hardcoded `/home/daytona/genesis_run` & unquoted shell `mkdir -p` / `python3` calls:** Replaced with dynamic sandbox `getWorkDir()`/`getUserHomeDir()` resolution, native `sandbox.fs.createFolder(..., "755")`, POSIX single-quoted entrypoint execution (`python3 '...'`), and explicit empty process env (`{}`) so zero Genesis credentials enter the sandbox.
4. **Missing sandbox readiness wait & guaranteed cleanup:** Added `sandbox.state !== "started"` -> `waitUntilStarted(timeoutSec)`, `ephemeral: true` + `autoStopInterval: 5` + `autoDeleteInterval: 0`, and guaranteed `stop(20, true)` + `daytona.delete(sandbox, 30, true)` cleanup in `finally` on both success and failure.
5. **Silent failures on non-zero exit & missing outputs + missing `simulation_runs` tracking:** Previously neither `executeCodeArtifact` nor `orchestrator.ts` treated `exitCode !== 0` or missing `expected_outputs` as failures, and `stdout` logs were discarded. Added `simulation_runs` lifecycle persistence (`running` -> `completed` | `failed`), stdout artifact storage (`stdoutRef`), explicit `missingExpectedOutputs` & `executionSucceeded` checks, and `orchestrator.ts` failure marking so failed Python runs never report as `"succeeded"`.
6. **Disconnected `NEWTON -> GAUSS` artifact flow & raw SDK error exposure:** Added `classifyDaytonaError()` (sanitizes any credential substrings into `***REDACTED***` and classifies 401/403/404/409/429/timeout cleanly into `503 SERVICE_UNAVAILABLE`) and wired `orchestrator.ts` to read SHA-256-verified `.json` series produced by NEWTON/Daytona directly into GAUSS's FastAPI `/compute/analyze-dataset` call.

---

## 4. Pipeline & Security Test Verification

Executed via [daytona-genesis-pipeline.test.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-6/daytona-genesis-pipeline.test.mjs); raw results saved in [pipeline-diagnostic-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/daytona-diagnostic/run-001/pipeline-diagnostic-results.json).

| Test Scope | Status | Observation |
|---|---|---|
| Fail-closed placeholder key (`DAYTONA_API_KEY`) & zero host fallback | **PASS** | Throws `503`; sentinel host script never touched `/tmp` |
| Schema, traversal (`files[].path`, `expected_outputs[]`), shell injection, secret read rejection | **PASS** | Rejected with `VALIDATION_ERROR` prior to sandbox init |
| Error classification (401/429/timeout) & credential redaction | **PASS** | Mapped cleanly to `503` without leaking API key |
| SDK-contract ephemeral sandbox (`nonzero_exit`, `missing_output`, `timeout`, `outsider RBAC`) | **PASS** | Failed runs marked `simulation_runs.executionStatus = "failed"`; cleanup executed on all paths (`deletedCalls = 4`) |
| `NEWTON -> GenesisDaytonaExecutor -> SHA-256 Artifact -> GAUSS FastAPI` pipeline (via injected SDK-contract client) | **PASS** | `code_execution` and `data_processing_analysis` succeeded cleanly, SHA-256 matched, GAUSS analyzed exact 4-point series from artifact |
| Workspace build, typecheck, lint, `verify:env`, Stage 1 (`8/8`), Stage 2 (`8/8`) | **PASS** | Zero regressions after fixes |
