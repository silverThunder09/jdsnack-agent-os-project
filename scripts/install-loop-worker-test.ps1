$ErrorActionPreference = 'Stop'
$installer = Join-Path $PSScriptRoot 'install-loop-worker.ps1'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('jdsnack-installer-' + [guid]::NewGuid())
$events = [System.Collections.Generic.List[string]]::new()
$scheduledTask = @{
    State = $null
    StateAfterDrain = $null
    StopErrorId = $null
    Enabled = $true
    EnableFails = $false
}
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
        if ($scheduledTask.StateAfterDrain) { $scheduledTask.State = $scheduledTask.StateAfterDrain }
        $global:LASTEXITCODE = $fixtureDrainExitCode
        return
    }
    if ($args[0] -ceq '--exec' -and $args[1] -ceq 'bash' -and
        (Split-Path -Leaf $args[2]) -ceq 'install-loop-node.sh') {
        $events.Add('node')
        'Installed Node.js v24.19.0.'
        return '/home/worker/.local/share/jdsnack-loop/node-v24.19.0/bin/node'
    }
    if ($args[2] -like 'command -v *') { return }
    if ($args[2] -ceq "pkill -f 'loop-runner.sh --loop-internal'; pkill -f 'loop-run.mjs --loop'; true") {
        $events.Add('legacy-pkill')
        return
    }
    throw "Unexpected WSL invocation: $args"
}

function Get-ScheduledTask {
    param($TaskName, $TaskPath, $ErrorAction)
    if ($scheduledTask.State) {
        [pscustomobject] @{ State = $scheduledTask.State; Settings = @{ Enabled = $scheduledTask.Enabled } }
    }
}
function Disable-ScheduledTask {
    param($InputObject)
    $events.Add('disable')
    $scheduledTask.Enabled = $false
}
function Enable-ScheduledTask {
    [CmdletBinding()]
    param($TaskName, $TaskPath)
    if ($TaskName -cne 'JDSnack Loop Worker' -or $TaskPath -cne '\') {
        throw "Unexpected task to restore: $TaskPath$TaskName"
    }
    $events.Add('enable')
    if ($scheduledTask.EnableFails) { Write-Error -Message 'Task Scheduler enable failed' }
    $scheduledTask.Enabled = $true
}
function Stop-ScheduledTask {
    [CmdletBinding()]
    param($InputObject, $TaskName)
    $events.Add('stop')
    if ($InputObject -and $scheduledTask.State -ne 'Running') {
        Write-Error -Message 'No running task instance' -ErrorId 'HRESULT 0x8004130B'
    }
    if ($scheduledTask.StopErrorId) {
        Write-Error -Message 'Task Scheduler stop failed' -ErrorId $scheduledTask.StopErrorId
    }
}
function Unregister-ScheduledTask { param($TaskName, [switch] $Confirm, $ErrorAction) $events.Add('unregister') }
function New-ScheduledTaskAction { 'action' }
function New-ScheduledTaskTrigger { 'trigger' }
function New-ScheduledTaskSettingsSet { 'settings' }
function New-ScheduledTaskPrincipal { 'principal' }
function Register-ScheduledTask {
    $events.Add('register')
    $scheduledTask.Enabled = $true
}
function Start-ScheduledTask { $events.Add('start') }

function Assert-DrainFailure {
    try { & $installer -LoopHome $newHome -CodexPath $codex }
    catch {
        if ($_ -notmatch 'Could not drain existing WSL workers') { throw }
        return
    }
    throw 'Drain failure must abort installation.'
}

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
    $fixtureDrainExitCode = 0
    & $installer -LoopHome $oldHome -CodexPath $codex -NoStart
    Assert-Events 'node,drain,register'
    $oldLauncher = Get-Content -LiteralPath (Join-Path $oldHome 'start-worker.ps1') -Raw
    # ADR-048: the default runner is loop-run.mjs on the Linux Node.js in WSL.
    if ($oldLauncher -notlike "*exec '/home/worker/.local/share/jdsnack-loop/node-v24.19.0/bin/node' '*/repo/scripts/loop-run.mjs' --loop*") {
        throw "Default launcher must start loop-run.mjs: $oldLauncher"
    }
    if ((Get-Content -LiteralPath (Join-Path $oldHome 'worker.env') -Raw) -notlike "*export JDSNACK_LOOP_RUNNER='node'*") {
        throw 'worker.env must record the runner.'
    }

    $scheduledTask.State = 'Running'
    & $installer -LoopHome $newHome -CodexPath $codex
    Assert-Events 'node,disable,drain,stop,register,start'
    if ((Get-Content -LiteralPath $oldCopy) -cne 'keep' -or
        (Get-Content -LiteralPath $oldLog) -cne 'old worker log' -or
        (Get-Content -LiteralPath (Join-Path $oldHome 'start-worker.ps1') -Raw) -cne $oldLauncher) {
        throw 'Reinstall must preserve the previous home.'
    }

    $scheduledTask.State = 'Ready'
    & $installer -LoopHome $newHome -CodexPath $codex
    Assert-Events 'node,disable,drain,register,start'

    $scheduledTask.State = 'Running'
    $scheduledTask.StateAfterDrain = 'Disabled'
    & $installer -LoopHome $newHome -CodexPath $codex
    Assert-Events 'node,disable,drain,register,start'
    $scheduledTask.StateAfterDrain = $null

    # The launcher can also exit between the fresh lookup and the stop call.
    $scheduledTask.State = 'Running'
    $scheduledTask.StopErrorId = 'HRESULT 0x8004130B'
    & $installer -LoopHome $newHome -CodexPath $codex
    Assert-Events 'node,disable,drain,stop,register,start'

    $scheduledTask.StopErrorId = 'HRESULT 0x80070005'
    $failed = $false
    try { & $installer -LoopHome $newHome -CodexPath $codex }
    catch {
        if ($_.FullyQualifiedErrorId -notlike 'HRESULT 0x80070005,*') { throw }
        $failed = $true
    }
    if (-not $failed) { throw 'Unexpected stop failure must abort installation.' }
    Assert-Events 'node,disable,drain,stop,enable'
    if (-not $scheduledTask.Enabled) { throw 'Stop failure must restore the previous task.' }
    $scheduledTask.StopErrorId = $null

    $fixtureDrainExitCode = 1
    Assert-DrainFailure
    Assert-Events 'node,disable,drain,enable'
    if (-not $scheduledTask.Enabled) { throw 'Drain failure must restore the previous task.' }

    $scheduledTask.Enabled = $false
    Assert-DrainFailure
    Assert-Events 'node,drain'
    if ($scheduledTask.Enabled) { throw 'Drain failure must preserve an already disabled task.' }

    $scheduledTask.State = $null
    Assert-DrainFailure
    Assert-Events 'node,drain'

    $scheduledTask.State = 'Running'
    $scheduledTask.Enabled = $true
    $scheduledTask.EnableFails = $true
    $warnings = Assert-DrainFailure 3>&1
    Assert-Events 'node,disable,drain,enable'
    $manualRecovery = "Enable-ScheduledTask -TaskName 'JDSnack Loop Worker' -TaskPath '\'"
    if ($scheduledTask.Enabled -or ($warnings -join "`n") -notlike "*$manualRecovery*") {
        throw 'Failed recovery must report the command to restore the previous task.'
    }

    # -Runner bash is the switch back to loop-worker.sh; it needs no Node.js.
    $scheduledTask.State = $null
    $scheduledTask.EnableFails = $false
    $fixtureDrainExitCode = 0
    & $installer -LoopHome $newHome -CodexPath $codex -Runner bash -NoStart
    Assert-Events 'drain,register'
    $bashLauncher = Get-Content -LiteralPath (Join-Path $newHome 'start-worker.ps1') -Raw
    if ($bashLauncher -notlike "*exec bash '*/repo/scripts/loop-worker.sh' --loop*") {
        throw "-Runner bash must start loop-worker.sh: $bashLauncher"
    }

    # AC-535-04 / TC-535-04: uninstall still uses the existing stop sequence.
    & $installer -LoopHome $newHome -Uninstall
    Assert-Events 'stop,unregister,legacy-pkill'
    Write-Host 'Loop worker installer contract tests passed'
}
finally {
    if (Test-Path -LiteralPath $fixture) { Remove-Item -LiteralPath $fixture -Recurse -Force }
}
