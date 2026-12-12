@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0genesis-launcher.ps1" %*
endlocal
