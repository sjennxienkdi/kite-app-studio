@echo off
setlocal
cd /d "%~dp0"
docker compose -p kite-demo-ai -f compose.link.yaml stop connector
exit /b %ERRORLEVEL%
