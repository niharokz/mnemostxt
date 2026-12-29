# Starts the portable zip and the installed-style app on a throw-away Windows
# machine and checks which folders each one uses.
# It writes to %APPDATA%: do not run it on a computer with MnemoTXT installed.
param([Parameter(Mandatory = $true)][string]$Zip)
$ErrorActionPreference = 'Stop'
if (-not $env:CI) { throw 'only for CI: it creates and deletes MnemoTXT folders in %APPDATA%' }

$root = Join-Path $env:TEMP "mnemostxt-test-$PID"
$portable = "$root\portable"
$installed = "$root\installed"
$old = "$env:APPDATA\ar.nih.mnemostxt"
$own = @("$env:APPDATA\mnemostxt", "$env:LOCALAPPDATA\mnemostxt")
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'

function Check($what, $ok) {
  if (-not $ok) { throw "FAILED: $what" }
  Write-Host "ok  $what"
}
function WaitFor($seconds, $test) {
  for ($i = 0; $i -lt $seconds * 2; $i++) { if (& $test) { return $true }; Start-Sleep -Milliseconds 500 }
  return $false
}

# WebView2: part of Windows 11, not always of a server
$id = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
$keys = "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$id", "HKCU:\Software\Microsoft\EdgeUpdate\Clients\$id"
if (-not ($keys | Where-Object { Test-Path $_ })) {
  Write-Host 'installing WebView2'
  $setup = Join-Path $env:TEMP 'webview2.exe'
  Invoke-WebRequest -UseBasicParsing 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $setup
  Start-Process $setup -ArgumentList '/silent', '/install' -Wait
}

Expand-Archive $Zip $portable
New-Item -ItemType Directory $installed | Out-Null
Copy-Item "$portable\mnemostxt.exe" $installed
New-Item -ItemType Directory $old | Out-Null
Set-Content "$old\bootstrap.json" '{}'
$p = $null; $i = $null
try {
  $p = Start-Process "$portable\mnemostxt.exe" -PassThru
  Check 'portable: WebView2 data is in data\' (WaitFor 40 { Test-Path "$portable\data\EBWebView" })
  Start-Sleep 5
  Check 'portable: still running' (-not $p.HasExited)
  Check 'portable: nothing in %APPDATA% or %LOCALAPPDATA%' (-not ($own | Where-Object { Test-Path $_ }))
  Check 'portable: old folders not moved' (Test-Path "$old\bootstrap.json")
  Check 'portable: no start-up entry' (-not (Get-ItemProperty $run -ErrorAction SilentlyContinue).mnemostxt)

  $again = Start-Process "$portable\mnemostxt.exe" -PassThru
  Check 'portable: a second start hands over to the first' ($again.WaitForExit(20000))

  $i = Start-Process "$installed\mnemostxt.exe" -PassThru
  Check 'installed: WebView2 data is in %LOCALAPPDATA%' (WaitFor 40 { Test-Path "$env:LOCALAPPDATA\mnemostxt\EBWebView" })
  Start-Sleep 3
  Check 'installed: old folders moved as before' ((Test-Path "$env:APPDATA\mnemostxt\bootstrap.json") -and -not (Test-Path $old))
  Check 'installed: no data\ next to the exe' (-not (Test-Path "$installed\data"))
  Check 'both run at the same time' (-not $p.HasExited -and -not $i.HasExited)
} finally {
  foreach ($x in $p, $i) { if ($x -and -not $x.HasExited) { Stop-Process -Id $x.Id -Force } }
}
Write-Host 'portable and installed keep apart'
