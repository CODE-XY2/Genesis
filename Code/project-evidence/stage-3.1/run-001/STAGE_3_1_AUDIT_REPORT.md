# GENESIS RESEARCH LAB — STAGE 3.1 AUDIT & HANDOFF REPORT
**Run ID:** `run-001`
**Stage 3 Baseline Commit (preserved):** `5fbf57f41d016c8656a22e1e38e1f2fbb612ddd6`
**Scope:** Input & Preview Hardening (`apps/web` only — Stage 2 backend, migrations, and Stage 1/2/3 baselines unchanged)

---

## 1. Executive Summary

Stage 3.1 audited the complete browser input, audio recording/playback, in-app preview, browser-native fallback, and download lifecycle against live PostgreSQL 17 (`pgvector`), Redis 7, FastAPI (`127.0.0.1:8001`), Stage 2 `@genesis/api` (`127.0.0.1:3001`), and production Next.js `@genesis/web` (`127.0.0.1:3000`).

Four genuine frontend defects were reproduced during baseline testing and resolved in `apps/web`:
1. **Revoked `blob:` URL race (`FilePreviewModal.tsx`):** Closing and reopening `FilePreviewModal` left `preview` holding a revoked `blob:` URL for one React render frame, causing Chromium to log `Failed to load resource: net::ERR_FILE_NOT_FOUND` on subsequent image/audio/corrupt previews. Fixed by clearing `preview` and `error` inside effect cleanup. After fix: **0** unexpected console errors across all valid flows.
2. **SVG image rendering failure & WebP MIME normalization (`FilePreviewModal.tsx`):** Stage 2 `mime-check.ts` classifies `.svg` text uploads as `text/plain` and `RIFF`-headed `.webp` uploads as `audio/wav`. Wrapping image blobs client-side using safe extension-matched image MIME types (`image/svg+xml` inside `<img src>` where browser script execution is blocked, `image/webp` for `.webp`) resolved `diagram.svg` (`imgComplete: false` -> `true`) cleanly.
3. **Preview Priority 1 -> 2 -> 3 & Corrupt OOXML Fallback (`FilePreviewModal.tsx`, `zipPreview.ts`):**
   - Added Priority 2 (`Open in New Tab` via `/api/v1/artifacts/:id/preview` alongside `Open externally` header action for all previewed artifacts) and Priority 3 (`Download Original File` via `/api/v1/artifacts/:id/download`).
   - Caught ZIP/OOXML parser exceptions inside `.xlsx`, `.docx`, and `.pptx` branches so corrupted archives (`corrupt.docx`) render a graceful `Preview Unavailable` panel instead of an error screen.
   - Added `<video controls>` player branch for `video/*` / `.webm` / `.mp4` / `.mov` artifacts and strengthened local-header compression fallback + namespace-agnostic XML lookup in `zipPreview.ts`.
4. **Audio capture cancel/close lifecycle leak (`AudioRecorderModal.tsx`):** Added `Cancel Recording` button, `cancelledRef`, `stopActiveCapture()`, and `!open` state reset so cancelling or closing while recording immediately stops `MediaRecorder` and `MediaStream` tracks, revokes `blob:` URLs, and resets transient modal state cleanly.

---

## 2. Exact Files Changed / Added (Stage 3.1 Only)

| File | Classification | Summary |
|---|---|---|
| [FilePreviewModal.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/preview/FilePreviewModal.tsx) | Modified (`apps/web`) | Fixed revoked `blob:` cleanup, SVG/WebP/PDF/audio/video Blob MIME normalization, graceful corrupt-OOXML fallback, `<video controls>` support, and universal Priority 2 (`Open in New Tab` / `Open externally`) + Priority 3 (`Download Original File`) actions. |
| [AudioRecorderModal.tsx](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/components/workspace/AudioRecorderModal.tsx) | Modified (`apps/web`) | Added `Cancel Recording`, `stopActiveCapture()`, `!open` cleanup/reset (tracks, recorder, timer, URL, transcript), and safe abort handling during active capture. |
| [zipPreview.ts](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/apps/web/src/lib/zipPreview.ts) | Modified (`apps/web`) | Added local-header compression-method fallback, XML `<parsererror>` detection, and namespace-agnostic XML tag fallback (`queryXmlElements`). |
| [verify-hardening.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-3.1/verify-hardening.mjs) | Added (Test suite) | End-to-end Chromium suite testing 21 upload/preview/download formats, 50 MB boundary, full `AudioRecorderModal` lifecycle (grant, cancel, close, record, WAV upload, post-upload playback, unconvertible WebM fallback, denied mic), tablet/mobile responsive checks, and console/page error assertions. |
| `project-evidence/stage-3.1/run-001/*` | Added (Evidence) | Reports, JSON outputs (`baseline-repro.json`, `hardening-results.json`), screenshots, and command logs. |

**Boundary Verification:** `git diff --stat -- apps/api packages infra tests/stage-1 tests/stage-2 services project-evidence/stage-3` returned **empty**. Stage 1, Stage 2, migrations, and Stage 3 evidence (`5fbf57f`) remain completely untouched.

---

## 3. Regression & Build Results

All checks below ran cleanly after the final code edit:

| Check | Outcome | Result Summary | Log / Evidence |
|---|---|---|---|
| Web Typecheck & Lint (`@genesis/web`) | **PASS** | `tsc --noEmit` exited `0` | [web-build.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/logs/web-build.log) |
| Web Production Build (`next build`) | **PASS** | All 15 routes built cleanly (`NODE_ENV=production`) | [web-build.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/logs/web-build.log) |
| Stage 3.1 Input & Preview Hardening Matrix | **PASS** | `STAGE_3_1_HARDENING_PASS` — 21 formats, 50 MB guard, audio suite, tablet/mobile, **0** unexpected console errors, **0** page errors | [hardening-verify.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/logs/hardening-verify.log), [hardening-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/verification/hardening-results.json) |
| Stage 3 Browser E2E Audit (`e2e-browser-audit.mjs`) | **PASS** | `STAGE_3_PLAYWRIGHT_AUDIT=PASS`, `CRITERIA_PASSED=30` | [stage3-e2e-regression.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/logs/stage3-e2e-regression.log) |
| Stage 2 Full Suite (`npm run test:stage2`) | **PASS** | `8/8` passed, `0` failed, `0` skipped (PG+pgvector, Redis, Ollama, FastAPI, RBAC, SSE, backup/restore) | [stage2-regression.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/logs/stage2-regression.log) |
| Bootstrap Foundation Check (`./scripts/bootstrap-check.sh`) | **PASS** | Build, typecheck, lint, contracts, Node tests, Python `4/4` tests, Docker Compose templates valid | [bootstrap-check.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/logs/bootstrap-check.log) |

---

## 4. Security & API Contract Review

- **XSS Prevention:** SVG files served by Stage 2 as `text/plain` are normalized strictly to an `image/svg+xml` Blob URL loaded inside `<img src>` (never `dangerouslySetInnerHTML`, `<object>`, or inline SVG DOM injection), ensuring browsers enforce image-context script execution blocks. Text, CSV, JSON, XML, DOCX paragraphs, XLSX cells, and PPTX slide strings render exclusively through React escaped text nodes.
- **Stage 2 API & Security Rules Preserved:** No Stage 2 MIME signature rules (`apps/api/src/storage/mime-check.ts`), upload size caps (`MAX_UPLOAD_BYTES = 50 MB`), opaque UUID artifact routes (`/api/v1/artifacts/:id/preview`, `/download`, `/versions`), or cookie/project-RBAC checks were altered.
- **Honest Failure Handling:** Stage 2 HTTP `422` rejections for binary `.webm`, `.doc`, `.xls`, and `.ppt` surface the exact backend rejection message inside a dismissible UI banner and toast without masking failures.

---

## 5. Known Limitations & Stage 2 Observation

1. **Stage 2 Binary MIME Restrictions (`PARTIAL` for legacy OLE2 & raw `.webm` uploads):** Stage 2 `mime-check.ts` intentionally rejects raw binary `.webm` (`video/webm`) and legacy OLE2 `.doc`/`.xls`/`.ppt` uploads with HTTP `422`, and detects WebP (`RIFF`) as `audio/wav` and SVG (`<svg`) as `text/plain`. While client-side preview normalization handles uploaded `.svg` and `.webp` cleanly and `AudioRecorderModal` converts live browser `audio/webm` -> `audio/wav` before upload, direct raw `.webm` or legacy `.doc`/`.xls`/`.ppt` file uploads cannot be stored until/unless Stage 5 ingestion expands `mime-check.ts`.
2. **Pre-existing Stage 2 SSE TDZ Race (`apps/api/src/routes/events.ts:79`):** Observed during multi-context Playwright teardown ([api.log](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/logs/api.log)): `cleanup()` calls `clearInterval(heartbeatTimer)` before `heartbeatTimer` is initialized (~line 135). If a browser closes `/api/v1/projects/:id/events` while `subscriber.subscribe()` or initial replay is still awaiting, Node throws `ReferenceError: Cannot access 'heartbeatTimer' before initialization`. Left untouched per Stage 3.1 `"No Stage 2 backend changes"` boundary; flagged for the next permitted backend patch.
3. **Environment Variable Note (`NODE_ENV=development` in `.env`):** `.env` sets `NODE_ENV=development`; running production `next build` requires `NODE_ENV=production npm run build -w @genesis/web`.
4. **Deferred Stage 5 Audio Transcription:** Automated speech-to-text Whisper transcription remains intentionally deferred to Stage 5; manual transcript editing and handoff to composer work end-to-end now.

---

## 6. Final Verdict & Readiness

**Stage 3.1 Hardening Status:** **PASS** (with `PARTIAL` cleanly documented for raw `.webm` / legacy OLE2 upload formats gated by immutable Stage 2 MIME policy).
Stage 1, Stage 2, Stage 3, and Stage 3.1 are verified and ready for **Stage 4** upon explicit owner authorisation.
