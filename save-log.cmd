@echo off
rem Saves whatever is on the Windows clipboard into logs/ as a diagnostic file.
rem Usage: copy the PAQESTRA diagnostic report, then double-click this file.
setlocal
cd /d "%~dp0"
node scripts/save-diagnostic.mjs --clipboard
if errorlevel 1 (
  echo.
  echo Nothing was saved. Copy the diagnostic report first, then run this file again.
  echo.
  pause
  exit /b 1
)
echo.
echo The report was saved under logs\. This window closes in 8 seconds.
timeout /t 8 >nul
exit /b 0
