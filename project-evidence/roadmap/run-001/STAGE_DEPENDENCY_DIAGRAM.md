# Genesis Research Lab — Stage Dependency Diagram

**Document ID:** `ROADMAP-RUN-001 / STAGE_DEPENDENCY_DIAGRAM`

---

## 1. Stage-to-Stage & Owner-Input Dependency Graph

```mermaid
flowchart TD
    P0["Process 0 & 0.5 (Completed: CONDITIONAL GO)"] --> S1["Stage 1: Project Foundation (Monorepo, Git, TS/Python/Docker Baseline)"]
    S1 --> S2["Stage 2: Database & Backend (7 PG Schemas, Better Auth, RBAC, BullMQ, SSE)"]

    PDF["Owner Input: 20-Page Frontend Spec PDF"] --> S3["Stage 3: Frontend Implementation (Next.js 16 App + Real API/SSE Wiring)"]
    S2 --> S3

    SECRETS["Owner Input: Hosted TrueForge & Provider Secrets"] --> S4["Stage 4: TrueForge Hosted + Local AI (7 Agents, Genesis MCP, Global Queue)"]
    S2 --> S4

    WHISPER["Owner Input: Audio Transcription Engine Choice"] --> S5["Stage 5: Ingestion & External Connections (Extractors, Embeddings, Academic MCP)"]
    S2 --> S5
    S4 --> S5

    S3 --> S6["Stage 6: Genesis Orchestration & Autonomous Research (State Machine, Daytona Controller, Approvals)"]
    S4 --> S6
    S5 --> S6

    DEMO["Owner Input: Solar Thermal Demo Seed (Optional/Seed)"] --> S7["Stage 7: Complete Integration, Security, Browser & E2E Demonstration"]
    S6 --> S7
```

---

## 2. Critical Path & Parallelism Notes

- **Sequential Backbone (`P0.5 -> S1 -> S2 -> S4 -> S5 -> S6 -> S7`):** Stage 2 establishes the database, authentication, RBAC, storage, and BullMQ infrastructure needed by every subsequent stage.
- **Stage 3 vs. Stage 4 Independence:** Once **Stage 2** is approved, **Stage 3 (Frontend)** and **Stage 4 (TrueForge & Local AI)** are logically decoupled — Stage 3 depends on Stage 2 + the **20-page UI PDF**, whereas Stage 4 depends on Stage 2 + **Hosted TrueForge secrets** (allowing either Stage 3 or Stage 4 to proceed first if one owner input arrives earlier, provided Stage 3 precedes Stage 6 end-to-end UI wiring).
- **Stage 6 Convergence:** Stage 6 requires **Stage 3** (3-panel workspace & approval UI), **Stage 4** (7 agents, Genesis MCP, Global Inference Scheduler), and **Stage 5** (ingested `pgvector` knowledge, Academic MCP).

---

## 3. Capability Activation Across Stages

```mermaid
flowchart LR
    S1["Stage 1: Repo & Tooling"] --> S2["Stage 2: Auth, RBAC, PG/Redis, SSE"]
    S2 --> S3["Stage 3: Complete UI"]
    S2 --> S4["Stage 4: 7 Agents & Genesis MCP"]
    S4 --> S5["Stage 5: Multimodal Ingestion & Academic MCP"]
    S3 --> S6["Stage 6: Autonomous Research & Daytona"]
    S5 --> S6
    S6 --> S7["Stage 7: Full E2E & Solar Thermal Demo"]
```
