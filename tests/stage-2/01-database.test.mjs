import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { eq, sql } from "drizzle-orm";
import {
  auditEvents,
  authUser,
  checkPostgresConnectivity,
  createDbClient,
  getMigrationStatus,
  memoryEmbeddingProfiles,
  memoryEmbeddings,
  memoryItems,
  projectMemberships,
  projects,
  runGenesisMigrations,
} from "../../packages/database/dist/index.js";
import { loadWorkspaceEnvIfNeeded } from "../../apps/api/dist/config/env.js";

const { Pool } = pg;
loadWorkspaceEnvIfNeeded();

function replaceDbInUrl(urlString, targetDb) {
  const u = new URL(urlString);
  u.pathname = `/${targetDb}`;
  return u.toString();
}

test("DB-01: empty test DB migrates cleanly from zero across strictly 6 schemas & preserves trueforge", async () => {
  const baseUrl = process.env.DATABASE_URL;
  assert.ok(baseUrl, "DATABASE_URL must be configured");
  const adminPool = new Pool({ connectionString: replaceDbInUrl(baseUrl, "postgres") });
  const tempDbName = `genesis_db01_${crypto.randomBytes(4).toString("hex")}`;

  await adminPool.query(`CREATE DATABASE ${tempDbName}`);
  const testPool = new Pool({ connectionString: replaceDbInUrl(baseUrl, tempDbName) });

  const tfPool = new Pool({ connectionString: replaceDbInUrl(baseUrl, "trueforge") });
  try {
    const tfBefore = await tfPool.query(
      `SELECT count(*)::int AS cnt FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')`,
    );

    const res1 = await runGenesisMigrations(testPool);
    assert.ok(res1.migrationCount >= 11, `Expected at least 11 forward-only migrations, got ${res1.migrationCount}`);
    assert.deepEqual(res1.schemasVerified, [
      "audit",
      "auth",
      "collaboration",
      "knowledge",
      "orchestration",
      "research",
    ]);

    // Verify no 7th `app` schema exists
    const status = await getMigrationStatus(testPool);
    assert.equal(status.migrationsApplied, res1.migrationCount);
    assert.equal(status.schemas.includes("app"), false);

    // Verify idempotent re-run
    const res2 = await runGenesisMigrations(testPool);
    assert.equal(res2.migrationCount, res1.migrationCount);

    // Verify pgvector 1.0.0 present
    const pgStat = await checkPostgresConnectivity(testPool);
    assert.equal(pgStat.ok, true);
    assert.ok(pgStat.pgvectorVersion);

    // Verify trueforge DB remains untouched and holds zero Genesis schemas
    const tfTables = await tfPool.query(
      `SELECT count(*)::int AS cnt FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')`,
    );
    assert.equal(tfTables.rows[0].cnt, tfBefore.rows[0].cnt);
    const tfGenesisSchemas = await tfPool.query(
      `SELECT schema_name FROM information_schema.schemata WHERE schema_name IN ('auth','research','collaboration','knowledge','orchestration','audit')`,
    );
    assert.equal(tfGenesisSchemas.rows.length, 0);
  } finally {
    await tfPool.end();
    await testPool.end();
    await adminPool.query(`DROP DATABASE IF EXISTS ${tempDbName} WITH (FORCE)`);
    await adminPool.end();
  }
});

test("DB-01b: invalid migration fails explicitly and rolls back atomically", async () => {
  const baseUrl = process.env.DATABASE_URL;
  const adminPool = new Pool({ connectionString: replaceDbInUrl(baseUrl, "postgres") });
  const tempDbName = `genesis_dbfail_${crypto.randomBytes(4).toString("hex")}`;
  const tmpMigDir = await fs.mkdtemp(path.join(os.tmpdir(), "genesis-bad-mig-"));

  await adminPool.query(`CREATE DATABASE ${tempDbName}`);
  const testPool = new Pool({ connectionString: replaceDbInUrl(baseUrl, tempDbName) });

  try {
    await fs.mkdir(path.join(tmpMigDir, "meta"), { recursive: true });
    await fs.writeFile(
      path.join(tmpMigDir, "0001_broken.sql"),
      "CREATE SCHEMA broken_schema; SELECT * FROM nonexistent_table_xyz;",
    );
    await fs.writeFile(
      path.join(tmpMigDir, "meta/_journal.json"),
      JSON.stringify({
        version: "7",
        dialect: "postgresql",
        entries: [{ idx: 0, version: "7", when: 1765500001000, tag: "0001_broken", breakpoints: false }],
      }),
    );

    await assert.rejects(async () => {
      await runGenesisMigrations(testPool, tmpMigDir);
    });

    const schemaCheck = await testPool.query(
      `SELECT count(*)::int AS cnt FROM information_schema.schemata WHERE schema_name = 'broken_schema'`,
    );
    assert.equal(schemaCheck.rows[0].cnt, 0, "Failed migration must roll back schema creation");
  } finally {
    await testPool.end();
    await adminPool.query(`DROP DATABASE IF EXISTS ${tempDbName} WITH (FORCE)`);
    await adminPool.end();
    await fs.rm(tmpMigDir, { recursive: true, force: true });
  }
});

test("DB-02: transactions, rollback, unique single-owner constraint, and append-only audit role", async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = createDbClient(pool);
  const uid = `usr_${crypto.randomBytes(6).toString("hex")}`;
  const uid2 = `usr2_${crypto.randomBytes(6).toString("hex")}`;

  try {
    await db.insert(authUser).values([
      { id: uid, name: "DB Test User 1", email: `${uid}@example.test` },
      { id: uid2, name: "DB Test User 2", email: `${uid2}@example.test` },
    ]);

    // Rollback leaves no persisted project
    const rollbackProjectId = crypto.randomUUID();
    await assert.rejects(async () => {
      await db.transaction(async (tx) => {
        await tx.insert(projects).values({
          id: rollbackProjectId,
          title: "Should Rollback",
          objective: "Test rollback",
          ownerUserId: uid,
        });
        throw new Error("intentional-rollback");
      });
    });

    const foundAfterRollback = await db
      .select()
      .from(projects)
      .where(eq(projects.id, rollbackProjectId));
    assert.equal(foundAfterRollback.length, 0);

    // Partial unique index prevents two active owners on same project
    const [proj] = await db
      .insert(projects)
      .values({ title: "Single Owner Test", objective: "Verify constraint", ownerUserId: uid })
      .returning();

    await db.insert(projectMemberships).values({
      projectId: proj.id,
      userId: uid,
      role: "owner",
      status: "active",
    });

    await assert.rejects(async () => {
      await db.insert(projectMemberships).values({
        projectId: proj.id,
        userId: uid2,
        role: "owner",
        status: "active",
      });
    });

    // Append-only audit table blocks UPDATE/DELETE for runtime role
    const [auditRow] = await db
      .insert(auditEvents)
      .values({
        actorUserId: uid,
        projectId: proj.id,
        category: "system",
        action: "db02.probe",
        decision: "info",
      })
      .returning();

    await assert.rejects(async () => {
      await db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL ROLE genesis_runtime`);
        await tx.execute(
          sql`UPDATE audit.audit_events SET action = 'tampered' WHERE id = ${auditRow.id}::uuid`,
        );
      });
    });

    await db.delete(projects).where(eq(projects.id, proj.id));
  } finally {
    await db.delete(authUser).where(eq(authUser.id, uid)).catch(() => undefined);
    await db.delete(authUser).where(eq(authUser.id, uid2)).catch(() => undefined);
    await pool.end();
  }
});

test("DB-03: live Ollama 1024-dim embedding verification and pgvector insert/similarity search", async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = createDbClient(pool);
  const uid = `emb_${crypto.randomBytes(6).toString("hex")}`;

  // Fetch real embedding vector from local Ollama qwen3-embedding:0.6b
  const embedRes = await fetch("http://127.0.0.1:11434/api/embed", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: "qwen3-embedding:0.6b",
      input: ["Solar thermal parabolic trough heat transfer fluid", "Quantum compiler verification"],
    }),
  });
  assert.equal(embedRes.status, 200);
  const embedJson = await embedRes.json();
  assert.equal(embedJson.embeddings.length, 2);
  assert.equal(embedJson.embeddings[0].length, 1024);

  const [v1, v2] = embedJson.embeddings;

  try {
    await db.insert(authUser).values({
      id: uid,
      name: "Embedding Tester",
      email: `${uid}@example.test`,
    });
    const [proj] = await db
      .insert(projects)
      .values({ title: "Vector Search Project", objective: "DB-03 test", ownerUserId: uid })
      .returning();

    const [profile] = await db
      .select()
      .from(memoryEmbeddingProfiles)
      .where(eq(memoryEmbeddingProfiles.modelTag, "qwen3-embedding:0.6b"))
      .limit(1);
    assert.ok(profile, "Seeded 1024-d profile must exist");
    assert.equal(profile.dimension, 1024);

    const [m1, m2] = await db
      .insert(memoryItems)
      .values([
        {
          ownerUserId: uid,
          researchId: proj.id,
          category: "research",
          content: "Solar thermal parabolic trough heat transfer fluid",
          summary: "Solar thermal note",
        },
        {
          ownerUserId: uid,
          researchId: proj.id,
          category: "research",
          content: "Quantum compiler verification",
          summary: "Quantum compiler note",
        },
      ])
      .returning();

    await db.insert(memoryEmbeddings).values([
      { memoryId: m1.id, embeddingProfileId: profile.id, embedding: v1 },
      { memoryId: m2.id, embeddingProfileId: profile.id, embedding: v2 },
    ]);

    const queryLiteral = `[${v1.join(",")}]`;
    const ranked = await pool.query(
      `SELECT memory_id, (embedding <=> $1::vector) AS cosine_dist
       FROM orchestration.memory_embeddings
       WHERE memory_id IN ($2::uuid, $3::uuid)
       ORDER BY cosine_dist ASC`,
      [queryLiteral, m1.id, m2.id],
    );

    assert.equal(ranked.rows.length, 2);
    assert.equal(ranked.rows[0].memory_id, m1.id);
    assert.ok(Number(ranked.rows[0].cosine_dist) < Number(ranked.rows[1].cosine_dist));

    await db.delete(projects).where(eq(projects.id, proj.id));
  } finally {
    await db.delete(authUser).where(eq(authUser.id, uid)).catch(() => undefined);
    await pool.end();
  }
});
