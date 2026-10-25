@echo off
echo ========================================================
echo   Stopping TEGAR IoT Telemetry Monitoring System
echo ========================================================

echo Menutup service TEGAR (Port 8000, 5173, dan Serial Bridge)...

powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 8000, 5173 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*bridge.py*' -or $_.CommandLine -like '*uvicorn main:app*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"

taskkill /fi "WINDOWTITLE eq TEGAR*" /f >nul 2>&1

echo.
echo ========================================================
echo   Semua service TEGAR IoT telah berhasil dimatikan!
echo ========================================================
timeout /t 3 > nul
