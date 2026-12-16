# STEP 1 — REPOSITORY AND RELEASE AUDIT

- **Date:** 2026-12-12
- **Workspace:** `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab`
- **Branch / HEAD:** `main` (`3623dbb`, 8 commits ahead of `origin/main` at `40ea63b`)
- **Remote:** `origin` -> `https://github.com/SidzArt/genesis-research-lab.git`
- **Untracked Preserved Directory:** `project-evidence/trueforge-sync/`

---

## 1. Baseline Service & Architecture Inventory

| Component | Entry / Path | Configured Port / Endpoint | Status Entering Stage 7 |
|---|---|---|---|
| Frontend Web (`@genesis/web`) | `apps/web` (Next.js 16.5.1) | `http://127.0.0.1:3000` (`APP_WEB_PORT`) | Functional; requires website launch polish (custom 404, SEO/meta/robots/sitemap, mobile landing nav, remove demo contact placeholder) |
| Backend API (`@genesis/api`) | `apps/api` (Hono 5) | `http://127.0.0.1:3001` (`APP_API_PORT`) | Functional; requires general `/api/v1/*` rate limiting, stricter admin gating on operational endpoints, security/CSP headers, and prod `/ready` error sanitization |
| Scientific Service | `services/scientific` (Python 3.12 FastAPI) | `http://127.0.0.1:8001` (`SCI_SERVICE_PORT`) | Functional (`pytest` 10/10 passing) |
| Hosted TrueForge Runtime | `@truefoundry/trueforge@0.189.0` | `http://127.0.0.1:8791` (`TRUEFORGE_BASE_URL`) | Connected to 7 agents (`GENESIS`, `ATLAS`, `HYPATIA`, `ARCHIMEDES`, `NEWTON`, `GAUSS`, `DA VINCI`) |
| Genesis MCP HTTP Service | `apps/api/src/mcp/genesis-mcp-server.ts` | `http://127.0.0.1:3002/mcp` (`GENESIS_MCP_URL`) | Authenticated bearer context verified |
| PostgreSQL 17 + pgvector | `genesis_postgres` (`genesis_app` + separate `trueforge`) | `127.0.0.1:5432` | Running cleanly; 12 migrations applied across 6 logical schemas |
| Redis 7 + BullMQ | Local Redis | `127.0.0.1:6379` (DB 0 Genesis / DB 1 TrueForge) | Running cleanly; `GLOBAL_INFERENCE_CONCURRENCY=1` |
| Ollama Local Runtime | Local macOS service | `http://localhost:11434` | Running with 4 required models (`qwen3.5:4b`, `qwen2.5-coder:7b`, `gemma4:e4b`, `qwen3-embedding:0.6b`) |
| Daytona Execution Sandbox | `@daytona/sdk@0.218.0` | `https://app.daytona.io/api` | Live verified (`3623dbb`, `run-002`: **DEMO READY**) |

---

## 2. Visual Acceptance Reference Checklist

- No external screenshots were attached inside the Stage 7 prompt payload; existing Stage 3 (`project-evidence/stage-3/run-001/screenshots/*.png`), Stage 3.1 (`project-evidence/stage-3.1/run-001/screenshots/`), Stage 6 (`project-evidence/stage-06/run-001/screenshots/`), and Daytona (`project-evidence/daytona-diagnostic/run-002/screenshots/`) screenshots alongside `docs/reference-pdfs/Genesis_Research_Lab_Frontend_Specification.pdf` serve as the baseline visual acceptance checklist across public landing, auth, dashboard, 3-panel research workspace (`1:2` centre split), file preview overlay, storage library, settings, tablet (`900px`), and mobile (`375px`).

---

## 3. Identified Findings & Defect Classification

### Critical
- *None blocking existing Stage 6 core research execution (live Daytona, auth, RBAC, and DB isolation already operational).*
- **Missing Astra Demonstration Account (Requirement Gap):** Dedicated non-admin researcher account `Astra` with locally secured password does not yet exist in auth/DB.

### High
- **Backend Operational Route RBAC (`/api/v1/system/*`):** Authenticated routes such as `POST /api/v1/system/queues/smoke` and `GET /api/v1/system/inference-scheduler` accept any authenticated researcher session rather than restricting operational mutations/internals cleanly, and `/ready` exposes raw exception strings if DB/Redis/Python fail.
- **API Route Rate Limiting & Security Headers:** `/api/auth/*` has rate limiting, whereas `/api/v1/*` routes lack a general API rate limiter; API and Next.js responses lack explicit `Content-Security-Policy`, `Permissions-Policy`, production HSTS, and `X-Robots-Tag: noindex, nofollow` headers on private `/app/*` and auth routes.
- **Public Launch Artifacts & Mobile Landing Nav:** `apps/web` lacks a custom `not-found.tsx`, `robots.ts` (noindex for `/app/*`, `/login`, `/signup`, `/forgot-password`), `sitemap.ts`, `icon.svg`, OpenGraph preview image (`opengraph-image.tsx`), clickable mobile navigation menu in `PublicHeader` (`hidden md:flex` hides section links on phones), and still displays placeholder text `"testmail@gmail.com (temporary demo address — not monitored)"` in `PublicHeaderFooter.tsx` and `/contact/page.tsx`.
- **One-Command Startup & Packaging Missing:** No unified `genesis-start` / `genesis-stop` lifecycle orchestrator, macOS `.app` launcher, or `.dmg` installer exists yet.
- **Outdated `README.md`:** Currently describes Stage 1 only instead of complete install, startup, Astra login, workflow, packaging, and troubleshooting documentation.

### Medium
- **Production Cookie & HTTPS Hardening:** Need to verify Better Auth cookie security / `useSecureCookies` behavior when deployed over HTTPS vs HTTP loopback dev (`127.0.0.1:3000`).
- **Contact Form Validation & Spam Guard:** `/contact` lacks honeypot / client-side throttling notice and still embeds `"placeholder"` text.

### Low
- **SEO & Accessibility Metadata:** Several static/public routes reuse root metadata instead of route-specific titles/descriptions; verify keyboard focus-visible styling across public header nav/footer and custom 404.

---

## 4. Proceeding Directly to Step 2
Step 2 will perform secret/history scans, dependency vulnerability audit (`npm audit`), auth/RBAC/SSRF/upload/CORS inspection, and implement verified backend/frontend security hardenings.
