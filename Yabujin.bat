@echo off
if not "%YABUJIN_FENETRE%"=="1" (
  set "YABUJIN_FENETRE=1"
  start "" conhost.exe cmd /k "%~f0"
  exit /b
)
chcp 65001 >nul
title YABUJIN
mode con: cols=78 lines=26
powershell -NoProfile -Command "$h=$Host.UI.RawUI; $h.BufferSize=New-Object Management.Automation.Host.Size(78,5000)" >nul 2>&1
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto sansnode
if not exist "node_modules\" goto sansmodules
set "ATTENTE=0"

:boucle
set "DEBUT="
for /f %%t in ('node -p "+new Date"') do set "DEBUT=%%t"
node --disable-warning=ExperimentalWarning "%~dp0src\index.js"
set "CODE=%ERRORLEVEL%"
if "%CODE%"=="2" goto reglage
if "%CODE%"=="3" goto redemarrage
node "%~dp0src\restart.js" "%CODE%" "%DEBUT%" "%ATTENTE%"
set "ATTENTE=%ERRORLEVEL%"
if %ATTENTE% LSS 3 set "ATTENTE=3"
"%SystemRoot%\System32\timeout.exe" /t %ATTENTE% >nul
goto boucle

:redemarrage
echo.
echo   Redemarrage demande depuis le dashboard : relance immediate.
set "ATTENTE=0"
goto boucle

:reglage
echo.
echo   Corrige le probleme ci-dessus, puis appuie sur une touche pour relancer.
pause >nul
set "ATTENTE=0"
goto boucle

:sansnode
echo.
echo   Node.js introuvable. Installe Node.js 22.13 ou plus recent :
echo   winget install OpenJS.NodeJS.LTS
echo   puis ferme et rouvre cette fenetre.
pause >nul
exit /b 1

:sansmodules
echo.
echo   Dependances absentes : lance npm install dans ce dossier, puis relance Yabujin.bat.
pause >nul
exit /b 1
