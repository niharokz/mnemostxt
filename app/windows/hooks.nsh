; Windows installer hooks (NSIS), included by Tauri's installer script.
; Adds "Open with MnemoTXT" to the right-click menu of every file and folder,
; like VS Code does, and (0.1.1) MnemoTXT to the "Open with" list of every
; file, which Windows 11 shows in its short right-click menu.
; Per-user install, so everything goes under HKCU.

!macro NSIS_HOOK_POSTINSTALL
  ; the name people see is MnemoTXT; the package and the .exe stay "mnemostxt"
  ; so updates install over the old version (Tauri names both after productName)
  IfFileExists "$SMPROGRAMS\${PRODUCTNAME}.lnk" 0 +2
    Rename "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$SMPROGRAMS\MnemoTXT.lnk"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCTNAME}" "DisplayName" "MnemoTXT"
  WriteRegStr HKCU "Software\Classes\*\shell\mnemostxt" "" "Open with MnemoTXT"
  WriteRegStr HKCU "Software\Classes\*\shell\mnemostxt" "Icon" "$INSTDIR\mnemostxt.exe"
  WriteRegStr HKCU "Software\Classes\*\shell\mnemostxt\command" "" '"$INSTDIR\mnemostxt.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Directory\shell\mnemostxt" "" "Open folder in MnemoTXT"
  WriteRegStr HKCU "Software\Classes\Directory\shell\mnemostxt" "Icon" "$INSTDIR\mnemostxt.exe"
  WriteRegStr HKCU "Software\Classes\Directory\shell\mnemostxt\command" "" '"$INSTDIR\mnemostxt.exe" "%1"'
  ; "Open with ›" for any file: the app itself, and a file type that names it
  WriteRegStr HKCU "Software\Classes\Applications\mnemostxt.exe" "FriendlyAppName" "MnemoTXT"
  WriteRegStr HKCU "Software\Classes\Applications\mnemostxt.exe\DefaultIcon" "" '"$INSTDIR\mnemostxt.exe",0'
  WriteRegStr HKCU "Software\Classes\Applications\mnemostxt.exe\shell\open\command" "" '"$INSTDIR\mnemostxt.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\MnemoTXT.File" "" "Text file (MnemoTXT)"
  WriteRegStr HKCU "Software\Classes\MnemoTXT.File" "FriendlyTypeName" "Text file (MnemoTXT)"
  WriteRegStr HKCU "Software\Classes\MnemoTXT.File\DefaultIcon" "" '"$INSTDIR\mnemostxt.exe",0'
  WriteRegStr HKCU "Software\Classes\MnemoTXT.File\shell\open" "FriendlyAppName" "MnemoTXT"
  WriteRegStr HKCU "Software\Classes\MnemoTXT.File\shell\open\command" "" '"$INSTDIR\mnemostxt.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\*\OpenWithProgids" "MnemoTXT.File" ""
  WriteRegStr HKCU "Software\Classes\*\OpenWithList\mnemostxt.exe" "" ""
  ; Explorer reads the new entries at once
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "Software\Classes\*\shell\mnemostxt"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\mnemostxt"
  DeleteRegKey HKCU "Software\Classes\Applications\mnemostxt.exe"
  DeleteRegKey HKCU "Software\Classes\MnemoTXT.File"
  DeleteRegValue HKCU "Software\Classes\*\OpenWithProgids" "MnemoTXT.File"
  DeleteRegKey HKCU "Software\Classes\*\OpenWithList\mnemostxt.exe"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
