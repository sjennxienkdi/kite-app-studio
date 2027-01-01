@echo off
setlocal
cd /d "%~dp0"
title Kite - Docker
where docker >nul 2>&1
if errorlevel 1 goto :missing
docker compose version
if errorlevel 1 goto :missing
docker info >nul 2>&1
if errorlevel 1 (
  echo Starting Docker Desktop...
  docker desktop start --timeout 120
  if errorlevel 1 goto :failed
)
if not defined KITE_MODEL_FILE if exist ".env.local" set "KITE_MODEL_FILE=./.env.local"
if exist "Dockerfile" goto :build
if not exist "kite-studio-linux-amd64.tar" goto :failed
echo Verifying the offline image...
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop';$stream=[IO.File]::OpenRead('kite-studio-linux-amd64.tar');$sha=[Security.Cryptography.SHA256]::Create();try{$hash=[BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','')}finally{$stream.Dispose();$sha.Dispose()};$expected=[IO.File]::ReadAllText('SHA256SUMS').Split(' ')[0];if ($hash -ne $expected) {exit 1}"
if errorlevel 1 (
  echo The offline image could not be verified. Extract a fresh copy and retry.
  goto :error
)
echo Loading the offline Linux x64 image...
docker image load --input kite-studio-linux-amd64.tar
if errorlevel 1 goto :failed
docker compose up --no-build --detach --wait --wait-timeout 90
if errorlevel 1 goto :failed
goto :ready
:build
echo Building Kite from the lockfile. The first build needs network access.
docker compose up --build --detach --wait --wait-timeout 90
if errorlevel 1 goto :failed
:ready
set "KITE_BOUND_PORT="
for /f "delims=" %%p in ('docker compose exec -T kite node -p "process.env.PORT"') do set "KITE_BOUND_PORT=%%p"
if not defined KITE_BOUND_PORT goto :failed
echo Kite is ready at http://127.0.0.1:%KITE_BOUND_PORT%/
echo To stop the server and keep projects, use stop-docker.cmd.
if /i "%~1"=="--no-open" exit /b 0
rundll32.exe url.dll,FileProtocolHandler "http://127.0.0.1:%KITE_BOUND_PORT%/"
exit /b 0
:missing
echo Please install Docker Desktop with the Compose plugin.
goto :error
:failed
echo Kite did not start. Check Docker Desktop, your local port, and the error above.
echo Use "docker compose logs --tail=40 kite" for service diagnostics.
:error
if /i not "%~1"=="--no-open" pause
exit /b 1
