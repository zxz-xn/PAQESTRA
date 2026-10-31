; Pacesync NSIS customisations.
; The installer is per-user (no elevation) and never writes sensitive registry
; values. On uninstall we ask whether to keep the data directory because it
; contains user favorites and routes.

!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION "Keep your Pacesync data (favorites, routes, settings and logs) in %LOCALAPPDATA%\Pacesync?$\r$\n$\r$\nChoose Yes to keep it, No to delete it." /SD IDYES IDYES pacesyncKeepData IDNO pacesyncDeleteData
    pacesyncDeleteData:
      RMDir /r "$LOCALAPPDATA\Pacesync"
      DetailPrint "Pacesync data deleted."
      Goto pacesyncUninstallDone
    pacesyncKeepData:
      DetailPrint "Pacesync data kept in $LOCALAPPDATA\Pacesync."
    pacesyncUninstallDone:
  ${endIf}
!macroend
