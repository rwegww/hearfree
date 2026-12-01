@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Dang khoi dong HearFree Server (O day khong co quang cao)...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }; Get-CimInstance Win32_Process -Filter \"Name = 'cloudflared.exe'\" -ErrorAction SilentlyContinue | Where-Object { $_.ExecutablePath -like '*playms*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
node src/server.js
if errorlevel 1 (
  echo.
  echo Co loi xay ra khi chay server. Kiem tra Node.js hoac cong mang.
  pause
)
