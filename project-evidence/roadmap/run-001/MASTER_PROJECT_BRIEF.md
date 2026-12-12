# Genesis Research Lab — Master Project Brief

**Document ID:** `ROADMAP-RUN-001 / MASTER_PROJECT_BRIEF`  
**Status:** Planning Baseline (Pre-Stage 1)  
**Workspace Root:** `/Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab`  
**Baseline Evidence:** [Process 0 Report](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/docs/process-0/PROCESS_0_CAPABILITY_REPORT.md), [Process 0.5 Report](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/REPORT.md)

---

## 1. Vision & Product Identity

Genesis Research Lab is a general-purpose, multi-user **Autonomous Scientific Research Platform** built local-first for macOS development and architected for multi-researcher deployment.

- **Domain Independence:** The platform must never hardcode domain assumptions, schemas, or workflows to a single scientific field. **Solar thermal collector research** will serve strictly as the Stage 7 end-to-end demonstration case; the underlying platform must generalize across physics, engineering, chemistry, biology, economics, computer science, and interdisciplinary research.
- **Core Capabilities:** Literature discovery, research planning, evidence collection and verification, hypothesis evaluation, research-gap identification, experimental methodology design, scientific simulations, Python code generation and isolated execution, numerical and statistical analysis, independent scientific validation, and publication-grade deliverable generation.

---

## 2. End-to-End Researcher Workflow

1. **Account & Workspace Entry:** A researcher authenticates (Better Auth), views accessible projects on the Dashboard / My Research workspace, or creates/discovers a project. Discoverable projects never leak private contents before access approval.
2. **Project Definition & Material Ingestion:** The project owner/researcher defines:
   - Research objective.
   - Source materials and references (PDF, DOC/DOCX, Excel/CSV datasets, images/diagrams/figures, websites/URLs, YouTube transcripts, English-only audio instructions; max **50 MB per file**, no arbitrary file-count cap).
   - Research constraints and assumptions.
   - Desired outcomes and specific deliverable requirements.
3. **Structured Planning & Mandatory Human Gate:** Genesis (backed by GENESIS and specialist agents) analyzes the objective and ingested provenance, producing a structured **Research Plan**. **Human approval is mandatory before autonomous execution begins.**
4. **Coordinated Autonomous Execution:** Upon approval, the backend orchestrator coordinates the seven specialist agents sequentially through the Global Inference Scheduler:
   - **ATLAS** discovers and verifies literature/citations.
   - **HYPATIA** evaluates hypotheses, weighs evidence, and identifies research gaps.
   - **ARCHIMEDES** specifies experimental methodology and simulation designs.
   - **NEWTON** authors Python simulation artifacts executed strictly inside **Daytona** sandboxes (never on the host).
   - **GAUSS** performs numerical/statistical validation using **Python Scientific Services (FastAPI)** and/or Daytona.
   - **DA VINCI** synthesizes citations, provenance, figures, and final research deliverables.
   - **GENESIS** governs routing, loopbacks (returning to earlier stages when gaps/failures arise), and recovery.
5. **Interactive Human-in-the-Loop Pauses:** Whenever human judgement, missing information, or sensitive tool/methodology approval is required, the workflow persists a checkpoint, pauses (`paused` state), emits an SSE prompt, and resumes deterministically from the saved checkpoint after authorized user input.
6. **Persistent Audit & Collaboration:** Every event is persisted to PostgreSQL before SSE streaming so disconnected clients reconnect cleanly, and all team actions obey backend-enforced project roles (`Owner`, `Administrator`, `Researcher`, `Viewer`, plus explicit plan/methodology approval privileges).

---

## 3. Consolidated Technology Stack & Verified Baseline

All stack choices below were verified in [Process 0.5](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/REPORT.md):

| Layer | Technology Selection | Verified Baseline Version |
| :--- | :--- | :--- |
| Frontend | Next.js, React, TypeScript, Tailwind CSS, shadcn/ui | Next.js `16.5.1`, React `19.3.1`, TypeScript `7.0.2` (ESM) |
| Backend API | Node.js, TypeScript, Hono, Better Auth, Drizzle ORM, Zod | Node `26.9.0` (`>=22.14.0` pinned), Hono `5.0.1`, Better Auth `1.7.30`, Drizzle `0.45.4`, Zod `4.6.7` |
| Database | PostgreSQL + `pgvector` | PostgreSQL `17.12` + `pgvector 1.0.0` (`1024`-dim vectors) |
| Queue & Realtime | Redis + BullMQ + Server-Sent Events | Redis `7-alpine`, BullMQ `concurrency: 1` |
| Agent Runtime | TrueForge Hosted Mode + TypeScript SDK | `@truefoundry/trueforge@0.189.0`, `@truefoundry/trueforge-sdk@0.189.0` |
| Local Inference | Ollama (`http://localhost:11434` / `host.docker.internal:11434`) | Ollama `0.40.16` |
| Scientific Services | Python (`uv`), FastAPI, NumPy, Pandas, SciPy, SymPy, Matplotlib | Python `3.12.13`, FastAPI `0.167.0`, NumPy `2.5.5`, Pandas `3.1.2`, SciPy `1.18.1`, SymPy `1.14.0` |
| Code Sandbox | Daytona (configured in TrueForge & `@daytona/sdk`) | `trueforge-sandbox-env` (`ready`, Python `3.13.15` container) |
| Research Connectors | Built-in Parallel Web Search, DeepWiki, Exa, Genesis MCP, Academic MCP | Parallel `web_search` + DeepWiki (`3` tools) + Exa (`2` tools) verified |

---

## 4. Non-Negotiable Architectural Principles

1. **Single Global Local Inference Slot:** Only **one** local model inference (Qwen, Gemma, `qwen3-embedding:0.6b`, audio transcription, or any future local model) may execute at any instant across the entire platform. TrueForge `dynamic_sub_agents` must be explicitly set to `{ enabled: false }` on all seven agents, and all inference requests must pass through a single BullMQ `concurrency: 1` scheduler.
2. **NEWTON Structured-Artifact + Daytona Isolation:** Because `qwen2.5-coder:7b` scored `0/5` on native tool calling (`0/5` Ollama native, `0/5` OpenAI-compat, `0/5` TrueForge), NEWTON generates Zod-validated `python_simulation` JSON artifacts executed by the Genesis execution controller inside Daytona using absolute paths (`/tmp/...` or `/opt/tf/artifacts/...`). Zero generated code ever runs on the Mac host.
3. **Persisted Checkpoints Before Streaming:** Every state transition and workflow event is written to PostgreSQL *before* SSE dispatch so reconnects and failure recoveries never lose state.
4. **Backend-Enforced Zero-Trust Security:** The browser communicates **only** with Next.js / Genesis Backend API — never directly with TrueForge, Ollama, PostgreSQL, Redis, or Daytona. Private user uploads never leak into the Universal Knowledge Database.
5. **Strict Stage-Gated Delivery:** Work proceeds only under explicit owner authorization per stage (Stages 1 through 7), with reproducible evidence stored under `project-evidence/`.
