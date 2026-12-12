# Genesis Research Lab — Reference Document Requirements

**Document ID:** `ROADMAP-RUN-001 / REFERENCE_DOCUMENT_REQUIREMENTS`

---

## 1. Documents Already Available in Workspace

| Document / Artifact | Location | Consumed By |
| :--- | :--- | :--- |
| Process 0 Capability Audit Report | [PROCESS_0_CAPABILITY_REPORT.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/docs/process-0/PROCESS_0_CAPABILITY_REPORT.md) | All Stages (baseline tool/model/skill/MCP inventory) |
| TrueForge `0.189.0` OpenAPI `3.1.0` Spec & Key Schemas | [openapi.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/openapi.json), [openapi-key-schemas.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/openapi-key-schemas.json) | Stage 2, Stage 4, Stage 6 |
| TrueForge 6 Enabled Skills Snapshot | [skills-contents.json](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0/logs/skills-contents.json) | Stage 4 |
| Process 0.5 Pre-Implementation Readiness Report | [pre-implementation-readiness/run-001/REPORT.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/REPORT.md) | Stages 1–7 |
| System Architecture Consistency Audit | [01-architecture-audit.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/architecture-review/01-architecture-audit.md) | Stages 1–7 |
| Process 0 & 0.5 Failures and Fixes Record | [01-failures-and-fixes.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/failures-and-fixes/01-failures-and-fixes.md) | Stages 1, 4, 6 |

---

## 2. Stage-by-Stage Reference Material Plan

| Stage | Required / Expected Owner Reference Material | Current Workspace Status | Impact if Missing |
| :--- | :--- | :--- | :--- |
| **Stage 1: Project Foundation** | Master Project Brief + Stage 1 authorisation boundaries | **Available** | None — ready when authorised |
| **Stage 2: Database & Backend** | Master Project Brief + Stage 2 authorisation; any specific auth/RBAC policy rules beyond Owner/Admin/Researcher/Viewer + explicit approval grants | **Baseline Available** | None for core schema/API; any bespoke fields should be supplied with Stage 2 authorisation |
| **Stage 3: Frontend Implementation** | **20-page Genesis Research Lab Frontend Specification PDF** (+ brand/icon assets if referenced) | **NOT YET SUPPLIED** | **Hard blocker for Stage 3** — Antigravity must not invent or redesign the UI |
| **Stage 4: TrueForge & Local AI** | Stage 4 authorisation + hosted TrueForge secrets + detailed system prompts, tool permissions, skills, and I/O schemas for the 7 agents (if owner-supplied, else refined collaboratively) | **Partial** (7 agent names, models & baseline connections known; detailed prompt specs expected at Stage 4) | Detailed prompts/schemas needed before locking final 7-agent manifests |
| **Stage 5: Ingestion & External Connections** | Stage 5 authorisation + English Whisper engine confirmation + Academic MCP target sources / optional `github` & `linear` decision | **Partial** | Audio transcription choice needed before Stage 5 audio task |
| **Stage 6: Orchestration & Autonomous Research** | Stage 6 authorisation + research plan / deliverable rubric or report template PDF (if any) | **Partial** | Can proceed using structured engineering schemas unless owner supplies specific report template PDFs |
| **Stage 7: Integration, Testing & Demo** | Stage 7 authorisation + **Solar Thermal Collector demonstration prompt / seed papers or datasets** (if owner has preferred test inputs) | **NOT YET SUPPLIED** | Antigravity can prepare a neutral demonstration test or use owner-supplied solar thermal materials |
