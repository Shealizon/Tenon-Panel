@echo off
setlocal
chcp 65001 >nul
where py.exe >nul 2>&1
if errorlevel 1 (
    where python.exe >nul 2>&1
    if errorlevel 1 (
        echo Please install 64-bit Python 3.12 or newer from python.org.
        pause
        exit /b 1
    )
    set "python=python.exe"
) else (
    set "python=py.exe -3"
)
%python% -I -X utf8 -B "%~dp0windows.py" %*
if "%errorlevel%"=="3" exit /b 3
if errorlevel 1 (
    echo Tenon did not start. See Windows.md for details.
    pause
    exit /b 1
)
