Unicode true
RequestExecutionLevel user

!include "MUI2.nsh"

!ifndef APP_VERSION
!error "APP_VERSION requis"
!endif
!ifndef APP_NAME
!define APP_NAME "KINE-CLINIC"
!endif
!define APP_ID "dz.kineclinic.app"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"

Name "${APP_NAME} ${APP_VERSION}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\${APP_NAME}"
InstallDirRegKey HKCU "Software\${APP_NAME}" "InstallLocation"

SetCompressor /SOLID lzma
SetCompressorDictSize 64
ShowInstDetails show
ShowUninstDetails show

!define MUI_ABORTWARNING
!define MUI_ICON "${APP_ICON}"
!define MUI_UNICON "${APP_ICON}"
!define MUI_WELCOMEPAGE_TITLE "Installation de KINE-CLINIC"
!define MUI_WELCOMEPAGE_TEXT "L’assistant va installer KINE-CLINIC sur cet ordinateur. Vos dossiers patients existants restent dans votre profil Windows et ne sont pas supprimés lors de la désinstallation."
!define MUI_FINISHPAGE_RUN "$INSTDIR/KINE-CLINIC.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Lancer KINE-CLINIC maintenant"
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR/LISEZMOI.txt"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Afficher les instructions"

!insertmacro MUI_PAGE_WELCOME
!ifdef LICENSE_FILE
!insertmacro MUI_PAGE_LICENSE "${LICENSE_FILE}"
!endif
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "French"

Section "KINE-CLINIC" SEC_MAIN
  SectionIn RO
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "${APP_SOURCE}/*"

  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\KINE-CLINIC.exe" "" "$INSTDIR\KINE-CLINIC.exe"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\Désinstaller KINE-CLINIC.lnk" "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\KINE-CLINIC.exe" "" "$INSTDIR\KINE-CLINIC.exe"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\${APP_NAME}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME} ${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "${APP_NAME}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\KINE-CLINIC.exe"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\Désinstaller KINE-CLINIC.lnk"
  RMDir "$SMPROGRAMS\${APP_NAME}"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  DeleteRegKey HKCU "Software\${APP_NAME}"
  RMDir /r "$INSTDIR"
  ; Les dossiers patients et sauvegardes du profil utilisateur sont conservés.
SectionEnd
