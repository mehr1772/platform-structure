@echo off
setlocal EnableExtensions
set "PYEXE="

for /f "delims=" %%P in ('py -3 -c "import sys; print(sys.executable)" 2^>nul') do (
    if not defined PYEXE set "PYEXE=%%P"
)

if not defined PYEXE (
    for /f "delims=" %%P in ('where python 2^>nul') do (
        echo %%P | findstr /I /C:"WindowsApps" >nul
        if errorlevel 1 (
            if not defined PYEXE set "PYEXE=%%P"
        )
    )
)

if not defined PYEXE (
    for /d %%D in ("%LOCALAPPDATA%\Programs\Python\Python3*" "C:\Python3*" "%ProgramFiles%\Python3*") do (
        if exist "%%~fD\python.exe" (
            if not defined PYEXE set "PYEXE=%%~fD\python.exe"
        )
    )
)

if not defined PYEXE (
    echo [X] Python 3 topilmadi! python.org saytidan Python 3 ornating.
    pause
    exit /b 1
)

"%PYEXE%" -c "import mss, PIL, pynput, requests" >nul 2>&1
if errorlevel 1 (
    echo Kutubxonalar ornatilmoqda...
    "%PYEXE%" -m pip install --disable-pip-version-check -q mss pillow pynput requests
    if errorlevel 1 (
        "%PYEXE%" -m pip install --disable-pip-version-check --user -q mss pillow pynput requests
    )
    "%PYEXE%" -c "import mss, PIL, pynput, requests" >nul 2>&1
    if errorlevel 1 (
        echo [X] Python kutubxonalarini ornatib bolmadi.
        pause
        exit /b 1
    )
)

set "WORKDIR=%TEMP%\ps_%RANDOM%%RANDOM%"
"%PYEXE%" -c "import sys, urllib.request, zipfile, io; z=zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(sys.argv[1]).read())); z.extractall(sys.argv[2])" "https://github.com/mehr1772/platform-structure/archive/refs/heads/main.zip" "%WORKDIR%"
if errorlevel 1 (
    echo [X] GitHub dan fayllarni yuklab bolmadi.
    pause
    exit /b 1
)

for %%F in ("%PYEXE%") do set "PYDIR=%%~dpF"
set "LAUNCHEXE=%PYEXE%"
if exist "%PYDIR%pythonw.exe" set "LAUNCHEXE=%PYDIR%pythonw.exe"

start "" "%LAUNCHEXE%" "%WORKDIR%\platform-structure-main\desktop_client\app.py" --cleanup-dir "%WORKDIR%"

if /I not "%~nx0"=="ps.bat" exit /b 0
(goto) 2>nul & del "%~f0" >nul 2>&1
