#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
RUNTIME_DIR="$REPO_ROOT/.genesis-runtime"
PID_DIR="$RUNTIME_DIR/pids"
LOG_DIR="$RUNTIME_DIR/logs"

FORCE_BUILD=false
OPEN_BROWSER=false
CHECK_ONLY=false

for arg in "$@"; do
  case "$arg" in
    --build) FORCE_BUILD=true ;;
    --open) OPEN_BROWSER=true ;;
    --check-only) CHECK_ONLY=true ;;
  esac
done

mkdir -p "$PID_DIR" "$LOG_DIR"
cd "$REPO_ROOT"

fail() {
  echo "ERROR: $1" >&2
  exit 1
}

echo "=== Genesis Research Lab — Preflight & Startup ==="

# 1. Dependency checks
for cmd in node npm docker ollama; do
  command -v "$cmd" >/dev/null 2>&1 || fail "Missing required command: $cmd"
done
[[ -x "$REPO_ROOT/services/scientific/.venv/bin/python" ]] || fail "Missing Python virtualenv at services/scientific/.venv/bin/python"
[[ -f "$REPO_ROOT/.env" ]] || fail "Missing .env file. Copy .env.example to .env and configure credentials first."

# 2. Validate environment configuration cleanly without printing secret values
npm run verify:env --silent >/dev/null || fail "Environment verification failed (run npm run verify:env)."

set -a
# shellcheck source=/dev/null
source "$REPO_ROOT/.env"
set +a

WEB_PORT="${APP_WEB_PORT:-3000}"
API_PORT="${APP_API_PORT:-3001}"
SCI_PORT="${SCI_SERVICE_PORT:-8001}"
TF_URL="${TRUEFORGE_BASE_URL:-http://127.0.0.1:8791}"
TF_PORT="$(node -e "console.log(new URL(process.argv[1]).port || '8791')" "$TF_URL")"
PG_PORT="${POSTGRES_PORT:-5432}"
RD_PORT="${REDIS_PORT:-6379}"
OLLAMA_URL="${OLLAMA_BASE_URL:-http://127.0.0.1:11434}"

# Helper: check port conflict against non-managed processes
check_port_available_or_managed() {
  local svc="$1"
  local port="$2"
  local pid_file="$PID_DIR/${svc}.pid"
  local managed_pid=""
  if [[ -f "$pid_file" ]]; then
    managed_pid="$(cat "$pid_file" 2>/dev/null || true)"
  fi
  local existing_pids
  existing_pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
  if [[ -n "$existing_pids" ]]; then
    if [[ -n "$managed_pid" ]] && echo "$existing_pids" | grep -qx "$managed_pid"; then
      return 1 # already running as our managed pid
    fi
    return 2 # port conflict with external process
  fi
  return 0
}

# 3. Ensure Docker Desktop & start PostgreSQL + Redis
if ! docker info >/dev/null 2>&1; then
  if [[ "$(uname -s)" == "Darwin" ]] && [[ -d "/Applications/Docker.app" ]]; then
    echo "Starting Docker Desktop..."
    open -a Docker
    for _ in {1..45}; do
      if docker info >/dev/null 2>&1; then
        break
      fi
      sleep 2
    done
  fi
fi
docker info >/dev/null 2>&1 || fail "Docker daemon is not running. Start Docker Desktop and retry."

echo "Ensuring PostgreSQL (:$PG_PORT) and Redis (:$RD_PORT) containers..."
docker compose -f "$REPO_ROOT/infra/docker/docker-compose.yml" up -d >/dev/null

for _ in {1..30}; do
  if docker exec genesis_postgres pg_isready -U "${POSTGRES_USER:-genesis}" -d "${POSTGRES_DB:-genesis_app}" >/dev/null 2>&1 && \
     docker exec genesis_redis redis-cli ping 2>/dev/null | grep -q PONG; then
    break
  fi
  sleep 1
done
docker exec genesis_postgres pg_isready -U "${POSTGRES_USER:-genesis}" -d "${POSTGRES_DB:-genesis_app}" >/dev/null 2>&1 || fail "PostgreSQL failed readiness check."
docker exec genesis_redis redis-cli ping 2>/dev/null | grep -q PONG || fail "Redis failed readiness check."

# Ensure database migrations are up-to-date idempotently
npm run db:migrate --silent >/dev/null

# 4. Ensure Ollama & verify required local models
if ! curl -fsS --max-time 2 "${OLLAMA_URL}/api/tags" >/dev/null 2>&1; then
  echo "Starting Ollama runtime..."
  if [[ "$(uname -s)" == "Darwin" ]] && [[ -d "/Applications/Ollama.app" ]]; then
    open -a Ollama
  else
    nohup ollama serve >"$LOG_DIR/ollama.log" 2>&1 &
  fi
  for _ in {1..30}; do
    if curl -fsS --max-time 2 "${OLLAMA_URL}/api/tags" >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
fi
curl -fsS --max-time 3 "${OLLAMA_URL}/api/tags" >/dev/null 2>&1 || fail "Ollama unavailable at ${OLLAMA_URL}."

OLLAMA_TAGS="$(curl -fsS "${OLLAMA_URL}/api/tags")"
MISSING_MODELS=()
for req_model in "qwen3.5:4b" "qwen2.5-coder:7b" "gemma4:e4b" "qwen3-embedding:0.6b"; do
  if ! echo "$OLLAMA_TAGS" | grep -q "$req_model"; then
    MISSING_MODELS+=("$req_model")
  fi
done
if (( ${#MISSING_MODELS[@]} > 0 )); then
  fail "Missing Ollama models: ${MISSING_MODELS[*]}. Install with: ollama pull <model>"
fi

# 5. Build workspaces if missing or --build requested
if [[ "$FORCE_BUILD" == "true" ]] || [[ ! -f "$REPO_ROOT/apps/api/dist/index.js" ]] || [[ ! -d "$REPO_ROOT/apps/web/.next" ]]; then
  echo "Building Genesis packages, backend API, and frontend..."
  NODE_ENV=production npm run build
fi

if [[ "$CHECK_ONLY" == "true" ]]; then
  echo "Preflight check passed (CHECK_ONLY=true)."
  exit 0
fi

# 6. Start Hosted TrueForge (:8791) cleanly if not already healthy
TRUEFORGE_CLI="$(node -e "try{console.log(require.resolve('@truefoundry/trueforge/dist/cli.js'))}catch{console.log('/opt/homebrew/lib/node_modules/@truefoundry/trueforge/dist/cli.js')}")"
if ! curl -fsS --max-time 2 "${TF_URL}/healthz" >/dev/null 2>&1; then
  check_port_available_or_managed "trueforge" "$TF_PORT" || status=$?
  status=${status:-0}
  if [[ "$status" -eq 2 ]]; then
    fail "Port conflict on TrueForge port $TF_PORT. Free port $TF_PORT or run genesis-stop.sh."
  elif [[ "$status" -eq 0 ]]; then
    echo "Starting hosted TrueForge on :$TF_PORT..."
    DB_PARSED="$(node -e "const u=new URL(process.env.DATABASE_URL); console.log([u.hostname,u.port||'5432',decodeURIComponent(u.username),decodeURIComponent(u.password)].join('\n'))")"
    PG_HOST_VAL="$(echo "$DB_PARSED" | sed -n '1p')"
    PG_PORT_VAL="$(echo "$DB_PARSED" | sed -n '2p')"
    PG_USER_VAL="$(echo "$DB_PARSED" | sed -n '3p')"
    PG_PASS_VAL="$(echo "$DB_PARSED" | sed -n '4p')"
    (
      unset REDIS_HOST REDIS_PORT DATABASE_URL
      NODE_ENV=production \
      STANDALONE=false \
      PORT="$TF_PORT" \
      HOST=127.0.0.1 \
      PUBLIC_BASE_URL="$TF_URL" \
      SERVER_URL="$TF_URL" \
      POSTGRES_HOST="$PG_HOST_VAL" \
      POSTGRES_PORT="$PG_PORT_VAL" \
      POSTGRES_USER="$PG_USER_VAL" \
      POSTGRES_PASSWORD="$PG_PASS_VAL" \
      POSTGRES_DB="${TRUEFORGE_POSTGRES_DB:-trueforge}" \
      POSTGRES_SCHEMA="${TRUEFORGE_POSTGRES_SCHEMA:-trueforge}" \
      REDIS_URL="${TRUEFORGE_REDIS_URL:-redis://127.0.0.1:6379/1}" \
      NETWORK_POLICY_ENABLED=true \
      OUTBOUND_URL_ALLOWED_HOSTS='["localhost","127.0.0.1","mcp.exa.ai","search.parallel.ai","mcp.deepwiki.com"]' \
      LOG_LEVEL=warn \
      nohup node "$TRUEFORGE_CLI" --port "$TF_PORT" >"$LOG_DIR/trueforge.log" 2>&1 &
      echo $! >"$PID_DIR/trueforge.pid"
    )
    for _ in {1..45}; do
      if curl -fsS --max-time 2 "${TF_URL}/healthz" >/dev/null 2>&1; then
        break
      fi
      sleep 0.5
    done
    curl -fsS --max-time 2 "${TF_URL}/healthz" >/dev/null 2>&1 || fail "Hosted TrueForge failed health check. Inspect $LOG_DIR/trueforge.log"
  fi
fi

# 7. Start Python Scientific Service (:8001) with strict contract & stale-process verification
verify_scientific_contract() {
  local tok="${SCI_INTERNAL_TOKEN:-}"
  local hdr=()
  if [[ -n "$tok" ]]; then
    hdr=(-H "X-Genesis-Internal-Token: $tok")
  fi
  curl -fsS --max-time 2 ${hdr[@]+"${hdr[@]}"} "http://127.0.0.1:${SCI_PORT}/contracts/status" >/dev/null 2>&1 || return 1
  local schema_json
  schema_json="$(curl -fsS --max-time 2 ${hdr[@]+"${hdr[@]}"} "http://127.0.0.1:${SCI_PORT}/openapi.json" 2>/dev/null || true)"
  echo "$schema_json" | grep -q '"/compute/analyze-dataset"' || return 1
  echo "$schema_json" | grep -q '"/extract"' || return 1
  return 0
}

status=0
check_port_available_or_managed "scientific" "$SCI_PORT" || status=$?
if [[ "$status" -ne 0 ]]; then
  if ! verify_scientific_contract; then
    existing_sci_pids="$(lsof -tiTCP:"$SCI_PORT" -sTCP:LISTEN 2>/dev/null || true)"
    all_genesis_sci=true
    for spid in $existing_sci_pids; do
      scmd="$(ps -p "$spid" -o command= 2>/dev/null || true)"
      if [[ "$scmd" == *"genesis_scientific.app"* ]] && [[ "$scmd" == *"genesis-research-lab"* || "$scmd" == *"services/scientific"* ]]; then
        continue
      fi
      all_genesis_sci=false
    done
    if [[ "$all_genesis_sci" == "true" ]] && [[ -n "$existing_sci_pids" ]]; then
      echo "Restarting stale Genesis scientific service on :$SCI_PORT (PID $existing_sci_pids)..."
      for spid in $existing_sci_pids; do
        kill -TERM "$spid" 2>/dev/null || true
      done
      for _ in {1..16}; do
        [[ -z "$(lsof -tiTCP:"$SCI_PORT" -sTCP:LISTEN 2>/dev/null || true)" ]] && break
        sleep 0.25
      done
      rm -f "$PID_DIR/scientific.pid"
      status=0
    else
      fail "Port conflict or incompatible process on scientific port $SCI_PORT (PID: ${existing_sci_pids:-unknown}). Stop it or adjust SCI_SERVICE_PORT."
    fi
  fi
fi

if [[ "$status" -eq 0 ]]; then
  echo "Starting Python Scientific Service on 127.0.0.1:$SCI_PORT..."
  (
    cd "$REPO_ROOT/services/scientific"
    PYTHONPATH="$REPO_ROOT/services/scientific/src" \
    nohup "$REPO_ROOT/services/scientific/.venv/bin/python" -m uvicorn genesis_scientific.app:app --host 127.0.0.1 --port "$SCI_PORT" >"$LOG_DIR/scientific.log" 2>&1 &
    echo $! >"$PID_DIR/scientific.pid"
  )
  for _ in {1..40}; do
    if curl -fsS --max-time 2 "http://127.0.0.1:${SCI_PORT}/health" >/dev/null 2>&1; then
      break
    fi
    sleep 0.25
  done
  curl -fsS --max-time 2 "http://127.0.0.1:${SCI_PORT}/health" >/dev/null 2>&1 || fail "Python Scientific Service failed health check."
  verify_scientific_contract || fail "Python Scientific Service missing /contracts/status or /compute/analyze-dataset."
fi

# 8. Start Genesis API (:3001)
status=0
check_port_available_or_managed "api" "$API_PORT" || status=$?
if [[ "$status" -eq 2 ]]; then
  fail "Port conflict on Genesis API port $API_PORT. Free port $API_PORT before launching."
elif [[ "$status" -eq 0 ]]; then
  echo "Starting Genesis Backend API on 127.0.0.1:$API_PORT..."
  (
    NODE_ENV=production \
    nohup node "$REPO_ROOT/apps/api/dist/index.js" >"$LOG_DIR/api.log" 2>&1 &
    echo $! >"$PID_DIR/api.pid"
  )
  for _ in {1..40}; do
    if curl -fsS --max-time 2 "http://127.0.0.1:${API_PORT}/ready" >/dev/null 2>&1; then
      break
    fi
    sleep 0.5
  done
  curl -fsS --max-time 2 "http://127.0.0.1:${API_PORT}/ready" >/dev/null 2>&1 || fail "Genesis API failed /ready check. Inspect $LOG_DIR/api.log"
fi

# 9. Start Genesis Frontend (:3000)
status=0
check_port_available_or_managed "web" "$WEB_PORT" || status=$?
if [[ "$status" -eq 2 ]]; then
  fail "Port conflict on Genesis Web port $WEB_PORT. Free port $WEB_PORT before launching."
elif [[ "$status" -eq 0 ]]; then
  echo "Starting Genesis Web Frontend on 127.0.0.1:$WEB_PORT..."
  (
    cd "$REPO_ROOT/apps/web"
    NODE_ENV=production \
    NEXT_PUBLIC_API_URL="http://127.0.0.1:${API_PORT}" \
    nohup "$REPO_ROOT/node_modules/.bin/next" start -H 127.0.0.1 -p "$WEB_PORT" >"$LOG_DIR/web.log" 2>&1 &
    echo $! >"$PID_DIR/web.pid"
  )
  for _ in {1..40}; do
    if curl -fsS --max-time 2 "http://127.0.0.1:${WEB_PORT}/" >/dev/null 2>&1; then
      break
    fi
    sleep 0.5
  done
  curl -fsS --max-time 2 "http://127.0.0.1:${WEB_PORT}/" >/dev/null 2>&1 || fail "Genesis Web Frontend failed health check. Inspect $LOG_DIR/web.log"
fi

# 10. Ensure Astra demo account + check Daytona readiness cleanly (zero secret output)
node "$REPO_ROOT/scripts/astra-account.mjs" provision >/dev/null
DAYTONA_SUMMARY="$(node -e '
import("./apps/api/dist/runtime.js").then(async ({ createStage2Runtime }) => {
  const rt = createStage2Runtime();
  try {
    const r = await rt.daytona.checkReadiness(6000);
    console.log(r.ok ? "ready" : r.status);
  } finally {
    await rt.shutdown();
    process.exit(0);
  }
});
')"

echo ""
echo "================================================================="
echo "  GENESIS RESEARCH LAB — ALL SERVICES RUNNING"
echo "================================================================="
echo "  PostgreSQL (genesis_app): 127.0.0.1:$PG_PORT  [READY]"
echo "  Redis + BullMQ:           127.0.0.1:$RD_PORT  [READY]"
echo "  Ollama Local Inference:   $OLLAMA_URL  [READY - 4 models]"
echo "  TrueForge Hosted Runtime: $TF_URL  [READY]"
echo "  Python Scientific Svc:    http://127.0.0.1:$SCI_PORT  [READY]"
echo "  Genesis Backend API:      http://127.0.0.1:$API_PORT  [READY]"
echo "  Daytona Sandbox Exec:     $DAYTONA_SUMMARY"
echo "-----------------------------------------------------------------"
echo "  GENESIS ACCESS URL:       http://127.0.0.1:$WEB_PORT"
echo "  Astra Demo Login:         astra@genesis.local"
echo "  Get Astra Password:       npm run astra:show"
echo "  Graceful Shutdown:        npm run stop:lab"
echo "  Logs Directory:           $LOG_DIR"
echo "================================================================="

if [[ "$OPEN_BROWSER" == "true" ]] && [[ "$(uname -s)" == "Darwin" ]]; then
  open "http://127.0.0.1:${WEB_PORT}"
fi
