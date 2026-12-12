# STEP 4 — GENESIS INTEGRATION AND DEMONSTRATION ACCOUNT

- **Date:** 2026-12-12
- **Scope:** Dedicated Astra demonstration researcher account, `[Demo]` seed dataset, isolation boundaries, and end-to-end lifecycle verification readiness.

---

## 1. Astra Demonstration Researcher Account (`scripts/astra-account.mjs`)

- **Email (login identifier):** `astra@genesis.local`
- **Display name:** `Astra` (`userId`: `0OrE7ScIRZUFPKcCK4lcuvefZiphOyTH`)
- **System role:** Standard `Researcher` (`isSystemAdmin: false`; explicitly guarded against inclusion in `GENESIS_ADMIN_EMAILS`)
- **Password storage & rotation:**
  - Generated locally via `crypto.randomBytes(16)` (`Ast!...`) and written exclusively to `.genesis-astra.local` (`chmod 0600`, ignored via `.gitignore:54:.genesis-*.local`).
  - Zero credentials committed to Git or hardcoded in source.
  - Password retrieval/reset CLI:
    - `node scripts/astra-account.mjs show`
    - `node scripts/astra-account.mjs reset` (hashes new password with Better Auth `hashPassword`, invalidates prior active sessions, updates `.genesis-astra.local`)
- **Clearly labelled demo seed data:**
  - Project title: `[Demo] Solar Collector Thermal Efficiency Analysis` (`18bc3d67-095d-41d6-a183-4399558bc12d`, `visibility: private`)
  - Input dataset: `demo_collector_observations.csv` (`[Demo] Synthetic Collector Measurements (CSV)`)

---

## 2. Verification Results (`tests/stage-7/astra-and-integration.test.mjs`)

- **PASS (363ms)** against `NODE_ENV=production` API + real PostgreSQL + Better Auth:
  - Authenticated `/api/auth/sign-in/email` in production loopback HTTP mode (`useSecureCookies` bound to HTTPS check).
  - Profile returned `name: "Astra"`; project listing exposed Astra's `[Demo]` study.
  - Privilege boundary verified: `GET /api/v1/system/admin/overview` returned `403 FORBIDDEN`.
  - Cross-user privacy verified: accessing another user's private project and Native Memory returned `404` / non-authorized rejection.
  - Password rotation verified: rotated password cleanly; prior password failed with `401`; rotated password succeeded with `200`.

---

## 3. End-to-End Lifecycle Baseline & Step 6 Final Run

- All 7 specialist agents (`GENESIS`, `ATLAS`, `HYPATIA`, `ARCHIMEDES`, `NEWTON`, `GAUSS`, `DA VINCI`), Gates 1–3, live Daytona execution (`446544e7-10fa-43f3-8332-d5d845525e3d`, `5d3ee05f-0ec5-4f72-80c7-ff7309608580`), SHA-256 verification, GAUSS FastAPI analytics, Native Memory isolation, Reopen Stage, Deliverable downloads, and SSE `Last-Event-ID` replay passed at baseline commit `3623dbb`.
- Because Step 2 modified API auth/middleware files (`app.ts`, `auth/better-auth.ts`, `middleware/auth.ts`, `middleware/request-context.ts`, `routes/system.ts`), the full live integration and Playwright UI suites are re-run in **Step 6** against the finalized Stage 7 build.
