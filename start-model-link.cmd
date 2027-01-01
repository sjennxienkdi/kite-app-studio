@echo off
setlocal
cd /d "%~dp0"
if not exist ".kite-link\grant.json" (
  echo Missing private grant. See docs\online-model.md for owner setup.
  exit /b 1
)
if not exist ".env.local" (
  echo Magpie configuration is missing.
  exit /b 1
)
docker info >nul 2>&1
if errorlevel 1 (
  docker desktop start --timeout 120
  if errorlevel 1 exit /b 1
)
node scripts/link-status.mjs --preflight
if errorlevel 1 exit /b 1
call npm run build:link
if errorlevel 1 exit /b 1
docker compose -p kite-demo-ai -f compose.link.yaml up -d --build
if errorlevel 1 exit /b 1
node scripts/link-status.mjs --wait
exit /b %ERRORLEVEL%
