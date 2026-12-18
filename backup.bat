@echo off
setlocal
set BACKUP_DIR=data\backups
if not exist "%BACKUP_DIR%" mkdir "%BACKUP_DIR%"
for /f "delims=" %%I in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss" 2^>nul') do set STAMP=%%I
if not defined STAMP (
  for /f "tokens=1-3 delims=/ " %%a in ("%date%") do set STAMP=%%c%%a%%b_%time:~0,2%%time:~3,2%
  set STAMP=%STAMP: =0%
)
copy "data\database\church_presenter.db" "%BACKUP_DIR%\church_presenter_%STAMP%.db"
if errorlevel 1 (
  echo [ERROR] Failed to copy database backup.
  pause
  exit /b 1
)
echo Backup saved to %BACKUP_DIR%\church_presenter_%STAMP%.db
pause
