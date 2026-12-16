# Genesis Research Lab — Stage 3 Final Frontend Implementation Report (`run-001`)

**Date:** 2026-12-12
**Run ID:** `run-001` (`project-evidence/stage-3/run-001/`)
**Workspace / Isolated Git Root:** `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab`
**Branch & Git Baseline:** `main` at `40ea63b96a636aa96b901c159f1864f26521f5d5` *(zero commits rewritten or pushed; Stage 3 work kept local per §17)*
**Overall Stage 3 Status:** **PASS — READY FOR HUMAN REVIEW & STAGE 4 AUTHORISATION**

---

## 1. Executive Summary & Scope

Implemented the complete responsive **Genesis Research Lab** web frontend inside `apps/web` (`Next.js 16.5.1`, `React 19.3.1`, `TypeScript`, `Tailwind CSS 4`, `lucide-react`, `three`), integrated end-to-end against the live Stage 2 Hono backend (`:3001`), Better Auth (`1.7.30`), PostgreSQL 17 (`pgvector 1.0.0`), Redis 7 + BullMQ SSE relay, and Python 3.12 FastAPI (`:8001`).

- Applied the user-approved centre workspace amendments over Frontend Design Spec v1.0:
  1. **Centre Vertical Split `1:2`:** Top 1/3 compact technical status card, bottom 2/3 main Genesis terminal/activity/approvals & persistent prompt composer (`grid-rows-[minmax(160px,1fr)_minmax(320px,2fr)]`).
  2. **Compact Active Local Model Label:** Displays the friendly stage local model name (`Qwen 3.5 4B`, `Qwen 2.5 Coder 7B`, `Gemma 4 E4B`) without ever exposing internal localhost ports or `ollama-local/...` provider identifiers.
- Strictly honoured the Stage 3 boundary: zero Stage 4 TrueForge agent creation, zero Genesis MCP servers, zero Stage 5 extraction/Whisper backends, zero Stage 6 autonomous research loops, and zero fabricated reports or agent thoughts.

---

## 2. Implemented Pages & Routes

| Route / Surface | Purpose | Auth Gate | Verification Status |
|---|---|---|---|
| `/` | Continuous scroll-driven landing page (`Sphere -> DNA Helix -> Lab Glassware -> Atom`), 2 `Start Research` CTAs (hero + footer), restrained footer | Public | **PASS** |
| `/login` | Reference-B frosted glass Log In / Sign Up card, password show/hide, Remember me, configured-only social provider check | Public | **PASS** |
| `/signup` | Registration tab mode of Reference-B glass card | Public | **PASS** |
| `/forgot-password` | Password recovery check with honest unavailable/deferred mailer state (no fake email delivery) | Public | **PASS** |
| `/privacy`, `/terms`, `/content-policy`, `/acceptable-use` | Readable 780px policy & documentation layouts with section navigation | Public | **PASS** |
| `/contact` | Support form preview + explicit `testmail@gmail.com` placeholder disclaimer | Public | **PASS** |
| `/app` | Researcher dashboard (`Welcome back`, New Research / My Research / Data Storage cards, recent resumption, live Activity Snapshot) | Protected | **PASS** |
| `/app/research` | Searchable/filterable project table (`All / Active / Draft / Archived`), free-form creation modal, Discoverable tab + access requests, invitation token modal, rename/archive/delete confirmation | Protected | **PASS** |
| `/app/research/[id]` | Resizable three-panel core workspace (`Resources` / `Genesis` 1:2 / `Outputs`), SSE replay (`Last-Event-ID`), inline Gate 1–3 approval cards, Team modal, Audio modal & File Preview overlay | Protected | **PASS** |
| `/app/storage` | Global Data Storage index across accessible projects (`GET /api/v1/artifacts`), folder breadcrumbs, category/sort/search, multi-select delete, version tracking | Protected | **PASS** |
| `/app/settings` | Account profile, Light/Dark/System theme toggle, reduce-motion toggle, workspace density & layout reset, storage summary, safe service diagnostics | Protected | **PASS** |
| `FilePreviewModal` | Non-navigating overlay viewer over workspace & storage | Overlay | **PASS** |
| `NavigationDrawer` & `AccountPopover` | Hidden-by-default global drawer (`280px`), search across projects & files, bottom Account Popover | Overlay / Drawer | **PASS** |

---

## 3. Design System & Key Components

- **Tokens ([globals.css](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/app/globals.css)):** Dark default (`#080B0A` canvas, `#131917` surface, `#F5F7F6` text, `#28C76F` accent), complete Light counterpart (`#F7F8FA` canvas, `#FFFFFF` surface, `#111827` text, `#168A4A` accent), semantic status tokens (`#4A90E2` info, `#E6B83F` warning, `#E65D63` error), frosted `.glass-surface` cards, visible focus rings, `density-compact`/`comfortable`, and `prefers-reduced-motion` static rules.
- **Core Modules Created:**
  - [types.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/lib/types.ts), [api.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/lib/api.ts), [sse.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/lib/sse.ts), [zipPreview.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/lib/zipPreview.ts)
  - [GenesisProvider.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/providers/GenesisProvider.tsx)
  - [AppShell.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/shell/AppShell.tsx), [NavigationDrawer.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/shell/NavigationDrawer.tsx), [AccountPopover.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/shell/AccountPopover.tsx)
  - [ParticleMorphStage.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/landing/ParticleMorphStage.tsx), [PublicHeaderFooter.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/landing/PublicHeaderFooter.tsx)
  - [NewResearchModal.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/research/NewResearchModal.tsx)
  - [ResourcesPanel.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/workspace/ResourcesPanel.tsx), [GenesisCentrePanel.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/workspace/GenesisCentrePanel.tsx), [OutputsPanel.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/workspace/OutputsPanel.tsx), [CollaborationModal.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/workspace/CollaborationModal.tsx), [AudioRecorderModal.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/workspace/AudioRecorderModal.tsx)
  - [FilePreviewModal.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/preview/FilePreviewModal.tsx)

---

## 4. Connection Matrix (Canonical Contracts)

| ID | Source | Destination | Endpoint / Protocol | Schema Version | Auth Presence | Status |
|---|---|---|---|---|---|---|
| **C-01** | Browser / Next.js (`:3000`) | Genesis API (`:3001`) | REST JSON + Multipart XHR (`credentials: "include"`) over HTTP | `v1` / `1.0.0` | HttpOnly Better Auth session cookie | **PASS** |
| **C-09** | Browser / Next.js | Artifact Preview & Download API | `/api/v1/artifacts/:id/preview` & `/download` (opaque keys only, no FS paths) | `v1` | Session cookie + `view_outputs`/`export_outputs` | **PASS** |
| **C-12** | Genesis Event Outbox | Browser Workspace | `GET /api/v1/projects/:id/events` (`text/event-stream` + `Last-Event-ID`) | `v1` | Session cookie + `view_project` | **PASS** |
| **C-02 / C-03 / C-08** | Genesis API | PG 17, Redis 7, FastAPI (`:8001`) | Internal server-side calls verified via Stage 2 + `/ready` + Settings diagnostics; never called by browser | `1.0.0` | Internal credentials / DB role | **PASS** (inherited rechecked) |
| **C-04..C-07 / C-10 / C-11 / C-13** | Orchestrator / Workers | TrueForge, Ollama, Daytona, MCP | Deferred to Stages 4–6; zero direct browser calls verified | N/A | Server-side only (deferred) | **DEFERRED** |

---

## 5. Authentication & Session Behaviour

- Email Sign Up (`/api/auth/sign-up/email`), Sign In (`/api/auth/sign-in/email` with Remember me), Sign Out (`/api/auth/sign-out`), and Session Validation (`/api/v1/me`) verified in live headless Google Chrome.
- Unauthenticated navigation to `/app/*` redirects cleanly to `/login?next=...`.
- Invalid credentials render an accessible inline `role="alert"` message without discarding form input.
- Only email/password renders when OAuth provider environment flags are unset — zero fake Google/GitHub/Microsoft buttons.

---

## 6. Workspace Panel Behaviour

- Default desktop (`>= 1200px`) ratio confirmed in DOM pixels: equal Left & Right panels (`22%` / `22%`, measured difference `<= 3px`) with wider Centre panel (`56%`).
- Keyboard (`ArrowLeft` / `ArrowRight` on `role="separator"`) and mouse-drag splitters resize panels within `18%–32%` bounds, persist to PostgreSQL (`PATCH /api/v1/me/preferences`), survive full page reload, and reset via `Reset Layout`.
- Top/Bottom centre vertical grid confirmed `1:2` (`min-[1200px]:grid-rows-[minmax(160px,1fr)_minmax(320px,2fr)]`), showing stage, specialist role, friendly `Model: Qwen 3.5 4B`, input received, and expected output without leaking ports or `ollama-local/` IDs.
- SSE `heartbeat` frames update stream connectivity state silently without cluttering the researcher's Activity list.

---

## 7. Collaboration & Approval Behaviour

- Tested multi-user Owner + Viewer isolation across separate Chrome browser contexts:
  - Owner created discoverable project, generated an invitation token via Team modal (`CollaborationModal`), and Viewer joined via `/app/research` Invite Token modal.
  - Viewer opened the workspace and observed the `Approve`, `Request changes`, and `Reject` buttons cleanly **disabled** (`lacks approve_research_plan`), plus upload controls hidden.
  - Owner opened the same Gate 1 Master Plan approval card and clicked **Approve**, persisting the decision in PostgreSQL.
  - Explicit separation maintained between Gate 1–3 research approvals and deferred Stage 4 Native TrueForge Tool Approval.

---

## 8. Uploads, Storage & File Preview Behaviour

- Multi-file uploads (`tmp-sample.csv`, `tmp-sample.json`) with XHR percentage progress and backend registration verified in both `/app/research/[id]` and `/app/storage`.
- Client pre-flight check cleanly rejected an oversized `52,428,801`-byte (> 50 MB) file before transfer with clear error toast & inline alert.
- In-app `FilePreviewModal` opened over `/app/research/[id]`, parsed CSV rows into a sortable/searchable table, stayed on the same URL, and restored exact composer draft (`"Keep this researcher note intact across overlay and deferred notice."`) when closed via Escape.
- Supports PDF iframe/zoom, TXT/MD/JSON/XML/code formatted copyable view, CSV & browser-native XLSX XML sheet tabs (`zipPreview.ts`), DOCX document reader, PPTX slide stepper, images (`Fit/Zoom`), `<audio>` playback, and Download Fallback for unsupported/large files.

---

## 9. Audio Interface & Limitations

- `AudioRecorderModal` implements browser `navigator.mediaDevices.getUserMedia` permission checks, `MediaRecorder` recording/timer, `<audio>` playback, manual transcript review/editing, `Upload Audio Resource` (`POST /projects/:id/resources`), and `Send Text to Composer` handoff.
- Clicking `Auto-transcribe (Stage 5)` displays an explicit, honest deferred notice confirming that automated Whisper speech-to-text belongs to Stage 5; no fabricated transcript is generated.

---

## 10. Responsive & Accessibility Results

- Verified across Desktop (`1440x900`), Tablet (`900x1024`), and Mobile (`375x812`):
  - Tablet hides desktop splitters and renders slide-over `Resources` & `Outputs` drawers (`md:max-[1199px]:flex`).
  - Mobile switches cleanly to single-column `Resources | Workspace | Outputs` tabs with `min-h-[44px]` targets and `<= 4px` horizontal overflow (`0px` observed).
  - Verified keyboard Escape precedence (child `AccountPopover` stops propagation before outer `NavigationDrawer`), keyboard panel splitters (`role="separator"`), semantic headings/labels, and `prefers-reduced-motion: reduce` SVG fallback (`[data-testid="particle-static-fallback"]`).

---

## 11. Complete 21 Acceptance Criteria & FE-API Integration Matrix

Verified via live Chrome Playwright execution ([e2e-browser-audit.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-3/e2e-browser-audit.mjs), [acceptance-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/verification/acceptance-results.json)):

| ID | Criterion Summary | Result | Evidence Screenshot / Log |
|---|---|---|---|
| `FE-01` | Black hero (`#080B0A`), green Fibonacci particle sphere, single hero `Start Research` CTA | **PASS** | [01-landing-hero-dark.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/01-landing-hero-dark.png) |
| `FE-02` | Scroll morphs sphere -> DNA -> glassware -> atom, single bottom CTA | **PASS** | [02-landing-morph-scroll.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/02-landing-morph-scroll.png) |
| `FE-03` | Footer links & `testmail@gmail.com` placeholder disclaimer | **PASS** | `05-playwright-audit.log` |
| `FE-04` | Reference-B frosted glass Log In / Sign Up card & configured-only OAuth rule | **PASS** | [03-login-glass-card.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/03-login-glass-card.png) |
| `FE-05` | Dark / Light / System themes toggle & persist across reload | **PASS** | `05-playwright-audit.log` |
| `FE-06` | Dashboard New Research, My Research, Data Storage & recent resumption | **PASS** | [04-dashboard-dark.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/04-dashboard-dark.png) |
| `FE-07` | Workspace equal left/right panels (22:56:22) & 1:2 centre vertical amendment | **PASS** | [05-workspace-desktop-1440.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/05-workspace-desktop-1440.png) |
| `FE-08` | Global nav drawer hidden by default, opens via menu icon w/ search & threads | **PASS** | `05-playwright-audit.log` |
| `FE-09` | Left inputs, Right outputs, Centre technical status & prompt | **PASS** | [05-workspace-desktop-1440.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/05-workspace-desktop-1440.png) |
| `FE-10` | Stage summary shows role, task & muted `"Configured stage model: Qwen 3.5 4B"` when `Draft` (or `"Active model"` only when `run.status === "running"` & active step running), zero ports/provider IDs | **PASS** | [05-workspace-desktop-1440.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/05-workspace-desktop-1440.png), [final-closure-verification.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/verification/final-closure-verification.json) |
| `FE-11` | Chronological safe activity events without chain-of-thought or heartbeat spam | **PASS** | `05-playwright-audit.log` |
| `FE-12` | Resizable desktop splitters persist; tablet drawers & mobile tabs work cleanly | **PASS** | [09-workspace-tablet-900.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/09-workspace-tablet-900.png), [10-workspace-mobile-375.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/10-workspace-mobile-375.png) |
| `FE-13` | File preview overlay keeps workspace URL, state & composer draft on close | **PASS** | [06-file-preview-overlay.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/06-file-preview-overlay.png) |
| `FE-14` | Live Chrome verified `PDF`, `DOCX`, `XLSX`, `PPTX`, `CSV`, `JSON`, `PNG` (intrinsic aspect/no small-image stretch) & Download fallback; legacy binary `.doc`/`.xls`/`.ppt` untested (Download fallback) | **PARTIAL** | [final-closure-verification.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/verification/final-closure-verification.json), [preview-png.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/preview-png.png) |
| `FE-15` | Global `/app/storage` library search, filters, sorting & version retention | **PASS** | [07-storage-library.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/07-storage-library.png) |
| `FE-16` | Account popover inside bottom of nav drawer (`Stored Data`, `Settings`, `Log Out`) | **PASS** | `05-playwright-audit.log` |
| `FE-17` | Simulated Chrome `MediaRecorder` permission, capture, stop, client-side PCM `RIFF` WAV encoding, `<audio blob:>` playback, live `201` upload to Stage 2 & unsupported-format disable guard verified automatically; real macOS mic hardware & Whisper transcription remain manual/Stage 5 | **PARTIAL** | [final-closure-verification.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/verification/final-closure-verification.json), [FINAL_STAGE3_CLOSURE_REPORT.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/verification/FINAL_STAGE3_CLOSURE_REPORT.md) |
| `FE-18` | Multi-file upload, 50 MB enforcement & clear error feedback | **PASS** | [05-workspace-desktop-1440.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/05-workspace-desktop-1440.png) |
| `FE-19` | Keyboard navigation, accessible labels, focus rings & 44px mobile targets | **PASS** | `05-playwright-audit.log` |
| `FE-20` | Landing particle morph falls back to static SVG under `prefers-reduced-motion` | **PASS** | `05-playwright-audit.log` |
| `FE-21` | Loading, empty, warning, failed & disconnected states preserve user draft | **PASS** | [05-workspace-desktop-1440.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/screenshots/05-workspace-desktop-1440.png) |
| `FE-API-01..09` | Auth, project persistence, uploads, Gate 1 permissions, SSE, previews, Owner/Viewer RBAC, responsive & zero fake progress | **PASS (`9/9`)** | [acceptance-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/verification/acceptance-results.json) |

---

## 12. Build, Typecheck, Lint & Regression Results

- **`./scripts/bootstrap-check.sh`:** **PASS** (All 5 workspace builds incl. `Next.js 16.5.1` Turbopack compilation of all 15 routes, `typecheck`, `lint`, `contracts:export`, `verify:env` 44/44 keys, Stage 1 Node `8/8`, Python `4/4` with 1 non-blocking `StarletteDeprecationWarning`, Docker Compose config valid) — [06-bootstrap-regression.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/logs/06-bootstrap-regression.log).
- **`npm run test:stage2`:** **PASS (`8/8` real-service suites)** — [07-stage2-regression.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/logs/07-stage2-regression.log).
- **`node tests/stage-3/e2e-browser-audit.mjs`:** **PASS (`30/30` assertions, `pageErrorCount: 0`, `10` screenshots captured)** against live `:8001` + `:3001` + `:3000` — [05-playwright-audit.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/logs/05-playwright-audit.log).
- **Database Cleanup Post-Audit:** Confirmed `0` leftover synthetic users and `0` leftover synthetic projects in PostgreSQL `genesis_app`.

---

## 13. Browser Failures Found & Fixed During Audit

1. **Nested Escape Handling (`NavigationDrawer` & `AccountPopover`):** Pressing Escape inside `AccountPopover` closed both the menu and parent `NavigationDrawer` simultaneously; fixed via `e.stopPropagation()` in [AccountPopover.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/shell/AccountPopover.tsx) and open-menu guard in [NavigationDrawer.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/shell/NavigationDrawer.tsx).
2. **`access.permissions` Shape Mismatch (`getProjectDetail`):** Backend RBAC returned `Record<string, boolean>` while UI checked `.includes(...)`; normalized cleanly in [api.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/lib/api.ts).
3. **SSE Keep-Alive Heartbeats in Activity Feed & Multi-Mount Duplicate DOM:** Filtered `event: heartbeat` out of visible business events in [sse.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/lib/sse.ts), refactored `/app/research/[id]` to single-mount responsive containers, and enforced explicit `grid-rows-[minmax(160px,1fr)_minmax(320px,2fr)]` `1:2` vertical tracking.
4. **Invitation Token Key (`createInvitation`):** Matched backend `inviteToken` property in [api.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/lib/api.ts) & [CollaborationModal.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/workspace/CollaborationModal.tsx).
5. **Tailwind v4 Breakpoint Override & Hero Seam:** Fixed `md:max-[1199px]:flex` so tablet drawer buttons never appear at `1440px`, and removed the dark box edge over the landing particle sphere.

---

## 14. Security & Secret Scan Review

- Verified all browser calls target exclusively `/api/auth/*` and `/api/v1/*` on Genesis API (`credentials: "include"`). Zero direct browser connections to PostgreSQL, Redis, Python FastAPI, Ollama, TrueForge, or Daytona.
- Opaque artifact keys (`opaque://...`) preserved; zero host filesystem paths shown.
- Regex secret scan across `apps/web/src`, `tests/stage-3`, and `project-evidence/stage-3/run-001/logs`: **`SECRET_SCAN=CLEAN`**.
- `consoleErrorCount: 11` in the Playwright log consists strictly of intentional `401 Unauthorized` (unauthenticated guard & bad-password test) and `404` checks.

---

## 15. Known Limitations & Deferred Scope (Stages 4–6)

- **DEFERRED (Stage 4 / Stage 6):** Autonomous Genesis agent chat execution (`POST .../messages`), seven-agent TrueForge orchestration, live Ollama generation, Daytona sandbox simulations, and Native Tool Approval for irreversible external tool calls.
- **DEFERRED (Stage 5):** Automated Whisper audio transcription backend, server-side PDF/DOCX/URL extraction/indexing, and vector embedding pipelines.
- **DEFERRED (Auth):** Outbound password-reset mailer & external OAuth providers (social buttons hidden cleanly unless configured).
- **STAGE 3 CLOSURE CORRECTIONS & REMAINING LIMITATIONS (SEE [FINAL_STAGE3_CLOSURE_REPORT.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3/run-001/verification/FINAL_STAGE3_CLOSURE_REPORT.md)):**
  1. `FE-10` Corrected & **PASS:** Now renders `"Configured stage model: Qwen 3.5 4B"` with neutral muted styling unless `workflowRun.status === "running"` and an active step is running (`"Active model: ..."`).
  2. `FE-14` **PARTIAL:** All 7 modern sample formats (`PDF`, `DOCX`, `XLSX`, `PPTX`, `CSV`, `JSON`, `PNG` with natural aspect ratio preserved) verified live in Chrome; legacy pre-2007 binary Office (`.doc`/`.xls`/`.ppt`) remains untested (routes cleanly to Download Original fallback).
  3. `FE-17` **PARTIAL:** Browser `MediaRecorder` now encodes captured audio to 16-bit PCM `RIFF` WAV client-side (passing Stage 2 `mime-check.ts` with HTTP `201` upload & resource listing without modifying Stage 2 backend) and disables upload with an explicit banner if WAV/MP3 encoding is unavailable; live macOS hardware mic capture remains a manual device test.

---

## 16. Git State & Exact Start / Verification Commands

- **Current Commit `HEAD`:** `40ea63b96a636aa96b901c159f1864f26521f5d5` (`main`), parent `CodexBase` untouched (`e6728e8`), Stage 3 changes uncommitted in local working tree per §17.
- **Start / Verify Commands:**
  ```bash
  docker compose --env-file .env -f infra/docker/docker-compose.yml up -d --wait
  services/scientific/.venv/bin/uvicorn genesis_scientific.app:app --host 127.0.0.1 --port 8001
  npm run start -w @genesis/api
  npm run start -w @genesis/web
  ./scripts/bootstrap-check.sh && npm run test:stage2 && node tests/stage-3/e2e-browser-audit.mjs
  ```

---

## 17. Stage 4 Handoff

- **Existing Web Foundation Reused by Stage 4:** `@genesis/web` (`Next.js 16.5.1`), typed client in `apps/web/src/lib/api.ts`, SSE hook in `apps/web/src/lib/sse.ts`, workspace route `/app/research/[id]`, Gate 1–3 `humanInteractions` cards + `PromptComposer` in `GenesisCentrePanel.tsx`, and Safe Diagnostics section in `/app/settings`.
- **Stage 4 Prerequisite:** Wire `PromptComposer` submission (`POST /api/v1/projects/:id/runs/:runId/messages` or Stage 4 turn endpoint) and Native TrueForge Tool Approval cards cleanly into `GenesisCentrePanel.tsx` once Stage 4 backend endpoints are authorised and implemented.

---

**STOPPING HERE FOR OWNER REVIEW AND EXPLICIT STAGE 4 AUTHORISATION.**
