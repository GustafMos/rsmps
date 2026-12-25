; Custom NSIS page for the RSMPS installer (electron-builder `nsis.include`).
; An UNTICKED checkbox: "Download FFmpeg after install". This installer downloads nothing. If ticked it only writes
; %APPDATA%\RSMPS\addon-requests.json; on first launch the app reads and deletes that file and runs its own, single
; add-on install flow (download, SHA-256 check, unpack). See desktop/addons/ and docs/RELEASING.md.
!include nsDialogs.nsh
!include LogicLib.nsh

; The script is compiled twice (installer, then the uninstaller stub); the page functions exist only in the installer pass.
!ifndef BUILD_UNINSTALLER
Var RsmpsFfmpegBox
Var RsmpsFfmpegWanted

Function RsmpsAddonsPageCreate
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 24u "Optional add-on (you can also add it later from the Plugins dialog)"
  Pop $0
  ${NSD_CreateCheckbox} 0 30u 100% 52u "Download FFmpeg after install (enables ProRes-compatible export).$\r$\nGPL-3.0-or-later build, downloaded by RSMPS from github.com (Gyan Doshi's FFmpeg builds), about 110 MB, checksum-verified. RSMPS does not include FFmpeg; this installer downloads nothing."
  Pop $RsmpsFfmpegBox
  ${NSD_SetState} $RsmpsFfmpegBox ${BST_UNCHECKED}
  nsDialogs::Show
FunctionEnd

Function RsmpsAddonsPageLeave
  ${NSD_GetState} $RsmpsFfmpegBox $RsmpsFfmpegWanted
FunctionEnd
!endif

!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
  Page custom RsmpsAddonsPageCreate RsmpsAddonsPageLeave
!macroend

; The `rsmps` command: the same file desktop/command.mjs writes (command.test.mjs compares them), in a folder that is on every
; user's PATH. A rsmps.cmd without our marker line is somebody else's and is left alone. PATH itself is never changed.
; Sets $R0 = the file, $R1 = "none", "ours" or "other".
!macro RsmpsFindCommand
  ReadEnvStr $R0 LOCALAPPDATA
  StrCpy $R0 "$R0\Microsoft\WindowsApps\rsmps.cmd"
  StrCpy $R1 "none"
  ${If} ${FileExists} "$R0"
    StrCpy $R1 "other"
    FileOpen $R2 "$R0" r
    FileRead $R2 $R3
    FileRead $R2 $R3
    FileClose $R2
    ${If} $R3 == "rem RSMPS command (made by the RSMPS app)$\r$\n"
      StrCpy $R1 "ours"
    ${EndIf}
  ${EndIf}
!macroend

!macro RsmpsWriteCommand
  !insertmacro RsmpsFindCommand
  ${If} $R1 != "other"
    ; $R4 = resources\cli, with %LOCALAPPDATA% when it lies there
    StrCpy $R4 "$INSTDIR\resources\cli"
    ReadEnvStr $R5 LOCALAPPDATA
    StrCpy $R5 "$R5\"
    StrLen $R6 $R5
    StrCpy $R7 $R4 $R6
    ${If} $R7 == $R5
      StrCpy $R7 $R4 "" $R6
      StrCpy $R4 "%LOCALAPPDATA%\$R7"
    ${EndIf}
    ClearErrors
    FileOpen $R2 "$R0" w
    ${IfNot} ${Errors}
      FileWrite $R2 '@echo off$\r$\n'
      FileWrite $R2 'rem RSMPS command (made by the RSMPS app)$\r$\n'
      FileWrite $R2 'setlocal DisableDelayedExpansion$\r$\n'
      FileWrite $R2 '"$R4\node.exe" "$R4\entry.mjs" %*$\r$\n'
      FileWrite $R2 'exit /b %errorlevel%$\r$\n'
      FileClose $R2
    ${EndIf}
  ${EndIf}
!macroend

; The live wallpaper runs from the same RSMPS.exe, so it is stopped before files are replaced or removed. "Start with Windows" stays as
; the person left it. The helper file marks an install that knows --wallpaper (an older RSMPS.exe would open the editor instead).
!macro RsmpsStopWallpaper
  ${If} ${FileExists} "$INSTDIR\resources\wallpaper\rsmps-wallpaper.exe"
    ExecWait '"$INSTDIR\RSMPS.exe" --wallpaper --stop --keep-autostart'
  ${EndIf}
!macroend

!macro customInit
  !insertmacro RsmpsStopWallpaper
!macroend

!macro customUnInit
  !insertmacro RsmpsStopWallpaper
!macroend

!macro customInstall
  !insertmacro RsmpsWriteCommand
  ${If} $RsmpsFfmpegWanted == ${BST_CHECKED}
    CreateDirectory "$APPDATA\RSMPS"
    FileOpen $0 "$APPDATA\RSMPS\addon-requests.json" w
    FileWrite $0 '{"ffmpeg":true}'
    FileClose $0
  ${EndIf}
!macroend

; Uninstall: remove the "RSMPS Camera" virtual camera registration (best effort; needs admin, so it asks via UAC and any
; failure or a declined prompt is ignored). Only if the camera was shipped in this install.
!macro customUnInstall
  ; not while an update replaces the app: the command stays (the new install writes it again)
  ${IfNot} ${isUpdated}
    !insertmacro RsmpsFindCommand
    ${If} $R1 == "ours"
      Delete "$R0"
    ${EndIf}
    ; the wallpaper's "Start with Windows" (desktop/wallpaper.mjs)
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "rip.scorpy.rsmps.wallpaper"
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\resources\camera\rsmps-camera.exe"
    ExecShellWait "runas" "$INSTDIR\resources\camera\rsmps-camera.exe" "unregister" SW_HIDE
  ${EndIf}
!macroend
