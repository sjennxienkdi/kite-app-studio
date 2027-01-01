@echo off
setlocal
cd /d "%~dp0"
docker compose down
if errorlevel 1 (
  if /i not "%~1"=="--no-open" pause
  exit /b 1
)
echo Kite stopped. Your local Docker volume has been kept.
exit /b 0
