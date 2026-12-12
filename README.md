# Genesis Research Lab

**Genesis Research Lab** (**BOS Genesis**) is a general-purpose, multi-user Autonomous Scientific Research Platform. Researchers organize multi-format source materials, synthesize evidence with structured specialist agents under strict human supervision, run isolated scientific simulations in Daytona sandboxes, verify quantitative analyses with deterministic Python computation, and export SHA-256 traceable deliverables.

---

## 1. Overview & Architecture

- **Frontend (`apps/web`, `@genesis/web`)**: Next.js 16 (Turbopack), React, TypeScript, Tailwind CSS. Default URL: `http://127.0.0.1:3000`.
- **Backend API (`apps/api`, `@genesis/api`)**: Node.js + TypeScript, Hono 5, Better Auth, Drizzle ORM, Zod v4, BullMQ, Server-Sent Events (`Last-Event-ID` replay). Default URL: `http://127.0.0.1:3001`.
- **Database (`packages/database`, `@genesis/database`)**: PostgreSQL 17 + `pgvector` across strictly six logical schemas (`auth`, `collaboration`, `knowledge`, `orchestration`, `research`, `audit`) in database `genesis_app` (`127.0.0.1:5432`).
- **Queue & Inference Lock**: Redis 7 (`127.0.0.1:6379/0` for Genesis; `/1` for TrueForge) + BullMQ enforcing `GLOBAL_INFERENCE_CONCURRENCY=1` (strictly one local model inference across the entire platform at any time).
- **Agent Orchestration & TrueForge**: Hosted TrueForge (`127.0.0.1:8791`, separate `trueforge` database/schema) managing the seven canonical agents:
  1. **GENESIS** (`qwen3.5:4b`) — Central controller, plan synthesis, routing, recovery.
  2. **ATLAS** (`qwen3.5:4b`) — Literature discovery, citations, source verification.
  3. **HYPATIA** (`qwen3.5:4b`) — Hypothesis evaluation and gap detection.
  4. **ARCHIMEDES** (`qwen3.5:4b`) — Experimental methodology & simulation design.
  5. **NEWTON** (`qwen2.5-coder:7b`) — Python simulation artifacts (`newton.code_artifact.v1`) & Daytona execution.
  6. **GAUSS** (`gemma4:e4b`) — Quantitative statistical analysis & validation.
  7. **DA VINCI** (`qwen3.5:4b`) — Scientific writing, synthesis, and deliverables.
  *(Embeddings run separately on `qwen3-embedding:0.6b` through the global inference scheduler.)*
- **Python Scientific Service (`services/scientific`)**: Python 3.12 + FastAPI (`127.0.0.1:8001`), NumPy, Pandas, SciPy, SymPy, Matplotlib, file extractors, and dataset regression analysis.
- **Isolated Code Execution**: **Daytona** (`https://app.daytona.io/api`, `@daytona/sdk@0.218.0`) with strict artifact validation, preflight checks, idempotency deduplication, SHA-256 verification, and zero Mac host execution fallback.
- **Three Human Approval Gates**:
  - **Gate 1**: Master Research Plan approval prior to autonomous execution.
  - **Gate 2**: Explicit researcher intervention/clarification pause with durable checkpoint resume.
  - **Gate 3**: Final deliverable review, stage reopening (`reopen-stage`), or final sign-off.

---

## 2. Prerequisites

- **macOS (Primary: Apple Silicon `arm64`)** or compatible POSIX workstation (Windows launcher scripts also included in `packaging/windows/`).
- **Node.js `>=22.14.0`** and **npm `>=10.0.0`**
- **Docker Desktop** (Docker Compose v2)
- **Python 3.12** (with virtual environment at `services/scientific/.venv`)
- **Ollama** (macOS desktop app or CLI)
- **TrueForge CLI** (`@truefoundry/trueforge`, verified `0.189.0`)
- Valid external API key(s) in `.env` (at minimum `DAYTONA_API_KEY` for live code execution).

---

## 3. Required Model Installation (Ollama)

Pull all four required local models before starting Genesis:

```bash
ollama pull qwen3.5:4b
ollama pull qwen2.5-coder:7b
ollama pull gemma4:e4b
ollama pull qwen3-embedding:0.6b
ollama list
```

---

## 4. Environment Configuration

Copy `.env.example` to `.env` (never commit `.env`):

```bash
cp .env.example .env
npm run verify:env
```

Generate strong secrets for `BETTER_AUTH_SECRET` (>=32 chars), `POSTGRES_PASSWORD`, `TRUEFORGE_API_KEY`, and `GENESIS_MCP_AUTH_TOKEN`, plus set your real `DAYTONA_API_KEY` (`DAYTONA_API_URL=https://app.daytona.io/api`).

To grant optional system-administrator diagnostics access (`GET /api/v1/system/admin/overview`), configure comma-separated emails in `GENESIS_ADMIN_EMAILS`. Leave unset (or omit standard Researcher users such as `Astra`) to fail closed with `403`.

---

## 5. PostgreSQL Setup & Migrations

Infrastructure templates bind strictly to loopback (`127.0.0.1`):

```bash
docker compose -f infra/docker/docker-compose.yml up -d
npm run db:status
npm run db:migrate
```

Migrations (`0001`–`0012`) run strictly forward in `genesis_app` across `auth`, `collaboration`, `knowledge`, `orchestration`, `research`, and `audit`. TrueForge manages its own separate `trueforge` database.

---

## 6. Redis Setup

Started automatically alongside PostgreSQL via `infra/docker/docker-compose.yml` (`127.0.0.1:6379`):
- Redis DB `0` -> Genesis BullMQ (`REDIS_URL=redis://127.0.0.1:6379/0`)
- Redis DB `1` -> Hosted TrueForge (`TRUEFORGE_REDIS_URL=redis://127.0.0.1:6379/1`)

Verify connectivity:

```bash
docker exec genesis_redis redis-cli ping
```

---

## 7. TrueForge Configuration

Genesis integrates with Hosted TrueForge (`STANDALONE=false`) on `http://127.0.0.1:8791`:
- Managed automatically by `scripts/genesis-start.sh`.
- Existing standalone TrueForge instances (e.g. `127.0.0.1:8790`) are preserved untouched.
- Dynamic sub-agents are disabled across all seven Genesis agent specifications.

---

## 8. Daytona Configuration

Set in `.env` (never exposed client-side):

```env
DAYTONA_API_URL=https://app.daytona.io/api
DAYTONA_API_KEY=<your-daytona-api-key>
```

Preflight readiness is exposed safely via `GET /api/v1/system/daytona/health` and the workspace technical status pill (`Sandbox: Daytona Ready` / `Setup Required`).

---

## 9. Python Scientific Service Setup

Create or inspect the isolated virtual environment at `services/scientific/.venv`:

```bash
cd services/scientific
python3.12 -m venv .venv
source .venv/bin/activate
pip install -e .
cd ../..
npm run sci:check
```

At runtime, the service listens on `127.0.0.1:8001` (`SCI_SERVICE_PORT`).

---

## 10. One-Command Startup & Shutdown

### Startup

```bash
npm run start:lab
# or directly:
bash scripts/genesis-start.sh --open
```

Options:
- `--build`: Force full Next.js & TypeScript workspace build before starting.
- `--open`: Open `http://127.0.0.1:3000` in your default browser after health checks pass.
- `--check-only`: Verify dependencies, Docker/PG/Redis, Ollama models, and `.env` without launching background servers.

### Graceful Shutdown

```bash
npm run stop:lab
# Optional: also stop Docker Postgres & Redis containers
bash scripts/genesis-stop.sh --with-infra
```

### Primary Genesis Access URL

- **Web Application**: `http://127.0.0.1:3000`
- **Backend API**: `http://127.0.0.1:3001` (health: `/health`, readiness: `/ready`)

---

## 11. Astra Demonstration Account & Password Retrieval / Reset

A non-admin Researcher account (**Astra**) is provisioned via Better Auth + PostgreSQL with a clearly labeled demonstration project (`[Demo] Solar Collector Thermal Efficiency Analysis`). No credentials are committed to Git; passwords live strictly in git-ignored `.genesis-astra.local` (`chmod 0600`).

- **Login URL**: `http://127.0.0.1:3000/login`
- **Email**: `astra@genesis.local`
- **Display Name**: `Astra` (`Role: Researcher`)

Retrieve or rotate Astra's locally stored password:

```bash
# Provision Astra + [Demo] project if not already created:
npm run astra:provision

# Display current local email & generated password:
npm run astra:show

# Rotate Astra's password cleanly (updates auth hash & revokes old sessions):
npm run astra:reset
```

---

## 12. Full Demonstration Workflow

1. Visit `http://127.0.0.1:3000` and sign in at `/login` (e.g. `astra@genesis.local`).
2. Open `[Demo] Solar Collector Thermal Efficiency Analysis` or click **New Research**.
3. Attach datasets, PDFs, URLs, or recorded voice instructions in the Left Resources Panel.
4. Click **Generate Master Plan** to inspect **GENESIS**'s research plan and **Approve Gate 1**.
5. Click **Execute Approved Run**:
   - **ATLAS**, **HYPATIA**, and **ARCHIMEDES** collect sources, identify gaps, and define methodology.
   - **NEWTON** prepares validated simulation code and executes strictly inside an ephemeral **Daytona** sandbox (`Sandbox: Daytona Ready`), returning SHA-256 verified outputs (`simulation_metrics.json`).
   - **GAUSS** performs deterministic statistical regression via Python FastAPI (`/compute/analyze-dataset`).
   - **DA VINCI** generates structured deliverables and opens **Gate 3** review.
6. If any step pauses (`paused`/`failed`)—such as temporary network/sandbox unavailability—click **Recover Run** and **Execute Approved Run** to resume safely from the saved checkpoint without repeating completed stages.
7. Download verified deliverables with SHA-256 headers or reopen specific stages before final Gate 3 acceptance.

---

## 13. Troubleshooting

- **Docker / Postgres errors**: Confirm Docker Desktop is running (`docker info`) and run `docker compose -f infra/docker/docker-compose.yml up -d`.
- **Port conflict (`3000`, `3001`, `8001`, `8791`)**: Stop previous instances with `npm run stop:lab` or check `lsof -iTCP:3001 -sTCP:LISTEN`.
- **Daytona `Setup Required` / Paused**: Check `DAYTONA_API_KEY` in `.env`, inspect logs at `.genesis-runtime/logs/api.log`, then click **Recover Run** in the workspace once restored.
- **Missing Ollama models**: Run `ollama list` and pull any missing tags (`qwen3.5:4b`, `qwen2.5-coder:7b`, `gemma4:e4b`, `qwen3-embedding:0.6b`).

---

## 14. Security Notes

- Keep `.env` and `.genesis-*.local` outside Git at all times (`.gitignore` excludes both).
- Database (`5432`), Redis (`6379`), Python Scientific (`8001`), API (`3001`), and TrueForge (`8791`) bind loopback `127.0.0.1`. On shared machines, set `OLLAMA_HOST=127.0.0.1:11434`.
- System admin endpoints (`/api/v1/system/admin/*`) fail closed (`403`) unless explicitly allowlisted via `GENESIS_ADMIN_EMAILS`.
- Better Auth enables `Secure` cookies automatically when `BETTER_AUTH_URL` uses `https://`.
- Private `/app/*`, `/login`, `/signup`, and `/forgot-password` routes emit `X-Robots-Tag: noindex, nofollow, noarchive` and are disallowed in `robots.txt`.

---

## 15. Production Deployment, Backup & Recovery

- Build production bundles before deployment:

  ```bash
  NODE_ENV=production npm run build
  ```

- Terminate TLS behind a trusted reverse proxy (Caddy/Nginx/ALB) setting `BETTER_AUTH_URL=https://your-domain` and `CORS_ORIGIN=https://your-domain` so HSTS and `Secure` cookies activate automatically.
- **Backup PostgreSQL & uploaded storage**:

  ```bash
  pg_dump "$DATABASE_URL" > backups/genesis_app_$(date +%Y%m%d).sql
  tar -czf backups/genesis_storage_$(date +%Y%m%d).tar.gz data/storage
  ```

- Restore into a clean database with `psql "$DATABASE_URL" < backups/genesis_app_<date>.sql` and run `npm run db:migrate`.

---

## 16. Packaging, Installation & Uninstall

### Apple Silicon macOS (`.app` & `.dmg`)

```bash
bash packaging/macos/build-macos-app.sh
```

Produces (in git-ignored `dist-packages/`):
- `dist-packages/Genesis Research Lab.app`
- `dist-packages/Genesis-Research-Lab-0.1.0-arm64.dmg`

Zero API keys, credentials, or local databases are bundled into `.app`/`.dmg`. Logs are written to `~/Library/Logs/GenesisResearchLab/launcher.log`.

**Note:** Local builds are unsigned/unnotarized (`Gatekeeper`: right-click -> `Open` on first run).

### Windows Launcher (`packaging/windows/`)

PowerShell/Batch launchers (`genesis-launcher.ps1`, `genesis-launcher.bat`) and `build-windows-exe.ps1` (`PS2EXE`) are provided for Windows 10/11 environments *(build/execution not tested on macOS host)*.

### Uninstall & Cleanup

```bash
npm run stop:lab -- --with-infra
rm -rf dist-packages .genesis-runtime ~/Library/Logs/GenesisResearchLab
# Optionally remove Docker volumes (DESTRUCTIVE: deletes local DBs):
# docker compose -f infra/docker/docker-compose.yml down -v
```
