@echo off
setlocal
cd /d "%~dp0"
py -3.13 -c "import sys" >nul 2>nul && goto python313
py -3.12 -c "import sys" >nul 2>nul && goto python312
python -c "import sys; sys.exit(sys.version_info[:2] not in {(3, 12), (3, 13)})" >nul 2>nul && goto pythonpath
echo Install Python 3.12 or 3.13, then reopen this launcher.
pause
exit /b 1

:python313
py -3.13 scripts\launch.py %*
goto done
:python312
py -3.12 scripts\launch.py %*
goto done
:pythonpath
python scripts\launch.py %*
:done
set "portraitator_status=%ERRORLEVEL%"
if not "%portraitator_status%"=="0" pause
exit /b %portraitator_status%
