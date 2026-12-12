import { unprocessableError } from "../lib/errors.js";

const ALLOWED_EXACT_MIMES = new Set([
  "application/pdf",
  "text/plain",
  "text/csv",
  "text/markdown",
  "application/json",
  "application/xml",
  "text/xml",
  "image/png",
  "image/jpeg",
  "image/webp",
  "audio/wav",
  "audio/mpeg",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/x-python",
]);

/**
 * Inspects file magic bytes first rather than trusting client-supplied MIME headers.
 * Rejects native executables and unsupported dangerous binaries.
 */
export function detectAndValidateMime(data: Buffer, claimedMime?: string): string {
  if (data.byteLength === 0) {
    throw unprocessableError("Empty files cannot be registered.");
  }

  // Reject PE (MZ), ELF, and Mach-O executables immediately
  if (
    (data.byteLength >= 2 && data[0] === 0x4d && data[1] === 0x5a) ||
    (data.byteLength >= 4 && data[0] === 0x7f && data[1] === 0x45 && data[2] === 0x4c && data[3] === 0x46) ||
    (data.byteLength >= 4 && data[0] === 0xcf && data[1] === 0xfa && data[2] === 0xed && data[3] === 0xfe)
  ) {
    throw unprocessableError("Executable binaries are rejected by security policy.");
  }

  if (data.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "application/pdf";
  }
  if (
    data.byteLength >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47
  ) {
    return "image/png";
  }
  if (data.byteLength >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return "image/jpeg";
  }
  if (data.subarray(0, 4).toString("ascii") === "RIFF") {
    return "audio/wav";
  }
  if (data.subarray(0, 3).toString("ascii") === "ID3") {
    return "audio/mpeg";
  }

  // PK ZIP containers (Office OOXML documents)
  if (data.byteLength >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04) {
    if (claimedMime && ALLOWED_EXACT_MIMES.has(claimedMime)) {
      return claimedMime;
    }
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }

  // Check if sample is valid printable UTF-8 text
  const sample = data.subarray(0, Math.min(data.byteLength, 4096));
  const hasNullByte = sample.includes(0x00);
  if (!hasNullByte) {
    const normalizedClaimed = claimedMime?.split(";")[0]?.trim().toLowerCase();
    if (normalizedClaimed === "application/json") return "application/json";
    if (normalizedClaimed === "text/csv") return "text/csv";
    if (normalizedClaimed === "text/markdown") return "text/markdown";
    if (normalizedClaimed === "text/x-python") return "text/x-python";
    return "text/plain";
  }

  throw unprocessableError(`Unsupported or unverified binary MIME type: ${claimedMime ?? "unknown"}`);
}
