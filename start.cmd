@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 or later and run this launcher again.
  pause
  exit /b 1
)
echo Admin passwords are in private\initial-logins.txt.
echo Keep this window open during the demo.
node server.cjs --open
pause
