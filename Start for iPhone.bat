@echo off
title Level Up - iPhone server
cd /d "%~dp0"
echo Starting Level Up for your phone...
echo If Windows Firewall asks, allow Node.js on PRIVATE networks only.
echo.
node server.js --lan
echo.
echo Server stopped.
pause
