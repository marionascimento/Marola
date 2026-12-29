; Extra steps of the Windows installer (electron-builder reads this file by its name).

; "Open at login" is an entry in the registry, written by the app: without this, it would stay behind. The
; uninstaller also runs in an update, which must keep the choice.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "local.marola.app"
  ${endIf}
!macroend
