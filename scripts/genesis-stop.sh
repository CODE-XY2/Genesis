#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
RUNTIME_DIR="$REPO_ROOT/.genesis-runtime"
PID_DIR="$RUNTIME_DIR/pids"
WITH_INFRA=false

for arg in "$@"; do
  case "$arg" in
    --with-infra) WITH_INFRA=true ;;
  esac
done

stop_service_pid() {
  local name="$1"
  local pid_file="$PID_DIR/${name}.pid"
  if [[ ! -f "$pid_file" ]]; then
    return 0
  fi
  local pid
  pid="$(cat "$pid_file" 2>/dev/null || true)"
  rm -f "$pid_file"
  if [[ -z "$pid" ]] || ! kill -0 "$pid" 2>/dev/null; then
    return 0
  fi
  echo "Stopping ${name} (PID ${pid})..."
  kill -TERM "$pid" 2>/dev/null || true
  for _ in {1..20}; do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "  ✓ ${name} stopped gracefully."
      return 0
    fi
    sleep 0.25
  done
  echo "  ! ${name} did not exit on SIGTERM; sending SIGKILL..."
  kill -KILL "$pid" 2>/dev/null || true
}

echo "=== Genesis Research Lab — Graceful Shutdown ==="
for svc in web api scientific trueforge; do
  stop_service_pid "$svc"
done

if [[ "$WITH_INFRA" == "true" ]]; then
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    echo "Stopping Genesis Docker PostgreSQL & Redis containers..."
    docker compose -f "$REPO_ROOT/infra/docker/docker-compose.yml" stop
  fi
fi

echo "Shutdown complete."
