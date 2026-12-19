@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem Double-click entry for the account switcher window (panel.ps1).
rem Kept ASCII-only on purpose: cmd reads this file in the system code page.
rem Every path below is quoted, and no ( ) blocks are used, so any folder name works.

rem In the release package this file sits next to BetterGI.exe.
rem In the source tree it sits in BGI_MCP\accounts\, so step up two levels there.
set "ROOT=%~dp0"
if exist "%ROOT%panel.ps1" set "ROOT=%~dp0..\..\"
set "NODE=%ROOT%BGI_MCP\node\node.exe"
set "PANEL=%ROOT%BGI_MCP\accounts\panel.ps1"
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"

if not exist "%PANEL%" goto nopanel
if exist "%NODE%" goto run
where node >nul 2>nul
if errorlevel 1 goto nonode
set "NODE=node"

:run
start "" "%PS%" -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File "%PANEL%" -Node "%NODE%"
exit /b 0

:nopanel
echo [BetterGI MCP] Missing file: BGI_MCP\accounts\panel.ps1
goto broken

:nonode
echo [BetterGI MCP] Missing file: BGI_MCP\node\node.exe

:broken
echo Please extract the whole package again and run this file from the package folder.
echo.
pause
exit /b 1
