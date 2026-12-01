@echo off
chcp 65001 >nul
title TXO Win-Rate Analyzer
echo Starting server on http://localhost:8765/ ...
start "" cmd /c "timeout /t 3 >nul & start http://localhost:8765/"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
pause
