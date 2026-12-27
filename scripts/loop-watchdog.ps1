<#
.SYNOPSIS
  Alerts the developer when the loop on this PC stops (ADR-060).

.DESCRIPTION
  Runs on Windows, outside WSL, so it still works when WSL itself hangs. With no
  switch it makes one check: loop-run writes state\queue-scan.last about every
  two minutes, and when that time is too old on two checks in a row the script
  sends one alert, then one more when the loop runs again. It never restarts
  WSL or the loop.
  -Install: registers the "JDSnack Loop Watchdog" task that checks every 5 minutes.
  -Uninstall: removes that task.
  -SetWebhook: asks for the Discord webhook URL and stores it encrypted for this
  Windows user. Without it only the Windows notification is shown.
  -TestAlert: sends one test alert.
#>
param(
  [string] $LoopHome = (Join-Path $env:LOCALAPPDATA 'jdsnack-loop'),
  [ValidateRange(5, 1440)] [int] $StaleMinutes = 10,
  [switch] $Install,
  [switch] $Uninstall,
  [switch] $SetWebhook,
  [switch] $TestAlert
)
$ErrorActionPreference = 'Stop'
$TaskName = 'JDSnack Loop Watchdog'
$WorkerTaskName = 'JDSnack Loop Worker'
$StateDir = Join-Path $LoopHome 'state'
$StatePath = Join-Path $StateDir 'watchdog.json'
$HeartbeatPath = Join-Path $StateDir 'queue-scan.last'
$WebhookPath = Join-Path $LoopHome 'watchdog-webhook.txt'
$LogPath = Join-Path $LoopHome 'logs\watchdog.log'

function Write-Log([string] $message) {
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $LogPath) | Out-Null
  Add-Content -LiteralPath $LogPath -Encoding UTF8 -Value "[$((Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'))] $message"
}

function Show-Toast([string] $title, [string] $body) {
  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
  $xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
  $lines = $xml.GetElementsByTagName('text')
  $lines.Item(0).AppendChild($xml.CreateTextNode($title)) | Out-Null
  $lines.Item(1).AppendChild($xml.CreateTextNode($body)) | Out-Null
  $appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
}

function Send-Discord([string] $text) {
  $secure = ConvertTo-SecureString (Get-Content -LiteralPath $WebhookPath -Raw).Trim()
  $url = [System.Net.NetworkCredential]::new('', $secure).Password
  $json = @{ content = $text; allowed_mentions = @{ parse = @() } } | ConvertTo-Json -Compress -Depth 3
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  Invoke-RestMethod -Uri $url -Method Post -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json)) -TimeoutSec 15 | Out-Null
}

# True when the alert was delivered. With a webhook, Discord must accept it;
# otherwise the next check tries again. The URL never goes to the log.
function Send-Alert([string] $title, [string] $body) {
  $toast = $true
  try { Show-Toast $title $body } catch { $toast = $false; Write-Log "toast failed: $($_.Exception.GetType().Name)" }
  if (-not (Test-Path -LiteralPath $WebhookPath)) { return $toast }
  try { Send-Discord "**$title**`n$body"; return $true }
  catch { Write-Log "discord failed: $($_.Exception.GetType().Name)"; return $false }
}

function Test-Wsl {
  $probe = Start-Process wsl.exe -ArgumentList '--exec', 'true' -WindowStyle Hidden -PassThru
  if ($probe.WaitForExit(30000)) { return $probe.ExitCode -eq 0 }
  Stop-Process -Id $probe.Id -Force -ErrorAction SilentlyContinue
  return $false
}

function Read-State {
  $state = @{ lastCheck = 0; staleChecks = 0; alerted = $false }
  try {
    $saved = Get-Content -LiteralPath $StatePath -Raw | ConvertFrom-Json
    $state.lastCheck = [long] $saved.lastCheck
    $state.staleChecks = [int] $saved.staleChecks
    $state.alerted = [bool] $saved.alerted
  } catch { } # first check, or a file cut off by a shutdown
  return $state
}

function Invoke-Check {
  # A missing or disabled worker task means the loop was stopped on purpose.
  $worker = Get-ScheduledTask -TaskName $WorkerTaskName -TaskPath '\' -ErrorAction SilentlyContinue
  if (-not $worker -or -not $worker.Settings.Enabled) {
    Remove-Item -LiteralPath $StatePath -Force -ErrorAction SilentlyContinue
    return
  }
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  $state = Read-State
  # After sleep the loop needs a moment to run again, so counting starts over.
  if ($now - $state.lastCheck -gt 600) { $state.staleChecks = 0 }
  $state.lastCheck = $now

  $last = 0L
  if (Test-Path -LiteralPath $HeartbeatPath) {
    [void] [long]::TryParse((Get-Content -LiteralPath $HeartbeatPath -Raw), [ref] $last)
  }
  if ($now - $last -le $StaleMinutes * 60) {
    $state.staleChecks = 0
    if ($state.alerted -and (Send-Alert 'JDSnack 루프가 다시 돌고 있어요' '멈췄던 루프가 다시 작업을 확인하기 시작했어요.')) {
      $state.alerted = $false
      Write-Log 'loop recovered'
    }
  } else {
    $state.staleChecks++
    if ($state.staleChecks -ge 2 -and -not $state.alerted) {
      $since = if ($last -gt 0) { [DateTimeOffset]::FromUnixTimeSeconds($last).ToLocalTime().ToString('MM-dd HH:mm') } else { '기록 없음' }
      if (Test-Wsl) {
        $cause = 'wsl-ok'
        $body = "마지막 기록: $since`nWSL은 응답하지만 루프 기록이 멈췄어요. $LoopHome\logs\worker.log를 확인해 주세요."
      } else {
        $cause = 'wsl-not-responding'
        $body = "마지막 기록: $since`nWSL이 응답하지 않아요. PowerShell에서 wsl --shutdown을 실행하면 5분 안에 루프가 다시 시작돼요. WSL의 다른 작업도 함께 꺼져요."
      }
      Write-Log "loop stopped: last=$last cause=$cause worker-task=$($worker.State)"
      $state.alerted = [bool] (Send-Alert 'JDSnack 루프가 멈췄어요' $body)
    }
  }
  New-Item -ItemType Directory -Force -Path $StateDir | Out-Null
  [IO.File]::WriteAllText($StatePath, ($state | ConvertTo-Json -Compress))
}

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Removed '$TaskName'."
} elseif ($SetWebhook) {
  $secure = Read-Host 'Discord webhook URL' -AsSecureString
  if ([System.Net.NetworkCredential]::new('', $secure).Password -notmatch '^https://(discord|discordapp)\.com/api/webhooks/\d+/[\w-]+$') {
    throw 'Discord webhook URL이 아닙니다. https://discord.com/api/webhooks/ 로 시작하는 주소를 넣어 주세요.'
  }
  New-Item -ItemType Directory -Force -Path $LoopHome | Out-Null
  [IO.File]::WriteAllText($WebhookPath, (ConvertFrom-SecureString $secure))
  Write-Host "저장했습니다. -TestAlert로 확인해 주세요."
} elseif ($TestAlert) {
  if (-not (Send-Alert 'JDSnack 루프 알림 시험' '이 알림이 보이면 루프가 멈췄을 때도 여기로 알려 드려요.')) { throw "알림을 보내지 못했습니다. $LogPath 를 확인해 주세요." }
  Write-Host '시험 알림을 보냈습니다.'
} elseif ($Install) {
  # The copy in the worker clone follows main, so later fixes need no reinstall.
  $script = Join-Path $LoopHome 'repo\scripts\loop-watchdog.ps1'
  $action = New-ScheduledTaskAction -Execute 'conhost.exe' `
    -Argument ('--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}" -LoopHome "{1}"' -f $script, $LoopHome)
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
  $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 4) `
    -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
  # Interactive: the Windows notification needs the signed-in desktop.
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
    -Principal $principal -Description 'Alerts when the JDSnack loop on this PC stops (loop-watchdog).' -Force | Out-Null
  Write-Host "Registered '$TaskName'. Log: $LogPath"
} else {
  Invoke-Check
}
