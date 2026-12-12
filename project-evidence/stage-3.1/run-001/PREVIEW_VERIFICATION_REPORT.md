# GENESIS RESEARCH LAB — STAGE 3.1 PREVIEW VERIFICATION REPORT
**Targets:** `apps/web/src/components/preview/FilePreviewModal.tsx`, `apps/web/src/lib/zipPreview.ts`
**Verification Run:** `tests/stage-3.1/verify-hardening.mjs`

---

## 1. Root Causes Identified & Resolved

1. **Stale Revoked `blob:` URL Console Errors (`net::ERR_FILE_NOT_FOUND`):**
   - *Baseline symptom:* Opening `img.jpg`, `img.webp`, `diagram.svg`, `clip.wav`, `clip.mp3`, and `corrupt.docx` logged `net::ERR_FILE_NOT_FOUND` (`6` errors total in `baseline-repro.json`).
   - *Cause:* Effect cleanup revoked `objectUrl` when `artifact` changed to `null`, leaving `preview` pointing to the revoked URL on the first render frame when the next artifact opened.
   - *Fix:* Reset `setPreview(null)` and `setError(null)` in `useEffect` cleanup. Result: **`0` unexpected console errors** across all 17 uploaded preview formats.
2. **SVG Rendering Failure (`diagram.svg` `imgComplete: false`) & WebP MIME Normalization:**
   - *Cause:* Stage 2 classifies `.svg` text as `text/plain` and `.webp` (`RIFF`) as `audio/wav`. `<img src>` failed to render SVG when the Blob MIME was `text/plain`.
   - *Fix:* Normalized image Blobs client-side via `IMAGE_MIME_BY_EXT` (`image/svg+xml` inside `<img src>` with browser script execution disabled, `image/webp`, `image/png`, `image/jpeg`, `image/gif`).
3. **Preview Priority Hierarchy (1 -> 2 -> 3) & Graceful Corrupt-OOXML Handling:**
   - *Priority 1 (Native Genesis Modal):* Renders PDF iframe, images (intrinsic aspect ratio preserved at 100%, zoom 60%–200%), audio player, `<video controls>` player, CSV/XLSX searchable/sortable multi-sheet tables, DOCX paragraphs, PPTX multi-slide deck viewer, and formatted text/JSON/XML/code `<pre>`.
   - *Priority 2 (Browser-native New Tab):* Added `Open externally` header button across all previews and `Open in New Tab` inside `Preview Unavailable`, pointing to authenticated `/api/v1/artifacts/:id/preview` (`Content-Disposition: inline`).
   - *Priority 3 (Download Fallback):* Header `Download` button + `Download Original File` inside `Preview Unavailable` and error cards, pointing to `/api/v1/artifacts/:id/download` (`Content-Disposition: attachment`).
   - Caught ZIP/OOXML parser exceptions inside `.xlsx`, `.docx`, and `.pptx` branches so invalid Office archives (`corrupt.docx`) land cleanly in `Preview Unavailable` with Priority 2 + Priority 3 actions.
4. **Zip Reader Resilience (`zipPreview.ts`):**
   - Added local-header `compressionMethod` fallback (`lh + 8`) when central-directory flags/method omit deflate (`8`), `<parsererror>` detection on XML documents, and `queryXmlElements` supporting both prefixed (`w:p`, `a:p`) and default-namespace XML.

---

## 2. Preview & UI Verification Checks

| Check | Result | Notes / Evidence |
|---|---|---|
| Modal open/close preserves composer text & workspace state | **PASS** | Verified composer value `"Preserve workspace composer state across preview."` preserved after modal `Escape` close |
| Intrinsic image aspect ratio at 100% zoom (`img.png`) | **PASS** | `naturalWidth: 4`, `renderedWidth <= 16` (no stretching), zoom in -> `120%` |
| XLSX multi-sheet tab (`Run1`), table sort & filter (`SolarRow`) | **PASS** | [xlsx-preview.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/screenshots/xlsx-preview.png) |
| PPTX slide navigation (`Slide 1 of 2` -> `Next` -> `Slide Two Detail`) | **PASS** | [pptx-preview.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/screenshots/pptx-preview.png) |
| DOCX paragraph rendering (`Baseline DOCX Text`) | **PASS** | [docx-preview.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/screenshots/docx-preview.png) |
| SVG vector rendering (`imgComplete: true`, `consoleErrorsDelta: 0`) | **PASS** | [svg-preview.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/screenshots/svg-preview.png) |
| Corrupt OOXML graceful fallback (`Preview Unavailable` + Priority 2/3) | **PASS** | [corrupt-docx-fallback.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/screenshots/corrupt-docx-fallback.png) |
| Desktop (`1440x900`), Tablet (`900x1024`), Mobile (`390x844`) preview overlays | **PASS** | Tablet drawer + mobile tab resource preview verified ([mobile-preview.png](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/screenshots/mobile-preview.png)) |
