@echo off
setlocal
cd /d "%~dp0"

set "PY="
if exist "%~dp0.venv\Scripts\python.exe" (
    set "PY=%~dp0.venv\Scripts\python.exe"
) else if exist "%~dp0venv\Scripts\python.exe" (
    set "PY=%~dp0venv\Scripts\python.exe"
) else (
    for /f "delims=" %%i in ('where python 2^>nul') do if not defined PY set "PY=%%i"
)

if not defined PY (
    echo [ERROR] Python 3.10+ not found on PATH.
    echo Please install Python from https://www.python.org/downloads/ and check "Add Python to PATH".
    pause
    exit /b 1
)

echo Using Python: %PY%
echo Installing Python dependencies...
"%PY%" -m pip install -r "%~dp0requirements.txt"
if errorlevel 1 (
    echo [ERROR] pip install failed. Check your network or Python version.
    pause
    exit /b 1
)

echo.
where yt-dlp >nul 2>&1
if errorlevel 1 (
    echo [WARN] yt-dlp not found on PATH. Install with: winget install yt-dlp.yt-dlp
) else (
    echo [OK] yt-dlp found.
)

where ffmpeg >nul 2>&1
if errorlevel 1 (
    echo [WARN] ffmpeg not found on PATH. Install with: winget install Gyan.FFmpeg
) else (
    echo [OK] ffmpeg found.
)

echo.
echo Done! Double-click the launcher bat file to start TuituCat.
pause
exit /b 0
