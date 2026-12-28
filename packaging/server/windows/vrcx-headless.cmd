@echo off
rem The VRCX-Headless server's commands on Windows. The Linux one is written by ../linux/install-server.sh.
setlocal
set "ROOT=%~dp0"
set "PLACE=%ProgramData%\VRCX-Headless-Server"
set "NAME=VRCXHeadlessServer"
set "VRCX_DATA_DIR=%PLACE%\data"
set "VRCX_IMPORT_FOLDER=%PLACE%\import"

rem Only administrators and the service can read the database.
fltmc >nul 2>&1 || goto elevate

if "%~1"=="" goto help
if /i "%~1"=="help" goto help
if /i "%~1"=="--help" goto help
if /i "%~1"=="start" goto start
if /i "%~1"=="stop" goto stop
if /i "%~1"=="restart" goto restart
if /i "%~1"=="status" goto status
if /i "%~1"=="logs" goto logs

call :server %*
set "CODE=%ERRORLEVEL%"
rem A running server reads the sign-in, the code's secret and an import only when it starts.
if not "%CODE%"=="0" exit /b %CODE%
for %%c in (login logout setup-totp import) do if /i "%~1"=="%%c" call :restart_if_running
exit /b 0

:server
rem The service runs the command, with its own rights: its code may have come from an update, which it can change.
rem One that was stopped is stopped again afterwards.
set "STARTED="
sc query %NAME% | find "RUNNING" >nul || set "STARTED=1"
if defined STARTED net start %NAME% >nul
"%ROOT%node.exe" --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --disable-warning=ExperimentalWarning "%ROOT%app\server\src\bootstrap\command.ts" %*
set "CODE=%ERRORLEVEL%"
if defined STARTED net stop %NAME% >nul
exit /b %CODE%

:restart_if_running
sc query %NAME% | find "RUNNING" >nul || exit /b 0
echo Restarting the server.
net stop %NAME% >nul
net start %NAME% >nul
exit /b %ERRORLEVEL%

:start
net start %NAME%
exit /b %ERRORLEVEL%

:stop
net stop %NAME%
exit /b %ERRORLEVEL%

:restart
net stop %NAME%
net start %NAME%
exit /b %ERRORLEVEL%

:status
sc query %NAME%
exit /b %ERRORLEVEL%

:logs
powershell -NoProfile -Command "Get-Content -Encoding UTF8 -Tail 100 (Join-Path $env:PLACE 'logs\vrcx-headless-service.out.log'), (Join-Path $env:PLACE 'logs\vrcx-headless-service.err.log')"
exit /b %ERRORLEVEL%

:help
echo Service:   vrcx-headless start ^| stop ^| restart ^| status ^| logs
echo VRChat:    vrcx-headless login ^| whoami ^| logout
echo Database:  vrcx-headless info ^| import ^<file^>
echo Sign-in:   vrcx-headless setup-totp
echo.
echo Settings:  %PLACE%\server.env
echo Update or remove the server with its Setup, or in Windows' Settings ^> Apps.
exit /b 0

:elevate
rem In this folder, so that the next command can be typed as shown. [char]38 is an ampersand, which would end the line here.
set "SELF=%~f0"
set "ARGS=%*"
powershell -NoProfile -Command "Start-Process -Verb RunAs -FilePath $env:ComSpec -ArgumentList ('/k \"cd /d \"' + $env:ROOT + '\" ' + [char]38 + ' \"' + $env:SELF + '\" ' + $env:ARGS + '\"')"
exit /b %ERRORLEVEL%
