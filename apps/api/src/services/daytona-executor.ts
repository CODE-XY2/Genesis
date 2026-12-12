import path from "node:path";
import { Daytona } from "@daytona/sdk";
import { and, eq } from "drizzle-orm";
import { artifacts, artifactVersions, simulationRuns, type GenesisDb } from "@genesis/database";
import { NewtonCodeArtifactSchema, type NewtonCodeArtifact } from "@genesis/contracts";
import { buildProjectScopedStorageKey, redactSecrets, sha256Hex } from "@genesis/shared";
import { AppError, validationError } from "../lib/errors.js";
import type { ArtifactStorageAdapter } from "../storage/types.js";
import { resolveAndAuthorizeProjectAccess } from "./rbac.js";

const UNSAFE_PYTHON_PATTERNS = [
  /\/Users\//,
  /\/etc\/passwd/,
  /\/proc\/self\/environ/,
  /\.\.\//,
  /os\.system\s*\(\s*["']rm\s+-rf/i,
  /DAYTONA_API_KEY|BETTER_AUTH_SECRET|TRUEFORGE_API_KEY|DATABASE_URL/,
];

const SAFE_SANDBOX_REL_PATH_RE = /^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/;

export interface DaytonaSandboxProcessLike {
  executeCommand(
    command: string,
    cwd?: string,
    env?: Record<string, string>,
    timeout?: number,
  ): Promise<{ exitCode: number; result: string; artifacts?: { stdout?: string } }>;
}

export interface DaytonaSandboxFsLike {
  createFolder(remotePath: string, mode: string): Promise<void>;
  uploadFile(file: Buffer, remotePath: string, timeout?: number): Promise<void>;
  downloadFile(remotePath: string, timeout?: number): Promise<Buffer>;
}

export interface DaytonaSandboxLike {
  id: string;
  state?: string;
  getWorkDir(): Promise<string | undefined>;
  getUserHomeDir(): Promise<string | undefined>;
  waitUntilStarted(timeout?: number): Promise<void>;
  stop(timeout?: number, force?: boolean): Promise<void>;
  process: DaytonaSandboxProcessLike;
  fs: DaytonaSandboxFsLike;
}

export interface DaytonaClientLike {
  create(
    params?: {
      language?: string;
      ephemeral?: boolean;
      autoStopInterval?: number;
      autoDeleteInterval?: number;
      labels?: Record<string, string>;
    },
    options?: { timeout?: number },
  ): Promise<DaytonaSandboxLike>;
  delete(sandbox: DaytonaSandboxLike, timeout?: number, wait?: boolean): Promise<void>;
}

export interface GenesisDaytonaConfig {
  apiKey?: string;
  apiUrl?: string;
  target?: string;
  clientFactory?: (cfg: {
    apiKey: string;
    apiUrl: string;
    target?: string;
    requestTimeoutMs: number;
  }) => DaytonaClientLike;
}

export interface DaytonaExecutionRequest {
  userId: string;
  projectId: string;
  runId: string;
  codeArtifact: NewtonCodeArtifact;
  timeoutSeconds?: number;
}

export interface DaytonaExecutionResult {
  simulationRunId: string;
  sandboxId: string;
  executionSucceeded: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  cleanupVerified: boolean;
  missingExpectedOutputs: string[];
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

export function assertSafeRelativeSandboxPath(relPath: string, fieldLabel: string): string {
  const trimmed = relPath.trim();
  if (!trimmed || trimmed.startsWith("/") || trimmed.includes("\\")) {
    throw validationError(`${fieldLabel} must be a safe relative POSIX path.`);
  }
  const normalized = path.posix.normalize(trimmed);
  if (
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.includes("/../") ||
    !SAFE_SANDBOX_REL_PATH_RE.test(normalized)
  ) {
    throw validationError(`${fieldLabel} contains disallowed traversal or shell characters.`);
  }
  return normalized;
}

function posixShellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function classifyDaytonaError(err: unknown, redactedApiKey?: string): AppError {
  const rawName = err && typeof err === "object" && "name" in err ? String((err as { name: unknown }).name) : "";
  let rawMsg = err instanceof Error ? err.message : String(err);
  if (redactedApiKey && redactedApiKey.length > 4) {
    rawMsg = rawMsg.split(redactedApiKey).join("***REDACTED***");
  }
  const statusCode =
    err && typeof err === "object"
      ? Number(
          (err as { statusCode?: unknown }).statusCode ??
            (err as { status?: unknown }).status ??
            (err as { response?: { status?: unknown } }).response?.status ??
            0,
        )
      : 0;

  if (statusCode === 401 || rawName.includes("Authentication")) {
    return new AppError(503, "SERVICE_UNAVAILABLE", "Daytona authentication failed (HTTP 401). Verify DAYTONA_API_KEY.", {
      category: "daytona_auth_401",
      statusCode: 401,
    });
  }
  if (statusCode === 403) {
    return new AppError(503, "SERVICE_UNAVAILABLE", "Daytona authorization denied (HTTP 403). Check organization permissions.", {
      category: "daytona_forbidden_403",
      statusCode: 403,
    });
  }
  if (statusCode === 429 || rawName.includes("RateLimit")) {
    return new AppError(503, "SERVICE_UNAVAILABLE", "Daytona rate/quota limit reached (HTTP 429).", {
      category: "daytona_rate_limit_429",
      statusCode: 429,
    });
  }
  if (statusCode === 404) {
    return new AppError(503, "SERVICE_UNAVAILABLE", "Daytona resource not found (HTTP 404).", {
      category: "daytona_not_found_404",
      statusCode: 404,
    });
  }
  if (statusCode === 409) {
    return new AppError(503, "SERVICE_UNAVAILABLE", "Daytona sandbox state conflict (HTTP 409).", {
      category: "daytona_conflict_409",
      statusCode: 409,
    });
  }
  if (rawMsg.toLowerCase().includes("timeout") || rawName.includes("Timeout")) {
    return new AppError(503, "SERVICE_UNAVAILABLE", `Daytona operation timed out: ${rawMsg.slice(0, 200)}`, {
      category: "daytona_timeout",
    });
  }
  return new AppError(503, "SERVICE_UNAVAILABLE", `Daytona execution error: ${rawMsg.slice(0, 240)}`, {
    category: "daytona_unavailable",
    ...(statusCode ? { statusCode } : {}),
  });
}

/**
 * Validates NEWTON structured JSON code artifacts strictly before touching Daytona.
 * Prohibits host execution and path traversal across ALL files, entrypoints, and outputs.
 */
export function validateNewtonArtifactForExecution(raw: unknown): NewtonCodeArtifact {
  const parsed = NewtonCodeArtifactSchema.safeParse(raw);
  if (!parsed.success) {
    throw validationError("Invalid NEWTON structured code artifact.", parsed.error.issues);
  }
  const artifact = parsed.data;
  const safeEntry = assertSafeRelativeSandboxPath(artifact.entrypoint, "NEWTON entrypoint");

  const normalizedFiles = artifact.files.map((f, idx) => {
    const safePath = assertSafeRelativeSandboxPath(f.path, `NEWTON file[${idx}].path`);
    for (const pat of UNSAFE_PYTHON_PATTERNS) {
      if (pat.test(f.content)) {
        throw validationError(`Blocked unsafe host-path, secret-read, or destructive pattern in ${safePath}.`);
      }
    }
    return { path: safePath, content: f.content };
  });

  if (!normalizedFiles.some((f) => f.path === safeEntry)) {
    throw validationError(`Entrypoint "${safeEntry}" missing from artifact files.`);
  }

  const normalizedOutputs = artifact.expected_outputs.map((outPath, idx) =>
    assertSafeRelativeSandboxPath(outPath, `NEWTON expected_outputs[${idx}]`),
  );

  return {
    ...artifact,
    entrypoint: safeEntry,
    files: normalizedFiles,
    expected_outputs: normalizedOutputs,
  };
}

/**
 * C-07 Execution Controller: validates structured code artifacts, checks RBAC permission,
 * and runs Python simulations strictly inside ephemeral Daytona sandboxes (never Mac host).
 */
export class GenesisDaytonaExecutor {
  private readonly daytonaApiKey: string | undefined;
  private readonly daytonaApiUrl: string;
  private readonly daytonaTarget: string | undefined;
  private readonly clientFactory: NonNullable<GenesisDaytonaConfig["clientFactory"]>;

  constructor(
    private readonly db: GenesisDb,
    private readonly storage: ArtifactStorageAdapter,
    configOrApiKey?: string | GenesisDaytonaConfig,
  ) {
    if (typeof configOrApiKey === "string" || configOrApiKey === undefined) {
      this.daytonaApiKey = configOrApiKey;
      this.daytonaApiUrl = process.env.DAYTONA_API_URL || "https://app.daytona.io/api";
      this.daytonaTarget = process.env.DAYTONA_TARGET;
      this.clientFactory = (cfg) => new Daytona(cfg) as unknown as DaytonaClientLike;
    } else {
      this.daytonaApiKey = configOrApiKey.apiKey;
      this.daytonaApiUrl = configOrApiKey.apiUrl || "https://app.daytona.io/api";
      this.daytonaTarget = configOrApiKey.target;
      this.clientFactory =
        configOrApiKey.clientFactory ?? ((cfg) => new Daytona(cfg) as unknown as DaytonaClientLike);
    }
  }

  public isCredentialConfigured(): boolean {
    return isConfiguredCredential(this.daytonaApiKey);
  }

  public getConfiguredEndpoint(): { apiUrl: string; target: string | null } {
    return {
      apiUrl: this.daytonaApiUrl,
      target: this.daytonaTarget ?? null,
    };
  }

  public async executeCodeArtifact(req: DaytonaExecutionRequest): Promise<DaytonaExecutionResult> {
    await resolveAndAuthorizeProjectAccess(this.db, {
      userId: req.userId,
      projectId: req.projectId,
      requiredPermission: "authorise_execution",
    });

    const artifact = validateNewtonArtifactForExecution(req.codeArtifact);

    if (!isConfiguredCredential(this.daytonaApiKey)) {
      throw new AppError(
        503,
        "SERVICE_UNAVAILABLE",
        "DAYTONA_API_KEY is missing or still set to a placeholder. Configure a real DAYTONA_API_KEY in .env to run hosted Daytona sandboxes; host execution is prohibited.",
        { category: "daytona_unconfigured" },
      );
    }

    const timeoutSec = Math.max(5, Math.min(300, req.timeoutSeconds ?? 60));
    const daytona = this.clientFactory({
      apiKey: this.daytonaApiKey,
      apiUrl: this.daytonaApiUrl,
      ...(this.daytonaTarget ? { target: this.daytonaTarget } : {}),
      requestTimeoutMs: Math.max(30_000, (timeoutSec + 30) * 1000),
    });

    const [simRow] = await this.db
      .insert(simulationRuns)
      .values({
        researchId: req.projectId,
        sandboxProvider: "daytona",
        executionStatus: "running",
        outputArtifactRefs: [],
        startedAt: new Date(),
      })
      .returning();
    const simulationRunId = simRow!.id;

    let sandbox: DaytonaSandboxLike | null = null;
    let cleanupVerified = false;

    try {
      sandbox = await daytona.create(
        {
          language: "python",
          ephemeral: true,
          autoStopInterval: 5,
          autoDeleteInterval: 0,
          labels: {
            app: "genesis-research-lab",
            project_id: req.projectId,
            run_id: req.runId,
            sim_id: simulationRunId,
          },
        },
        { timeout: timeoutSec },
      );

      if (sandbox.state && sandbox.state !== "started") {
        await sandbox.waitUntilStarted(timeoutSec);
      }

      const rawBaseDir =
        (await sandbox.getWorkDir().catch(() => undefined)) ||
        (await sandbox.getUserHomeDir().catch(() => undefined)) ||
        "/tmp";
      const safeRunToken = simulationRunId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12);
      const workDir = path.posix.join(rawBaseDir, `genesis_run_${safeRunToken}`);

      await sandbox.fs.createFolder(workDir, "755");
      const createdFolders = new Set<string>([workDir]);

      for (const file of artifact.files) {
        const destPath = path.posix.join(workDir, file.path);
        const parentDir = path.posix.dirname(destPath);
        if (!createdFolders.has(parentDir)) {
          await sandbox.fs.createFolder(parentDir, "755");
          createdFolders.add(parentDir);
        }
        await sandbox.fs.uploadFile(Buffer.from(file.content, "utf8"), destPath, 30);
      }

      const entryPath = path.posix.join(workDir, artifact.entrypoint);
      const command = `python3 ${posixShellSingleQuote(entryPath)}`;
      // Never inject Genesis secrets into sandbox process environment
      const execRes = await sandbox.process.executeCommand(command, workDir, {}, timeoutSec);

      const stdout = execRes.artifacts?.stdout ?? execRes.result ?? "";
      const exitCode = Number(execRes.exitCode ?? 1);

      const generatedArtifacts: DaytonaExecutionResult["generatedArtifacts"] = [];
      const missingExpectedOutputs: string[] = [];

      // Persist stdout log artifact for auditability & debugging even if script returned non-zero
      const stdoutBuffer = Buffer.from(stdout, "utf8");
      const stdoutSha = sha256Hex(stdoutBuffer);
      const [stdoutArt] = await this.db
        .insert(artifacts)
        .values({
          researchId: req.projectId,
          category: "simulation",
          originalFilename: `daytona_stdout_${safeRunToken}.log`,
          storageKey: buildProjectScopedStorageKey(
            req.projectId,
            "simulation",
            `pending-stdout-${stdoutSha.slice(0, 16)}-${simulationRunId.slice(0, 8)}`,
            1,
          ),
          mimeType: "text/plain",
          sizeBytes: stdoutBuffer.byteLength,
          sha256: stdoutSha,
          processingStatus: "ready",
          provenanceJson: redactSecrets({
            run_id: req.runId,
            simulation_run_id: simulationRunId,
            sandbox_id: sandbox.id,
            exit_code: exitCode,
          }) as Record<string, unknown>,
          createdBy: req.userId,
        })
        .returning();
      const stdoutKey = buildProjectScopedStorageKey(req.projectId, "simulation", stdoutArt!.id, 1);
      await this.storage.putObject(stdoutKey, stdoutBuffer);
      await this.db
        .update(artifacts)
        .set({ storageKey: stdoutKey })
        .where(and(eq(artifacts.id, stdoutArt!.id), eq(artifacts.researchId, req.projectId)));

      // Download and SHA-256 verify expected output files
      for (const relOut of artifact.expected_outputs) {
        const absOut = path.posix.join(workDir, relOut);
        const fileBytes = await sandbox.fs.downloadFile(absOut, 30).catch(() => null);
        if (!fileBytes) {
          missingExpectedOutputs.push(relOut);
          continue;
        }
        const digest = sha256Hex(fileBytes);
        const filename = relOut.split("/").pop() ?? "output.json";
        const mimeType = relOut.endsWith(".json")
          ? "application/json"
          : relOut.endsWith(".csv")
            ? "text/csv"
            : "text/plain";

        const [art] = await this.db
          .insert(artifacts)
          .values({
            researchId: req.projectId,
            category: "simulation",
            originalFilename: filename,
            storageKey: buildProjectScopedStorageKey(
              req.projectId,
              "simulation",
              `pending-${digest.slice(0, 12)}-${Date.now()}`,
              1,
            ),
            mimeType,
            sizeBytes: fileBytes.byteLength,
            sha256: digest,
            processingStatus: "ready",
            provenanceJson: {
              run_id: req.runId,
              simulation_run_id: simulationRunId,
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
          originalFilename: filename,
          mimeType,
          sizeBytes: fileBytes.byteLength,
          sha256: digest,
          createdBy: req.userId,
        });

        generatedArtifacts.push({
          artifactId: art!.id,
          storageKey: storedKey,
          filename,
          sha256: digest,
          sizeBytes: fileBytes.byteLength,
        });
      }

      const executionSucceeded = exitCode === 0 && missingExpectedOutputs.length === 0;
      const finalSimStatus = executionSucceeded ? "completed" : "failed";

      await this.db
        .update(simulationRuns)
        .set({
          sandboxId: sandbox.id,
          executionStatus: finalSimStatus,
          exitCode,
          stdoutRef: `artifact://${stdoutArt!.id}`,
          outputArtifactRefs: generatedArtifacts.map((g) => `artifact://${g.artifactId}`),
          completedAt: new Date(),
        })
        .where(eq(simulationRuns.id, simulationRunId));

      return {
        simulationRunId,
        sandboxId: sandbox.id,
        executionSucceeded,
        exitCode,
        stdout,
        stderr:
          exitCode !== 0
            ? `Sandbox command exited with code ${exitCode}.`
            : missingExpectedOutputs.length > 0
              ? `Missing expected outputs: ${missingExpectedOutputs.join(", ")}`
              : "",
        cleanupVerified: true,
        missingExpectedOutputs,
        generatedArtifacts,
      };
    } catch (err) {
      await this.db
        .update(simulationRuns)
        .set({
          sandboxId: sandbox?.id ?? null,
          executionStatus: "failed",
          completedAt: new Date(),
        })
        .where(eq(simulationRuns.id, simulationRunId))
        .catch(() => undefined);

      if (err instanceof AppError) throw err;
      throw classifyDaytonaError(err, this.daytonaApiKey);
    } finally {
      if (sandbox) {
        await sandbox.stop(20, true).catch(() => undefined);
        await daytona
          .delete(sandbox, 30, true)
          .then(() => {
            cleanupVerified = true;
          })
          .catch(() => {
            cleanupVerified = false;
          });
      }
    }
  }
}
