@echo off
echo ===================================================
echo   CineVault - Allow port 8096 on Local Network
echo ===================================================
echo.
echo Run this file as ADMINISTRATOR to allow phones,
echo tablets, and Smart TVs to access CineVault.
echo.
netsh advfirewall firewall delete rule name="CineVault Server (8096)" >nul 2>&1
netsh advfirewall firewall add rule name="CineVault Server (8096)" dir=in action=allow protocol=TCP localport=8096
if %ERRORLEVEL% EQU 0 (
    echo [OK] TCP port 8096 allowed in Windows Firewall!
) else (
    echo [ERROR] Right-click this file and choose "Run as administrator".
)
echo.
pause
