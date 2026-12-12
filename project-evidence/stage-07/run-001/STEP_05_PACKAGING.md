# STEP 5 — STARTUP SYSTEM AND EXECUTABLE PACKAGING

- **Date:** 2026-12-12
- **Target Architecture:** Primary: Apple Silicon macOS (`arm64`); Secondary: Windows (`packaging/windows/` scripts provided, untested on macOS host).

---

## 1. One-Command Startup & Shutdown System

- **`scripts/genesis-start.sh`** (`npm run start:lab`):
  1. Verifies system commands (`node`, `npm`, `docker`, `ollama`), Python virtualenv (`services/scientific/.venv/bin/python`), and `.env` presence + validation (`npm run verify:env --silent`, zero secrets printed).
  2. Resolves exact configured ports (`APP_WEB_PORT=3000`, `APP_API_PORT=3001`, `SCI_SERVICE_PORT=8001`, `TRUEFORGE_BASE_URL` port `8791`, `POSTGRES_PORT=5432`, `REDIS_PORT=6379`).
  3. Starts Docker Desktop (if stopped) and `infra/docker/docker-compose.yml` (`genesis_postgres`, `genesis_redis`), waits for `pg_isready` + `redis-cli ping`, and applies `npm run db:migrate`.
  4. Starts Ollama if needed and verifies all four local models (`qwen3.5:4b`, `qwen2.5-coder:7b`, `gemma4:e4b`, `qwen3-embedding:0.6b`).
  5. Detects non-managed port conflicts before launching hosted TrueForge (`127.0.0.1:8791`, preserving standalone `:8790`), Python Scientific Service (`127.0.0.1:8001`), Genesis Backend API (`127.0.0.1:3001`), and Next.js Web (`127.0.0.1:3000`).
  6. Provisions `Astra` demo credentials safely (if missing) and executes Daytona readiness preflight.
  7. Prints consolidated startup summary and access URL `http://127.0.0.1:3000`.
- **`scripts/genesis-stop.sh`** (`npm run stop:lab`):
  - Terminates managed background PIDs (`web`, `api`, `scientific`, `trueforge`) gracefully via `SIGTERM` (with 5s fallback to `SIGKILL`), optional `--with-infra` flag to stop Docker containers, leaving standalone TrueForge (`:8790`) untouched.

---

## 2. Executable Packaging

- **Apple Silicon macOS (`arm64`) — `packaging/macos/build-macos-app.sh`:**
  - Built **`dist-packages/Genesis Research Lab.app`** (`CFBundleIdentifier: org.genesisresearch.desktop.launcher`, `LSArchitecturePriority: arm64`, `GenesisIcon.icns`, logs in `~/Library/Logs/GenesisResearchLab/launcher.log`, supports `--health-only` and `--stop`).
  - Built **`dist-packages/Genesis-Research-Lab-0.1.0-arm64.dmg`** (`hdiutil verify` CRC32 `$99C86CD0` **VALID**; contains `.app`, `/Applications` symlink, and `INSTALL_AND_UNINSTALL.txt`).
  - Confirmed zero secrets, `.env`, DBs, or user uploads inside bundle (`NO_SECRETS_IN_APP_BUNDLE`).
  - **Signing / Notarization note:** Built locally unsigned / unnotarized because Apple Developer ID signing credentials / notarization keys are not configured; macOS Gatekeeper requires right-click -> `Open` on first launch.
- **Secondary Windows Target (`packaging/windows/`):**
  - Added `genesis-launcher.ps1`, `genesis-launcher.bat`, and `build-windows-exe.ps1` (uses `PS2EXE` on Windows 10/11). Status: **NOT TESTED** (Windows execution/packaging environment not available on Apple Silicon macOS host).

---

## 3. Verification Performed

- **`bash packaging/macos/build-macos-app.sh`:** PASS (`.app` + `.dmg` built cleanly; `hdiutil verify` VALID).
- **Live Startup, Ready Check, `.app` Launch & Stop (`task-3072`):** **PASS**
  - `scripts/genesis-start.sh` started PostgreSQL (`:5432`), Redis (`:6379`), Ollama (4 models), hosted TrueForge (`:8791`), Python Scientific (`:8001`), Genesis API (`:3001`), and Next.js Web (`:3000`), verified `Daytona Sandbox Exec: ready`, `curl http://127.0.0.1:3000/` OK, `curl http://127.0.0.1:3001/ready` `ready`, `"dist-packages/Genesis Research Lab.app/Contents/MacOS/genesis-launcher" --health-only` exit `0`, and `--stop` clean shutdown (`APP_AND_LAUNCHER_LIFECYCLE_PASS`).
