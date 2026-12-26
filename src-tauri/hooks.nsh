; INDD, INDT ve IDML için "Birlikte aç" kaydı. OpenWithProgids kullanılmaz: yeni bir kayıt görünce Windows varsayılanı yeniden soruyor.
; 0.2.1 o kaydı bırakmıştı; kurulum onu siler.
!macro OpenWith EXT
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" ".${EXT}" ""
  !insertmacro NoOpenWith "${EXT}"
!macroend
!macro NoOpenWith EXT
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "StipplaSpread.Import"
!macroend
!macro NSIS_HOOK_POSTINSTALL
  DeleteRegKey SHCTX "Software\Classes\StipplaSpread.Import"
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe" "FriendlyAppName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  !insertmacro OpenWith "indd"
  !insertmacro OpenWith "indt"
  !insertmacro OpenWith "idml"
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" ".stpspread" ""
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro NoOpenWith "indd"
  !insertmacro NoOpenWith "indt"
  !insertmacro NoOpenWith "idml"
  DeleteRegKey SHCTX "Software\Classes\StipplaSpread.Import"
  DeleteRegKey SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
