<#
.SYNOPSIS
  Runs the Codex app server that the desktop app and the loop share (ADR-058).

.DESCRIPTION
  With no switch: starts the server on loopback when it is not running, waits until
  it answers, and exits 0. The loop calls it this way.
  -OpenApp: also opens the Codex app connected to that server. The app must be
  closed first; the window waits until it is.
  -InstallShortcut: puts a "Codex (Loop)" shortcut for -OpenApp on the desktop.
  It never changes Codex settings. Opening the app with its usual icon still works;
  sessions the loop is running are then read-only in the app.
#>
param(
  [ValidateRange(1, 65535)] [int] $Port = 47631,
  [switch] $OpenApp,
  [switch] $InstallShortcut
)
$ErrorActionPreference = 'Stop'

function Test-Server {
  try { return (Invoke-WebRequest "http://127.0.0.1:$Port/readyz" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 } catch { return $false }
}

function Get-Connections { @(Get-NetTCPConnection -RemotePort $Port -State Established -ErrorAction SilentlyContinue | Where-Object RemoteAddress -eq '127.0.0.1') }

if ($InstallShortcut) {
  $link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Codex (Loop).lnk'))
  $link.TargetPath = 'powershell.exe'
  $link.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Port $Port -OpenApp"
  $link.IconLocation = "$((Get-AppxPackage OpenAI.Codex).InstallLocation)\app\ChatGPT.exe,0"
  $link.Save()
  Write-Host "Created $($link.FullName)"
  exit 0
}

# The app's own codex.exe, so the server speaks the same version as the app.
$package = Get-AppxPackage OpenAI.Codex
if (-not $package) { throw 'The Codex desktop app is not installed.' }
$app = Join-Path $package.InstallLocation 'app\ChatGPT.exe'
$codex = Join-Path $package.InstallLocation 'app\resources\codex.exe'

if ($OpenApp) {
  $running = @(Get-Process ChatGPT -ErrorAction SilentlyContinue)
  if ($running -and (Get-Connections | Where-Object OwningProcess -in $running.Id)) { Start-Process $app; exit 0 }
  if ($running) {
    Write-Host 'Codex 앱이 켜져 있습니다. 오른쪽 아래 트레이 아이콘에서 완전히 종료해 주세요. 종료되면 자동으로 이어집니다.'
    while (Get-Process ChatGPT -ErrorAction SilentlyContinue) { Start-Sleep 1 }
    Start-Sleep 2
  }
  # After an app update the old server is replaced, unless the loop is using it.
  $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($listener -and -not (Get-Connections)) {
    $server = Get-Process -Id $listener.OwningProcess
    if ($server.ProcessName -eq 'codex' -and $server.Path -ne $codex) { Stop-Process -Id $server.Id; Start-Sleep 1 }
  }
}

$ready = Test-Server
if (-not $ready) {
  # The same options the app passes to the server it starts itself.
  $arguments = @('-c', 'features.code_mode_host=true', 'app-server', '--listen', "ws://127.0.0.1:$Port", '--analytics-default-enabled',
    '-c', 'features.prefer_mxc=true', '-c', 'features.statsig_gates=true',
    '-c', 'plugins.codex-app-tools@openai-bundled.mcp_servers.codex_app.enabled=true', '-c', 'features.windows_sandbox_service=true')
  $log = Join-Path $env:TEMP 'codex-shared-server'
  $server = Start-Process $codex -ArgumentList $arguments -WorkingDirectory (Join-Path $env:USERPROFILE '.codex') -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err"
  for ($i = 0; $i -lt 20 -and -not $ready; $i++) { Start-Sleep 1; $ready = Test-Server }
}

if ($OpenApp) {
  if ($ready) { $env:CODEX_APP_SERVER_WS_URL = "ws://127.0.0.1:$Port" }
  else { Write-Host '함께 쓰는 서버가 켜지지 않아 앱을 평소대로 켭니다. 루프가 도는 세션에는 말을 걸 수 없습니다.'; Start-Sleep 5 }
  Start-Process $app
}
if (-not $ready) { exit 1 }
