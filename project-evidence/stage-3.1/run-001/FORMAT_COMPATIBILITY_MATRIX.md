# GENESIS RESEARCH LAB — STAGE 3.1 INPUT-FORMAT COMPATIBILITY MATRIX
**Verified Execution:** [verify-hardening.mjs](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/stage-3.1/verify-hardening.mjs) | [hardening-results.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/stage-3.1/run-001/verification/hardening-results.json)

| Format | Test Fixture | Upload Status | Backend MIME Stored | Priority 1 (Modal Preview) | Priority 2 (New Tab / Ext Link) | Priority 3 (Download Status & CType) | Console Errors Delta | Classification |
|---|---|---|---|---|---|---|---|---|
| **PDF** | `doc.pdf` | `201` | `application/pdf` | Embedded `<iframe src>` + zoom (`100%`) | `200` (`Open externally`) | `200` (`application/pdf`) | `0` | **PASS** |
| **DOCX** | `doc.docx` | `201` | `application/vnd.openxmlformats-officedocument.wordprocessingml.document` | Extracted paragraphs (`Baseline DOCX Text`, `Second DOCX Paragraph`) + Copy + zoom | `200` | `200` | `0` | **PASS** |
| **XLSX** | `sheet.xlsx` | `201` | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` | Sheet tab (`Run1`), shared strings (`SampleHeader`, `SolarRow`), sortable/searchable table + Copy | `200` | `200` | `0` | **PASS** |
| **PPTX** | `deck.pptx` | `201` | `application/vnd.openxmlformats-officedocument.presentationml.presentation` | Slide pagination (`Slide 1 of 2` -> `Next` -> `Slide Two Detail`) + Copy | `200` | `200` | `0` | **PASS** |
| **CSV** | `data.csv` | `201` | `text/csv` | Searchable/sortable table (`Alpha`, `Beta`) + Copy | `200` | `200` (`text/csv`) | `0` | **PASS** |
| **TXT** | `notes.txt` | `201` | `text/plain` | `<pre>` text preview + zoom + Copy | `200` | `200` (`text/plain`) | `0` | **PASS** |
| **MD** | `readme.md` | `201` | `text/markdown` | `<pre>` text preview + zoom + Copy | `200` | `200` (`text/markdown`) | `0` | **PASS** |
| **JSON** | `config.json` | `201` | `application/json` | Pretty-printed JSON `<pre>` + zoom + Copy | `200` | `200` (`application/json`) | `0` | **PASS** |
| **XML** | `meta.xml` | `201` | `text/plain` | XML `<pre>` preview (`<experiment><id>42</id></experiment>`) + zoom + Copy | `200` | `200` (`text/plain`) | `0` | **PASS** |
| **Code** | `script.py` | `201` | `text/plain` | Code `<pre>` preview + zoom + Copy | `200` | `200` (`text/plain`) | `0` | **PASS** |
| **PNG** | `img.png` | `201` | `image/png` | `<img src>` rendered (`imgComplete: true`, `4px` intrinsic width preserved, zoom -> `120%`) | `200` | `200` (`image/png`) | `0` | **PASS** |
| **JPG** | `img.jpg` | `201` | `image/jpeg` | `<img src>` rendered (`imgComplete: true`, zoom -> `120%`) | `200` | `200` (`image/jpeg`) | `0` | **PASS** |
| **WebP** | `img.webp` | `201` | `audio/wav` *(Stage 2 RIFF sniff)* | Normalized client Blob (`image/webp`), `<img src>` rendered (`imgComplete: true`, zoom -> `120%`) | `200` | `200` (`audio/wav`) | `0` | **PASS** |
| **SVG** | `diagram.svg` | `201` | `text/plain` *(Stage 2 UTF-8 sniff)* | Normalized client Blob (`image/svg+xml`) inside `<img src>` (`imgComplete: true`, scripts blocked) | `200` | `200` (`text/plain`) | `0` | **PASS** |
| **WAV** | `clip.wav` | `201` | `audio/wav` | `<audio controls>` (`readyState: 4`, `error: null`) + transcript card | `200` | `200` (`audio/wav`) | `0` | **PASS** |
| **MP3** | `clip.mp3` | `201` | `audio/mpeg` | `<audio controls>` (`readyState: 4`, `error: null`) + transcript card | `200` | `200` (`audio/mpeg`) | `0` | **PASS** |
| **Recorded WebM Audio -> WAV** | Live MediaRecorder | `201` | `audio/wav` | Encoded via `convertBlobToWav`; uploaded & played back post-upload (`readyState: 4`, `duration: 1.26s`) | `200` | `200` (`audio/wav`) | `0` | **PASS** |
| **Raw WebM Video/Audio Upload** | `video.webm` | `422` *(Rejected by Stage 2)* | N/A | N/A (`<video controls>` path built in `FilePreviewModal.tsx`, raw `.webm` upload blocked by Stage 2) | N/A | N/A | Expected `422`; dismissible UI error shown | **PARTIAL** |
| **Legacy DOC / XLS / PPT** | `legacy.doc/.xls/.ppt` | `422` *(Rejected by Stage 2)* | N/A | Upload blocked cleanly with dismissible Stage 2 error banner (`Unsupported or unverified binary MIME type`) | N/A | N/A | Expected `422`; UI error shown | **PARTIAL** |
| **Corrupt OOXML / Fallback** | `corrupt.docx` | `201` | `text/plain` | Explicit `Preview Unavailable` (`Invalid Office OpenXML archive`) + `Open in New Tab` + `Download Original File` | `200` | `200` (`text/plain`) | `0` | **PASS** |
| **Oversize > 50 MB** | `oversize-51mb.txt` | Blocked client-side (`0` POSTs) | N/A | Rejected before network upload (`Exceeds 50 MB`) with toast & dismissible banner | N/A | N/A | `0` | **PASS** |
