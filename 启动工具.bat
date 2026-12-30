@echo off
setlocal
cd /d "%~dp0"

set "PYW="
if exist "%~dp0.venv\Scripts\pythonw.exe" (
    set "PYW=%~dp0.venv\Scripts\pythonw.exe"
) else if exist "%~dp0venv\Scripts\pythonw.exe" (
    set "PYW=%~dp0venv\Scripts\pythonw.exe"
) else (
    for /f "delims=" %%i in ('where pythonw 2^>nul') do if not defined PYW set "PYW=%%i"
)

if defined PYW (
    start "" "%PYW%" "%~dp0main.py"
    exit /b 0
)

set "PY="
if exist "%~dp0.venv\Scripts\python.exe" (
    set "PY=%~dp0.venv\Scripts\python.exe"
) else if exist "%~dp0venv\Scripts\python.exe" (
    set "PY=%~dp0venv\Scripts\python.exe"
) else (
    for /f "delims=" %%i in ('where python 2^>nul') do if not defined PY set "PY=%%i"
)

if defined PY (
    "%PY%" "%~dp0main.py"
    exit /b %ERRORLEVEL%
)

echo Python 3.10+ not found. Please install Python and add it to PATH.
echo Then run the installer bat file or: python -m pip install -r requirements.txt
pause
exit /b 1
