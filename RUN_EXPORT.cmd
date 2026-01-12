@echo off
setlocal enabledelayedexpansion

set "BASE_DIR=C:\chatgpt-export"
set "EXT_DIR=%BASE_DIR%\chrome_extension"
set "PROFILE_DIR=%BASE_DIR%\chrome_profile"
set "CONVERTER=%BASE_DIR%\converter\convert_chatgpt_json_to_docx.py"
set "VENV_DIR=%BASE_DIR%\.venv"
set "DOWNLOAD_FILE=%USERPROFILE%\Downloads\chatgpt_all_conversations.json"

if not exist "%BASE_DIR%" mkdir "%BASE_DIR%"
if not exist "%EXT_DIR%" mkdir "%EXT_DIR%"
if not exist "%BASE_DIR%\converter" mkdir "%BASE_DIR%\converter"

set "CHROME_EXE="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "CHROME_EXE=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined CHROME_EXE if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "CHROME_EXE=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined CHROME_EXE for /f "delims=" %%i in ('where chrome 2^>nul') do if not defined CHROME_EXE set "CHROME_EXE=%%i"

if not defined CHROME_EXE (
  echo Chrome not found. Please install Google Chrome.
  exit /b 1
)

set "SYNC_DIR="
if defined OneDriveCommercial if exist "%OneDriveCommercial%" set "SYNC_DIR=%OneDriveCommercial%"
if not defined SYNC_DIR if defined OneDrive if exist "%OneDrive%" set "SYNC_DIR=%OneDrive%"
if not defined SYNC_DIR call :FindGoogleDrive
if not defined SYNC_DIR set "SYNC_DIR=%BASE_DIR%"

set "SYNC_EXPORT_DIR=%SYNC_DIR%\ChatGPT Exports"
if not exist "%SYNC_EXPORT_DIR%" mkdir "%SYNC_EXPORT_DIR%"

set "SYNC_DOCX=%SYNC_EXPORT_DIR%\chatgpt_chats.docx"
set "BACKUP_DOCX=%BASE_DIR%\chatgpt_chats.docx"

if not exist "%VENV_DIR%\Scripts\python.exe" (
  python -m venv "%VENV_DIR%"
)

call "%VENV_DIR%\Scripts\python.exe" -m pip install --upgrade pip
call "%VENV_DIR%\Scripts\python.exe" -m pip install python-docx

start "" "%CHROME_EXE%" --user-data-dir "%PROFILE_DIR%" --load-extension "%EXT_DIR%" "https://chatgpt.com/"
echo Log in if prompted, then click Export All Chats in the bottom-right of the page.

set /a MAX_CHECKS=900
set /a COUNT=0

:WAIT_FOR_JSON
if exist "%DOWNLOAD_FILE%" goto FOUND_JSON
set /a COUNT+=1
if %COUNT% GEQ %MAX_CHECKS% (
  echo Timed out waiting for %DOWNLOAD_FILE%.
  exit /b 1
)

timeout /t 2 /nobreak >nul
goto WAIT_FOR_JSON

:FOUND_JSON
echo Found %DOWNLOAD_FILE%. Converting to DOCX...

call "%VENV_DIR%\Scripts\python.exe" "%CONVERTER%" "%DOWNLOAD_FILE%" "%SYNC_DOCX%"
call "%VENV_DIR%\Scripts\python.exe" "%CONVERTER%" "%DOWNLOAD_FILE%" "%BACKUP_DOCX%"

echo Export complete.
echo Synced copy: %SYNC_DOCX%
echo Backup copy: %BACKUP_DOCX%
exit /b 0

:FindGoogleDrive
for %%D in ("%USERPROFILE%\Google Drive" "%USERPROFILE%\My Drive" "%USERPROFILE%\Google Drive\My Drive" "%HOMEDRIVE%%HOMEPATH%\Google Drive") do (
  if not defined SYNC_DIR if exist "%%~D" set "SYNC_DIR=%%~D"
)
if not defined SYNC_DIR (
  for /d %%G in ("%USERPROFILE%\Google Drive*") do (
    if not defined SYNC_DIR set "SYNC_DIR=%%~G"
  )
)
exit /b 0
