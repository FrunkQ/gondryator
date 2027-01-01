@echo off
rem Double-click to choose a song in the headset, or drop a song on this file. Connect the headset first.
title Minterator in the headset
cd /d "%~dp0"
where node >nul 2>nul || (echo Node is missing: get it from https://nodejs.org & pause & exit /b 1)
if not exist ..\node_modules\three (pushd .. & call npm install & popd)
if not exist node_modules\webgpu call npm install
if not exist native\gondryator-xr.node (echo The native part is not built yet: see README.md & pause & exit /b 1)
if not exist dist\app.mjs call node build.mjs
rem (Little and often for clearing memory: a big clear-up holds up frames.)
node --max-semi-space-size=2 dist\app.mjs %1
echo.
pause
