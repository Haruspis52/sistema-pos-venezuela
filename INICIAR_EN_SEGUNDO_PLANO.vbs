Set WshShell = CreateObject("WScript.Shell")
Set FSO = CreateObject("Scripting.FileSystemObject")

AppDir = FSO.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = AppDir
AppUrl = "http://localhost:3000"

' 1. Verificar si el servidor ya esta activo en el puerto 3000 para evitar abrir procesos duplicados
PortCheckCmd = "cmd /c netstat -ano | findstr :3000 | findstr LISTENING"
IsRunning = WshShell.Run(PortCheckCmd, 0, True)

If IsRunning <> 0 Then
    ' Inicia el servidor Node.js en segundo plano de forma 100% silenciosa (sin ventana negra de consola)
    ' Usa el paquete compilado de produccion (bajo consumo de RAM) si existe, o modo dev como respaldo
    If FSO.FileExists(AppDir & "\dist\server.cjs") And FSO.FileExists(AppDir & "\dist\index.html") Then
        WshShell.Run "cmd /c set NODE_ENV=production&& node dist\server.cjs", 0, False
        WScript.Sleep 1500
    Else
        WshShell.Run "cmd /c npm run dev", 0, False
        WScript.Sleep 2800
    End If
End If

' 2. Buscar Google Chrome o Microsoft Edge para abrir FaradayPOS en Modo Aplicacion Nativa (--app) sin barra de direcciones
ProgramFiles = WshShell.ExpandEnvironmentStrings("%ProgramFiles%")
ProgramFilesX86 = WshShell.ExpandEnvironmentStrings("%ProgramFiles(x86)%")
LocalAppData = WshShell.ExpandEnvironmentStrings("%LocalAppData%")

BrowserPaths = Array( _
    ProgramFiles & "\Google\Chrome\Application\chrome.exe", _
    ProgramFilesX86 & "\Google\Chrome\Application\chrome.exe", _
    LocalAppData & "\Google\Chrome\Application\chrome.exe", _
    ProgramFiles & "\Microsoft\Edge\Application\msedge.exe", _
    ProgramFilesX86 & "\Microsoft\Edge\Application\msedge.exe", _
    LocalAppData & "\Microsoft\Edge\Application\msedge.exe" _
)

LaunchedNative = False
For Each Candidate In BrowserPaths
    If FSO.FileExists(Candidate) Then
        WshShell.Run """" & Candidate & """ --app=" & AppUrl & " --start-maximized", 1, False
        LaunchedNative = True
        Exit For
    End If
Next

' 3. Respaldo en caso de que el equipo use otro navegador predeterminado
If Not LaunchedNative Then
    WshShell.Run AppUrl, 1, False
End If
