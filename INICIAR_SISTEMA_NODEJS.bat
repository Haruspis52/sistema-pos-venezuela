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
REM Verificar rapidamente con Node.js (~40ms, sin PowerShell) si el servidor ya esta corriendo
node scripts\wait_and_open_browser.cjs --check-only >nul 2>&1
if not errorlevel 1 goto :ALREADY_RUNNING

REM Esperar activamente en segundo plano a que /api/health responda 200 y abrir Chrome/Edge al instante
start "" /b node scripts\wait_and_open_browser.cjs

echo [OK] Iniciando servidor local. El navegador se abrira automaticamente en cuanto este listo...
echo      Puede apagarlo desde el boton "Apagar" del programa o cerrando esta ventana.
echo.

if not exist "dist\server.cjs" goto :RUN_DEV
if not exist "dist\index.html" goto :RUN_DEV
if not exist "dist\assets" goto :RUN_DEV

echo [MODO PRODUCCION] Iniciando servidor ligero optimizado para bajo consumo de RAM...
set "NODE_ENV=production"
node dist\server.cjs
if errorlevel 1 goto :SERVER_ERROR
exit /b 0

:ALREADY_RUNNING
echo [OK] El servidor FaradayPOS ya estaba activo en http://localhost:3000.
echo Abriendo ventana del programa...
node scripts\wait_and_open_browser.cjs --open-now
timeout /t 1 >nul
exit /b 0

:RUN_DEV
echo [MODO ESTANDAR] Iniciando servidor con tsx (sin HMR para evitar recargas automaticas)...
set "NODE_ENV="
set "DISABLE_HMR=true"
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
