# Additions to the electron-builder NSIS installer (the "classic" installer).
#
# In-app updates (desktop/updater.cjs) run it with "--updated" and WITHOUT /S, so
# the user sees the progress window while the files are replaced, instead of
# nothing for a minute. In that mode the two pages that would ask something are
# skipped: the update keeps the installation scope and starts Kompyle again by
# itself. A normal install (no --updated) is unchanged.

# "For whom?" page: an update keeps the scope of the installed copy.
!macro customInstallMode
  ${if} ${isUpdated}
    ${if} $hasPerMachineInstallation == "1"
    ${andIf} $hasPerUserInstallation == "0"
      StrCpy $isForceMachineInstall "1"
    ${else}
      StrCpy $isForceCurrentInstall "1"
    ${endif}
  ${endif}
!macroend

# Finish page: same as electron-builder's (with "Run Kompyle"), except that an
# update starts the app and closes the installer without waiting for a click.
!macro customFinishPage
  Function kompyleStartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function kompyleFinishPagePre
    ${if} ${isUpdated}
      HideWindow
      Call kompyleStartApp
      # Skipping the last page ends the installer.
      Abort
    ${endif}
  FunctionEnd

  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "kompyleStartApp"
  !define MUI_PAGE_CUSTOMFUNCTION_PRE kompyleFinishPagePre
  !insertmacro MUI_PAGE_FINISH
!macroend
