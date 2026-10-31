; PAQESTRA NSIS customisations.
; The installer is per-user (no elevation) and never writes sensitive registry
; values. On uninstall we ask whether to keep the data directory because it
; contains user favorites and routes.

!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION "Keep your PAQESTRA data (favorites, routes, settings and logs) in %LOCALAPPDATA%\PAQESTRA?$\r$\n$\r$\nChoose Yes to keep it, No to delete it." /SD IDYES IDYES paqestraKeepData IDNO paqestraDeleteData
    paqestraDeleteData:
      RMDir /r "$LOCALAPPDATA\PAQESTRA"
      DetailPrint "PAQESTRA data deleted."
      Goto paqestraUninstallDone
    paqestraKeepData:
      DetailPrint "PAQESTRA data kept in $LOCALAPPDATA\PAQESTRA."
    paqestraUninstallDone:
  ${endIf}
!macroend
