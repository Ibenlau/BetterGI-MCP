@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem Double-click entry for the problem report window (BetterGI-MCP.update.exe --feedback).
rem Kept ASCII-only on purpose: cmd reads this file in the system code page.
rem Every path below is quoted, and no ( ) blocks are used, so any folder name works.

set "EXE=%~dp0BetterGI-MCP.update.exe"
if not exist "%EXE%" goto missing
start "" "%EXE%" --feedback
exit /b 0

:missing
echo [BetterGI MCP] Missing file: BetterGI-MCP.update.exe
echo Please run this file from the BetterGI folder, or extract the whole package again.
echo You can also report problems here: https://github.com/Ibenlau/BetterGI-MCP/issues
echo.
pause
exit /b 1
