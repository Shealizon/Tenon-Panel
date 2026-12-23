@echo off
setlocal
chcp 65001 >nul
echo Checking Tenon in a temporary workspace, with a disposable test credential.
call "%~dp0Start.cmd" check
set "result=%errorlevel%"
if "%result%"=="0" pause
if "%result%"=="3" pause
exit /b %result%
