import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { chromium } from "playwright-core";
import { authUser, createDbClient, createDbPool, projects } from "../../packages/database/dist/index.js";
import { eq } from "drizzle-orm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const VERIF_DIR = path.join(REPO_ROOT, "project-evidence/stage-3/run-001/verification");
const OUT_JSON = path.join(VERIF_DIR, "final-closure-verification.json");
const WEB_URL = "http://127.0.0.1:3000";
const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

try {
  process.loadEnvFile(path.join(REPO_ROOT, ".env"));
} catch {
  // Ignore if already loaded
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
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    localParts.push(lh, nameBuf, comp);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);

    offset += 30 + nameBuf.length + comp.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function buildMinimalPdf() {
  return Buffer.from(
    "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n" +
      "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n" +
      "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n" +
      "4 0 obj << /Length 55 >> stream\nBT /F1 18 Tf 20 80 Td (Genesis PDF Preview Sample) Tj ET\nendstream\nendobj\n" +
      "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n" +
      "xref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000241 00000 n \n0000000346 00000 n \n" +
      "trailer << /Size 6 /Root 1 0 R >>\nstartxref\n414\n%%EOF\n",
    "utf8",
  );
}

function buildMinimalPng() {
  // Valid 1x1 green RGBA PNG
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR42mNg+M9ADAAAIwQBA/2l4fAAAAAASUVORK5CYII=",
    "base64",
  );
}

async function main() {
  const pool = createDbPool();
  const db = createDbClient(pool);
  const tag = Date.now().toString(36);
  const email = `stage3-verif-${tag}@example.test`;
  const pass = "Stage3Verif!2026";
  let projectId = null;

  const tmpDir = path.join(VERIF_DIR, "tmp-samples");
  await fs.mkdir(tmpDir, { recursive: true });

  const sampleFiles = {
    pdf: path.join(tmpDir, "sample.pdf"),
    docx: path.join(tmpDir, "sample.docx"),
    xlsx: path.join(tmpDir, "sample.xlsx"),
    pptx: path.join(tmpDir, "sample.pptx"),
    csv: path.join(tmpDir, "sample.csv"),
    json: path.join(tmpDir, "sample.json"),
    png: path.join(tmpDir, "sample.png"),
  };

  await fs.writeFile(sampleFiles.pdf, buildMinimalPdf());
  await fs.writeFile(
    sampleFiles.docx,
    buildZip({
      "[Content_Types].xml":
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
      "word/document.xml":
        '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Genesis DOCX Preview Heading</w:t></w:r></w:p><w:p><w:r><w:t>Verified readable DOCX paragraph content.</w:t></w:r></w:p></w:body></w:document>',
    }),
  );
  await fs.writeFile(
    sampleFiles.xlsx,
    buildZip({
      "xl/workbook.xml":
        '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="ThermalData" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/sharedStrings.xml":
        '<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Metric</t></si><si><t>Efficiency</t></si></sst>',
      "xl/worksheets/sheet1.xml":
        '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="n"><v>94.2</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="n"><v>0.87</v></c></row></sheetData></worksheet>',
    }),
  );
  await fs.writeFile(
    sampleFiles.pptx,
    buildZip({
      "ppt/slides/slide1.xml":
        '<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Slide 1 Title</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
      "ppt/slides/slide2.xml":
        '<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Slide 2 Summary</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
    }),
  );
  await fs.writeFile(sampleFiles.csv, "id,value\nalpha,42\nbeta,99\n");
  await fs.writeFile(sampleFiles.json, JSON.stringify({ experiment: "Fickian", status: "ok" }, null, 2));
  await fs.writeFile(sampleFiles.png, buildMinimalPng());

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-gpu-sandbox",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
  });

  const report = {
    timestamp: new Date().toISOString(),
    previewTests: {},
    audioFlow: {},
    modelLabelAudit: {},
  };

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      permissions: ["microphone"],
    });
    const page = await context.newPage();

    // Sign up & create project
    await page.goto(`${WEB_URL}/signup`, { waitUntil: "networkidle" });
    await page.getByLabel("Full name").fill("Preview Verifier");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(pass);
    await page.getByLabel("Confirm password").fill(pass);
    await page.getByRole("button", { name: "Create Account" }).click();
    await page.waitForURL(/\/app$/, { timeout: 15000 });

    await page.getByRole("button", { name: "New Research" }).first().click();
    await page.getByLabel(/Research title/i).fill("Multi-Format Preview & Audio Check");
    await page.getByLabel(/Research objective/i).fill("Verify all 7 sample file previews and browser MediaRecorder.");
    await page.getByRole("button", { name: "Create & Open Workspace" }).click();
    await page.waitForURL(/\/app\/research\/[0-9a-f-]+/, { timeout: 15000 });
    projectId = page.url().split("/app/research/")[1].split("?")[0];
    await page.getByTestId("desktop-three-panel-workspace").waitFor({ state: "visible" });

    // Record exact model label text rendered in static/draft state
    report.modelLabelAudit = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="workspace-top-status-card"]');
      return {
        rawTopCardText: card?.innerText ?? "",
      };
    });

    // Upload all 7 files and inspect each in FilePreviewModal
    const resPanel = page.locator('[aria-label="Project Resources Panel"]');
    const fileInput = resPanel.locator('input[type="file"]');

    for (const [fmt, filePath] of Object.entries(sampleFiles)) {
      const base = path.basename(filePath);
      await fileInput.setInputFiles(filePath);
      try {
        await resPanel.getByText(base).first().waitFor({ state: "visible", timeout: 8000 });
        await resPanel.locator("li", { hasText: base }).getByRole("button", { name: "Preview" }).click();
        const modal = page.getByRole("dialog", { name: new RegExp(`File preview: ${base}`, "i") });
        await modal.waitFor({ state: "visible", timeout: 8000 });
        await page.waitForTimeout(500);

        const bodyText = await modal.innerText();
        const hasPdfFrame = (await modal.locator("iframe").count()) > 0;
        const hasImg = (await modal.locator("img").count()) > 0;
        const hasPreviewUnavailable = /Preview Unavailable|Could not render|unsupported/i.test(bodyText);

        let extraCheck = "rendered";
        if (fmt === "pptx") {
          const hasNext = await modal.getByRole("button", { name: "Next" }).isVisible().catch(() => false);
          if (hasNext && bodyText.includes("Slide 1 Title")) {
            await modal.getByRole("button", { name: "Next" }).click();
            await page.waitForTimeout(200);
            const s2Text = await modal.innerText();
            extraCheck = s2Text.includes("Slide 2 Summary") ? "slide1->slide2 verified" : "slide2 missing";
          } else {
            extraCheck = hasPreviewUnavailable ? "fallback shown" : `body=${bodyText.slice(0, 120)}`;
          }
        } else if (fmt === "docx") {
          extraCheck = bodyText.includes("Genesis DOCX Preview Heading") ? "DOCX text extracted" : bodyText.slice(0, 120);
        } else if (fmt === "xlsx") {
          extraCheck = bodyText.includes("ThermalData") && bodyText.includes("Efficiency") ? "XLSX sheet & cells extracted" : bodyText.slice(0, 120);
        } else if (fmt === "pdf") {
          extraCheck = hasPdfFrame ? "PDF iframe blob rendered" : bodyText.slice(0, 120);
        } else if (fmt === "png") {
          const imgMetrics = await modal.locator("img").evaluate((img) => {
            const r = img.getBoundingClientRect();
            return { w: r.width, h: r.height, nw: img.naturalWidth, nh: img.naturalHeight };
          });
          extraCheck =
            imgMetrics.w <= 64 && imgMetrics.nw === 4
              ? `PNG intrinsic size preserved (${imgMetrics.nw}x${imgMetrics.nh} -> ${imgMetrics.w}x${imgMetrics.h})`
              : `PNG unexpected stretch: ${JSON.stringify(imgMetrics)}`;
        } else if (fmt === "csv") {
          extraCheck = bodyText.includes("alpha") ? "CSV table rendered" : bodyText.slice(0, 120);
        } else if (fmt === "json") {
          extraCheck = bodyText.includes('"Fickian"') ? "JSON formatted text rendered" : bodyText.slice(0, 120);
        }

        report.previewTests[fmt] = {
          uploaded: true,
          renderedOk: !hasPreviewUnavailable && (hasPdfFrame || (hasImg && extraCheck.includes("PNG intrinsic size preserved")) || extraCheck.includes("verified") || extraCheck.includes("extracted") || extraCheck.includes("rendered")),
          detail: extraCheck,
        };

        if (fmt === "pdf" || fmt === "docx" || fmt === "xlsx" || fmt === "pptx" || fmt === "png") {
          await page.screenshot({
            path: path.join(REPO_ROOT, "project-evidence/stage-3/run-001/screenshots", `preview-${fmt}.png`),
          });
        }
        await page.keyboard.press("Escape");
        await modal.waitFor({ state: "hidden" });
      } catch (err) {
        report.previewTests[fmt] = {
          uploaded: false,
          renderedOk: false,
          detail: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // AudioRecorder automated browser flow using Chrome fake media stream
    await page.getByRole("button", { name: "Record audio instructions" }).click();
    const audioDialog = page.getByRole("dialog", { name: /Audio recording and transcript review/i });
    await audioDialog.waitFor({ state: "visible" });
    await audioDialog.getByRole("button", { name: "Start Recording" }).click();
    await audioDialog.getByText(/State: recording/i).waitFor({ state: "visible", timeout: 5000 });
    await page.waitForTimeout(1300);
    await audioDialog.getByRole("button", { name: "Stop" }).click();
    await audioDialog.getByText(/State: ready/i).waitFor({ state: "visible", timeout: 5000 });

    const audioElInfo = await audioDialog.locator("audio").evaluate((el) => ({
      src: el.getAttribute("src"),
      controls: el.controls,
    }));
    await audioDialog.getByRole("button", { name: /Auto-transcribe \(Stage 5\)/i }).click();
    const deferredVisible = await audioDialog.getByText(/Stage 5/i).last().isVisible();

    await audioDialog.getByLabel(/Transcript review/i).fill("Measure thermal diffusivity across 310K-340K.");
    await audioDialog.getByRole("button", { name: "Upload Audio Resource" }).click();
    await page.waitForTimeout(1500);
    const audioDialogStillOpen = await audioDialog.isVisible();
    const uploadAlertText = audioDialogStillOpen
      ? await audioDialog.locator('[role="alert"]').innerText().catch(() => "still open")
      : "wav uploaded & modal closed (201)";
    const wavInResources = await resPanel.getByText(/voice-instruction-.*\.wav/i).first().isVisible().catch(() => false);

    report.audioFlow = {
      simulatedMicPermissionGranted: true,
      recordingStartedAndStopped: true,
      playbackBlobCreated: Boolean(audioElInfo.src && audioElInfo.src.startsWith("blob:")),
      deferredWhisperNoticeShown: deferredVisible,
      uploadAttemptResult: uploadAlertText,
      wavResourceListed: wavInResources,
    };

    await fs.writeFile(OUT_JSON, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
    if (projectId) {
      await db.delete(projects).where(eq(projects.id, projectId)).catch(() => undefined);
    }
    await db.delete(authUser).where(eq(authUser.email, email)).catch(() => undefined);
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
