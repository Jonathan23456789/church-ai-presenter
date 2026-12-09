@echo off
setlocal
set BACKUP_DIR=data\backups
if not exist "%BACKUP_DIR%" mkdir "%BACKUP_DIR%"
for /f "tokens=2 delims==" %%I in ('wmic os get localdatetime /value') do set datetime=%%I
set STAMP=%datetime:~0,8%_%datetime:~8,6%
copy "data\database\church_presenter.db" "%BACKUP_DIR%\church_presenter_%STAMP%.db"
echo Backup saved to %BACKUP_DIR%\church_presenter_%STAMP%.db
pause
