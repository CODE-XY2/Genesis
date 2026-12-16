# Redis 7 Logical Partitioning

- **DB 0 (`redis://127.0.0.1:6379/0`):** Genesis BullMQ queues (`global-inference-queue` with `concurrency: 1`, `ingestion-preprocess-queue`) and post-commit SSE Pub/Sub notifications.
- **DB 1 (`redis://127.0.0.1:6379/1`):** TrueForge `0.189.0` distributed request-reply and SSE stream peering.

Never run `FLUSHALL` against shared Redis. PostgreSQL remains the durable source of truth.
