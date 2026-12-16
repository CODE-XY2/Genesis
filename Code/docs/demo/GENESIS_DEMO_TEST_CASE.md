# GENESIS RESEARCH LAB — REPRODUCIBLE DEMONSTRATION TEST CASE

**Scenario:** Solar Thermal Collector Efficiency Analysis  
**Dataset:** [`solar-collector-efficiency.csv`](solar-collector-efficiency.csv) *(synthetic demonstration observations, not real experimental measurements)*  
**Primary Sequence (no Gate 2 pause):**  
`Login -> Create Project -> Upload Data -> Generate Plan -> Gate 1 Approval -> Agent Execution -> Daytona -> GAUSS -> Deliverables -> Gate 3 Approval -> Download`

---

## 1. Account & Workspace Setup

1. **Account to use:** `Astra` demonstration Researcher account
   - **Login URL:** `http://127.0.0.1:3000/login`
   - **Email:** `astra@genesis.local` (`Role: Researcher`, non-admin)
   - **Local password lookup:** run `npm run astra:show` in terminal beforehand (stored in git-ignored `.genesis-astra.local`, never hardcoded or printed on screen).
2. **Project action:** Create a dedicated new private project (preserving pre-seeded `[Demo] Solar Collector Thermal Efficiency Analysis` or any other user projects untouched).
3. **Exact Research Title:**
   ```text
   Solar Thermal Collector Efficiency Analysis
   ```
4. **Exact Research Objective:**
   ```text
   Analyze the relationship between incident solar irradiance and useful heat gain and thermal efficiency of a flat-plate solar thermal collector under controlled operating conditions. Calculate descriptive statistics, examine the relationship between irradiance and outlet temperature, estimate thermal efficiency and explain the limitations of the synthetic dataset.
   ```
5. **Operating Constraints & Physical Constants (supplied at project creation so Gate 2 is not triggered):**
   ```text
   Ambient temperature: 25 °C; Inlet water temperature: 35 °C; Mass flow rate: 0.02 kg/s; Wind speed: 1.5 m/s; Collector area: 2 m2; Water specific heat capacity: 4180 J/(kg·K); Solar irradiance range: 600–1000 W/m2
   ```
   *(If entered via JSON/form fields: `ambient_temp_c: 25`, `inlet_temp_c: 35`, `mass_flow_kg_s: 0.02`, `wind_speed_ms: 1.5`, `collector_area_m2: 2.0`, `cp_j_kg_k: 4180`.)*

---

## 2. Synthetic CSV Dataset (`solar-collector-efficiency.csv`)

Upload [`docs/demo/solar-collector-efficiency.csv`](solar-collector-efficiency.csv) inside the Left **Resources** panel:

| `irradiance_wm2` | `outlet_temp_c` | `inlet_temp_c` | `ambient_temp_c` | `mass_flow_kg_s` | `wind_speed_ms` | `collector_area_m2` | `cp_j_kg_k` |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 600 | 45.0 | 35.0 | 25.0 | 0.02 | 1.5 | 2.0 | 4180.0 |
| 700 | 46.8 | 35.0 | 25.0 | 0.02 | 1.5 | 2.0 | 4180.0 |
| 800 | 48.2 | 35.0 | 25.0 | 0.02 | 1.5 | 2.0 | 4180.0 |
| 900 | 49.6 | 35.0 | 25.0 | 0.02 | 1.5 | 2.0 | 4180.0 |
| 1000 | 50.8 | 35.0 | 25.0 | 0.02 | 1.5 | 2.0 | 4180.0 |

**Expected UI check after upload:** File appears in Left `Resources` list, extraction completes (`status: ready`), and clicking the file opens an interactive searchable CSV table inside the in-app preview modal without leaving the workspace.

---

## 3. Step-by-Step Execution & Expected Behaviour

1. **Generate Master Research Plan (step 7):**
   - Click **Generate Master Plan** in the top technical control bar.
   - **GENESIS** synthesizes a versioned plan (`master.research_plan.v1`) and transitions the run to **Gate 1 (`plan_approval`)**.
2. **Review & Approve Gate 1 (step 8):**
   - Verify inline card `Gate 1 — Master Research Plan Approval` displays the planned stages, constraints, and `requires_simulation: true`.
   - Click **Approve**; confirm **Execute Approved Run** becomes active and `Sandbox: Daytona Ready` appears in the technical status strip.
3. **Agent Execution Sequence (step 9):** Click **Execute Approved Run** and watch stages advance sequentially under `GLOBAL_INFERENCE_CONCURRENCY=1`:
   - **ATLAS (`data_collection`):** Registers source extracts from the uploaded CSV and available sources under `research.research_sources`.
   - **HYPATIA (`gap_hypothesis_analysis`):** Evaluates evidence against constraints; because `ambient_temp_c` and `wind_speed_ms` are supplied cleanly, continues directly without pausing for Gate 2. *(Optional Gate 2 Demo: omit wind speed/ambient temperature on a separate run to show human clarification pause and `Recover Run` checkpoint resume.)*
   - **ARCHIMEDES (`methodology_simulation_design`):** Records thermodynamic formulation ($Q_u = \dot{m} c_p (T_{out} - T_{in})$, $\eta = Q_u / (G A)$) and domain bounds.
4. **NEWTON Code Generation (step 10):**
   - Authors structured `newton.code_artifact.v1` JSON (`simulate.py`, declaring `expected_outputs: ["simulation_metrics.json"]`, passing static traversal & safety validation).
5. **Isolated Daytona Execution (step 11):**
   - `GenesisDaytonaExecutor` passes `checkReadiness()`, uploads `simulate.py` into an ephemeral Daytona cloud container (verified sandbox example: `cbc9a7c7-cd21-4c04-b3ef-38f2187ff5b9`), runs `python3 simulate.py` (`exit_code: 0`), retrieves `simulation_metrics.json` + stdout log (`daytona_stdout_*.log`), computes SHA-256 checksums, and stops/deletes the sandbox.
6. **GAUSS Quantitative Calculations (step 12):**
   - Consumes extracted series cleanly via FastAPI `POST /compute/analyze-dataset`:
     - **Observed synthetic Daytona simulation sweep (`sensitivity_sweep`):**
       - `irradiance_wm2`: `n=5`, `mean=800.0 W/m2`, `std=158.11`, `min=600`, `max=1000`, `95% CI [603.68, 996.32]`.
       - `thermal_efficiency`: `n=5`, `mean=0.665` (`66.5%`), `std=0.0435`, `min=0.61`, `max=0.72`, `95% CI [0.6110, 0.7190]`.
       - Linear regression (`irradiance_wm2` vs `thermal_efficiency`): `slope=0.000275`, `intercept=0.445`, `R^2=1.0`, validation checks passed.
     - **Observed regression on illustrative CSV columns (`irradiance_wm2` vs `outlet_temp_c`, `linear_regression`):**
       - `outlet_temp_c`: `n=5`, `mean=48.08 °C`, `median=48.2 °C`, `std=2.2830 °C`, `min=45.0 °C`, `max=50.8 °C`.
       - Linear regression: `slope=0.0144 °C/(W/m2)`, `intercept=36.56 °C`, `R^2=0.9946`, `p=0.0001674`.
     - **Synthetic dataset limitations noted in output:** Small sample size (`n=5`), idealized steady-state operating assumptions (constant ambient temperature `25 °C` and wind speed `1.5 m/s`), and synthetic monotonic observations rather than laboratory sensor noise.
7. **DA VINCI Deliverables (step 13):**
   - Generates **6** downloadable, traceable files surfaced inside **Outputs** and linked to `Gate 3`:
     1. `Executive_Brief_v1.md`
     2. `Research_Report_v1.md`
     3. `Research_Report_v1.html`
     4. `Quantitative_Metrics_v1.csv`
     5. `simulate.py`
     6. `Validation_Bundle_v1.json`
8. **Gate 3 Review (step 14):**
   - Inspect deliverables in the inline preview modal (or switch centre lower tabs to `details` / `logs` to verify quality checkpoints and zero leaked raw chain-of-thought).
   - Click **Approve** on `Gate 3 — Final Deliverable Review`. Run badge turns emerald **`completed`**.
9. **Download & Verify Final Outputs (step 15):**
   - Click the download icon on `Research_Report_v1.md` or `Validation_Bundle_v1.json`; confirm browser download succeeds with matching `X-Genesis-Artifact-Sha256`.

---

## 4. Likely Failure Points & Fixes

- **Daytona `Setup Required` / `paused` status:** Verify `DAYTONA_API_KEY` in `.env`, click **Recover Run**, then **Execute Approved Run**.
- **Stale `:8001` Python service after code update:** Run `npm run stop:lab && npm run start:lab` so `scripts/genesis-start.sh` validates `/compute/analyze-dataset` cleanly on `:8001`.
- **Gate 2 interrupted primary run:** Ensure `ambient_temp_c` (`25`) and `wind_speed_ms` (`1.5`) were included in project constraints or uploaded CSV prior to clicking **Generate Master Plan**.
