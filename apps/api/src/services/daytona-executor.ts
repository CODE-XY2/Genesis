import { Daytona } from "@daytona/sdk";
import { and, eq } from "drizzle-orm";
import { artifacts, artifactVersions, type GenesisDb } from "@genesis/database";
import { NewtonCodeArtifactSchema, type NewtonCodeArtifact } from "@genesis/contracts";
import { buildProjectScopedStorageKey, sha256Hex } from "@genesis/shared";
import { serviceUnavailableError, validationError } from "../lib/errors.js";
import type { ArtifactStorageAdapter } from "../storage/types.js";
import { resolveAndAuthorizeProjectAccess } from "./rbac.js";

const UNSAFE_PYTHON_PATTERNS = [
  /\/Users\//,
  /\/etc\/passwd/,
  /\.\.\//,
  /os\.system\s*\(\s*["']rm\s+-rf/i,
];

export interface DaytonaExecutionRequest {
  userId: string;
  projectId: string;
  runId: string;
  codeArtifact: NewtonCodeArtifact;
  timeoutSeconds?: number;
}

export interface DaytonaExecutionResult {
  sandboxId: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  generatedArtifacts: Array<{
    artifactId: string;
    storageKey: string;
    filename: string;
    sha256: string;
    sizeBytes: number;
  }>;
}

export function isConfiguredCredential(value: string | undefined): value is string {
  return Boolean(value && value.trim().length > 0 && !value.trim().startsWith("replace-"));
}

/**
 * Validates NEWTON structured JSON code artifacts strictly before touching Daytona.
 * Prohibits host execution unconditionally.
 */
export function validateNewtonArtifactForExecution(raw: unknown): NewtonCodeArtifact {
  const parsed = NewtonCodeArtifactSchema.safeParse(raw);
  if (!parsed.success) {
    throw validationError("Invalid NEWTON structured code artifact.", parsed.error.issues);
  }
  const artifact = parsed.data;
  if (artifact.entrypoint.startsWith("/") || artifact.entrypoint.includes("..")) {
    throw validationError("NEWTON artifact entrypoint must be a safe relative path.");
  }
  if (!artifact.files.some((f) => f.path === artifact.entrypoint)) {
    throw validationError(`Entrypoint "${artifact.entrypoint}" missing from artifact files.`);
  }
  for (const f of artifact.files) {
    for (const pat of UNSAFE_PYTHON_PATTERNS) {
      if (pat.test(f.content)) {
        throw validationError(`Blocked unsafe host-path or destructive pattern in ${f.path}.`);
      }
    }
  }
  return artifact;
}

/**
 * C-07 Execution Controller: validates structured code artifacts, checks RBAC permission,
 * and runs Python simulations strictly inside ephemeral Daytona sandboxes (never Mac host).
 */
export class GenesisDaytonaExecutor {
  constructor(
    private readonly db: GenesisDb,
    private readonly storage: ArtifactStorageAdapter,
    private readonly daytonaApiKey: string | undefined,
  ) {}

  public isCredentialConfigured(): boolean {
    return isConfiguredCredential(this.daytonaApiKey);
  }

  public async executeCodeArtifact(req: DaytonaExecutionRequest): Promise<DaytonaExecutionResult> {
    await resolveAndAuthorizeProjectAccess(this.db, {
      userId: req.userId,
      projectId: req.projectId,
      requiredPermission: "authorise_execution",
    });

    const artifact = validateNewtonArtifactForExecution(req.codeArtifact);

    if (!isConfiguredCredential(this.daytonaApiKey)) {
      throw serviceUnavailableError(
        "DAYTONA_API_KEY is missing or still set to a placeholder. Configure a real DAYTONA_API_KEY in .env to run hosted Daytona sandboxes; host execution is prohibited.",
      );
    }

    const daytona = new Daytona({ apiKey: this.daytonaApiKey });
    const sandbox = await daytona.create(undefined, {
      timeout: req.timeoutSeconds ?? 60,
    });

    try {
      const workDir = "/home/daytona/genesis_run";
      await sandbox.process.executeCommand(`mkdir -p ${workDir}`);

      for (const file of artifact.files) {
        const destPath = `${workDir}/${file.path}`;
        const parentDir = destPath.slice(0, destPath.lastIndexOf("/"));
        await sandbox.process.executeCommand(`mkdir -p ${parentDir}`);
        await sandbox.fs.uploadFile(Buffer.from(file.content, "utf8"), destPath);
      }

      const execRes = await sandbox.process.executeCommand(
        `python3 ${workDir}/${artifact.entrypoint}`,
        workDir,
        undefined,
        req.timeoutSeconds ?? 60,
      );

      const generatedArtifacts: DaytonaExecutionResult["generatedArtifacts"] = [];
      for (const relOut of artifact.expected_outputs) {
        if (relOut.startsWith("/") || relOut.includes("..")) continue;
        const absOut = `${workDir}/${relOut}`;
        const fileBytes = await sandbox.fs.downloadFile(absOut).catch(() => null);
        if (!fileBytes) continue;
        const digest = sha256Hex(fileBytes);
        const [art] = await this.db
          .insert(artifacts)
          .values({
            researchId: req.projectId,
            category: "simulation",
            originalFilename: relOut.split("/").pop() ?? "output.json",
            storageKey: buildProjectScopedStorageKey(req.projectId, "simulation", digest.slice(0, 16), 1),
            mimeType: relOut.endsWith(".json") ? "application/json" : "text/plain",
            sizeBytes: fileBytes.byteLength,
            sha256: digest,
            provenanceJson: {
              run_id: req.runId,
              sandbox_id: sandbox.id,
              sandbox_path: absOut,
            },
            createdBy: req.userId,
          })
          .returning();

        const storedKey = buildProjectScopedStorageKey(req.projectId, "simulation", art!.id, 1);
        await this.storage.putObject(storedKey, fileBytes);
        await this.db
          .update(artifacts)
          .set({ storageKey: storedKey })
          .where(and(eq(artifacts.id, art!.id), eq(artifacts.researchId, req.projectId)));

        await this.db.insert(artifactVersions).values({
          artifactId: art!.id,
          researchId: req.projectId,
          versionNo: 1,
          storageKey: storedKey,
          originalFilename: art!.originalFilename,
          mimeType: art!.mimeType,
          sizeBytes: fileBytes.byteLength,
          sha256: digest,
          createdBy: req.userId,
        });

        generatedArtifacts.push({
          artifactId: art!.id,
          storageKey: storedKey,
          filename: art!.originalFilename,
          sha256: digest,
          sizeBytes: fileBytes.byteLength,
        });
      }

      return {
        sandboxId: sandbox.id,
        exitCode: execRes.exitCode,
        stdout: execRes.result ?? "",
        stderr: "",
        generatedArtifacts,
      };
    } finally {
      await daytona.delete(sandbox).catch(() => undefined);
    }
  }
}
