# Genesis Research Lab

General-purpose, multi-user Autonomous Scientific Research Platform (**BOS Genesis**).

## Current Stage

**Stage 1 — Repository & Project Foundation**

This stage establishes the isolated monorepo structure, frontend/backend/scientific-service foundations, shared versioned contracts, environment conventions, Docker/infrastructure templates, and three-level automated verification. Application business logic (Stage 2+), full UI screens (Stage 3), and seven-agent TrueForge orchestration (Stage 4+) are intentionally deferred to their authorised stages.

## Workspace Layout

- `apps/web` — Next.js 16 + React + TypeScript + Tailwind CSS + shadcn/ui conventions
- `apps/api` — Node.js + TypeScript + Hono 5 API foundation (`Better Auth` + `Drizzle ORM` dependencies wired for Stage 2)
- `services/scientific` — Python 3.12 (`uv`) + FastAPI + NumPy + Pandas + SciPy + SymPy + Matplotlib
- `services/orchestrator`, `services/ingestion`, `services/transcription` — Stage 4/5/6 reserved service boundaries
- `packages/contracts` — Shared Zod v4 contracts & JSON Schema export (`@genesis/contracts`)
- `packages/database` — Database topology constants & Drizzle PG boundary (`@genesis/database`)
- `packages/shared` — Shared runtime constants, secret redaction, hashing, env helpers (`@genesis/shared`)
- `infra/` — Docker Compose templates, PG initialization SQL, TrueForge hosted env template, migration & Redis guides
- `docs/` — Technical baselines, guides, Process 0 report, and verbatim reference PDFs (`docs/reference-pdfs/`)
- `tests/` — Process 0 and Stage 1 automated test suites
- `project-evidence/` — Auditable run logs and reports

## Quick Verification

```bash
npm install
npm run build
npm run typecheck
npm run contracts:export
npm run verify:env
npm test
npm run sci:check
```

See [docs/ARCHITECTURE_BASELINE.md](docs/ARCHITECTURE_BASELINE.md) and [docs/DEVELOPMENT_GUIDE.md](docs/DEVELOPMENT_GUIDE.md) for architectural boundaries and environment details.
