# Genesis Research Lab — Stage 2 Database & Backend Operations Guide

## 1. Local Infrastructure Start / Stop

```bash
# Start PostgreSQL 17 (pgvector) and Redis 7 on loopback (127.0.0.1)
docker compose --env-file .env -f infra/docker/docker-compose.yml up -d --wait

# Apply all ordered Drizzle migrations + reference seeds idempotently
npm run db:migrate

# Check applied migrations and schemas
npm run db:status

# Start backend API (:3001) and Python scientific service (:8001)
npm run start -w @genesis/api
services/scientific/.venv/bin/uvicorn genesis_scientific.app:app --host 127.0.0.1 --port 8001

# Stop local Docker infrastructure (preserving volumes)
docker compose --env-file .env -f infra/docker/docker-compose.yml stop
```

## 2. Database Migration & Rollback Strategy

- **Application Database:** `genesis_app` (separated from TrueForge's `trueforge` DB).
- **Logical Schemas:** Strictly `auth`, `collaboration`, `knowledge`, `orchestration`, `research`, `audit` (no `app` schema).
- **Ordered Migrations (`infra/database/migrations/`):** `0001` through `0009` applied inside Drizzle's transaction runner (`drizzle.__drizzle_migrations`).
- **Forward-Fix / Rollback Policy:** Never drop shared volumes or mutate already-applied migration files. Correct production schema drift via forward-fix additive migrations (`0010+`), or restore from a `pg_dump` snapshot taken prior to migration.

## 3. Transactional Outbox Retention & SSE Replay

- State changes and project events are persisted together inside a single PostgreSQL transaction into `orchestration.project_events` and `orchestration.outbox_records`.
- `OutboxRelay` dispatches pending outbox rows over Redis Pub/Sub and marks `outbox_records.status = 'dispatched'`.
- Dispatched outbox rows can be purged on a rolling retention window (`OUTBOX_RETENTION_HOURS=168`) via `outbox.purgeDispatchedOlderThan(...)` while `orchestration.project_events` preserves durable `Last-Event-ID` (`seq_no`) history for SSE reconnect replay.

## 4. Backup & Restore Verification

```bash
# Backup PostgreSQL metadata & project data
docker exec genesis_postgres pg_dump -U genesis -d genesis_app --no-owner --no-privileges > backup.sql

# Archive local object storage consistently with backup.sql
tar -czf storage-backup.tar.gz data/storage
```
