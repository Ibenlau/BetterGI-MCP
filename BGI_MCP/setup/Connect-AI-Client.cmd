@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem Double-click entry: opens the setup window (panel.ps1).
rem With arguments it stays in this console and runs setup.mjs, e.g. "check" or "menu".
rem Kept ASCII-only on purpose: cmd reads this file in the system code page.
rem Every path below is quoted, so folders with spaces, Chinese, ( ) or & work.
rem No ( ) blocks are used, because a ")" in a folder name would end the block.

rem In the release package this file sits next to BetterGI.exe.
rem In the source tree it sits in BGI_MCP\setup\, so step up two levels there.
set "ROOT=%~dp0"
if exist "%ROOT%setup.mjs" set "ROOT=%~dp0..\..\"
set "NODE=%ROOT%BGI_MCP\node\node.exe"
set "SETUP=%ROOT%BGI_MCP\setup\setup.mjs"
set "PANEL=%ROOT%BGI_MCP\setup\panel.ps1"
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"

if not exist "%SETUP%" goto nosetup
if exist "%NODE%" goto start
where node >nul 2>nul
if errorlevel 1 goto nonode
set "NODE=node"

:start
if not "%~1"=="" goto run
if not exist "%PANEL%" goto run
if not exist "%PS%" goto run
start "" "%PS%" -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File "%PANEL%" -Node "%NODE%"
exit /b 0

:run
"%NODE%" "%SETUP%" %*
set "CODE=%ERRORLEVEL%"
goto done

:nosetup
echo [BetterGI MCP] Missing file: BGI_MCP\setup\setup.mjs
echo Please extract the whole package again and run this file from the package folder.
set "CODE=1"
goto done

:nonode
echo [BetterGI MCP] Missing file: BGI_MCP\node\node.exe
echo Please extract the whole package again. Do not move this file out of the package folder.
set "CODE=1"
goto done

:done
echo.
pause
exit /b %CODE%
