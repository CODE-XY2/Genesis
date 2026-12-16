# Build script for Windows x64 standalone launcher executable (run on Windows 10/11)
# Requires PowerShell module PS2EXE (`Install-Module ps2exe -Scope CurrentUser`).
$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$OutDir = Join-Path $RepoRoot "dist-packages"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

if (-not (Get-Module -ListAvailable -Name ps2exe)) {
  Write-Error "PS2EXE module not installed. Run: Install-Module ps2exe -Scope CurrentUser"
}

Invoke-ps2exe `
  -InputFile (Join-Path $PSScriptRoot "genesis-launcher.ps1") `
  -OutputFile (Join-Path $OutDir "GenesisResearchLab.exe") `
  -Title "Genesis Research Lab" `
  -Version "0.1.0.0" `
  -NoConsole
Write-Host "Built dist-packages\GenesisResearchLab.exe"
