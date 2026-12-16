# Genesis Research Lab — Stage 1 Development Guide

## 1. Prerequisites (Verified on Development Host)

- Node.js `>=22.14.0` (active `.nvmrc`: `26.9.0`) & npm `>=10.0.0` (`12.2.3` verified)
- `uv` (`0.12.1` verified) with managed Python `3.12` inside `services/scientific/.venv`
- Docker Desktop / Docker Engine `>=29.0` with Docker Compose v5 (`infra/docker/` templates)
- Git (`2.55.0` verified) — repository root is strictly `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab`

## 2. Dependency Installation

### Node.js Workspaces (`apps/*`, `packages/*`)
```bash
npm install
```

### Python Scientific Service (`services/scientific`)
Creates an isolated virtual environment without modifying macOS system Python (`/usr/bin/python3`):
```bash
uv venv --python 3.12 services/scientific/.venv
uv pip install --python services/scientific/.venv/bin/python -e "./services/scientific[dev]"
```

(Alternatively, `cd services/scientific && uv sync --group dev` writes `uv.lock`.)

## 3. Environment Variables

1. Copy `.env.example` to `.env` (never commit `.env`).
2. Run `npm run verify:env` to confirm template completeness and mandatory invariants (`GLOBAL_INFERENCE_CONCURRENCY=1`, `MAX_UPLOAD_FILE_BYTES=52428800`).
3. Keep secret values out of logs, evidence reports, and screenshots.

## 4. Build, Typecheck & Test Commands

```bash
# Build shared packages, Hono API, and Next.js frontend
npm run build

# Typecheck and lint all TypeScript workspaces
npm run typecheck
npm run lint

# Export Zod JSON Schemas for cross-language parity checks
npm run contracts:export

# Run Stage 1 Node.js verification suite
npm test

# Run Stage 1 Python / FastAPI / contract parity tests
npm run sci:check

# Validate Docker Compose templates without mutating running services
docker compose --env-file .env.example -f infra/docker/docker-compose.yml config --quiet
docker compose --env-file .env.example -f infra/docker/docker-compose.services.yml config --quiet
```

Or run `./scripts/bootstrap-check.sh` to execute the full Stage 1 verification pass.
