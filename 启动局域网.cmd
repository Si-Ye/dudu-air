@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 22.12 or newer first. & pause & exit /b 1)
if not exist "server\node_modules\ws\package.json" (
  call npm ci --prefix server --omit=dev
  if errorlevel 1 exit /b 1
)
if not exist "dist\pages-v15\index.html" (
  call npm ci
  if errorlevel 1 exit /b 1
  call npm run build
  if errorlevel 1 exit /b 1
)
call npm run lan
set "DUDU_LAUNCH_EXIT=%ERRORLEVEL%"
pause
exit /b %DUDU_LAUNCH_EXIT%
