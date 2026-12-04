@echo off
setlocal EnableExtensions
title Actualizador del Sistema POS - FaradayPOS Venezuela
color 0B
cls

echo ===============================================================================
echo               ACTUALIZADOR OFICIAL DEL SISTEMA PUNTO DE VENTA POS
echo                         Sincronizacion con GitHub
echo ===============================================================================
echo.
echo Fecha: %date%  -  Hora: %time%
echo Directorio: %~dp0..
echo.

cd /d "%~dp0.."

REM Asegurar Node.js en PATH
where node >nul 2>&1
if not errorlevel 1 goto :NODE_OK
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "PATH=%ProgramFiles(x86)%\nodejs;%PATH%"
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"

:NODE_OK
node --version >nul 2>&1
if errorlevel 1 goto :NODE_MISSING

echo [1/4] Verificando metodo de descarga desde GitHub...
if not exist ".git" goto :USE_ZIP
git status > nul 2>&1
if errorlevel 1 goto :USE_ZIP

echo [OK] Repositorio Git detectado. Descargando cambios con Git...
echo.
echo [2/4] Descargando las ultimas actualizaciones y correcciones desde GitHub...
git pull origin main
if not errorlevel 1 goto :PULL_OK
echo [AVISO] 'git pull origin main' fallo. Probando descarga directa ZIP...
goto :USE_ZIP

:USE_ZIP
echo [OK] Carpeta instalada sin .git (instalacion ZIP). Usando descarga directa desde GitHub...
echo.
echo [2/4] Descargando paquete actualizado desde GitHub sin tocar tus datos locales...
if not exist "scripts\descargar_actualizacion.cjs" goto :ZIP_SCRIPT_MISSING
node scripts\descargar_actualizacion.cjs Haruspis52/sistema-pos-venezuela
if errorlevel 1 goto :DOWNLOAD_FAILED

:PULL_OK
echo [OK] Archivos de codigo actualizados.
echo.

echo [3/4] Verificando dependencias de Node.js...
set "NODE_ENV="
call npm install --include=dev --no-audit --no-fund
if errorlevel 1 goto :BUILD_FAILED
echo [OK] Dependencias al dia.
echo.

echo [4/4] Compilando la nueva version del sistema...
call npm run build
if errorlevel 1 goto :BUILD_FAILED

echo.
echo ===============================================================================
echo                    ACTUALIZACION COMPLETADA CON EXITO!
echo             El sistema POS ya cuenta con las ultimas mejoras.
echo ===============================================================================
echo.
echo Tus productos, ventas y deudas de clientes permanecen intactos.
echo Ya puedes abrir FaradayPOS desde el Escritorio o con: INICIAR_SISTEMA_NODEJS.bat
echo.
pause
exit /b 0

:NODE_MISSING
color 0C
echo [ERROR] Node.js no se encuentra instalado o no esta en PATH.
echo Instala Node.js LTS desde https://nodejs.org/ y vuelve a intentar.
echo.
pause
exit /b 1

:ZIP_SCRIPT_MISSING
color 0C
echo [ERROR] No se encontro scripts\descargar_actualizacion.cjs.
echo Descarga la ultima version desde https://github.com/Haruspis52/sistema-pos-venezuela
echo.
pause
exit /b 1

:DOWNLOAD_FAILED
color 0C
echo [ERROR] No se pudo descargar la actualizacion desde GitHub. Verifica tu conexion a Internet.
echo.
pause
exit /b 1

:BUILD_FAILED
color 0C
echo [ERROR] La instalacion de dependencias o compilacion fallo. Revisa los mensajes anteriores.
echo.
pause
exit /b 1
