@echo off
setlocal EnableExtensions
title Actualizador del Sistema POS - Brayan Developer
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

echo [1/4] Verificando conexion a Internet y repositorio Git...
git status > nul 2>&1
if errorlevel 1 goto :GIT_MISSING

echo [OK] Repositorio Git detectado correctamente.
echo.

echo [2/4] Descargando las ultimas actualizaciones y correcciones desde GitHub...
git pull origin main
if not errorlevel 1 goto :PULL_OK
echo [AVISO] 'git pull origin main' fallo o el branch principal tiene otro nombre.
echo Intentando 'git pull'...
git pull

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
echo Ya puedes iniciar el sistema con: INICIAR_SISTEMA_NODEJS.bat
echo.
pause
exit /b 0

:GIT_MISSING
color 0C
echo [ERROR] Esta carpeta no parece tener un repositorio Git inicializado o Git no esta instalado.
echo Asegurate de tener Git para Windows instalado: https://git-scm.com
echo.
pause
exit /b 1

:BUILD_FAILED
color 0C
echo [ERROR] La compilacion fallo. Revisa los logs anteriores.
echo.
pause
exit /b 1
