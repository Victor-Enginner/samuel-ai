@echo off
cd /d "%~dp0"
set PYTHONUTF8=1
npm start > server_run.log 2>&1
