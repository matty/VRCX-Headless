; The server's Setup for Windows, for people without Docker. Built by build-setup.sh; guide: docs/guide/install-windows.md.
; It puts Node, the release's server archive and WinSW in Program Files, and runs them as a service.
;
; Silent use, by the desktop app (overlay/src-electron/localServer.js):  Setup.exe /S [/LOCAL | /NETWORK] [/PORT=9000]
; Exits with 0 only once the server answers. Settings and data are kept when it runs again.
Unicode true
!include MUI2.nsh
!include nsDialogs.nsh
!include LogicLib.nsh
!include FileFunc.nsh
!include TextFunc.nsh
!include x64.nsh

!define NAME "VRCX-Headless Server"
!define SERVICE "VRCXHeadlessServer"
!define FOLDER "VRCX-Headless-Server"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${FOLDER}"

Name "${NAME}"
OutFile "${OUT_FILE}"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
ShowInstDetails show
BrandingText "${NAME} ${VERSION}"

VIProductVersion "${FILE_VERSION}"
VIAddVersionKey ProductName "${NAME}"
VIAddVersionKey ProductVersion "${VERSION}"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey FileDescription "${NAME} Setup"
VIAddVersionKey LegalCopyright "MIT License"

Var Place      ; ProgramData\VRCX-Headless-Server: settings, data and logs
Var Host
Var Port
Var IsUpdate
Var IsForeign  ; The folder in $Place was made by someone who is no administrator
Var RadioNetwork

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "This installs the server that stays signed in to VRChat and keeps your VRCX history. It runs in the background and starts with Windows, also when nobody is logged in.$\r$\n$\r$\nRunning it again updates the server and keeps your data and settings."
!insertmacro MUI_PAGE_WELCOME
Page custom AccessPage AccessPageLeave
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "The server is running"
!define MUI_FINISHPAGE_TEXT "Sign in to VRChat, then open the server and scan its QR code with a 2FA app. Do it soon: whoever opens it first sets up the sign-in.$\r$\n$\r$\nMoving your data from the VRCX desktop app? Untick the VRChat sign-in: it comes with your data."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Sign in to VRChat"
!define MUI_FINISHPAGE_RUN_FUNCTION SignIn
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Open the server"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION OpenServer
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipFinishOnUpdate
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

!macro Fail text
    DetailPrint "${text}"
    SetErrorLevel 3
    MessageBox MB_OK|MB_ICONSTOP "${text}" /SD IDOK
    Abort "${text}"
!macroend

; Every user may make a folder in ProgramData. Only one that belongs to the administrators (S-1-5-32-544) or Windows is
; from an earlier Setup; in any other, neither the rights nor the settings can be trusted.
; The commands here do without Get-Acl: Windows PowerShell can't load it when PowerShell 7 started Setup.
!macro CheckOwner
    StrCpy $IsForeign 0
    ${If} ${FileExists} "$Place\*.*"
        nsExec::Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$ErrorActionPreference = $\'Stop$\'; $$owner = [IO.Directory]::GetAccessControl($\'$Place$\').GetOwner([Security.Principal.SecurityIdentifier]).Value; if ($$owner -eq $\'S-1-5-32-544$\' -or $$owner -eq $\'S-1-5-18$\') { exit 10 } else { exit 11 }"'
        Pop $0
        ${If} $0 == 11
            StrCpy $IsForeign 1
        ${ElseIf} $0 != 10
            ; It may hold the user's data, so it stays as it is.
            !insertmacro Fail "Setup could not check who owns $Place ($0). Nothing in it was changed."
        ${EndIf}
    ${EndIf}
!macroend

; Lets in administrators, Windows and, with `rights`, the service, and nobody else. It replaces the whole list: icacls
; would keep what somebody else had been given.
!macro Protect folder rights
    CreateDirectory "${folder}"
    nsExec::ExecToLog '"$SYSDIR\icacls.exe" "${folder}" /setowner *S-1-5-32-544 /Q'
    Pop $0
    nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$ErrorActionPreference = $\'Stop$\'; $$service = (New-Object Security.Principal.NTAccount $\'NT SERVICE\${SERVICE}$\').Translate([Security.Principal.SecurityIdentifier]).Value; $$list = New-Object Security.AccessControl.DirectorySecurity; $$list.SetSecurityDescriptorSddlForm($\'D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;${rights};;;$\' + $$service + $\')$\', $\'Access$\'); [IO.Directory]::SetAccessControl($\'${folder}$\', $$list)"'
    Pop $0
    ${If} $0 != 0
        !insertmacro Fail "The folder ${folder} could not be protected ($0)."
    ${EndIf}
!macroend
!define READ 0x1200a9
!define MODIFY 0x1301bf

!macro Places
    SetRegView 64
    SetShellVarContext all
    StrCpy $INSTDIR "$PROGRAMFILES64\${FOLDER}"
    StrCpy $Place "$APPDATA\${FOLDER}"
!macroend

Function .onInit
    !insertmacro Places
    ${IfNot} ${RunningX64}
    ${AndIfNot} ${IsNativeARM64}
        !insertmacro Fail "This needs a 64-bit Windows."
    ${EndIf}
    !insertmacro CheckOwner
    ${If} $IsForeign != 1
    ${AndIf} ${FileExists} "$Place\server.env"
        StrCpy $IsUpdate 1
    ${EndIf}

    ; Without being told, a silent install is not reachable from other devices.
    StrCpy $Host "127.0.0.1"
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} $0 "/NETWORK" $1
    ${IfNot} ${Errors}
        StrCpy $Host "0.0.0.0"
    ${EndIf}
    StrCpy $Port "9000"
    ClearErrors
    ${GetOptions} $0 "/PORT=" $1
    ${IfNot} ${Errors}
        IntOp $1 $1 + 0
        ${If} $1 < 1
        ${OrIf} $1 > 65535
            !insertmacro Fail "Not a port."
        ${EndIf}
        StrCpy $Port $1
    ${EndIf}
FunctionEnd

Function AccessPage
    ${If} $IsUpdate == 1
        Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "Who can connect" "Everyone needs the sign-in code you set up after this."
    nsDialogs::Create 1018
    Pop $0
    ${NSD_CreateRadioButton} 0 10u 100% 12u "This computer and other devices on my network"
    Pop $RadioNetwork
    ${NSD_CreateRadioButton} 0 28u 100% 12u "Only this computer"
    Pop $1
    ${NSD_CreateLabel} 0 52u 100% 24u "You can change this later in the settings file, which the Start menu has."
    Pop $2
    ${NSD_Check} $RadioNetwork
    nsDialogs::Show
FunctionEnd

Function AccessPageLeave
    ${NSD_GetState} $RadioNetwork $0
    ${If} $0 == ${BST_CHECKED}
        StrCpy $Host "0.0.0.0"
    ${Else}
        StrCpy $Host "127.0.0.1"
    ${EndIf}
FunctionEnd

Section
    SetOutPath $INSTDIR
    ${If} ${FileExists} "$INSTDIR\vrcx-headless-service.exe"
        DetailPrint "Stopping the server"
        nsExec::ExecToLog '"$INSTDIR\vrcx-headless-service.exe" stopwait'
        Pop $0
    ${EndIf}
    ; Only what Setup itself put there: what is left of an older version would be run.
    RMDir /r "$INSTDIR\app"
    Delete "$INSTDIR\url"
    ClearErrors
    File /oname=node.exe "${NODE_DIR}\node.exe"
    File /oname=vrcx-headless-service.exe "${WINSW}"
    File vrcx-headless-service.xml
    File vrcx-headless.cmd
    File wait-for-server.mjs
    File /oname=VRCX.ico "${ICON}"
    File /r "${APP_DIR}"
    SetOutPath "$INSTDIR\licenses"
    File /oname=node.txt "${NODE_DIR}\LICENSE"
    File /oname=winsw.txt "${WINSW_LICENSE}"
    File /oname=vrcx-headless.txt "${LICENSE_FILE}"
    ${If} ${Errors}
        !insertmacro Fail "Some files could not be written. Close other programs that use the server and try again."
    ${EndIf}
    SetOutPath $INSTDIR
    WriteUninstaller "$INSTDIR\uninstall.exe"

    DetailPrint "Installing the service"
    nsExec::ExecToLog '"$SYSDIR\sc.exe" query ${SERVICE}'
    Pop $0
    ${If} $0 != 0
        nsExec::ExecToLog '"$INSTDIR\vrcx-headless-service.exe" install'
        Pop $0
        ${If} $0 != 0
            !insertmacro Fail "The service could not be installed ($0)."
        ${EndIf}
    ${EndIf}
    ; An account that is this service and nothing else, made by Windows. It has no password.
    nsExec::ExecToLog '"$SYSDIR\sc.exe" config ${SERVICE} obj= "NT SERVICE\${SERVICE}"'
    Pop $0
    ${If} $0 != 0
        !insertmacro Fail "The service's account could not be set ($0)."
    ${EndIf}

    ; None of the rights Windows gives services, of which one is enough to become an administrator.
    nsExec::ExecToLog '"$SYSDIR\sc.exe" privs ${SERVICE} SeChangeNotifyPrivilege'
    Pop $0
    ${If} $0 != 0
        !insertmacro Fail "The service's rights could not be set ($0)."
    ${EndIf}

    ; The database holds the VRChat session: administrators, Windows (S-1-5-18) and the service only. The service writes
    ; in its two folders but not beside them, where administrators keep the settings and files to import.
    !insertmacro CheckOwner  ; Again: it may have been made since Setup was opened.
    ${If} $IsForeign == 1
        System::Call 'kernel32::GetTickCount() i .r0'
        DetailPrint "Moving a folder that another user made to $Place-moved-$0"
        ClearErrors
        Rename "$Place" "$Place-moved-$0"
        ${If} ${Errors}
            !insertmacro Fail "Another user made the folder $Place, and it could not be moved. Delete it and try again."
        ${EndIf}
    ${EndIf}
    StrCpy $2 0
    ${IfNot} ${FileExists} "$Place\*.*"
        StrCpy $2 1
    ${EndIf}
    !insertmacro Protect "$Place" ${READ}
    ; Nobody else can add anything from here on. What is in a new folder already was put there while it was open.
    ${If} $2 == 1
        ${If} ${FileExists} "$Place\data"
        ${OrIf} ${FileExists} "$Place\logs"
        ${OrIf} ${FileExists} "$Place\server.env"
            !insertmacro Fail "Another user wrote in $Place during Setup. Delete it and try again."
        ${EndIf}
    ${EndIf}
    !insertmacro Protect "$Place\data" ${MODIFY}
    !insertmacro Protect "$Place\logs" ${MODIFY}

    ${IfNot} ${FileExists} "$Place\server.env"
        ; ANSI: Node reads a byte order mark as part of the first name.
        FileOpen $1 "$Place\server.env" w
        FileWrite $1 "# Settings of the VRCX-Headless server, one NAME=value per line.$\r$\n"
        FileWrite $1 "# All of them: https://github.com/${REPO}/blob/main/docs/guide/configuration.md$\r$\n"
        FileWrite $1 "# Apply a change with: vrcx-headless restart$\r$\n$\r$\n"
        FileWrite $1 "# 127.0.0.1: only this computer can connect. 0.0.0.0: other devices too.$\r$\n"
        FileWrite $1 "VRCX_SERVER_HOST=$Host$\r$\n"
        FileWrite $1 "VRCX_SERVER_PORT=$Port$\r$\n"
        FileClose $1
    ${EndIf}

    ; For the local network only. It changes nothing while the server listens on 127.0.0.1.
    nsExec::ExecToLog '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="${NAME}"'
    Pop $0
    nsExec::ExecToLog '"$SYSDIR\netsh.exe" advfirewall firewall add rule name="${NAME}" dir=in action=allow program="$INSTDIR\node.exe" protocol=TCP remoteip=localsubnet'
    Pop $0

    CreateDirectory "$SMPROGRAMS\${NAME}"
    CreateShortcut "$SMPROGRAMS\${NAME}\Open the server.lnk" "$SYSDIR\cmd.exe" '/c for /f %u in (url) do start "" %u' "$INSTDIR\VRCX.ico" 0 SW_SHOWMINIMIZED
    CreateShortcut "$SMPROGRAMS\${NAME}\Sign in to VRChat.lnk" "$INSTDIR\vrcx-headless.cmd" "login" "$INSTDIR\VRCX.ico"
    CreateShortcut "$SMPROGRAMS\${NAME}\Commands.lnk" "$INSTDIR\vrcx-headless.cmd" "" "$INSTDIR\VRCX.ico"
    CreateShortcut "$SMPROGRAMS\${NAME}\Settings.lnk" "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" '-NoProfile -WindowStyle Hidden -Command "Start-Process -Verb RunAs notepad.exe $\'$Place\server.env$\'"' "$INSTDIR\VRCX.ico"

    WriteRegStr HKLM "${UNINSTALL_KEY}" DisplayName "${NAME}"
    WriteRegStr HKLM "${UNINSTALL_KEY}" DisplayVersion "${VERSION}"
    WriteRegStr HKLM "${UNINSTALL_KEY}" DisplayIcon "$INSTDIR\VRCX.ico"
    WriteRegStr HKLM "${UNINSTALL_KEY}" Publisher "VRCX-Headless"
    WriteRegStr HKLM "${UNINSTALL_KEY}" URLInfoAbout "https://github.com/${REPO}"
    WriteRegStr HKLM "${UNINSTALL_KEY}" UninstallString '"$INSTDIR\uninstall.exe"'
    WriteRegStr HKLM "${UNINSTALL_KEY}" QuietUninstallString '"$INSTDIR\uninstall.exe" /S'
    WriteRegDWORD HKLM "${UNINSTALL_KEY}" NoModify 1
    WriteRegDWORD HKLM "${UNINSTALL_KEY}" NoRepair 1

    DetailPrint "Starting the server"
    nsExec::ExecToLog '"$SYSDIR\sc.exe" start ${SERVICE}'
    Pop $0
    ${If} $0 != 0
        !insertmacro Fail "The service could not be started ($0). Its log is in $Place\logs."
    ${EndIf}
    nsExec::ExecToLog '"$INSTDIR\node.exe" --env-file-if-exists="$Place\server.env" "$INSTDIR\wait-for-server.mjs"'
    Pop $0
    ${If} $0 != 0
        !insertmacro Fail "The server did not answer. If another program uses its port, change VRCX_SERVER_PORT in $Place\server.env and restart it. Its log is in $Place\logs."
    ${EndIf}
SectionEnd

Function SkipFinishOnUpdate
    ${If} $IsUpdate == 1
        Abort
    ${EndIf}
FunctionEnd

Function SignIn
    Exec '"$SYSDIR\cmd.exe" /k ""$INSTDIR\vrcx-headless.cmd" login"'
FunctionEnd

Function OpenServer
    FileOpen $1 "$INSTDIR\url" r
    FileRead $1 $0
    FileClose $1
    ${TrimNewLines} $0 $0
    ExecShell open $0
FunctionEnd

Function un.onInit
    !insertmacro Places
FunctionEnd

Section Uninstall
    nsExec::ExecToLog '"$INSTDIR\vrcx-headless-service.exe" stopwait'
    Pop $0
    nsExec::ExecToLog '"$INSTDIR\vrcx-headless-service.exe" uninstall'
    Pop $0
    nsExec::ExecToLog '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="${NAME}"'
    Pop $0
    RMDir /r "$INSTDIR\app"
    RMDir /r "$INSTDIR\licenses"
    Delete "$INSTDIR\*.*"
    RMDir "$INSTDIR"
    RMDir /r "$SMPROGRAMS\${NAME}"
    DeleteRegKey HKLM "${UNINSTALL_KEY}"
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Delete your data too? That is the server's whole VRCX history, its backups and its settings, in $Place." /SD IDNO IDNO keep
    RMDir /r "$Place"
    keep:
SectionEnd
