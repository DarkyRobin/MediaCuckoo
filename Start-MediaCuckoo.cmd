@echo off
setlocal
set "ELECTRON_RUN_AS_NODE="
cd /d "%~dp0"
node -e "process.exit(process.versions.node.split('.').map(Number).slice(0,2).reduce((a,b)=>a*100+b) >= 2222 ? 0 : 1)"
if errorlevel 1 (
 echo Install Node.js 22.22 or 24 with npm, then reopen this launcher.
 pause
 exit /b 1
)
set "needsInstall="
if not exist "node_modules\.bin\electron.cmd" set "needsInstall=1"
if not exist "node_modules\sharp\package.json" set "needsInstall=1"
if defined needsInstall (
 call npm ci
 if errorlevel 1 goto failed
)
call npm test
if errorlevel 1 goto failed
call npm start
if errorlevel 1 goto failed
exit /b 0
:failed
echo Setup or startup failed. Check the first error above.
pause
exit /b 1
