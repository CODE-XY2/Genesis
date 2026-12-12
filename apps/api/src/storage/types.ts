export interface PutObjectResult {
  storageKey: string;
  sizeBytes: number;
  sha256: string;
}

export interface ArtifactStorageAdapter {
  putObject(storageKey: string, data: Buffer): Promise<PutObjectResult>;
  readObject(storageKey: string): Promise<Buffer>;
  deleteObject(storageKey: string): Promise<boolean>;
  exists(storageKey: string): Promise<boolean>;
}
