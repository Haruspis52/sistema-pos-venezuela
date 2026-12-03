@echo off
setlocal EnableExtensions
cd /d "%~dp0"
TITLE FaradayPOS Venezuela - Servidor Node.js
COLOR 0A

where node >nul 2>&1
if not errorlevel 1 goto :NODE_FOUND
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "PATH=%ProgramFiles(x86)%\nodejs;%PATH%"
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"

:NODE_FOUND
node --version >nul 2>&1
if errorlevel 1 goto :NODE_MISSING

echo =====================================================================
echo    FARADAYPOS VENEZUELA - SERVIDOR LOCAL NODE.JS
echo =====================================================================
echo.
echo Iniciando servidor en el puerto 3000...
echo.

REM Verificar node_modules
if exist "node_modules" goto :DEPS_OK
echo [AVISO] Las librerias no estan instaladas. Ejecutando instalacion inicial...
set "NODE_ENV="
call npm install --include=dev
if errorlevel 1 goto :SERVER_ERROR

:DEPS_OK
REM Detectar Chrome o Edge sin usar bloques con parentesis
set "POS_BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "POS_BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined POS_BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "POS_BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined POS_BROWSER if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set "POS_BROWSER=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
if not defined POS_BROWSER if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "POS_BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined POS_BROWSER if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "POS_BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

REM Abrir en modo Aplicacion Nativa despues de 2 segundos en segundo plano
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; if ($env:POS_BROWSER) { Start-Process -FilePath $env:POS_BROWSER -ArgumentList '--app=http://localhost:3000','--start-maximized' } else { Start-Process 'http://localhost:3000' }"

echo [OK] Servidor activo. Puede apagarlo desde el boton "Apagar" del programa o cerrando esta ventana.
echo Abriendo FaradayPOS en http://localhost:3000 ...
echo.

if not exist "dist\server.cjs" goto :RUN_DEV
if not exist "dist\index.html" goto :RUN_DEV
if not exist "dist\assets" goto :RUN_DEV

echo [MODO PRODUCCION] Iniciando servidor ligero optimizado para bajo consumo de RAM...
set "NODE_ENV=production"
node dist\server.cjs
if errorlevel 1 goto :SERVER_ERROR
exit /b 0

:RUN_DEV
echo [MODO ESTANDAR] Iniciando servidor con tsx...
call npm run dev
if errorlevel 1 goto :SERVER_ERROR
exit /b 0

:NODE_MISSING
echo [ERROR CRITICO] Node.js no se encuentra instalado o no esta en PATH.
echo Instale Node.js LTS desde https://nodejs.org/ y vuelva a intentar.
echo.
pause
exit /b 1

:SERVER_ERROR
echo.
echo [ERROR] El servidor se detuvo con un problema. Revise el mensaje anterior.
echo.
pause
exit /b 1
