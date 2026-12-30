@echo off
setlocal
cd /d "%~dp0"
title Kite - Local app studio
where node >nul 2>&1
if errorlevel 1 goto :node
node -e "const [m,n]=process.versions.node.split('.').map(Number);process.exit(m>=24||m===22&&n>=16?0:1)"
if errorlevel 1 goto :node
echo Starting Kite. Keep this window open while using the studio.
echo Use Ctrl+C to stop. Projects are stored on this computer.
node server/index.mjs --open
if errorlevel 1 goto :failed
exit /b 0
:node
echo Please install Node.js 24 LTS and try again.
pause
exit /b 1
:failed
echo Could not start Kite. See the error above.
pause
exit /b 1
