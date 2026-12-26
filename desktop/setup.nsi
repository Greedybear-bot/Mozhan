Unicode true
!include "MUI2.nsh"
!include "WinVer.nsh"
!include "x64.nsh"

!define Product "墨栈"
!define AppExe "墨栈.exe"
!define AppRoot "CSDNArticleStudio"
!define Version "2.0.0"
!define Uninstaller "卸载墨栈.exe"
!ifdef VerificationRoot
  !define InstallLocation "${VerificationRoot}\installed"
  !define DesktopLink "${VerificationRoot}\desktop.lnk"
  !define MenuLink "${VerificationRoot}\programs.lnk"
  !define GuardWindow "墨栈 · 仅供安装自检"
  !define RegKey "Software\Microsoft\Windows\CurrentVersion\Uninstall\CSDNArticleStudio.Desktop.Verification"
!else
  !define InstallLocation "$LOCALAPPDATA\Programs\${AppRoot}"
  !define DesktopLink "$DESKTOP\${Product}.lnk"
  !define MenuLink "$SMPROGRAMS\${Product}.lnk"
  !define GuardWindow "${Product} · 桌面版"
  !define RegKey "Software\Microsoft\Windows\CurrentVersion\Uninstall\CSDNArticleStudio.Desktop"
!endif

Name "${Product}"
Caption "${Product} · 桌面版安装"
OutFile "${OutputExe}"
InstallDir "${InstallLocation}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 16
BrandingText "墨栈 · 落笔成文，积墨成栈"
VIProductVersion "${Version}.0"
VIAddVersionKey /LANG=2052 "ProductName" "${Product}"
VIAddVersionKey /LANG=2052 "FileDescription" "${Product}桌面版安装程序"
VIAddVersionKey /LANG=2052 "FileVersion" "${Version}"
VIAddVersionKey /LANG=2052 "ProductVersion" "${Version}"
VIAddVersionKey /LANG=2052 "LegalCopyright" "墨栈"

!define MUI_ICON "${AppIcon}"
!define MUI_UNICON "${AppIcon}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "安装 墨栈"
!define MUI_WELCOMEPAGE_TEXT "安装后，可从桌面或开始菜单直接落笔成文，积墨成栈。$\r$\n$\r$\n程序按当前 Windows 用户安装。现有工作台草稿、学习档案和处理历史将继续保留。"
!define MUI_FINISHPAGE_TITLE "桌面版安装完成"
!define MUI_FINISHPAGE_TEXT "你可以从桌面或开始菜单打开「墨栈」。$\r$\n$\r$\n草稿和写作档案独立保存，卸载程序也会保留。"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${AppExe}"
!define MUI_FINISHPAGE_RUN_TEXT "打开 墨栈"
!define MUI_UNCONFIRMPAGE_TEXT_TOP "将移除桌面客户端与快捷方式。已有草稿、学习档案和处理历史会保留。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

!macro RequireClosed
  FindWindow $0 "" "${GuardWindow}"
  ${If} $0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "工作台桌面窗口仍在打开。请先关闭窗口，待草稿保存后再运行此程序。" /SD IDOK
    SetErrorLevel 2
    Abort
  ${EndIf}
!macroend

!macro NoJunction Folder
  System::Call 'kernel32::GetFileAttributesW(w"${Folder}") i.r1'
  ${If} $1 != -1
    IntOp $2 $1 & 1024
    ${If} $2 != 0
      MessageBox MB_OK|MB_ICONEXCLAMATION "程序目录含有重定向的文件夹。为保护你电脑上的文件，安装或卸载已停止。" /SD IDOK
      SetErrorLevel 3
      Abort
    ${EndIf}
  ${EndIf}
!macroend

Function .onInit
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "${InstallLocation}"
  ${IfNot} ${AtLeastWin10}
  ${OrIfNot} ${IsNativeAMD64}
    MessageBox MB_OK|MB_ICONEXCLAMATION "此安装包需要 Windows 10 或 Windows 11（x64）。" /SD IDOK
    SetErrorLevel 4
    Abort
  ${EndIf}
  !insertmacro RequireClosed
  !include "${FolderChecks}"
FunctionEnd

Section "桌面客户端"
  SetShellVarContext current
  SetRegView 64
  SetOutPath "$INSTDIR"
  SetOverwrite on
  ClearErrors
  File /r "${Payload}\*"
  IfErrors failed
  WriteUninstaller "$INSTDIR\${Uninstaller}"
  IfErrors failed
  CreateShortCut "${MenuLink}" "$INSTDIR\${AppExe}" "" "$INSTDIR\${AppExe}" 0 SW_SHOWNORMAL "" "落笔成文，积墨成栈"
  CreateShortCut "${DesktopLink}" "$INSTDIR\${AppExe}" "" "$INSTDIR\${AppExe}" 0 SW_SHOWNORMAL "" "落笔成文，积墨成栈"
  WriteRegStr HKCU "${RegKey}" "DisplayName" "${Product} 桌面版"
  WriteRegStr HKCU "${RegKey}" "DisplayVersion" "${Version}"
  WriteRegStr HKCU "${RegKey}" "DisplayIcon" "$INSTDIR\${AppExe},0"
  WriteRegStr HKCU "${RegKey}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${RegKey}" "UninstallString" '$\"$INSTDIR\${Uninstaller}$\"'
  WriteRegStr HKCU "${RegKey}" "QuietUninstallString" '$\"$INSTDIR\${Uninstaller}$\" /S'
  WriteRegDWORD HKCU "${RegKey}" "NoModify" 1
  WriteRegDWORD HKCU "${RegKey}" "NoRepair" 1
  WriteRegDWORD HKCU "${RegKey}" "EstimatedSize" ${PayloadKiB}
  Goto done
failed:
  MessageBox MB_OK|MB_ICONSTOP "部分程序文件未能写入。请确认磁盘有足够空间、工作台已关闭，再运行安装程序。草稿档案未被更改。" /SD IDOK
  SetErrorLevel 1
  Abort
done:
SectionEnd

Function un.onInit
  SetShellVarContext current
  SetRegView 64
  StrCmp "$INSTDIR" "${InstallLocation}" located
  MessageBox MB_OK|MB_ICONEXCLAMATION "卸载程序必须在原来的文章工作台安装目录中运行。" /SD IDOK
  SetErrorLevel 3
  Abort
located:
  !insertmacro RequireClosed
  !include "${FolderChecks}"
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  !include "${RemovePayload}"
  Delete "${DesktopLink}"
  Delete "${MenuLink}"
  DeleteRegKey HKCU "${RegKey}"
  Delete "$INSTDIR\${Uninstaller}"
  RMDir "$INSTDIR"
SectionEnd
