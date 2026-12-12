import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { chromium } from "playwright-core";
import { eq } from "drizzle-orm";
import {
  authUser,
  createDbClient,
  createDbPool,
  projects,
} from "../../packages/database/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const RUN_DIR = path.join(REPO_ROOT, "project-evidence/stage-3.1/run-001");
const OUT_FILE = path.join(RUN_DIR, "verification/hardening-results.json");
const SHOTS_DIR = path.join(RUN_DIR, "screenshots");
const WEB_URL = "http://127.0.0.1:3000";
const API_URL = "http://127.0.0.1:3001";
const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

try {
  process.loadEnvFile(path.join(REPO_ROOT, ".env"));
} catch {
  // Ignore missing .env
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, "utf8");
    const raw = Buffer.from(content, "utf8");
    const comp = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    localParts.push(lh, nameBuf, comp);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10); // compression method = 8 (deflate)
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function buildMinimalPdf() {
  return Buffer.from(
    "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n" +
      "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n" +
      "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R >> endobj\n" +
      "4 0 obj << /Length 36 >> stream\nBT /F1 12 Tf 10 50 Td (Hello) Tj ET\nendstream\nendobj\n" +
      "xref\n0 5\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000192 00000 n \n" +
      "trailer << /Size 5 /Root 1 0 R >>\nstartxref\n276\n%%EOF\n",
  );
}

function buildMinimalWav() {
  const sr = 8000;
  const samples = 1600; // 0.2s
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples * 2, 40);
  return buf;
}

function buildValidMp3() {
  // ID3v2 header + 16 valid MPEG-1 Layer III 128kbps 44.1kHz frames (~0.42s)
  const id3 = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
  const frames = [];
  for (let i = 0; i < 16; i += 1) {
    const frame = Buffer.alloc(417, 0x00);
    frame[0] = 0xff;
    frame[1] = 0xfb;
    frame[2] = 0x90;
    frame[3] = 0x00;
    frames.push(frame);
  }
  return Buffer.concat([id3, ...frames]);
}

function buildMinimalJpeg() {
  return Buffer.from(
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
    "base64",
  );
}

function buildMinimalWebP() {
  return Buffer.from("UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=", "base64");
}

function buildMinimalWebmVideo() {
  return Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x00]);
}

function buildLegacyOleDoc() {
  return Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00, 0x00, 0x00]);
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function main() {
  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
  await fs.mkdir(SHOTS_DIR, { recursive: true });
  const tmpDir = path.join(RUN_DIR, "verification/tmp-files");
  await fs.mkdir(tmpDir, { recursive: true });

  const pool = createDbPool();
  const db = createDbClient(pool);
  const tag = Date.now().toString(36);
  const email = `s31-verify-${tag}@example.test`;
  const pass = "Stage31Pass!2026";
  let projectId = null;

  const specs = [
    { key: "pdf", name: "doc.pdf", mime: "application/pdf", data: buildMinimalPdf(), expectKind: "pdf" },
    {
      key: "docx",
      name: "doc.docx",
      mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      data: buildZip({
        "word/document.xml":
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Baseline DOCX Text</w:t></w:r></w:p><w:p><w:r><w:t>Second DOCX Paragraph</w:t></w:r></w:p></w:body></w:document>',
      }),
      expectKind: "docx",
      expectText: "Baseline DOCX Text",
      screenshot: "docx-preview.png",
    },
    {
      key: "xlsx",
      name: "sheet.xlsx",
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      data: buildZip({
        "xl/workbook.xml":
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Run1" sheetId="1"/></sheets></workbook>',
        "xl/sharedStrings.xml":
          '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>SampleHeader</t></si><si><t>SolarRow</t></si></sst>',
        "xl/worksheets/sheet1.xml":
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="n"><v>100</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="n"><v>42</v></c></row></sheetData></worksheet>',
      }),
      expectKind: "table",
      expectText: "SolarRow",
      screenshot: "xlsx-preview.png",
    },
    {
      key: "pptx",
      name: "deck.pptx",
      mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      data: buildZip({
        "ppt/slides/slide1.xml":
          '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Baseline Slide One</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
        "ppt/slides/slide2.xml":
          '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Slide Two Detail</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
      }),
      expectKind: "slides",
      expectText: "Baseline Slide One",
      screenshot: "pptx-preview.png",
    },
    { key: "csv", name: "data.csv", mime: "text/csv", data: Buffer.from("name,score\nAlpha,91\nBeta,85\n"), expectKind: "table", expectText: "Alpha" },
    { key: "txt", name: "notes.txt", mime: "text/plain", data: Buffer.from("Plain text sample line 1.\nLine 2."), expectKind: "text", expectText: "Plain text sample" },
    { key: "md", name: "readme.md", mime: "text/markdown", data: Buffer.from("# Markdown Title\n\nBody paragraph."), expectKind: "text", expectText: "Markdown Title" },
    { key: "json", name: "config.json", mime: "application/json", data: Buffer.from('{"a":1,"b":"two"}'), expectKind: "text", expectText: '"b": "two"' },
    { key: "xml", name: "meta.xml", mime: "application/xml", data: Buffer.from("<experiment><id>42</id></experiment>"), expectKind: "text", expectText: "<experiment>" },
    { key: "code", name: "script.py", mime: "text/x-python", data: Buffer.from("def compute(x):\n    return x * 2\n"), expectKind: "text", expectText: "def compute(x):" },
    {
      key: "png",
      name: "img.png",
      mime: "image/png",
      data: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR42mNg+M9ADAAAIwQBA/2l4fAAAAAASUVORK5CYII=", "base64"),
      expectKind: "image",
    },
    { key: "jpg", name: "img.jpg", mime: "image/jpeg", data: buildMinimalJpeg(), expectKind: "image" },
    { key: "webp", name: "img.webp", mime: "image/webp", data: buildMinimalWebP(), expectKind: "image" },
    {
      key: "svg",
      name: "diagram.svg",
      mime: "image/svg+xml",
      data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><circle cx="40" cy="40" r="30" fill="#28C76F"/></svg>'),
      expectKind: "image",
      screenshot: "svg-preview.png",
    },
    { key: "wav", name: "clip.wav", mime: "audio/wav", data: buildMinimalWav(), expectKind: "audio" },
    { key: "mp3", name: "clip.mp3", mime: "audio/mpeg", data: buildValidMp3(), expectKind: "audio" },
    { key: "webm_video", name: "video.webm", mime: "video/webm", data: buildMinimalWebmVideo(), expectReject422: true },
    { key: "doc_ole", name: "legacy.doc", mime: "application/msword", data: buildLegacyOleDoc(), expectReject422: true },
    { key: "xls_ole", name: "legacy.xls", mime: "application/vnd.ms-excel", data: buildLegacyOleDoc(), expectReject422: true },
    { key: "ppt_ole", name: "legacy.ppt", mime: "application/vnd.ms-powerpoint", data: buildLegacyOleDoc(), expectReject422: true },
    {
      key: "corrupt_docx",
      name: "corrupt.docx",
      mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      data: Buffer.from("NOT A ZIP ARCHIVE"),
      expectKind: "unsupported",
      expectText: "Preview Unavailable",
      screenshot: "corrupt-docx-fallback.png",
    },
  ];

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  });

  const results = {
    formatMatrix: {},
    boundary50Mb: null,
    audioChecks: {},
    responsiveChecks: {},
    consoleErrorsDuringValidFlows: [],
    expected422ConsoleErrors: [],
    pageErrors: [],
  };

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["microphone"] });
    const page = await context.newPage();

    let expecting422 = false;
    let inAuthOrInit = true;
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      const txt = m.text();
      if (inAuthOrInit) return;
      if (expecting422 && txt.includes("422")) {
        results.expected422ConsoleErrors.push(txt);
      } else {
        results.consoleErrorsDuringValidFlows.push(txt);
      }
    });
    page.on("pageerror", (e) => results.pageErrors.push(e.message));

    await page.goto(`${WEB_URL}/signup`, { waitUntil: "networkidle" });
    await page.getByLabel("Full name").fill("S31 Hardening");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(pass);
    await page.getByLabel("Confirm password").fill(pass);
    await page.getByRole("button", { name: "Create Account" }).click();
    await page.waitForURL(/\/app$/, { timeout: 15000 });

    await page.getByRole("button", { name: "New Research" }).first().click();
    await page.getByLabel(/Research title/i).fill("S31 Input Preview Matrix");
    await page.getByLabel(/Research objective/i).fill("Full format preview, audio & fallback verification.");
    await page.getByRole("button", { name: "Create & Open Workspace" }).click();
    await page.waitForURL(/\/app\/research\/[0-9a-f-]+/, { timeout: 15000 });
    projectId = page.url().split("/app/research/")[1].split("?")[0];
    await page.getByTestId("desktop-three-panel-workspace").waitFor({ state: "visible" });
    inAuthOrInit = false;

    const composer = page.locator("textarea").first();
    await composer.fill("Preserve workspace composer state across preview.");

    const resPanel = page.locator('[aria-label="Project Resources Panel"]');
    const fileInput = resPanel.locator('input[type="file"]');

    for (const s of specs) {
      const fpath = path.join(tmpDir, s.name);
      await fs.writeFile(fpath, s.data);

      expecting422 = Boolean(s.expectReject422);
      const uploadRespPromise = page.waitForResponse(
        (r) => r.url().includes(`/projects/${projectId}/resources`) && r.request().method() === "POST",
      );
      await fileInput.setInputFiles(fpath);
      const uploadResp = await uploadRespPromise;
      const uploadStatus = uploadResp.status();
      const uploadJson = await uploadResp.json().catch(() => null);
      expecting422 = false;

      if (s.expectReject422) {
        assert(uploadStatus === 422, `${s.name} expected HTTP 422, got ${uploadStatus}`);
        const errBanner = resPanel.getByText(/Unsupported or unverified binary MIME type/i).first();
        await errBanner.waitFor({ state: "visible", timeout: 5000 });
        await resPanel.getByRole("button", { name: "Dismiss" }).first().click();
        results.formatMatrix[s.key] = {
          file: s.name,
          uploadStatus: 422,
          backendMessage: uploadJson?.error?.message ?? "Rejected",
          uiHandled: true,
        };
        continue;
      }

      assert(uploadStatus === 201, `${s.name} expected HTTP 201, got ${uploadStatus}`);
      const artifactId = uploadJson.data.artifact.id;
      const backendMime = uploadJson.data.artifact.mimeType;

      await resPanel.getByText(s.name).first().waitFor({ state: "visible", timeout: 8000 });
      const errBefore = results.consoleErrorsDuringValidFlows.length;
      await resPanel.locator("li", { hasText: s.name }).first().getByRole("button", { name: "Preview" }).click();
      const modal = page.getByRole("dialog", { name: new RegExp(`File preview: ${s.name}`, "i") });
      await modal.waitFor({ state: "visible", timeout: 8000 });
      await page.waitForTimeout(350);

      const info = await modal.evaluate((el) => {
        const img = el.querySelector("img");
        const iframe = el.querySelector("iframe");
        const audio = el.querySelector("audio");
        const video = el.querySelector("video");
        const pre = el.querySelector("pre");
        const table = el.querySelector("table");
        return {
          text: el.innerText,
          hasImg: Boolean(img),
          imgComplete: img ? img.complete && img.naturalWidth > 0 : null,
          imgNaturalW: img ? img.naturalWidth : null,
          imgRenderedW: img ? Math.round(img.getBoundingClientRect().width) : null,
          hasIframe: Boolean(iframe),
          hasAudio: Boolean(audio),
          audioReadyState: audio ? audio.readyState : null,
          audioError: audio?.error ? audio.error.message || String(audio.error.code) : null,
          hasVideo: Boolean(video),
          hasPre: Boolean(pre),
          hasTable: Boolean(table),
          hasOpenExternally: Boolean(el.querySelector('a[aria-label="Open externally"]')),
          hasNewTabBtn: el.innerText.includes("Open in New Tab"),
          hasDownloadBtn: el.innerText.includes("Download"),
        };
      });

      if (s.expectText) {
        assert(info.text.includes(s.expectText), `${s.name} preview missing expected text "${s.expectText}". Got: ${info.text.slice(0, 200)}`);
      }
      if (s.expectKind === "pdf") {
        assert(info.hasIframe && info.hasOpenExternally, `${s.name} missing PDF iframe or external link`);
      }
      if (s.expectKind === "image") {
        assert(info.hasImg && info.imgComplete, `${s.name} image did not load cleanly`);
        if (s.key === "png") {
          assert(info.imgNaturalW === 4 && info.imgRenderedW <= 16, `png stretched unexpectedly: natural=${info.imgNaturalW}, rendered=${info.imgRenderedW}`);
        }
        await modal.getByRole("button", { name: "Zoom in" }).click();
        assert((await modal.innerText()).includes("120%"), `${s.name} zoom in did not reach 120%`);
      }
      if (s.expectKind === "audio") {
        assert(info.hasAudio && !info.audioError, `${s.name} audio element error: ${info.audioError}`);
      }
      if (s.key === "xlsx") {
        assert(info.text.includes("Run1"), `xlsx missing sheet tab Run1`);
        const searchBox = modal.getByPlaceholder("Filter rows...");
        await searchBox.fill("SolarRow");
        assert(await modal.getByText("SolarRow").isVisible(), "xlsx table filter failed");
      }
      if (s.key === "pptx") {
        await modal.getByRole("button", { name: "Next" }).click();
        await modal.getByText("Slide Two Detail").waitFor({ state: "visible" });
      }
      if (s.key === "corrupt_docx") {
        assert(info.hasNewTabBtn && info.text.includes("Download Original File"), "corrupt_docx missing Priority 2/3 fallback buttons");
      }

      if (s.screenshot) {
        await page.screenshot({ path: path.join(SHOTS_DIR, s.screenshot) });
      }

      await page.keyboard.press("Escape");
      await modal.waitFor({ state: "hidden" });
      assert((await composer.inputValue()) === "Preserve workspace composer state across preview.", "Closing preview altered composer state");

      const endpoints = await page.evaluate(async (id) => {
        const [p, d] = await Promise.all([
          fetch(`http://127.0.0.1:3001/api/v1/artifacts/${id}/preview`, { credentials: "include" }),
          fetch(`http://127.0.0.1:3001/api/v1/artifacts/${id}/download`, { credentials: "include" }),
        ]);
        return { previewStatus: p.status, downloadStatus: d.status, contentType: d.headers.get("content-type") };
      }, artifactId);
      assert(endpoints.previewStatus === 200 && endpoints.downloadStatus === 200, `${s.name} endpoint status failed`);

      results.formatMatrix[s.key] = {
        file: s.name,
        uploadStatus,
        backendMime,
        modalSummary: info.text.slice(0, 140),
        imgComplete: info.imgComplete,
        audioReadyState: info.audioReadyState,
        audioError: info.audioError,
        hasOpenExternally: info.hasOpenExternally,
        endpoints,
        consoleErrorsDelta: results.consoleErrorsDuringValidFlows.length - errBefore,
      };
    }

    // 50 MB upload boundary verification (> 50 MB rejected client-side before POST)
    let oversizePostFired = false;
    const onReq = (req) => {
      if (req.url().includes(`/projects/${projectId}/resources`) && req.method() === "POST") oversizePostFired = true;
    };
    page.on("request", onReq);
    await page.evaluate(() => {
      const panel = document.querySelector('[aria-label="Project Resources Panel"]');
      const input = panel.querySelector('input[type="file"]');
      const dt = new DataTransfer();
      // Fake oversized File via size override or sparse blob (> 50 MB)
      const bigBlob = new Blob([new Uint8Array(51 * 1024 * 1024)], { type: "text/plain" });
      dt.items.add(new File([bigBlob], "oversize-51mb.txt", { type: "text/plain" }));
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await resPanel.getByText(/Exceeds 50 MB/i).waitFor({ state: "visible", timeout: 5000 });
    page.off("request", onReq);
    assert(!oversizePostFired, "Oversize >50MB file should be blocked client-side before POST");
    results.boundary50Mb = { rejectedClientSide: true, noBackendRequest: !oversizePostFired };
    await resPanel.getByRole("button", { name: "Dismiss" }).first().click();

    // Audio lifecycle tests
    // 1. Cancel during recording
    await page.getByRole("button", { name: "Record audio instructions" }).click();
    const audioDialog = page.getByRole("dialog", { name: /Audio recording and transcript review/i });
    await audioDialog.waitFor({ state: "visible" });
    await audioDialog.getByRole("button", { name: "Start Recording" }).click();
    await audioDialog.getByText(/State: recording/i).waitFor({ state: "visible" });
    await audioDialog.getByRole("button", { name: "Cancel Recording" }).click();
    await audioDialog.getByText(/State: idle/i).waitFor({ state: "visible" });

    // 2. Record -> Stop -> Playback -> Edit transcript -> Upload WAV -> Post-upload playback
    await audioDialog.getByRole("button", { name: "Start Recording" }).click();
    await audioDialog.getByText(/State: recording/i).waitFor({ state: "visible" });
    await page.waitForTimeout(1200);
    await audioDialog.getByRole("button", { name: "Stop" }).click();
    await audioDialog.getByText(/State: ready/i).waitFor({ state: "visible" });
    await page.waitForTimeout(250);

    const preUploadAudio = await audioDialog.locator("audio").evaluate((el) => ({
      src: el.getAttribute("src"),
      readyState: el.readyState,
      error: el.error ? el.error.message : null,
    }));
    assert(preUploadAudio.readyState >= 1 && !preUploadAudio.error, "Pre-upload WAV audio playback failed");
    await page.screenshot({ path: path.join(SHOTS_DIR, "audio-recorder-ready.png") });

    await audioDialog.locator("#audio-transcript-edit").fill("Stage 3.1 verified spoken note");
    await audioDialog.getByRole("button", { name: "Upload Audio Resource" }).click();
    await audioDialog.waitFor({ state: "hidden", timeout: 10000 });
    assert((await composer.inputValue()).includes("Stage 3.1 verified spoken note"), "Transcript handoff failed after WAV upload");

    await resPanel.getByText(/voice-instruction-.*\.wav/i).first().waitFor({ state: "visible", timeout: 8000 });
    await resPanel.locator("li", { hasText: "voice-instruction-" }).first().getByRole("button", { name: "Preview" }).click();
    const wavPreview = page.getByRole("dialog", { name: /File preview: voice-instruction-.*\.wav/i });
    await wavPreview.waitFor({ state: "visible", timeout: 8000 });
    await page.waitForTimeout(350);
    const postUploadAudio = await wavPreview.locator("audio").evaluate((el) => ({
      src: el.getAttribute("src"),
      readyState: el.readyState,
      duration: el.duration,
      error: el.error ? el.error.message : null,
    }));
    assert(postUploadAudio.readyState >= 1 && !postUploadAudio.error, "Post-upload WAV playback failed");
    await page.screenshot({ path: path.join(SHOTS_DIR, "audio-preview-post-upload.png") });
    await page.keyboard.press("Escape");
    await wavPreview.waitFor({ state: "hidden" });

    // 3. Close while recording -> re-open -> confirms reset to idle
    await page.getByRole("button", { name: "Record audio instructions" }).click();
    await audioDialog.waitFor({ state: "visible" });
    await audioDialog.getByRole("button", { name: "Start Recording" }).click();
    await audioDialog.getByText(/State: recording/i).waitFor({ state: "visible" });
    await audioDialog.getByRole("button", { name: "Close", exact: true }).click();
    await audioDialog.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Record audio instructions" }).click();
    await audioDialog.getByText(/State: idle/i).waitFor({ state: "visible" });
    await audioDialog.getByRole("button", { name: "Close", exact: true }).click();

    // 4. Responsive viewports check (Tablet 900x1024 + Mobile 390x844)
    await page.setViewportSize({ width: 900, height: 1024 });
    await page.waitForTimeout(200);
    await page.getByRole("button", { name: /Resources \(/i }).click();
    await resPanel.locator("li", { hasText: "notes.txt" }).first().getByRole("button", { name: "Preview" }).click();
    let vpModal = page.getByRole("dialog", { name: /File preview: notes\.txt/i });
    await vpModal.waitFor({ state: "visible" });
    await page.keyboard.press("Escape");
    await vpModal.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Close resources drawer" }).click();
    results.responsiveChecks.tablet = "PASS";

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await page.getByRole("tab", { name: "resources" }).click();
    await resPanel.locator("li", { hasText: "notes.txt" }).first().getByRole("button", { name: "Preview" }).click();
    vpModal = page.getByRole("dialog", { name: /File preview: notes\.txt/i });
    await vpModal.waitFor({ state: "visible" });
    await page.screenshot({ path: path.join(SHOTS_DIR, "mobile-preview.png") });
    await page.keyboard.press("Escape");
    await vpModal.waitFor({ state: "hidden" });
    results.responsiveChecks.mobile = "PASS";
    await page.setViewportSize({ width: 1440, height: 900 });

    // 5. Unsupported MIME fallback test when WAV encoding fails (AudioContext unavailable)
    const unencCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ["microphone"] });
    const unencPage = await unencCtx.newPage();
    await unencPage.addInitScript(() => {
      Object.defineProperty(window, "AudioContext", { value: undefined, configurable: true });
    });
    await unencPage.goto(`${WEB_URL}/login`, { waitUntil: "networkidle" });
    await unencPage.getByLabel("Email").fill(email);
    await unencPage.getByLabel("Password", { exact: true }).fill(pass);
    await unencPage.getByRole("button", { name: "Log In" }).click();
    await unencPage.waitForURL(/\/app$/);
    await unencPage.goto(`${WEB_URL}/app/research/${projectId}`, { waitUntil: "domcontentloaded" });
    await unencPage.getByRole("button", { name: "Record audio instructions" }).click();
    const uModal = unencPage.getByRole("dialog", { name: /Audio recording and transcript review/i });
    await uModal.getByRole("button", { name: "Start Recording" }).click();
    await unencPage.waitForTimeout(700);
    await uModal.getByRole("button", { name: "Stop" }).click();
    await uModal.getByText(/Upload is disabled because recorded format/i).waitFor({ state: "visible" });
    const uploadDisabled = await uModal.getByRole("button", { name: "Upload Audio Resource" }).isDisabled();
    assert(uploadDisabled, "Unsupported recorded WebM upload button must stay disabled");
    await uModal.locator("#audio-transcript-edit").fill("Manual fallback transcript text");
    await uModal.getByRole("button", { name: "Send Text to Composer" }).click();
    await uModal.waitFor({ state: "hidden" });
    const composerAfterFallback = await unencPage.locator("textarea").first().inputValue();
    assert(composerAfterFallback === "Manual fallback transcript text", "Send Text to Composer failed on WebM fallback");
    await unencCtx.close();

    // 6. Denied permission check
    const deniedCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await deniedCtx.clearPermissions();
    const deniedPage = await deniedCtx.newPage();
    await deniedPage.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        value: () => Promise.reject(new DOMException("Permission denied", "NotAllowedError")),
      });
    });
    await deniedPage.goto(`${WEB_URL}/login`, { waitUntil: "networkidle" });
    await deniedPage.getByLabel("Email").fill(email);
    await deniedPage.getByLabel("Password", { exact: true }).fill(pass);
    await deniedPage.getByRole("button", { name: "Log In" }).click();
    await deniedPage.waitForURL(/\/app$/);
    await deniedPage.goto(`${WEB_URL}/app/research/${projectId}`, { waitUntil: "domcontentloaded" });
    await deniedPage.getByRole("button", { name: "Record audio instructions" }).click();
    const dModal = deniedPage.getByRole("dialog", { name: /Audio recording and transcript review/i });
    await dModal.getByRole("button", { name: "Start Recording" }).click();
    await dModal.getByText(/State: permission denied/i).waitFor({ state: "visible", timeout: 5000 });
    const deniedBanner = await dModal.getByRole("alert").innerText();
    await deniedCtx.close();

    results.audioChecks = {
      cancelDuringRecording: "PASS",
      closeDuringRecordingReset: "PASS",
      preUploadAudio,
      postUploadAudio,
      unsupportedWebmUploadDisabled: uploadDisabled,
      manualTranscriptHandoffFallback: composerAfterFallback,
      deniedPermissionHandled: deniedBanner,
    };

    assert(results.consoleErrorsDuringValidFlows.length === 0, `Unexpected console errors: ${JSON.stringify(results.consoleErrorsDuringValidFlows)}`);
    assert(results.pageErrors.length === 0, `Page errors occurred: ${JSON.stringify(results.pageErrors)}`);

    await fs.writeFile(OUT_FILE, JSON.stringify(results, null, 2));
    console.log("STAGE_3_1_HARDENING_PASS");
  } finally {
    await browser.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
    if (projectId) await db.delete(projects).where(eq(projects.id, projectId)).catch(() => undefined);
    await db.delete(authUser).where(eq(authUser.email, email)).catch(() => undefined);
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
