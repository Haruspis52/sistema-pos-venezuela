@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
TITLE FaradayPOS - Pruebas Automatizadas
COLOR 0B

echo =====================================================================
echo    FARADAYPOS VENEZUELA - PRUEBAS AUTOMATIZADAS (PRE-GITHUB)
echo =====================================================================
echo.

set "NODE_ENV="

echo [1/3] Verificando tipos de TypeScript (npm run lint)...
call npm run lint
if errorlevel 1 goto :FAILED
echo [OK] Sin errores de TypeScript.
echo.

echo [2/3] Ejecutando bateria de pruebas automatizadas (npm test)...
call npm test
if errorlevel 1 goto :FAILED
echo [OK] Todas las pruebas pasaron correctamente.
echo.

echo [3/3] Verificando compilacion de produccion (npm run build)...
call npm run build
if errorlevel 1 goto :FAILED
echo.

echo =====================================================================
echo    TODO VERIFICADO CON EXITO! LISTO PARA SUBIR A GITHUB.
echo =====================================================================
echo.
pause
exit /b 0

:FAILED
COLOR 0C
echo.
echo =====================================================================
echo    [ERROR] UNA VERIFICACION FALLO. REVISA EL DETALLE ARRIBA.
echo =====================================================================
echo.
pause
exit /b 1
