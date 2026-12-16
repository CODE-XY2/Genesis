#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== Genesis Research Lab: Stage 1 Foundation Check ==="
echo "Root: $ROOT_DIR"
echo "Git top-level: $(git rev-parse --show-toplevel)"
echo "Node: $(node --version) | npm: $(npm --version) | uv: $(uv --version)"

npm run build
npm run typecheck
npm run lint
npm run contracts:export
npm run verify:env
npm test
npm run sci:check

docker compose --env-file .env.example -f infra/docker/docker-compose.yml config --quiet
docker compose --env-file .env.example -f infra/docker/docker-compose.services.yml config --quiet
echo "Docker compose templates: VALID"
