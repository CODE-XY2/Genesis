# Database Migrations Boundary (Stage 2+)

No migrations are implemented in Stage 1.

When Stage 2 begins, Drizzle migrations for `genesis_app` will follow this dependency order across the **six approved logical schemas** (`auth`, `research`, `collaboration`, `knowledge`, `orchestration`, `audit`):

1. `001` — Extensions (`pgvector` after verifying actual `qwen3-embedding:0.6b` vector dimension) & schemas (`auth`, `research`, `collaboration`, `knowledge`, `orchestration`, `audit`).
2. `002` — Better Auth tables (`auth`) + user profile fields.
3. `003` — Research projects, memberships, roles, overrides, access requests, invitations (`research`, `collaboration`).
4. `004` — Artifacts, versions, inputs, sources, source verification, content chunks, evidence links (`research`).
5. `005` — Master Research Plans, hypotheses, gaps, datasets, simulation specs/runs, calculations, analyses, validations, reports (`research`).
6. `006` — Agent registry, workflow runs/steps/invocations, checkpoints, human interactions, project events/outbox, runtime leases (`orchestration`).
7. `007` — Conversation threads/messages and Genesis Native Memory tables (`orchestration` / `knowledge`).
8. `008` — Universal Knowledge tables and security/approval audit logs (`knowledge`, `audit`).
9. `009` — Vector/query indexes, unique constraints, and Row-Level Security policies.

Note: TrueForge's `trueforge` database/schema is managed solely by TrueForge's own Kysely migrations.
