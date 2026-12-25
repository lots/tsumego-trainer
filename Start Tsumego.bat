@echo off
rem ============================================================
rem  Tsumego Trainer - one-click launcher
rem  Starts a tiny local web server and opens the app in your browser.
rem  Requires Node.js for the server; without it, opens index.html directly.
rem ============================================================
setlocal
title Tsumego Trainer
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto :no_node

node "%~dp0tools\launch.mjs" %*
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" pause
exit /b %RESULT%

:no_node
echo.
echo   Node.js was not found on this PC.
echo   Opening the app directly in your browser instead...
echo.
start "" "%~dp0index.html"
exit /b 0
