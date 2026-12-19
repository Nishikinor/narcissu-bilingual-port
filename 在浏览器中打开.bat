@echo off
chcp 65001 >nul
pushd "%~dp0"
if errorlevel 1 goto :fail
set "NARCISSU_MODE=browser"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "lib\launch.ps1"
set "NARCISSU_EC=%ERRORLEVEL%"
popd
if not "%NARCISSU_EC%"=="0" pause
exit /b %NARCISSU_EC%
:fail
echo Failed to access game directory.
pause
exit /b 1
