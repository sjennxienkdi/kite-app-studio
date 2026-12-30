@echo off
setlocal
cd /d "%~dp0"
title Kite - Local app studio
where node >nul 2>&1
if errorlevel 1 goto :node
node -e "const [m,n]=process.versions.node.split('.').map(Number);process.exit(m>=24||m===22&&n>=16?0:1)"
if errorlevel 1 goto :node
if not exist "node_modules\.bin\tsx.cmd" (
  echo Installing locked dependencies...
  call npm ci
  if errorlevel 1 goto :failed
)
if not exist "dist\index.html" (
  echo Building Kite...
  call npm run build
  if errorlevel 1 goto :failed
)
echo Starting Kite. Keep this window open while using the studio.
echo Use Ctrl+C to stop. Projects are stored on this computer.
call npm start -- --open
if errorlevel 1 goto :failed
exit /b 0
:node
echo Please install Node.js 24 LTS with npm and try again.
pause
exit /b 1
:failed
echo Could not start Kite. See the error above.
pause
exit /b 1
