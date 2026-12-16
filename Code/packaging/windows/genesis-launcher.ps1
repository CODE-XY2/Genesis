# Genesis Research Lab — Windows Secondary Launcher Script
# Requires Docker Desktop (WSL2), Node.js >=22, Python 3.12 venv, Ollama, TrueForge, and configured .env.
param(
  [switch]$Stop,
  [switch]$WithInfra
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $RepoRoot

if ($Stop) {
  Write-Host "Stopping Genesis Research Lab background processes..."
  $pidDir = Join-Path $RepoRoot ".genesis-runtime\pids"
  if (Test-Path $pidDir) {
    Get-ChildItem $pidDir -Filter "*.pid" | ForEach-Object {
      $procId = (Get-Content $_.FullName -ErrorAction SilentlyContinue | Select-Object -First 1)
      if ($procId) { Stop-Process -Id ([int]$procId) -Force -ErrorAction SilentlyContinue }
      Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue
    }
  }
  if ($WithInfra) {
    docker compose -f infra/docker/docker-compose.yml stop
  }
  exit 0
}

if (-not (Test-Path ".env")) {
  throw "Missing .env file. Copy .env.example to .env before launching."
}
npm run verify:env | Out-Null

docker compose -f infra/docker/docker-compose.yml up -d | Out-Null
npm run db:migrate | Out-Null

if (-not (Test-Path "apps/api/dist/index.js") -or -not (Test-Path "apps/web/.next")) {
  $env:NODE_ENV = "production"
  npm run build
}

$logDir = Join-Path $RepoRoot ".genesis-runtime\logs"
$pidDir = Join-Path $RepoRoot ".genesis-runtime\pids"
New-Item -ItemType Directory -Force -Path $logDir, $pidDir | Out-Null

$sciProc = Start-Process -FilePath "services\scientific\.venv\Scripts\python.exe" -ArgumentList "-m uvicorn genesis_scientific.app:app --host 127.0.0.1 --port 8001" -WorkingDirectory (Join-Path $RepoRoot "services\scientific") -PassThru -WindowStyle Hidden
$sciProc.Id | Set-Content (Join-Path $pidDir "scientific.pid")

$apiProc = Start-Process -FilePath "node" -ArgumentList "apps\api\dist\index.js" -WorkingDirectory $RepoRoot -PassThru -WindowStyle Hidden
$apiProc.Id | Set-Content (Join-Path $pidDir "api.pid")

$webProc = Start-Process -FilePath "npx" -ArgumentList "next start -H 127.0.0.1 -p 3000" -WorkingDirectory (Join-Path $RepoRoot "apps\web") -PassThru -WindowStyle Hidden
$webProc.Id | Set-Content (Join-Path $pidDir "web.pid")

Start-Sleep -Seconds 4
Start-Process "http://127.0.0.1:3000"
Write-Host "Genesis Research Lab running at http://127.0.0.1:3000"
