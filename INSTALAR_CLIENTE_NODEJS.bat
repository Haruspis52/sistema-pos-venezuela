@echo off
setlocal EnableExtensions
cd /d "%~dp0"
TITLE Instalador Comercial de FaradayPOS Venezuela (Node.js)
COLOR 0B

echo =====================================================================
echo    INSTALADOR COMERCIAL DE FARADAYPOS VENEZUELA (NODE.JS)
echo    Adaptado a: Providencia SNAT/00071, LISLR Art. 177, IGTF 3%%
echo =====================================================================
echo.

REM 1. Verificar si Node.js esta instalado en el sistema
echo [1/5] Verificando instalacion de Node.js...
where node >nul 2>&1
if not errorlevel 1 goto :NODE_FOUND
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "PATH=%ProgramFiles(x86)%\nodejs;%PATH%"
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"

:NODE_FOUND
node --version >nul 2>&1
if errorlevel 1 goto :NODE_MISSING

for /f "tokens=*" %%i in ('node -v') do set "NODE_VERSION=%%i"
for /f "tokens=*" %%i in ('npm -v') do set "NPM_VERSION=%%i"
echo [OK] Node.js detectado: %NODE_VERSION% ^(npm: %NPM_VERSION%^)
echo.

REM 2. Instalar dependencias del proyecto via npm
echo [2/5] Instalando librerias y dependencias del sistema...
echo       Esto puede tardar 1 a 2 minutos dependiendo de su conexion...
echo.
set "NODE_ENV="
call npm install --include=dev --no-audit --no-fund
if errorlevel 1 goto :NPM_FAILED
echo.
echo [OK] Dependencias instaladas correctamente.
echo.

REM 3. Preparar archivo de configuracion .env si no existe
echo [3/5] Configurando entorno del servidor...
if exist ".env" goto :ENV_EXISTS
if exist ".env.example" goto :COPY_ENV
echo PORT=3000> ".env"
echo [OK] Archivo .env creado.
goto :ENV_DONE

:COPY_ENV
copy /Y ".env.example" ".env" >nul
echo [OK] Archivo de entorno .env generado desde la plantilla.
goto :ENV_DONE

:ENV_EXISTS
echo [OK] Archivo .env ya existente.

:ENV_DONE
echo.

REM 4. Compilar modo produccion optimizado
echo [4/5] Compilando paquete optimizado de produccion...
call npm run build
if errorlevel 1 goto :BUILD_WARN
echo [OK] Paquete de produccion compilado correctamente.
goto :BUILD_DONE

:BUILD_WARN
echo [AVISO] No se pudo compilar el paquete de produccion; el sistema iniciara en modo estandar.

:BUILD_DONE
echo.

REM 5. Crear Acceso Directo Oficial en el Escritorio de Windows
echo [5/5] Creando Acceso Directo "FaradayPOS Venezuela" en el Escritorio...
set "SCRIPT_DIR=%~dp0"
set "VBS_TARGET=%~dp0INICIAR_EN_SEGUNDO_PLANO.vbs"
set "ICON_PATH=%~dp0public\favicon.ico"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desktop = [Environment]::GetFolderPath('Desktop'); $s = $ws.CreateShortcut((Join-Path $desktop 'FaradayPOS Venezuela.lnk')); $s.TargetPath = (Join-Path $env:SystemRoot 'System32\wscript.exe'); $s.Arguments = ([char]34 + $env:VBS_TARGET + [char]34); $s.WorkingDirectory = $env:SCRIPT_DIR; $s.IconLocation = ($env:ICON_PATH + ',0'); $s.Description = 'FaradayPOS Venezuela - Sistema POS e Inventario'; $s.Save()"
if errorlevel 1 goto :SHORTCUT_WARN
echo [OK] Acceso directo "FaradayPOS Venezuela" creado en el Escritorio con su icono oficial.
goto :FINISH

:SHORTCUT_WARN
echo [AVISO] No se pudo crear el acceso directo automaticamente en el Escritorio.

:FINISH
echo.
echo =====================================================================
echo    INSTALACION COMPLETADA CON EXITO!
echo =====================================================================
echo.
echo Ya puede abrir el programa directamente desde su Escritorio:
echo   - Haga doble clic en el icono "FaradayPOS Venezuela" en su Escritorio.
echo   - O ejecute INICIAR_SISTEMA_NODEJS.bat dentro de esta carpeta.
echo.
pause
exit /b 0

:NODE_MISSING
echo.
echo =====================================================================
echo [ERROR CRITICO] Node.js no se encuentra instalado o no esta en PATH.
echo.
echo Para instalar Node.js:
echo 1. Visite la pagina oficial: https://nodejs.org/
echo 2. Descargue e instale la version "LTS".
echo 3. Durante la instalacion, asegurese de marcar "Add to PATH".
echo 4. Reinicie su consola o PC y vuelva a ejecutar este archivo.
echo =====================================================================
echo.
pause
exit /b 1

:NPM_FAILED
echo.
echo [ERROR] Ocurrio un fallo al instalar las dependencias con npm.
echo Verifique su conexion a internet e intente nuevamente.
echo.
pause
exit /b 1
