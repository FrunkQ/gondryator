@echo off
rem Double-click to choose a song in the headset, or drop a song on this file. Connect the headset first.
title Minterator in the headset
cd /d "%~dp0"
if exist node.exe goto download
where node >nul 2>nul || (echo This is the source code, or it has not been unzipped. Everything ready to run: & echo https://github.com/FrunkQ/gondryator/releases & echo To run the source instead, get Node from https://nodejs.org & pause & exit /b 1)
if not exist ..\node_modules\three (pushd .. & call npm install & popd)
if not exist node_modules\webgpu call npm install
if not exist native\gondryator-xr.node (echo The native part is not built yet: see README.md, or get the one that is ready to run from & echo https://github.com/FrunkQ/gondryator/releases & pause & exit /b 1)
if not exist dist\app.mjs call node build.mjs
rem (Little and often for clearing memory: a big clear-up holds up frames.)
node --max-semi-space-size=2 dist\app.mjs %1
echo.
pause
exit /b

:download
if not exist dist\app.mjs (echo Some files are missing. Unzip the whole download first, then start it from there. & pause & exit /b 1)
if not exist "%SystemRoot%\System32\msvcp140_atomic_wait.dll" (echo Windows needs Microsoft's Visual C++ runtime for this. Install it, then start this again: & echo https://aka.ms/vs/17/release/vc_redist.x64.exe & pause & exit /b 1)
node.exe --max-semi-space-size=2 dist\app.mjs %1
echo.
pause
