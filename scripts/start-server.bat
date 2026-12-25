@echo off
title CineVault Server
set "PATH=%USERPROFILE%\.bun\bin;%PATH%"
cd /d "%~dp0\.."
echo Starting CineVault server...
bun run start:server
pause
