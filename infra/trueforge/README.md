# TrueForge Hosted Runtime Configuration (Stage 4+)

- Target version: `@truefoundry/trueforge@0.189.0` (`main.js` + `controller-main.js`).
- Existing standalone SQLite server (`http://localhost:8790`, `~/Library/Application Support/trueforge/db`) must remain untouched as fallback.
- Hosted instance runs on port `8791` with `STANDALONE=false`, PostgreSQL database `trueforge` (`POSTGRES_SCHEMA=trueforge`), and Redis DB `1`.
- Network policy remains enabled (`NETWORK_POLICY_ENABLED=true`) with explicit host allowlist `["localhost","127.0.0.1","host.docker.internal"]`.
- `SANDBOX_FILE_MAX_BYTES_FOR_DOWNLOAD` is raised to `52428800` (50 MB) to align with Genesis file-size limits.
