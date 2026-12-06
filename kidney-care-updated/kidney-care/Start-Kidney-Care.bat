@echo off
setlocal
cd /d "%~dp0"
title Kidney Care Launcher

echo ============================================
echo   Kidney Care Platform - One-Click Launcher
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 22+ is required. Download from https://nodejs.org
  pause
  exit /b 1
)

if not exist ".env" (
  if exist ".env.example" (
    copy /Y ".env.example" ".env" >nul
    echo [INFO] Created .env from .env.example
  )
)

if not exist "node_modules" (
  echo [INFO] Installing dependencies for first run...
  call npm.cmd install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

powershell -NoProfile -Command "try { $r = Invoke-RestMethod -Uri 'http://localhost:4000/api/health' -TimeoutSec 2; if ($r.ok) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul
if errorlevel 1 (
  echo [INFO] Starting Kidney Care server on http://localhost:4000 ...
  start "Kidney Care Server" cmd /c "node server.js || pause"
  timeout /t 2 /nobreak >nul
) else (
  echo [INFO] Kidney Care server is already running.
)

echo [INFO] Opening http://localhost:4000 in your browser...
start "" "http://localhost:4000"
exit /b 0
