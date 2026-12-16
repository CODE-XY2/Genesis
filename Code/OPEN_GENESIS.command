#!/usr/bin/env bash
set -euo pipefail

# Double-clickable macOS Terminal opener for Genesis Research Lab.
# Delegates strictly to scripts/genesis-start.sh --open (zero duplicated service logic or embedded secrets).

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$REPO_ROOT"

echo "================================================================="
echo "  Opening Genesis Research Lab..."
echo "  Workspace: $REPO_ROOT"
echo "================================================================="

if [[ ! -f "$REPO_ROOT/.env" ]]; then
  echo ""
  echo "ERROR: Missing .env configuration in workspace root."
  echo "Copy .env.example to .env and configure your local values before launching."
  echo "Logs directory (after startup): $REPO_ROOT/.genesis-runtime/logs"
  read -r -p "Press Enter to close..." _
  exit 1
fi

if ! bash "$REPO_ROOT/scripts/genesis-start.sh" --open; then
  echo ""
  echo "ERROR: Genesis startup failed. Inspect logs under:"
  echo "  $REPO_ROOT/.genesis-runtime/logs"
  read -r -p "Press Enter to close..." _
  exit 1
fi

echo ""
echo "Genesis is running at http://127.0.0.1:${APP_WEB_PORT:-3000}"
echo "To stop all Genesis background services cleanly later, run: npm run stop:lab"
