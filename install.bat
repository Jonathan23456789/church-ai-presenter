@echo off
title Church AI Presenter - Windows Installer
echo ============================================
echo   Church AI Presenter - Windows Setup
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 22+ is required. Download from https://nodejs.org/
  pause
  exit /b 1
)

echo [1/4] Installing Node.js dependencies...
call npm install
if errorlevel 1 (
  echo [ERROR] npm install failed.
  pause
  exit /b 1
)

echo [2/4] Building frontend production bundle...
call npm run build
if errorlevel 1 (
  echo [ERROR] npm run build failed.
  pause
  exit /b 1
)

set PY_CMD=
where python >nul 2>nul && set PY_CMD=python
if not defined PY_CMD (
  where py >nul 2>nul && set PY_CMD=py -3
)
if defined PY_CMD (
  echo [3/4] Verifying complete 66-book Bible database...
  %PY_CMD% scripts\verify_bible.py
  if errorlevel 1 (
    echo [INFO] Importing Bible and Hymns into SQLite...
    %PY_CMD% scripts\download_bible.py
    %PY_CMD% scripts\import_hymns.py
    %PY_CMD% scripts\verify_bible.py
  )
) else (
  echo [3/4] Python not detected - using pre-built SQLite database in data\database\church_presenter.db
)

echo [4/4] Setup complete! Run start.bat to launch Church AI Presenter.
pause
