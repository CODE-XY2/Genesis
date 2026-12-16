import fs from "node:fs/promises";
import path from "node:path";
import { MAX_UPLOAD_FILE_BYTES, sha256Hex } from "@genesis/shared";
import { payloadTooLargeError, validationError } from "../lib/errors.js";
import type { ArtifactStorageAdapter, PutObjectResult } from "./types.js";

export class LocalFilesystemStorageAdapter implements ArtifactStorageAdapter {
  private readonly resolvedRoot: string;
  private readonly maxBytes: number;

  constructor(rootDir: string, maxBytes = MAX_UPLOAD_FILE_BYTES) {
    this.resolvedRoot = path.resolve(rootDir);
    this.maxBytes = maxBytes;
  }

  private resolveSafePath(storageKey: string): string {
    if (
      !storageKey ||
      storageKey.includes("\0") ||
      storageKey.startsWith("/") ||
      storageKey.includes("..")
    ) {
      throw validationError("Invalid storage key: path traversal or absolute path is forbidden.");
    }
    const candidate = path.resolve(this.resolvedRoot, storageKey);
    if (!candidate.startsWith(`${this.resolvedRoot}${path.sep}`)) {
      throw validationError("Storage key escaped configured storage root.");
    }
    return candidate;
  }

  async putObject(storageKey: string, data: Buffer): Promise<PutObjectResult> {
    if (data.byteLength > this.maxBytes) {
      throw payloadTooLargeError(`File size ${data.byteLength} exceeds max ${this.maxBytes} bytes.`);
    }
    const targetPath = this.resolveSafePath(storageKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, data);
    return {
      storageKey,
      sizeBytes: data.byteLength,
      sha256: sha256Hex(data),
    };
  }

  async readObject(storageKey: string): Promise<Buffer> {
    const targetPath = this.resolveSafePath(storageKey);
    return fs.readFile(targetPath);
  }

  async deleteObject(storageKey: string): Promise<boolean> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fs.unlink(targetPath);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return false;
      }
      throw err;
    }
  }

  async exists(storageKey: string): Promise<boolean> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fs.access(targetPath);
      return true;
    } catch {
      return false;
    }
  }
}
