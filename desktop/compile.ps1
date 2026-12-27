$app = Join-Path $payload '墨栈.exe'
$compilerFlags = @(
  '/utf8output','/nologo','/target:winexe','/platform:x64','/langversion:5','/codepage:65001','/optimize+','/warn:4','/warnaserror+',
  "/out:$app","/win32manifest:$here\app.manifest","/win32icon:$icon",
  '/r:System.Drawing.dll','/r:System.Windows.Forms.dll','/r:System.Net.Http.dll','/r:System.Web.Extensions.dll',
  "/r:$sdk\lib\net462\Microsoft.Web.WebView2.Core.dll","/r:$sdk\lib\net462\Microsoft.Web.WebView2.WinForms.dll"
)
$sources = @('AssemblyInfo.cs','NativeShared.cs','Backend.cs','StudioWindow.cs','NativeCode.cs','DesktopProgram.cs') | ForEach-Object { Join-Path $here $_ }
& $csc @compilerFlags @sources
if ($LASTEXITCODE -ne 0) { throw 'Desktop client compilation failed.' }

if (!$SkipInstaller) {
  $setupCompiler = (Get-Command makensis.exe).Source
  $stopList = Join-Path $stage 'CheckedFolders.nsh'
  $removeList = Join-Path $stage 'RemoveFiles.nsh'
  $files = @(Get-ChildItem -LiteralPath $payload -File -Force -Recurse)
  $directories = @(Get-ChildItem -LiteralPath $payload -Directory -Force -Recurse)
  function NsisPath([string]$path) {
    $relative = $path.Substring($payload.Length + 1)
    if ($relative.Contains('"') -or $relative.Contains('$')) { throw "Unsupported installer path $relative." }
    return $relative
  }
  $checks = @('  !insertmacro NoJunction "$LOCALAPPDATA\Programs"', '  !insertmacro NoJunction "$INSTDIR"')
  foreach ($dir in $directories) { $checks += '  !insertmacro NoJunction "$INSTDIR\' + (NsisPath $dir.FullName) + '"' }
  Set-Content -LiteralPath $stopList -Encoding utf8BOM -Value $checks
  $removals = @($files | ForEach-Object { '  Delete "$INSTDIR\' + (NsisPath $_.FullName) + '"' })
  $removals += @($directories | Sort-Object { $_.FullName.Length } -Descending | ForEach-Object { '  RMDir "$INSTDIR\' + (NsisPath $_.FullName) + '"' })
  Set-Content -LiteralPath $removeList -Encoding utf8BOM -Value $removals

  $setup = Join-Path $stage '墨栈-安装程序-x64.exe'
  $sizeKiB = [int][Math]::Ceiling(($files | Measure-Object -Property Length -Sum).Sum / 1KB)
  $definitions = @("/DPayload=$payload", "/DPayloadKiB=$sizeKiB", "/DAppIcon=$icon", "/DFolderChecks=$stopList", "/DRemovePayload=$removeList")
  & $setupCompiler /V3 /INPUTCHARSET UTF8 "/DOutputExe=$setup" @definitions "$here\setup.nsi"
  if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $setup)) { throw 'Installer compilation failed.' }
  if ($VerificationInstaller) {
    $sandbox = Join-Path $stage 'install-verification'
    $null = New-Item -ItemType Directory -Path $sandbox
    $testSetup = Join-Path $sandbox 'VerifyInstaller.exe'
    & $setupCompiler /V2 /INPUTCHARSET UTF8 "/DOutputExe=$testSetup" "/DVerificationRoot=$sandbox" @definitions "$here\setup.nsi"
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $testSetup)) { throw 'Verification installer compilation failed.' }
  }
}
Set-Content -LiteralPath (Join-Path $here 'build-root.txt') -Value $stage -Encoding utf8NoBOM
Write-Output $stage
