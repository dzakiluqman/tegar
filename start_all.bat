@echo off
title TEGAR IoT System Launcher
echo ========================================================
echo   Starting TEGAR IoT Telemetry Monitoring System (PnP)
echo ========================================================

echo [1/3] Ensuring Windows Mobile Hotspot is ON (2.4 GHz Band)...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ensure_hotspot_24ghz.ps1"

echo.
echo [2/3] Starting FastAPI Backend with Plug-and-Play Watcher...
start "TEGAR Backend (FastAPI PnP)" cmd /k "cd /d %~dp0backend && .\venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000"

timeout /t 2 /nobreak > nul

echo [3/3] Starting Frontend Web Dashboard (Vite)...
start "TEGAR Web Dashboard" cmd /k "cd /d %~dp0frontend && npm run dev"

timeout /t 2 /nobreak > nul

echo.
echo ========================================================
echo   Semua service TEGAR IoT berhasil dijalankan!
echo   - Web Dashboard : http://localhost:5173
echo   - Backend API   : http://127.0.0.1:8000
echo   - Camera Stream : Port 81 (Auto-detected via Wi-Fi)
echo   - Mode          : Plug-and-Play Hardware Auto-Detect
echo ========================================================

timeout /t 2 /nobreak > nul
start http://localhost:5173
