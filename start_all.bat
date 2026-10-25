@echo off
echo ========================================================
echo   Starting TEGAR IoT Telemetry Monitoring System
echo ========================================================

echo [1/3] Starting FastAPI Backend on port 8000...
start "TEGAR Backend (FastAPI)" cmd /k "cd /d %~dp0backend && .\venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000"

timeout /t 2 /nobreak > nul

echo [2/3] Starting Serial Bridge (COM3)...
start "TEGAR Serial Bridge" cmd /k "cd /d %~dp0backend && .\venv\Scripts\python.exe bridge.py -p COM3"

timeout /t 1 /nobreak > nul

echo [3/3] Starting Frontend Web Dashboard (Vite)...
start "TEGAR Web Dashboard" cmd /k "cd /d %~dp0frontend && npm run dev"

echo.
echo ========================================================
echo   Semua service TEGAR IoT berhasil dijalankan!
echo   - Web Dashboard : http://localhost:5173
echo   - Backend API   : http://127.0.0.1:8000
echo ========================================================
timeout /t 3 > nul
