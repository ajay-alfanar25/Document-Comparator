@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Install Node.js 22 LTS from https://nodejs.org/ first.
 pause
 exit /b 1
)
if not exist node_modules\@angular\cli (
 call npm.cmd install
 if errorlevel 1 (
  echo Dependency installation failed. Check internet access or your corporate npm registry.
  pause
  exit /b 1
 )
)
echo Open http://localhost:4200 in Chrome or Edge after the server starts.
call npm.cmd start
pause
