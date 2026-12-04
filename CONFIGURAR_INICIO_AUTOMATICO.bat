@echo off
setlocal EnableExtensions
cd /d "%~dp0"
TITLE Configurar Acceso Directo e Inicio Automatico con Windows
COLOR 0B

echo =====================================================================
echo    CONFIGURAR ACCESO DIRECTO E INICIO AUTOMATICO DE FARADAYPOS
echo =====================================================================
echo.
echo Este asistente creara el icono oficial "FaradayPOS Venezuela" en su
echo Escritorio y configurara el arranque automatico con Windows.
echo.

set "SCRIPT_DIR=%~dp0"
set "VBS_TARGET=%~dp0INICIAR_EN_SEGUNDO_PLANO.vbs"
set "ICON_PATH=%~dp0public\favicon.ico"
set "STARTUP_LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\FaradayPOS_AutoStart.lnk"

if not exist "%VBS_TARGET%" goto :VBS_MISSING

echo [1/2] Creando acceso directo "FaradayPOS Venezuela" en el Escritorio...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desktop = [Environment]::GetFolderPath('Desktop'); $s = $ws.CreateShortcut((Join-Path $desktop 'FaradayPOS Venezuela.lnk')); $s.TargetPath = (Join-Path $env:SystemRoot 'System32\wscript.exe'); $s.Arguments = ([char]34 + $env:VBS_TARGET + [char]34); $s.WorkingDirectory = $env:SCRIPT_DIR; $s.IconLocation = ($env:ICON_PATH + ',0'); $s.Description = 'FaradayPOS Venezuela - Sistema POS e Inventario'; $s.Save()"
if errorlevel 1 goto :SHORTCUT_ERR

echo [2/2] Configurando inicio automatico al encender Windows...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut($env:STARTUP_LNK); $s.TargetPath = (Join-Path $env:SystemRoot 'System32\wscript.exe'); $s.Arguments = ([char]34 + $env:VBS_TARGET + [char]34); $s.WorkingDirectory = $env:SCRIPT_DIR; $s.IconLocation = ($env:ICON_PATH + ',0'); $s.Description = 'Inicio Automatico FaradayPOS Venezuela'; $s.Save()"
if errorlevel 1 goto :SHORTCUT_ERR

echo.
echo =====================================================================
echo   [EXITO] Acceso directo e inicio automatico configurados.
echo.
echo   1. En su Escritorio ya aparece el icono "FaradayPOS Venezuela".
echo   2. Al hacer doble clic, se abre en modo Aplicacion Nativa
echo      sin ventana negra de consola ni barra de direcciones.
echo =====================================================================
echo.
pause
exit /b 0

:VBS_MISSING
echo [ERROR] No se encontro el archivo INICIAR_EN_SEGUNDO_PLANO.vbs
echo.
pause
exit /b 1

:SHORTCUT_ERR
echo [AVISO] No se pudo completar la creacion de accesos directos.
echo.
pause
exit /b 1
