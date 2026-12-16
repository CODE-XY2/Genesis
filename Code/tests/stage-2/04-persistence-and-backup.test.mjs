import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { eq } from "drizzle-orm";
import {
  artifacts,
  authUser,
  createDbClient,
  projects,
  runGenesisMigrations,
} from "../../packages/database/dist/index.js";
import { sha256Hex } from "../../packages/shared/dist/index.js";
import { loadWorkspaceEnvIfNeeded } from "../../apps/api/dist/config/env.js";
import { LocalFilesystemStorageAdapter } from "../../apps/api/dist/storage/local-adapter.js";

const { Pool } = pg;
loadWorkspaceEnvIfNeeded();

function replaceDbInUrl(urlString, targetDb) {
  const u = new URL(urlString);
  u.pathname = `/${targetDb}`;
  return u.toString();
}

test("RESTORE-01: pg_dump + restore & container restart preserve schema, artifacts, and storage integrity", async () => {
  const baseUrl = process.env.DATABASE_URL;
  assert.ok(baseUrl);
  const pool = new Pool({ connectionString: baseUrl });
  const db = createDbClient(pool);
  await runGenesisMigrations(pool);

  const tmpStorage = await fs.mkdtemp(path.join(os.tmpdir(), "genesis-restore-storage-"));
  const dumpFile = path.join(tmpStorage, "genesis_backup.sql");
  const uid = `rst_${crypto.randomBytes(5).toString("hex")}`;
  const adminPool = new Pool({ connectionString: replaceDbInUrl(baseUrl, "postgres") });
  const restoreDbName = `genesis_restore_${crypto.randomBytes(4).toString("hex")}`;

  let createdProjectId = null;

  try {
    await db.insert(authUser).values({
      id: uid,
      name: "Backup Tester",
      email: `${uid}@example.test`,
    });
    const [proj] = await db
      .insert(projects)
      .values({ title: "Backup Persistence Project", objective: "RESTORE-01", ownerUserId: uid })
      .returning();
    createdProjectId = proj.id;

    const payload = Buffer.from("time,temp\n0,300.5\n1,305.2\n", "utf8");
    const adapter = new LocalFilesystemStorageAdapter(tmpStorage);
    const key = `projects/${proj.id}/dataset/${crypto.randomUUID()}/v1`;
    const stored = await adapter.putObject(key, payload);

    const [art] = await db
      .insert(artifacts)
      .values({
        researchId: proj.id,
        createdBy: uid,
        category: "dataset",
        originalFilename: "sample.csv",
        mimeType: "text/csv",
        sizeBytes: stored.sizeBytes,
        sha256: stored.sha256,
        storageKey: stored.storageKey,
      })
      .returning();

    // Restart genesis_postgres & genesis_redis containers to verify persistent volume survival
    execFileSync(
      "docker",
      ["compose", "--env-file", ".env", "-f", "infra/docker/docker-compose.yml", "restart", "postgres", "redis"],
      { stdio: "ignore" },
    );

    // Wait briefly until postgres accepts connections again
    for (let i = 0; i < 30; i += 1) {
      try {
        await pool.query("SELECT 1");
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 300));
      }
    }

    const postRestartArt = await db.select().from(artifacts).where(eq(artifacts.id, art.id));
    assert.equal(postRestartArt.length, 1);
    assert.equal(postRestartArt[0].sha256, sha256Hex(payload));

    // Perform pg_dump from genesis_postgres and restore into empty database restoreDbName
    const dumpSql = execFileSync(
      "docker",
      ["exec", "genesis_postgres", "pg_dump", "-U", "genesis", "-d", "genesis_app", "--no-owner", "--no-privileges"],
      { encoding: "utf8", maxBuffer: 25 * 1024 * 1024 },
    );
    await fs.writeFile(dumpFile, dumpSql, "utf8");

    await adminPool.query(`CREATE DATABASE ${restoreDbName}`);
    execFileSync(
      "docker",
      ["exec", "-i", "genesis_postgres", "psql", "-v", "ON_ERROR_STOP=1", "-U", "genesis", "-d", restoreDbName],
      { input: dumpSql, stdio: ["pipe", "ignore", "pipe"] },
    );

    const restoredPool = new Pool({ connectionString: replaceDbInUrl(baseUrl, restoreDbName) });
    try {
      const checkRow = await restoredPool.query(
        `SELECT sha256, storage_key FROM research.artifacts WHERE id = $1::uuid`,
        [art.id],
      );
      assert.equal(checkRow.rows.length, 1);
      assert.equal(checkRow.rows[0].sha256, sha256Hex(payload));

      // Verify restored metadata still matches file bytes in storage adapter
      const diskBytes = await adapter.readObject(checkRow.rows[0].storage_key);
      assert.equal(sha256Hex(diskBytes), checkRow.rows[0].sha256);
    } finally {
      await restoredPool.end();
    }
  } finally {
    if (createdProjectId) {
      await db.delete(projects).where(eq(projects.id, createdProjectId)).catch(() => undefined);
    }
    await db.delete(authUser).where(eq(authUser.id, uid)).catch(() => undefined);
    await pool.end();
    await adminPool.query(`DROP DATABASE IF EXISTS ${restoreDbName} WITH (FORCE)`).catch(() => undefined);
    await adminPool.end();
    await fs.rm(tmpStorage, { recursive: true, force: true });
  }
});
