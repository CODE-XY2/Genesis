# Genesis Research Lab — Development Control and Reporting Protocol

**Document ID:** `ROADMAP-RUN-001 / DEVELOPMENT_CONTROL_AND_REPORTING_PROTOCOL`  
**Status:** Mandatory Governance Standard

---

## 1. Stage-Based Authorisation Protocol (Mandatory)

Antigravity operates strictly under explicit stage-based authorisation from the project owner:

1. **Before any stage begins, the owner specifies:**
   - Stage number (`Stage 1` through `Stage 7`).
   - Task starting boundary.
   - Exact work authorised.
   - Task ending boundary.
   - Relevant reference PDFs or specifications.
   - Any additional constraints.
2. **Strict Boundary Enforcement:**
   - Never infer permission to start the next stage, even when work appears logically sequential or finishes early.
   - If an authorised task requires a missing dependency from another stage or an unprovided reference PDF, **stop, report the dependency gap, and request clarification** rather than expanding scope.
3. **Stage Completion Handoff:**
   - Stop at the ending boundary.
   - Generate the run's `REPORT.md` and supporting evidence artifacts under `project-evidence/stage-<N>/run-<NNN>/`.
   - Present a concise summary to the owner and **wait for explicit review and authorisation**.
4. **Correction & Retry Protocol:**
   - If a stage fails review, remain strictly inside that stage.
   - Read correction instructions, apply targeted fixes, re-run verification tests, and create a **new run directory** (`run-002`, `run-003`, ...).
   - **Never overwrite or delete previous run directories or reports.**

---

## 2. Established Evidence Root & Directory Naming System

### Existing Historical Baseline (Preserved Read-Only)
- **Process 0:** [PROCESS_0_CAPABILITY_REPORT.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/docs/process-0/PROCESS_0_CAPABILITY_REPORT.md) and [tests/process-0/](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/tests/process-0)
- **Process 0.5:** [project-evidence/pre-implementation-readiness/run-001/REPORT.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/pre-implementation-readiness/run-001/REPORT.md)

### Permanent Evidence Tree (`project-evidence/`)

All roadmap and stage evidence uses `project-evidence/` as the single canonical root:

```text
project-evidence/
├── pre-implementation-readiness/
│   └── run-001/
├── roadmap/
│   └── run-001/
├── stage-1/
│   ├── run-001/
│   └── run-002/   (only if corrections/re-runs are needed)
├── stage-2/
│   └── run-001/
├── stage-3/
│   └── run-001/
├── stage-4/
│   └── run-001/
├── stage-5/
│   └── run-001/
├── stage-6/
│   └── run-001/
└── stage-7/
    └── run-001/
```

Within each `run-NNN/` directory:
- `REPORT.md` — Primary stage completion report.
- Topic subdirectories matching the stage's work (`tests/`, `logs/`, `screenshots/`, `db/`, `api/`, `mcp/`, `daytona/`, `security/`, `failures-and-fixes/`, etc.).
- Every logged test records: **Test ID**, **Timestamp (ISO-8601 UTC)**, **Exact command/API call**, **Input**, **Expected output**, **Actual output**, **Exit status**, **Status**, and **Evidence file reference**.
- **Secret Hygiene:** Never store API keys, passwords, Bearer tokens, session cookies, or private user data in any evidence file or report (always redact and run a secret scan before completion).

---

## 3. Mandatory Stage Report Structure (14 Sections)

Every implementation stage (`stage-1` through `stage-7`) `REPORT.md` must contain these exact 14 sections:

1. **Executive summary**
2. **Work authorised**
3. **Work completed**
4. **Architecture implemented**
5. **Files and services modified**
6. **Database changes, where applicable**
7. **Connections configured**
8. **Tests executed**
9. **Test results and evidence references**
10. **Failures discovered**
11. **Fixes implemented**
12. **Remaining incomplete work**
13. **Risks and limitations**
14. **Recommendation for review**

### Allowed Status Taxonomy
Every test, component, and stage gate must use only:
- `PASS`
- `PARTIAL`
- `FAIL`
- `BLOCKED`
- `NOT TESTED`

A stage is **not** complete merely because files exist; every acceptance criterion in [SEVEN_STAGE_IMPLEMENTATION_ROADMAP.md](file:///Users/siddharthwaikar/Personal/CodexBase/genesis-research-lab/project-evidence/roadmap/run-001/SEVEN_STAGE_IMPLEMENTATION_ROADMAP.md) must have reproducible evidence.
