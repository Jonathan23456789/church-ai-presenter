@echo off
title Church AI Presenter
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 22+ is required. Download from https://nodejs.org/
  pause
  exit /b 1
)
echo Starting Church AI Presenter on http://localhost:3000 ...
echo Projector screen: http://localhost:3000/present
echo Stage display: http://localhost:3000/stage
echo Mobile remote QR: open Mobile Remote tab in dashboard.
echo.
if not exist ".env" (
  if exist ".env.example" copy ".env.example" ".env" >nul
)
start "" "http://localhost:3000"
call npm run start:win
pause
