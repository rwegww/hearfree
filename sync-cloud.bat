@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Dang dong bo nhac tu may tinh len HearFree Cloud 24/7 (GitHub Releases)...
node src/sync-cloud.js
echo.
pause

