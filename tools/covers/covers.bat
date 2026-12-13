@echo off
rem Game Log: take covers from Playnite and send them to the devices
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sync-covers.ps1" %*
echo.
pause
