Set WshShell = CreateObject("WScript.Shell")
Set FSO = CreateObject("Scripting.FileSystemObject")
Set ProcEnv = WshShell.Environment("Process")

AppDir = FSO.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = AppDir
AppUrl = "http://localhost:3000"
HealthUrl = "http://127.0.0.1:3000/api/health"

Function IsServerReady()
    Dim xhr
    IsServerReady = False
    On Error Resume Next
    Set xhr = CreateObject("MSXML2.ServerXMLHTTP.6.0")
    If Err.Number <> 0 Then
        Err.Clear
        Set xhr = CreateObject("MSXML2.ServerXMLHTTP")
    End If
    If Err.Number = 0 Then
        xhr.setTimeouts 400, 400, 700, 700
        xhr.Open "GET", HealthUrl & "?t=" & Timer, False
        xhr.Send
        If Err.Number = 0 And xhr.Status = 200 Then
            IsServerReady = True
        End If
    End If
    On Error GoTo 0
End Function

Function FindNodeDir()
    Dim pf, pf86, localApp, candidates, dirPath
    pf = WshShell.ExpandEnvironmentStrings("%ProgramFiles%")
    pf86 = WshShell.ExpandEnvironmentStrings("%ProgramFiles(x86)%")
    localApp = WshShell.ExpandEnvironmentStrings("%LocalAppData%")

    candidates = Array( _
        pf & "\nodejs", _
        pf86 & "\nodejs", _
        localApp & "\Programs\nodejs" _
    )

    FindNodeDir = ""
    For Each dirPath In candidates
        If FSO.FileExists(dirPath & "\node.exe") Then
            FindNodeDir = dirPath
            Exit Function
        End If
    Next
End Function

' 1. Verificar mediante /api/health si FaradayPOS ya esta respondiendo en el puerto 3000
If Not IsServerReady() Then
    Dim NodeDir, NodeExe, HasProdBundle
    NodeDir = FindNodeDir()
    NodeExe = "node.exe"
    If NodeDir <> "" Then
        ProcEnv("PATH") = NodeDir & ";" & ProcEnv("PATH")
        NodeExe = NodeDir & "\node.exe"
    End If

    HasProdBundle = FSO.FileExists(AppDir & "\dist\server.cjs") And FSO.FileExists(AppDir & "\dist\index.html") And FSO.FolderExists(AppDir & "\dist\assets")

    ' Lanzar Node.js directamente sin cmd /c con comillas anidadas (evita fallos con rutas con espacios)
    If HasProdBundle Then
        ProcEnv("NODE_ENV") = "production"
        WshShell.Run """" & NodeExe & """ dist\server.cjs", 0, False
    Else
        ProcEnv("NODE_ENV") = ""
        ProcEnv("DISABLE_HMR") = "true"
        WshShell.Run "cmd /c npm run dev", 0, False
    End If

    ' Esperar activamente hasta que /api/health responda HTTP 200 (hasta ~30 segundos)
    Dim attempts, serverUp
    serverUp = False
    For attempts = 1 To 100
        WScript.Sleep 300
        If IsServerReady() Then
            serverUp = True
            Exit For
        End If
    Next

    If Not serverUp Then
        MsgBox "El servidor local de FaradayPOS no pudo iniciar en el tiempo esperado." & vbCrLf & vbCrLf & _
               "Por favor ejecuta 'INICIAR_SISTEMA_NODEJS.bat' para ver el detalle en consola o revisa:" & vbCrLf & _
               AppDir & "\datos_locales\server_startup.log", vbExclamation, "FaradayPOS Venezuela - Aviso de Inicio"
        WScript.Quit 1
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
