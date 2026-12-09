@echo off
title Church AI Presenter
echo Starting Church AI Presenter on http://localhost:3000 ...
echo Projector screen: http://localhost:3000/present
echo Mobile remote QR: open Mobile Remote tab in dashboard.
echo.
if not exist ".env" (
  copy ".env.example" ".env" >nul
)
start "" "http://localhost:3000"
call npm run start
pause
