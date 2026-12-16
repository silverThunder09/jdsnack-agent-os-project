$ErrorActionPreference = 'Stop'
$installer = Join-Path $PSScriptRoot 'install-loop-worker.ps1'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('jdsnack-installer-' + [guid]::NewGuid())
$events = [System.Collections.Generic.List[string]]::new()
$env:LOCALAPPDATA = $fixture
$env:USERDOMAIN = 'test'
$env:USERNAME = 'worker'

function Assert-Events([string] $expected) {
    $actual = $events -join ','
    if ($actual -cne $expected) { throw "Expected $expected, got $actual" }
    $events.Clear()
}

function Get-Command {
    param($Name, $CommandType, $ErrorAction)
    switch ($Name) {
        'gh.exe' { @{ Source = 'Invoke-FixtureGh' } }
        'wsl.exe' { @{ Source = 'wsl.exe' } }
        default { throw "Unexpected command lookup: $Name" }
    }
}

function Invoke-FixtureGh {
    if (($args -join ' ') -cne 'auth status') { throw "Unexpected gh invocation: $args" }
    $global:LASTEXITCODE = 0
}

function wsl.exe {
    $global:LASTEXITCODE = 0
    if ($args[0] -ceq 'wslpath') { return $args[2] }
    if ($args[0] -ceq '--exec' -and $args[1] -ceq 'python3' -and
        (Split-Path -Leaf $args[2]) -ceq 'loop-worker-drain.py') {
        $events.Add('drain')
        $global:LASTEXITCODE = $fixtureDrainExitCode
        return
    }
    if ($args[2] -like 'command -v *') { return }
    if ($args[2] -ceq "pkill -f 'loop-runner.sh --loop-internal' || true") {
        $events.Add('legacy-pkill')
        return
    }
    throw "Unexpected WSL invocation: $args"
}

function Get-ScheduledTask { param($TaskName, $TaskPath, $ErrorAction) if ($hasTask) { 'existing task' } }
function Disable-ScheduledTask { param($InputObject) $events.Add('disable') }
function Stop-ScheduledTask { param($InputObject, $TaskName, $ErrorAction) $events.Add('stop') }
function Unregister-ScheduledTask { param($TaskName, [switch] $Confirm, $ErrorAction) $events.Add('unregister') }
function New-ScheduledTaskAction { 'action' }
function New-ScheduledTaskTrigger { 'trigger' }
function New-ScheduledTaskSettingsSet { 'settings' }
function New-ScheduledTaskPrincipal { 'principal' }
function Register-ScheduledTask { $events.Add('register') }
function Start-ScheduledTask { $events.Add('start') }

try {
    $oldHome = Join-Path $fixture 'old home'
    $newHome = Join-Path $fixture 'new home'
    foreach ($installHome in @($oldHome, $newHome)) {
        New-Item -ItemType Directory -Path (Join-Path $installHome 'repo/.git') -Force | Out-Null
    }
    $codex = Join-Path $fixture 'codex.exe'
    New-Item -ItemType File -Path $codex | Out-Null
    $oldCopy = Join-Path $oldHome 'retained-work.txt'
    Set-Content -LiteralPath $oldCopy -Value 'keep'
    New-Item -ItemType Directory -Path (Join-Path $oldHome 'logs') | Out-Null
    $oldLog = Join-Path $oldHome 'logs/worker.log'
    Set-Content -LiteralPath $oldLog -Value 'old worker log'

    # AC-535-01 / TC-535-01: both fresh installs and moves look for WSL pollers.
    $hasTask = $false
    $fixtureDrainExitCode = 0
    & $installer -LoopHome $oldHome -CodexPath $codex -NoStart
    Assert-Events 'drain,register'
    $oldLauncher = Get-Content -LiteralPath (Join-Path $oldHome 'start-worker.ps1') -Raw

    $hasTask = $true
    & $installer -LoopHome $newHome -CodexPath $codex
    Assert-Events 'disable,drain,stop,register,start'
    if ((Get-Content -LiteralPath $oldCopy) -cne 'keep' -or
        (Get-Content -LiteralPath $oldLog) -cne 'old worker log' -or
        (Get-Content -LiteralPath (Join-Path $oldHome 'start-worker.ps1') -Raw) -cne $oldLauncher) {
        throw 'Reinstall must preserve the previous home.'
    }

    $fixtureDrainExitCode = 1
    $failed = $false
    try { & $installer -LoopHome $newHome -CodexPath $codex }
    catch {
        if ($_ -notmatch 'Could not drain existing WSL workers') { throw }
        $failed = $true
    }
    if (-not $failed) { throw 'Drain failure must abort installation.' }
    Assert-Events 'disable,drain'

    # AC-535-04 / TC-535-04: uninstall still uses the existing stop sequence.
    & $installer -LoopHome $newHome -Uninstall
    Assert-Events 'stop,unregister,legacy-pkill'
    Write-Host 'Loop worker installer contract tests passed'
}
finally {
    if (Test-Path -LiteralPath $fixture) { Remove-Item -LiteralPath $fixture -Recurse -Force }
}
