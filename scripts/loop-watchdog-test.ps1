$ErrorActionPreference = 'Stop'
$watchdog = Join-Path $PSScriptRoot 'loop-watchdog.ps1'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('jdsnack-watchdog-' + [guid]::NewGuid())
$statePath = Join-Path $fixture 'state/watchdog.json'
$heartbeat = Join-Path $fixture 'state/queue-scan.last'
$webhookUrl = 'https://hooks.slack.com/services/T123/B123/secrettoken'
$env:LOCALAPPDATA = $fixture
$env:USERDOMAIN = 'test'
$env:USERNAME = 'worker'
$worker = @{ State = 'Running'; Settings = @{ Enabled = $true } }
$fake = @{ Worker = $worker; WslHangs = $false; SlackFails = $false; Webhook = $webhookUrl; Action = $null }
$sent = [System.Collections.Generic.List[string]]::new()
$tasks = [System.Collections.Generic.List[string]]::new()

function Get-ScheduledTask { param($TaskName, $TaskPath, $ErrorAction) $fake.Worker }
function Start-ScheduledTask { param($TaskName, $TaskPath, $ErrorAction) $tasks.Add("start $TaskName") }
function Start-Sleep { }
function New-ScheduledTaskAction { param($Execute, $Argument) $fake.Action = "$Execute $Argument"; 'action' }
function New-ScheduledTaskTrigger { 'trigger' }
function New-ScheduledTaskSettingsSet { 'settings' }
function New-ScheduledTaskPrincipal { 'principal' }
function Register-ScheduledTask { param($TaskName) $tasks.Add("register $TaskName") }
function Unregister-ScheduledTask { param($TaskName, [switch] $Confirm, $ErrorAction) $tasks.Add("unregister $TaskName") }
function Stop-Process { param($Id, [switch] $Force, $ErrorAction) if ($Id -ne 4242) { throw "Unexpected process: $Id" } }
function Read-Host { param($Prompt, [switch] $AsSecureString) ConvertTo-SecureString $fake.Webhook -AsPlainText -Force }
function Start-Process {
    param($FilePath, $ArgumentList, $WindowStyle, [switch] $PassThru)
    $command = "$FilePath $($ArgumentList -join ' ')"
    if ($command -cnotin 'wsl.exe --exec true', 'wsl.exe --shutdown') { throw "Unexpected process: $command" }
    if ($command -clike '*--shutdown') { $tasks.Add('shutdown') }
    $probe = [pscustomobject] @{ Id = 4242; ExitCode = 0 }
    $probe | Add-Member ScriptMethod WaitForExit { param($ms) -not $fake.WslHangs }
    $probe
}
function Invoke-RestMethod {
    param($Uri, $Method, $ContentType, $Body, $TimeoutSec)
    if ($Uri -cne $webhookUrl) { throw 'Unexpected webhook URL' }
    if ($fake.SlackFails) { throw "cannot reach $Uri" }
    $sent.Add(([Text.Encoding]::UTF8.GetString($Body) | ConvertFrom-Json).text)
}

function Assert([bool] $condition, [string] $message) { if (-not $condition) { throw $message } }
function Get-Epoch { [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() }
function Set-Heartbeat([int] $minutesAgo) { Set-Content -LiteralPath $heartbeat -Value ((Get-Epoch) - $minutesAgo * 60) }
function Invoke-Watchdog { & $watchdog -LoopHome $fixture }
function Reset-State { Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue; $sent.Clear() }

try {
    New-Item -ItemType Directory -Path (Join-Path $fixture 'state') -Force | Out-Null

    # Windows PowerShell 5.1 reads a script without a BOM in the PC's code page.
    $head = [IO.File]::ReadAllBytes($watchdog)[0..2] -join ','
    Assert ($head -ceq '239,187,191') 'loop-watchdog.ps1 must keep its UTF-8 BOM.'

    $fake.Webhook = 'https://example.com/hook'
    $rejected = $false
    try { & $watchdog -LoopHome $fixture -SetWebhook } catch { $rejected = $true }
    Assert $rejected 'A URL that is not a Slack webhook must be rejected.'
    $fake.Webhook = $webhookUrl
    & $watchdog -LoopHome $fixture -SetWebhook
    & $watchdog -LoopHome $fixture -TestAlert
    Assert ($sent.Count -eq 1) 'The test alert must be sent.'

    # A running loop is quiet.
    Reset-State
    Set-Heartbeat 2
    Invoke-Watchdog; Invoke-Watchdog
    Assert ($sent.Count -eq 0) 'A running loop must not alert.'

    # The 12-26 case: WSL hangs while Task Scheduler still says Running.
    $fake.WslHangs = $true
    Set-Heartbeat 30
    Invoke-Watchdog
    Assert ($sent.Count -eq 0) 'The first stale check must wait for a second one.'
    Invoke-Watchdog
    Assert ($sent.Count -eq 1 -and $sent[0] -like '*멈췄어요*자동으로 다시 시작*') "WSL hang must alert: $sent"
    Assert (($tasks -join ',') -ceq 'shutdown,start JDSnack Loop Worker') "WSL hang must restart WSL and the worker: $tasks"
    Invoke-Watchdog
    Assert ($sent.Count -eq 1) 'One stop must alert once.'
    Set-Heartbeat 1
    Invoke-Watchdog; Invoke-Watchdog
    Assert ($sent.Count -eq 2 -and $sent[1] -like '*다시 돌고*') "Recovery must be reported once: $sent"
    Assert ($tasks.Count -eq 2) "One stop must restart WSL once: $tasks"

    # The restart did not help: say so once, without another shutdown, even when
    # the first alert could not be delivered.
    Reset-State
    $tasks.Clear()
    $fake.SlackFails = $true
    Set-Heartbeat 30
    Invoke-Watchdog; Invoke-Watchdog
    $fake.SlackFails = $false
    1..6 | ForEach-Object { Invoke-Watchdog }
    Assert ($sent.Count -eq 2 -and $sent[0] -like '*자동으로 다시 시작*' -and $sent[1] -like '*아직 멈춰*') "A failed restart must be reported once: $sent"
    Assert ($tasks.Count -eq 2) "A failed alert must not restart WSL again: $tasks"
    $tasks.Clear()

    # WSL answers but the runner is stuck.
    Reset-State
    $fake.WslHangs = $false
    Set-Heartbeat 30
    Invoke-Watchdog; Invoke-Watchdog
    Assert ($sent.Count -eq 1 -and $sent[0] -like '*worker.log*' -and $sent[0] -notlike '*다시 시작*') "Stuck runner must point to the log: $sent"
    Assert ($tasks.Count -eq 0) "WSL must not restart while it answers: $tasks"

    # A missing heartbeat file counts as stopped.
    Reset-State
    Remove-Item -LiteralPath $heartbeat
    Invoke-Watchdog; Invoke-Watchdog
    Assert ($sent.Count -eq 1 -and $sent[0] -like '*기록 없음*') "Missing heartbeat must alert: $sent"

    # After sleep the count starts over, so waking up alone does not alert.
    Reset-State
    Set-Heartbeat 300
    Set-Content -LiteralPath $statePath -Value (@{ lastCheck = (Get-Epoch) - 7200; staleChecks = 1; alerted = $false } | ConvertTo-Json)
    Invoke-Watchdog
    Assert ($sent.Count -eq 0) 'The first check after sleep must not alert.'
    Set-Heartbeat 0
    Invoke-Watchdog
    Assert ($sent.Count -eq 0) 'A loop that comes back after sleep must stay quiet.'

    # A failed delivery is tried again, and the webhook URL stays out of the log.
    Reset-State
    $fake.SlackFails = $true
    Set-Heartbeat 30
    Invoke-Watchdog; Invoke-Watchdog
    $fake.SlackFails = $false
    Invoke-Watchdog
    Assert ($sent.Count -eq 1) 'A failed alert must be sent on the next check.'
    $log = Get-ChildItem -LiteralPath $fixture -Recurse -Filter '*watchdog.log' | Get-Content -Raw
    Assert ($log -like '*slack failed*' -and $log -notlike '*secrettoken*') 'The log must record the failure without the webhook URL.'

    # Stopped on purpose: disabled or removed worker task.
    foreach ($stopped in @(@{ State = 'Disabled'; Settings = @{ Enabled = $false } }, $null)) {
        Reset-State
        $fake.Worker = $stopped
        Invoke-Watchdog; Invoke-Watchdog
        Assert ($sent.Count -eq 0) 'A loop stopped on purpose must not alert.'
    }

    & $watchdog -LoopHome $fixture -Install
    & $watchdog -LoopHome $fixture -Uninstall
    Assert (($tasks -join ',') -ceq 'register JDSnack Loop Watchdog,unregister JDSnack Loop Watchdog') "Unexpected task changes: $tasks"
    Assert ($fake.Action -like "*loop-watchdog.ps1*-LoopHome `"$fixture`"") "Unexpected task action: $($fake.Action)"
    Write-Host 'Loop watchdog contract tests passed'
}
finally {
    if (Test-Path -LiteralPath $fixture) { Remove-Item -LiteralPath $fixture -Recurse -Force }
}
