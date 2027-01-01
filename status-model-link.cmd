@echo off
setlocal
cd /d "%~dp0"
node scripts/link-status.mjs
exit /b %ERRORLEVEL%
