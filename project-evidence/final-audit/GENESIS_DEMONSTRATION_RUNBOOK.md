# GENESIS RESEARCH LAB — DEMONSTRATION & TEST-RUN GUIDE

Use this runbook to launch, present, test, recover, and cleanly shut down **Genesis Research Lab** from a fresh workstation state.

---

## A. Before the Presentation

### 1. Hardware & Software Prerequisites
- **macOS (Apple Silicon arm64 recommended)** with `>=16 GB` unified memory for smooth Ollama local inference.
- **Node.js `>=22.14.0`**, **npm `>=10.0.0`**, **Docker Desktop** running, **Python 3.12** virtualenv (`services/scientific/.venv`), **Ollama**, and **TrueForge CLI** (`@truefoundry/trueforge`).

### 2. Required Environment Configuration (`.env`)
Verify `.env` exists at the repository root and contains valid local settings without printing secrets:

```bash
npm run verify:env
```

Required active keys:
- `DATABASE_URL` (`genesis_app` on `127.0.0.1:5432`) and `POSTGRES_PASSWORD`
- `REDIS_URL=redis://127.0.0.1:6379/0` and `GLOBAL_INFERENCE_CONCURRENCY=1`
- `BETTER_AUTH_SECRET` (>=32 characters) and `BETTER_AUTH_URL=http://127.0.0.1:3001`
- `TRUEFORGE_BASE_URL=http://127.0.0.1:8791` and `TRUEFORGE_API_KEY`
- `DAYTONA_API_URL=https://app.daytona.io/api` and valid `DAYTONA_API_KEY`

*(Note: Optional `PARALLEL_API_KEY` may remain unconfigured; the demonstration uses local uploads, notes, Daytona, Python FastAPI, and verified public/Exa sources.)*

### 3. Required Local Models (Ollama)
Confirm all four required local tags are pulled:

```bash
ollama list
```

Expected models:
- `qwen3.5:4b`
- `qwen2.5-coder:7b`
- `gemma4:e4b`
- `qwen3-embedding:0.6b`

### 4. Pre-Check Database, Services & Ports
1. Ensure Docker PostgreSQL (`127.0.0.1:5432`) & Redis (`127.0.0.1:6379`) start cleanly:
   ```bash
   docker compose -f infra/docker/docker-compose.yml up -d
   npm run db:migrate
   ```
2. Check for any lingering old processes on Genesis ports (`3000`, `3001`, `8001`, `8791`) before starting:
   ```bash
   npm run stop:lab
   lsof -iTCP:3000,3001,8001,8791 -sTCP:LISTEN -P -n
   ```
   *(If an older standalone Python `:8001` listener appears from an earlier session, stop only that stale uvicorn PID so the current scientific service launches cleanly.)*

### 5. Pre-Demo Health Verification
Run a fast dry-run preflight:

```bash
bash scripts/genesis-start.sh --check-only
```

---

## B. Starting & Stopping Genesis

### Exact Startup Command (CLI or Finder)
- **Terminal:**
  ```bash
  bash scripts/genesis-start.sh --open
  ```
- **Double-Click Finder Opener:** Double-click `OPEN_GENESIS.command` in the repository root.

This starts Hosted TrueForge (`:8791`), Python Scientific Service (`:8001`), Genesis Backend API (`:3001`), and Genesis Next.js Web UI (`:3000`), confirms Astra demo provisioning, validates Daytona readiness, and opens the browser automatically.

### Correct Access URL & Login
- **Access URL:** `http://127.0.0.1:3000`
- Click **Open App** (top-left) or **Start Research** to reach `/login`.
- **Demonstration Researcher Account (`Astra`):**
  - **Email:** `astra@genesis.local`
  - **Role:** `Researcher` (standard non-admin user)
  - Retrieve your locally generated password from `.genesis-astra.local` just before presenting:
    ```bash
    npm run astra:show
    ```
  *(Never display credentials in slides or public recordings. Rotate afterward with `npm run astra:reset` if desired.)*

### Verify Dashboard After Login
- Confirm sidebar and top bar load cleanly with zero error toasts.
- Verify `[Demo] Solar Collector Thermal Efficiency Analysis` appears in Astra's project list.

### Stopping Genesis After Presentation
```bash
npm run stop:lab
# Or including Docker PG/Redis containers:
bash scripts/genesis-stop.sh --with-infra
```

---

## C. Complete 16-Step Demonstration Scenario

**Scenario:** *Solar Thermal Collector Efficiency Sweep (`600–1000 W/m2`)* using the pre-seeded `[Demo] Solar Collector Thermal Efficiency Analysis` workspace or a freshly created project with sample numeric irradiance observations.

| Step | Presenter Action | What Genesis Does Internally | Visible Screen State | Confirmation of Success |
|---|---|---|---|---|
| **1. Log in** | Navigate to `http://127.0.0.1:3000`, click **Open App**, sign in as `astra@genesis.local` | Better Auth validates `scrypt` password & issues `httpOnly` cookie | Redirects smoothly to `/app` Researcher Dashboard | User badge displays `Astra` cleanly |
| **2. Create / Open Project** | Click **New Research** (or open `[Demo]` project) | `POST /api/v1/projects` creates private project + owner RBAC membership | Opens 3-panel workspace (`Resources` / `Genesis Centre` / `Outputs`) | Top card displays `Stream: connected` and `Sandbox: Daytona Ready` |
| **3. Enter Research Objective & Material** | Upload sample CSV or save note (`ambient_temp_c=25`, `wind_speed_ms=1.5`, `600–1000 W/m2`) | Registers artifact SHA-256 hash & enqueues ingestion/chunking (`qwen3-embedding:0.6b`) | Dataset appears in Left `Resources` panel with status `ready` | Resource count increments; file preview works in modal |
| **4. Generate Master Research Plan** | Click **Generate Master Plan** | **GENESIS** authors `master.research_plan.v1` and pauses run at Gate 1 (`plan_approval`) | Warning card appears: `Gate 1 — Master Research Plan Approval` | Plan JSON stages & constraints visible inline |
| **5. Approve Gate 1** | Review plan and click **Approve** on Gate 1 card | Instantiates ordered `workflow_steps` rows & unlocks **Execute Approved Run** | Primary button **Execute Approved Run** becomes active | Event log records `approval.decided` (`approve`) |
| **6. Delegate Specialist Execution** | Click **Execute Approved Run** | Sequentially routes stages via `GlobalInferenceScheduler` (`concurrency=1`) | Live stage indicator advances and `Activity` tab updates via SSE | Active step counter increments (`Step X/7`) |
| **7. Literature Discovery (ATLAS)** | Observe `data_collection` stage progress | **ATLAS** collects & records verified source references under `research.research_sources` | Event stream notes ATLAS source verification | `data_collection` marked `succeeded` |
| **8. Evidence & Hypothesis Check (HYPATIA)** | Observe `gap_hypothesis_analysis` | **HYPATIA** evaluates evidence vs hypotheses & checks required parameters | Quality checkpoint recorded in `Details` tab | `gap_hypothesis_analysis` marked `succeeded` |
| **9. Methodology Specification (ARCHIMEDES)** | Observe `methodology_simulation_design` | **ARCHIMEDES** stores equations, bounds, and simulation specs | Methodology summary added to Activity & Memory | `methodology_simulation_design` marked `succeeded` |
| **10. Simulation Code Artifact (NEWTON)** | Observe `code_execution` initialization | **NEWTON** prepares `newton.code_artifact.v1` JSON (`simulate.py`, zero host paths) | Backend runs `validateNewtonArtifactForExecution` | Validated code queued for Daytona sandbox |
| **11. Isolated Daytona Execution** | Wait ~8–15s during `code_execution` | `GenesisDaytonaExecutor` checks `checkReadiness()`, creates Daytona VM, runs `python3 simulate.py`, downloads `simulation_metrics.json`, deletes VM | Right `Outputs` panel populates `daytona_stdout_*.log` & `simulation_metrics.json` | `simulation_runs` shows `completed` & SHA-256 digest saved |
| **12. Quantitative Compute (GAUSS)** | Observe `data_processing_analysis` | **GAUSS** sends extracted series to Python FastAPI `:8001/compute/analyze-dataset` | Calculation & sensitivity sweep stats persisted | `calculations` & `analyses` count >= 1 in `Details` |
| **13. Gate 2 Checkpoint Recovery (if paused)** | If a run omits constraints or pauses (`awaiting_input` / `paused`), fill requested inputs or click **Recover Run** | Saves durable `workflow_checkpoints` snapshot; resets incomplete step (`attemptNo + 1`) without repeating succeeded stages | Recovery banner or Gate 2 input form appears clearly | Clicking **Resume / Execute Approved Run** finishes cleanly |
| **14. Report Synthesis (DA VINCI)** | Observe `reporting` | **DA VINCI** produces Executive Brief, Full Markdown/HTML Reports, & Verification Bundle | Right `Outputs` shows 6 generated deliverables (`artifacts`) | Gate 3 review card opens automatically |
| **15. Approve Gate 3** | Inspect deliverables in **Outputs** / preview modal, then click **Approve** on Gate 3 | Transitions `workflow_runs.status` to `completed` and audits sign-off | Top status badge turns green `completed` | Stage indicator displays `Completed Research Package` |
| **16. Download Deliverables** | Click download icon on any generated report or JSON metrics | Streams file with `X-Genesis-Artifact-Sha256` verification header | File saves cleanly to local Downloads folder | File opens cleanly and matches checksum |

---

## D. Failure Recovery Playbook

| Scenario | Symptom Observed | Presenter Recovery Action |
|---|---|---|
| **Daytona Unavailable / Bad Key** | Badge shows `Sandbox: Setup Required`; run transitions cleanly to `paused` with red `Workflow Paused — Checkpoint Preserved` banner (`code_execution: blocked`) | Fix/verify `DAYTONA_API_KEY` in `.env` without closing the browser, restart API (`npm run stop:lab && npm run start:lab`), reopen project, click **Recover Run**, then click **Execute Approved Run**. Completed earlier stages are skipped automatically. |
| **Local Ollama Model Unavailable** | Turn errors/timeout reported in banner or logs | Verify `ollama serve` is running and `ollama list` contains all 4 models; pull missing tag, click **Recover Run** -> **Execute Approved Run**. |
| **External Connector Timeout / Rate Limit** | ATLAS warns on external search | Public/offline uploaded documents & notes still synthesize cleanly; retry or upload key PDF/CSV directly into **Resources**. |
| **Authentication / Cookie Rejection** | Redirected repeatedly to `/login` after sign-in | Check `BETTER_AUTH_URL` in `.env` matches `http://127.0.0.1:3001` (`http://` on localhost) and visit via `http://127.0.0.1:3000` (not mismatched `localhost` vs `127.0.0.1`). |
| **Missing Expected Output Artifact** | `simulation_runs` marks `failed` (`Missing expected outputs...`) instead of faking success | Inspect `daytona_stdout_*.log` in **Outputs** panel; fix script expectation/prompt or **Reopen Stage** -> `code_execution`. |
| **Stale Scientific `:8001` Process** | Compute step returns HTTP `404` / `503` | Run `npm run stop:lab`, kill any stray uvicorn listener on `:8001`, then run `bash scripts/genesis-start.sh`. |

---

## E. Final Presentation Checklist

1. [ ] `npm run astra:show` verified locally (credential window closed before screen-sharing).
2. [ ] `bash scripts/genesis-start.sh --open` exited `0` with `[READY]` across PG, Redis, Ollama (4 models), TrueForge `:8791`, Scientific `:8001`, API `:3001`, Daytona `ready`.
3. [ ] Verified `http://127.0.0.1:3000` loads cleanly with refined minimal UI (`Open App` top-left, clickable Genesis logo extreme top-right).
4. [ ] Executed demonstration workflow through Gate 1 -> Live Daytona -> GAUSS -> Gate 3 -> Download.
5. [ ] Verified clean shutdown afterward (`npm run stop:lab`) and checked `lsof -iTCP:3000 -sTCP:LISTEN` returns empty.
