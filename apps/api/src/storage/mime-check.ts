import { unprocessableError } from "../lib/errors.js";

export type MimeInspectionDisposition = "process" | "unsupported" | "quarantined";

export interface MimeInspectionResult {
  verifiedMime: string;
  claimedMime?: string;
  disposition: MimeInspectionDisposition;
  quarantineReason?: string;
  warning?: string;
  extension?: string;
}

const SAFE_TEXT_EXTENSIONS = new Map<string, string>([
  [".txt", "text/plain"],
  [".log", "text/plain"],
  [".md", "text/markdown"],
  [".markdown", "text/markdown"],
  [".csv", "text/csv"],
  [".tsv", "text/csv"],
  [".json", "application/json"],
  [".ipynb", "application/x-ipynb+json"],
  [".xml", "application/xml"],
  [".html", "text/html"],
  [".htm", "text/html"],
  [".rtf", "application/rtf"],
  [".svg", "image/svg+xml"],
  [".py", "text/x-python"],
  [".ts", "text/plain"],
  [".tsx", "text/plain"],
  [".js", "text/plain"],
  [".jsx", "text/plain"],
  [".sh", "text/plain"],
  [".sql", "text/plain"],
  [".yaml", "text/plain"],
  [".yml", "text/plain"],
  [".toml", "text/plain"],
]);

const EXECUTABLE_PREFIXES = [
  [0x4d, 0x5a], // PE / MZ
  [0x7f, 0x45, 0x4c, 0x46], // ELF
  [0xcf, 0xfa, 0xed, 0xfe], // Mach-O 64 LE
  [0xce, 0xfa, 0xed, 0xfe], // Mach-O 32 LE
  [0xfe, 0xed, 0xfa, 0xcf], // Mach-O 64 BE
  [0xca, 0xfe, 0xba, 0xbe], // Mach-O Universal
];

const UNSAFE_SVG_PATTERNS = [
  /<script\b/i,
  /\bon[a-z]+\s*=/i,
  /javascript:/i,
  /data:text\/html/i,
  /<foreignObject\b/i,
  /<!ENTITY\b/i,
  /<iframe\b/i,
  /<object\b/i,
  /<embed\b/i,
];

function matchesBytes(data: Buffer, prefix: number[]): boolean {
  if (data.byteLength < prefix.length) return false;
  for (let i = 0; i < prefix.length; i += 1) {
    if (data[i] !== prefix[i]) return false;
  }
  return true;
}

function getExtension(filename: string): string {
  const lower = filename.trim().toLowerCase();
  const dot = lower.lastIndexOf(".");
  return dot >= 0 ? lower.slice(dot) : "";
}

/**
 * Inspects a ZIP central directory without decompressing entries to catch
 * malformed archives, ZIP bombs (excessive ratio or uncompressed bytes), and detect OOXML kind.
 */
function inspectZipContainer(data: Buffer): {
  valid: boolean;
  isBomb: boolean;
  reason?: string;
  detectedOoxmlMime?: string;
} {
  // Search EOCD signature 0x06054b50 from end of buffer (max comment 65535 + 22 bytes)
  const minOffset = Math.max(0, data.byteLength - 65_557);
  let eocdOffset = -1;
  for (let i = data.byteLength - 22; i >= minOffset; i -= 1) {
    if (
      data[i] === 0x50 &&
      data[i + 1] === 0x4b &&
      data[i + 2] === 0x05 &&
      data[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    return { valid: false, isBomb: false, reason: "Missing ZIP End-of-Central-Directory record." };
  }

  const totalEntries = data.readUInt16LE(eocdOffset + 10);
  const cdSize = data.readUInt32LE(eocdOffset + 12);
  const cdOffset = data.readUInt32LE(eocdOffset + 16);

  if (totalEntries > 5000) {
    return { valid: true, isBomb: true, reason: `ZIP entry count (${totalEntries}) exceeds parser limit (5000).` };
  }
  if (cdOffset + cdSize > eocdOffset) {
    return { valid: false, isBomb: false, reason: "ZIP central directory bounds are corrupted." };
  }

  let ptr = cdOffset;
  let totalUncompressed = 0;
  let sawWord = false;
  let sawExcel = false;
  let sawPpt = false;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (ptr + 46 > eocdOffset || data.readUInt32LE(ptr) !== 0x02014b50) {
      return { valid: false, isBomb: false, reason: "Corrupted ZIP central directory entry header." };
    }
    const compressedSize = data.readUInt32LE(ptr + 20);
    const uncompressedSize = data.readUInt32LE(ptr + 24);
    const nameLen = data.readUInt16LE(ptr + 28);
    const extraLen = data.readUInt16LE(ptr + 30);
    const commentLen = data.readUInt16LE(ptr + 32);

    if (ptr + 46 + nameLen + extraLen + commentLen > eocdOffset) {
      return { valid: false, isBomb: false, reason: "ZIP entry metadata exceeds central directory bounds." };
    }

    const entryName = data.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8");
    if (entryName.startsWith("/") || entryName.includes("..")) {
      return { valid: true, isBomb: true, reason: `Unsafe path traversal entry inside ZIP: ${entryName}` };
    }
    if (entryName === "word/document.xml" || entryName.startsWith("word/")) sawWord = true;
    if (entryName === "xl/workbook.xml" || entryName.startsWith("xl/")) sawExcel = true;
    if (entryName === "ppt/presentation.xml" || entryName.startsWith("ppt/")) sawPpt = true;

    totalUncompressed += uncompressedSize;
    if (uncompressedSize > 250 * 1024 * 1024 || totalUncompressed > 250 * 1024 * 1024) {
      return { valid: true, isBomb: true, reason: "ZIP uncompressed size exceeds 250 MB safety threshold." };
    }
    const ratio = uncompressedSize / Math.max(compressedSize, 1);
    if (uncompressedSize > 1024 * 1024 && ratio > 100) {
      return {
        valid: true,
        isBomb: true,
        reason: `Archive bomb suspected: compression ratio ${ratio.toFixed(1)}:1 exceeds 100:1 limit.`,
      };
    }

    ptr += 46 + nameLen + extraLen + commentLen;
  }

  let detectedOoxmlMime: string | undefined;
  if (sawWord) detectedOoxmlMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  else if (sawExcel) detectedOoxmlMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  else if (sawPpt) detectedOoxmlMime = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

  return { valid: true, isBomb: false, detectedOoxmlMime };
}

/**
 * Stage 5 security + magic-byte inspection. Rejects executables unconditionally;
 * marks ZIP bombs, unsafe SVG/XML XXE, malformed containers, or binary MIME spoofing as quarantined;
 * stores unrecognized or legacy binary formats cleanly as unsupported rather than crashing.
 */
export function inspectUploadedFile(
  data: Buffer,
  originalFilename = "upload.bin",
  claimedMime?: string,
): MimeInspectionResult {
  if (data.byteLength === 0) {
    throw unprocessableError("Empty files cannot be registered.");
  }

  for (const prefix of EXECUTABLE_PREFIXES) {
    if (matchesBytes(data, prefix)) {
      throw unprocessableError("Executable binaries are rejected by security policy.");
    }
  }

  const ext = getExtension(originalFilename);
  const normClaimed = claimedMime?.split(";")[0]?.trim().toLowerCase();

  // Reject unsupported video streams explicitly (per Stage 3.1/5 policy)
  if (normClaimed?.startsWith("video/") || ext === ".webm" || ext === ".mp4" || ext === ".mov") {
    throw unprocessableError(`Unsupported media container type: ${normClaimed ?? ext}`);
  }

  // PDF
  if (data.subarray(0, 5).toString("ascii") === "%PDF-") {
    if (normClaimed && normClaimed.startsWith("image/")) {
      return {
        verifiedMime: "application/pdf",
        claimedMime: normClaimed,
        extension: ext,
        disposition: "quarantined",
        quarantineReason: `MIME spoofing mismatch: file signature is PDF while client claimed ${normClaimed}.`,
      };
    }
    return { verifiedMime: "application/pdf", claimedMime: normClaimed, extension: ext, disposition: "process" };
  }

  // PNG
  if (matchesBytes(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    if (normClaimed === "application/pdf" || ext === ".pdf") {
      return {
        verifiedMime: "image/png",
        claimedMime: normClaimed,
        extension: ext,
        disposition: "quarantined",
        quarantineReason: "MIME spoofing mismatch: PNG bytes uploaded as PDF.",
      };
    }
    return { verifiedMime: "image/png", claimedMime: normClaimed, extension: ext, disposition: "process" };
  }

  // JPEG
  if (matchesBytes(data, [0xff, 0xd8, 0xff])) {
    return { verifiedMime: "image/jpeg", claimedMime: normClaimed, extension: ext, disposition: "process" };
  }

  // RIFF (distinguish WEBP vs WAV accurately!)
  if (data.byteLength >= 12 && data.subarray(0, 4).toString("ascii") === "RIFF") {
    const subFormat = data.subarray(8, 12).toString("ascii");
    if (subFormat === "WEBP") {
      return { verifiedMime: "image/webp", claimedMime: normClaimed, extension: ext, disposition: "process" };
    }
    return { verifiedMime: "audio/wav", claimedMime: normClaimed, extension: ext, disposition: "process" };
  }

  // MP3 (ID3 tag or MPEG frame sync)
  if (
    data.subarray(0, 3).toString("ascii") === "ID3" ||
    (data.byteLength >= 2 && data[0] === 0xff && (data[1]! & 0xe0) === 0xe0)
  ) {
    return { verifiedMime: "audio/mpeg", claimedMime: normClaimed, extension: ext, disposition: "process" };
  }

  // M4A (ISO BMFF ftyp container)
  if (data.byteLength >= 12 && data.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = data.subarray(8, 12).toString("ascii");
    if (brand === "M4A " || brand === "M4B " || ext === ".m4a" || normClaimed === "audio/mp4" || normClaimed === "audio/x-m4a") {
      return { verifiedMime: "audio/mp4", claimedMime: normClaimed, extension: ext, disposition: "process" };
    }
  }

  // Apache Parquet (PAR1 magic header + footer)
  if (
    data.byteLength >= 12 &&
    data.subarray(0, 4).toString("ascii") === "PAR1" &&
    data.subarray(data.byteLength - 4).toString("ascii") === "PAR1"
  ) {
    return {
      verifiedMime: "application/vnd.apache.parquet",
      claimedMime: normClaimed,
      extension: ext,
      disposition: "process",
    };
  }

  // Legacy OLE2 Compound Binary (.doc, .xls, .ppt) -> stored safely with honest unsupported status
  if (matchesBytes(data, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    const oleMime =
      ext === ".xls" || normClaimed === "application/vnd.ms-excel"
        ? "application/vnd.ms-excel"
        : ext === ".ppt" || normClaimed === "application/vnd.ms-powerpoint"
          ? "application/vnd.ms-powerpoint"
          : "application/msword";
    return {
      verifiedMime: oleMime,
      claimedMime: normClaimed,
      extension: ext,
      disposition: "unsupported",
      warning: "Legacy binary MS Office OLE2 (.doc/.xls/.ppt) stored immutably; structured OOXML conversion required for automated extraction.",
    };
  }

  // ZIP / OOXML containers
  if (matchesBytes(data, [0x50, 0x4b, 0x03, 0x04])) {
    const zipInfo = inspectZipContainer(data);
    if (!zipInfo.valid || zipInfo.isBomb) {
      return {
        verifiedMime: normClaimed || "application/zip",
        claimedMime: normClaimed,
        extension: ext,
        disposition: "quarantined",
        quarantineReason: zipInfo.reason ?? "Unsafe or corrupted ZIP container.",
      };
    }

    const resolved =
      zipInfo.detectedOoxmlMime ??
      (ext === ".xlsx" || normClaimed === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : ext === ".pptx" || normClaimed === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
          ? "application/vnd.openxmlformats-officedocument.presentationml.presentation"
          : ext === ".docx" || normClaimed === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            : "application/zip");

    if (resolved === "application/zip") {
      return {
        verifiedMime: "application/zip",
        claimedMime: normClaimed,
        extension: ext,
        disposition: "unsupported",
        warning: "Generic ZIP archives are stored but not automatically unpacked.",
      };
    }
    return { verifiedMime: resolved, claimedMime: normClaimed, extension: ext, disposition: "process" };
  }

  // UTF-8 / printable text-based formats
  const sample = data.subarray(0, Math.min(data.byteLength, 8192));
  if (!sample.includes(0x00)) {
    const textHead = sample.toString("utf8");
    const fullText = data.byteLength <= 2_000_000 ? data.toString("utf8") : textHead;

    // SVG security & XXE check
    if (ext === ".svg" || normClaimed === "image/svg+xml" || /^\s*(?:<\?xml[\s\S]*?\?>\s*)?<svg\b/i.test(textHead)) {
      for (const pat of UNSAFE_SVG_PATTERNS) {
        if (pat.test(fullText)) {
          return {
            verifiedMime: "image/svg+xml",
            claimedMime: normClaimed,
            extension: ext,
            disposition: "quarantined",
            quarantineReason: "SVG rejected by sanitization policy: contains script, inline event handler, foreignObject, or XML ENTITY.",
          };
        }
      }
      return { verifiedMime: "image/svg+xml", claimedMime: normClaimed, extension: ext, disposition: "process" };
    }

    // XXE check on XML
    if (ext === ".xml" || normClaimed === "application/xml" || normClaimed === "text/xml" || /^\s*<\?xml\b/i.test(textHead)) {
      if (/<!ENTITY\b/i.test(fullText)) {
        return {
          verifiedMime: "application/xml",
          claimedMime: normClaimed,
          extension: ext,
          disposition: "quarantined",
          quarantineReason: "XML document contains DOCTYPE/ENTITY declarations rejected by XXE security policy.",
        };
      }
      return { verifiedMime: "application/xml", claimedMime: normClaimed, extension: ext, disposition: "process" };
    }

    if (ext === ".rtf" || normClaimed === "application/rtf" || textHead.trimStart().startsWith("{\\rtf")) {
      return { verifiedMime: "application/rtf", claimedMime: normClaimed, extension: ext, disposition: "process" };
    }

    if (ext === ".html" || ext === ".htm" || normClaimed === "text/html") {
      return { verifiedMime: "text/html", claimedMime: normClaimed, extension: ext, disposition: "process" };
    }

    if (ext === ".ipynb" || normClaimed === "application/x-ipynb+json") {
      return { verifiedMime: "application/x-ipynb+json", claimedMime: normClaimed, extension: ext, disposition: "process" };
    }

    if (ext === ".json" || normClaimed === "application/json") {
      return { verifiedMime: "application/json", claimedMime: normClaimed, extension: ext, disposition: "process" };
    }

    if (ext === ".csv" || ext === ".tsv" || normClaimed === "text/csv") {
      return { verifiedMime: "text/csv", claimedMime: normClaimed, extension: ext, disposition: "process" };
    }

    if (ext === ".md" || ext === ".markdown" || normClaimed === "text/markdown") {
      return { verifiedMime: "text/markdown", claimedMime: normClaimed, extension: ext, disposition: "process" };
    }

    if (ext === ".py" || normClaimed === "text/x-python") {
      return { verifiedMime: "text/x-python", claimedMime: normClaimed, extension: ext, disposition: "process" };
    }

    if (ext && SAFE_TEXT_EXTENSIONS.has(ext)) {
      return {
        verifiedMime: SAFE_TEXT_EXTENSIONS.get(ext)!,
        claimedMime: normClaimed,
        extension: ext,
        disposition: "process",
      };
    }

    // Spoofed binary formats containing only plain ASCII (e.g. corrupt.docx in Stage 3.1)
    if (normClaimed === "application/pdf" || ext === ".pdf") {
      return {
        verifiedMime: "text/plain",
        claimedMime: normClaimed,
        extension: ext,
        disposition: "quarantined",
        quarantineReason: "Malformed PDF: file lacks %PDF- magic signature.",
      };
    }
    if (normClaimed === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" && ext === ".docx") {
      return {
        verifiedMime: "text/plain",
        claimedMime: normClaimed,
        extension: ext,
        disposition: "unsupported",
        warning: "File claimed DOCX but is not a valid ZIP archive; stored safely as unsupported.",
      };
    }

    return { verifiedMime: "text/plain", claimedMime: normClaimed, extension: ext, disposition: "process" };
  }

  // Non-executable unknown binary -> store safely with honest unsupported status
  return {
    verifiedMime: "application/octet-stream",
    claimedMime: normClaimed,
    extension: ext,
    disposition: "unsupported",
    warning: `Unsupported binary format (${normClaimed ?? (ext || "unknown")}); stored immutably without automated extraction.`,
  };
}

/**
 * Backwards-compatible wrapper for callers expecting validated MIME string or throw.
 */
export function detectAndValidateMime(data: Buffer, claimedMime?: string, originalFilename = "upload.bin"): string {
  const result = inspectUploadedFile(data, originalFilename, claimedMime);
  if (result.disposition === "quarantined") {
    throw unprocessableError(result.quarantineReason ?? "File quarantined by security policy.");
  }
  return result.verifiedMime;
}
