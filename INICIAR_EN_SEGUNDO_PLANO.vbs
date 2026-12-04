Set WshShell = CreateObject("WScript.Shell")
Set FSO = CreateObject("Scripting.FileSystemObject")

AppDir = FSO.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = AppDir

LauncherScript = AppDir & "\scripts\iniciar_silencioso.cjs"
If Not FSO.FileExists(LauncherScript) Then
    MsgBox "No se encontro el archivo scripts\iniciar_silencioso.cjs." & vbCrLf & _
           "Por favor ejecuta INICIAR_SISTEMA_NODEJS.bat o actualiza el programa.", vbExclamation, "FaradayPOS Venezuela"
    WScript.Quit 1
End If

' Localizar node.exe en las rutas estandar de Windows o usar el PATH del sistema
ProgramFiles = WshShell.ExpandEnvironmentStrings("%ProgramFiles%")
ProgramFilesX86 = WshShell.ExpandEnvironmentStrings("%ProgramFiles(x86)%")
LocalAppData = WshShell.ExpandEnvironmentStrings("%LocalAppData%")

NodeExe = ""
NodeCandidates = Array( _
    ProgramFiles & "\nodejs\node.exe", _
    ProgramFilesX86 & "\nodejs\node.exe", _
    LocalAppData & "\Programs\nodejs\node.exe" _
)

For Each Candidate In NodeCandidates
    If FSO.FileExists(Candidate) Then
        NodeExe = Candidate
        Exit For
    End If
Next

If NodeExe = "" Then
    NodeExe = "node.exe"
End If

' Lanzar el gestor silencioso en Node.js (sin ventana negra, sin WinHTTP ni comillas anidadas de cmd)
On Error Resume Next
WshShell.Run """" & NodeExe & """ """ & LauncherScript & """", 0, False
If Err.Number <> 0 Then
    MsgBox "No se pudo ejecutar Node.js (" & Err.Description & ")." & vbCrLf & vbCrLf & _
           "Verifica que Node.js este instalado o ejecuta INICIAR_SISTEMA_NODEJS.bat.", vbExclamation, "FaradayPOS Venezuela"
    WScript.Quit 1
End If
On Error GoTo 0
