@echo off
cd /d "%~dp0"
if not exist node_modules call npm ci --omit=dev
start "" http://localhost:8790
node server.js
pause
