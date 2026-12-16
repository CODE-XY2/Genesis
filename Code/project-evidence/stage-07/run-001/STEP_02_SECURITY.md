# STEP 2 — SECURITY AUDIT AND HARDENING

- **Date:** 2026-12-12
- **Scope:** Secrets hygiene, authentication/RBAC, API security headers/CORS/rate-limiting/SSRF/upload guards, and infrastructure/dependencies.

---

## 1. Secrets & Repository Hygiene

- **Git history & worktree scan (`dtn_`, `ghp_`, `sk-`, `BEGIN PRIVATE KEY`):** `HISTORY_SECRET_SCAN_CLEAN` and `WORKTREE_SECRET_SCAN_CLEAN` (zero leaked credentials found).
- **`.env` / `.gitignore`:** Confirmed `.env` excluded by `.gitignore:2:.env` via `git check-ignore -v .env`; `.env.example` and `infra/trueforge/hosted.env.example` contain placeholders only.
- **Credentials locality:** `DAYTONA_API_KEY`, `BETTER_AUTH_SECRET`, `TRUEFORGE_API_KEY`, `GENESIS_MCP_AUTH_TOKEN`, `DATABASE_URL` stay server-side only and are never exposed via `NEXT_PUBLIC_*` or Daytona sandbox env vars.

---

## 2. Authentication, RBAC & Isolation Hardening

- **Session & cookie transport safety (`apps/api/src/auth/better-auth.ts`):** Updated `advanced.useSecureCookies` to follow `env.BETTER_AUTH_URL.startsWith("https://")` (so HTTPS production deployments force `Secure` cookies while production loopback HTTP launches on `http://127.0.0.1` remain functional without silently failing cookie auth). Preserved `httpOnly: true`, `sameSite: "lax"`, 7-day session TTL (`updateAge: 24h`), and Better Auth scrypt password hashing.
- **Fail-closed System Admin boundary (`apps/api/src/middleware/auth.ts`, `apps/api/src/routes/system.ts`):** Added `AuthenticatedActor.isSystemAdmin` resolved strictly from server-side `GENESIS_ADMIN_EMAILS` allowlist (default empty -> fail closed `403 FORBIDDEN`) and mounted `GET /api/v1/system/admin/overview` protected by `createRequireSystemAdminMiddleware()`.
- **Cross-user isolation verified:** User B querying User A's private project returns `404` (project existence concealed across non-members).

---

## 3. API, Transport & Input Security

- **API rate limiting (`apps/api/src/app.ts`):** Mounted `createRateLimitMiddleware` across all `/api/v1/*` routes (`240 req/min` outside `NODE_ENV=test`) alongside existing Better Auth `/api/auth/*` limits (`60/min`, `/sign-up/email` `10/10s`, `/sign-in/email` `20/10s`).
- **HTTP security headers (`apps/api/src/middleware/request-context.ts`, `apps/web/next.config.ts`):**
  - API responses now emit `content-security-policy: default-src 'none'; frame-ancestors 'none'`, `permissions-policy: camera=(), geolocation=(), payment=()`, `x-permitted-cross-domain-policies: none`, `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: no-referrer`, and `strict-transport-security` when `BETTER_AUTH_URL` uses `https://`.
  - Next.js sets `poweredByHeader: false`, global security headers, `Permissions-Policy: camera=(), microphone=(self), geolocation=(), payment=()`, and `X-Robots-Tag: noindex, nofollow, noarchive` on `/app/:path*`, `/login`, `/signup`, `/forgot-password`.
- **Production error hygiene (`apps/api/src/routes/system.ts`, `apps/api/src/app.ts`):** `/ready` now returns generic dependency messages when `NODE_ENV=production` so PostgreSQL/Redis/Python driver strings never leak; global `onError` already strips raw internals in production.
- **SSRF & Upload guards:** Verified via `tests/stage-7/security-hardening.test.mjs` that loopback (`127.0.0.1`, `localhost`) and cloud metadata (`169.254.169.254`) URL ingestion requests return `400`, and executable `application/x-msdownload` uploads return `422`.

---

## 4. Infrastructure & Dependency Audit

- **`npm audit` summary:** `0 critical`, `2 high` (`@daytona/sdk` / transitive `tar`, where `@daytona/sdk@0.218.0` is intentionally retained for verified TrueForge SDK compatibility and `tar` is not executed on untrusted archives), `4 moderate` (`drizzle-kit` / `@esbuild-kit` / `esbuild` dev tooling).
- **Port isolation:** PostgreSQL (`127.0.0.1:5432`), Redis (`127.0.0.1:6379`), Python Scientific (`127.0.0.1:8001`), and TrueForge (`127.0.0.1:8791`) bind loopback only. Stray test uvicorn processes (`58758`, `63421`) were terminated cleanly. Ollama binds `*:11434` by default on macOS; `OLLAMA_HOST=127.0.0.1:11434` is documented for restricted hosts.
- **Automated Verification (`tests/stage-7/security-hardening.test.mjs`):** **PASS** (1/1 suite passed against `NODE_ENV=production` API runtime).
- *Note:* This constitutes a targeted code/configuration hardening audit and automated security regression run, not a formal third-party penetration test.
