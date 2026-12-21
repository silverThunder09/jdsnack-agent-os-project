<#
.SYNOPSIS
  Installs the JDSnack autonomous loop worker on the owner's Windows PC.

.DESCRIPTION
  Registers a Task Scheduler task ("JDSnack Loop Worker") that starts at logon,
  runs the loop runner inside WSL under the current user, and restarts after
  failures. The default runner is scripts/loop-run.mjs --loop on a pinned Linux
  Node.js that scripts/install-loop-node.sh puts in the WSL home (ADR-048);
  -Runner bash keeps the previous scripts/loop-worker.sh --loop. The worker uses
  this user's `gh` sign-in and Codex sign-in. No token is stored by this script.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\install-loop-worker.ps1
  powershell -ExecutionPolicy Bypass -File scripts\install-loop-worker.ps1 -Runner bash
  powershell -ExecutionPolicy Bypass -File scripts\install-loop-worker.ps1 -Uninstall
#>
param(
  [string] $Repository = 'silverThunder09/jdsnack-agent-os-project',
  [string] $LoopHome = (Join-Path $env:LOCALAPPDATA 'jdsnack-loop'),
  [string] $CodexPath = $env:JDSNACK_CODEX_BIN,
  [int] $PollSeconds = 60,
  [ValidateRange(1, 2)]
  [int] $Slots = 1,
  [ValidateSet('node', 'bash')]
  [string] $Runner = 'node',
  [switch] $Uninstall,
  [switch] $NoStart
)

$ErrorActionPreference = 'Stop'
$TaskName = 'JDSnack Loop Worker'

if ($Uninstall) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  wsl.exe bash -lc "pkill -f 'loop-runner.sh --loop-internal'; pkill -f 'loop-run.mjs --loop'; true" | Out-Null
  Write-Host "Removed '$TaskName'. Logs and clone remain in $LoopHome."
  exit 0
}

function Convert-ToWslPath([string] $windowsPath) {
  $normalizedPath = [System.IO.Path]::GetFullPath($windowsPath) -replace '\\', '/'
  $convertedPath = wsl.exe wslpath -a $normalizedPath
  $convertedPathText = if ($null -eq $convertedPath) { '' } else { ($convertedPath -join "`n").Trim() }
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($convertedPathText)) {
    throw "WSL path conversion failed for '$windowsPath'"
  }
  return $convertedPathText
}

function Resolve-CodexPath([string] $explicitPath) {
  if (-not [string]::IsNullOrWhiteSpace($explicitPath)) {
    if (-not (Test-Path -LiteralPath $explicitPath -PathType Leaf)) { throw "Codex not found at $explicitPath" }
    return $explicitPath
  }
  $onPath = (Get-Command codex.exe -CommandType Application -ErrorAction SilentlyContinue).Source
  if (-not [string]::IsNullOrWhiteSpace($onPath)) { return $onPath }
  $installed = Join-Path $env:LOCALAPPDATA 'Programs/OpenAI/Codex/bin/codex.exe'
  if (Test-Path -LiteralPath $installed -PathType Leaf) { return $installed }
  throw 'codex.exe was not found. Pass -CodexPath or set JDSNACK_CODEX_BIN.'
}

if (-not (Get-Command wsl.exe -ErrorAction SilentlyContinue)) { throw 'WSL is required.' }
$tools = @('git', 'jq', 'python3', 'base64', 'flock')
if ($Runner -eq 'node') { $tools += @('curl', 'tar', 'xz', 'sha256sum') }
foreach ($tool in $tools) {
  wsl.exe bash -lc "command -v $tool >/dev/null"
  if ($LASTEXITCODE -ne 0) { throw "WSL is missing '$tool'. Install it (for example: sudo apt install $tool)." }
}

$ghPath = (Get-Command gh.exe -CommandType Application -ErrorAction SilentlyContinue).Source
if ([string]::IsNullOrWhiteSpace($ghPath)) { throw 'GitHub CLI (gh.exe) is required.' }
& $ghPath auth status *> $null
if ($LASTEXITCODE -ne 0) { throw "gh is not signed in. Run 'gh auth login' first." }

$codexExe = Resolve-CodexPath $CodexPath
Write-Host "Codex CLI: $codexExe"
Write-Host "GitHub CLI: $ghPath"

New-Item -ItemType Directory -Force -Path $LoopHome | Out-Null
$repoPath = Join-Path $LoopHome 'repo'
if (-not (Test-Path -LiteralPath (Join-Path $repoPath '.git'))) {
  & $ghPath repo clone $Repository $repoPath
  if ($LASTEXITCODE -ne 0) { throw "Could not clone $Repository" }
}

# The Node runner needs a Linux Node.js inside WSL; Windows node.exe cannot
# hold the WSL flock or read the WSL paths the executor uses.
$linuxNode = ''
if ($Runner -eq 'node') {
  $nodeInstaller = Convert-ToWslPath (Join-Path $PSScriptRoot 'install-loop-node.sh')
  $nodeOutput = wsl.exe --exec bash $nodeInstaller
  $linuxNode = (@($nodeOutput) | Select-Object -Last 1)
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($linuxNode)) {
    throw 'Could not install Node.js in WSL. Run again with -Runner bash to keep the previous worker.'
  }
  $linuxNode = $linuxNode.Trim()
  Write-Host "Linux Node.js: $linuxNode"
}

$wslHome = Convert-ToWslPath $LoopHome
$wslRepo = Convert-ToWslPath $repoPath
$envLines = @(
  "export GITHUB_REPOSITORY='$Repository'",
  "export GH_BIN='$(Convert-ToWslPath $ghPath)'",
  "export CODEX_BIN='$(Convert-ToWslPath $codexExe)'",
  "export JDSNACK_LOOP_HOME='$wslHome'",
  "export JDSNACK_LOOP_REPO='$wslRepo'",
  "export JDSNACK_LOOP_POLL_SECONDS='$PollSeconds'",
  "export JDSNACK_LOOP_SLOTS='$Slots'",
  "export JDSNACK_LOOP_RUNNER='$Runner'"
)

# Disable the watchdog before draining. Stopping the Windows task first could
# interrupt the active cycle before it saves its result and status comment.
$drainScript = Convert-ToWslPath (Join-Path $PSScriptRoot 'loop-worker-drain.py')
$oldTask = Get-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction SilentlyContinue
$restoreOldTask = $oldTask -and $oldTask.Settings.Enabled
if ($restoreOldTask) {
  Disable-ScheduledTask -InputObject $oldTask | Out-Null
}
try {
  wsl.exe --exec python3 $drainScript
  if ($LASTEXITCODE -ne 0) { throw 'Could not drain existing WSL workers. The new task was not registered.' }
  if ($oldTask) {
    $currentTask = Get-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction Stop
    if ($currentTask.State -eq 'Running') {
      try {
        Stop-ScheduledTask -InputObject $currentTask -ErrorAction Stop
      }
      catch {
        # SCHED_E_TASK_NOT_RUNNING: the task can exit after the state check.
        if ($_.FullyQualifiedErrorId -notlike 'HRESULT 0x8004130B,*') { throw }
      }
    }
  }
}
catch {
  if ($restoreOldTask) {
    try {
      Enable-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction Stop | Out-Null
    }
    catch {
      Write-Warning "Could not re-enable the previous task. $($_.Exception.Message) To restore it manually, run Enable-ScheduledTask -TaskName '$TaskName' -TaskPath '\'" -WarningAction Continue
    }
  }
  throw
}

$utf8NoBom = [System.Text.UTF8Encoding]::new($false)
[System.IO.File]::WriteAllText((Join-Path $LoopHome 'worker.env'), (($envLines -join "`n") + "`n"), $utf8NoBom)

# The worker writes its own log; the launcher only keeps WSL alive.
$runCommand = if ($Runner -eq 'node') {
  "exec '$linuxNode' '$wslRepo/scripts/loop-run.mjs' --loop"
} else {
  "exec bash '$wslRepo/scripts/loop-worker.sh' --loop"
}
$bashCommand = "source '$wslHome/worker.env' && mkdir -p '$wslHome/logs' && " +
  "$runCommand >> '$wslHome/logs/worker.log' 2>&1"
$launcherPath = Join-Path $LoopHome 'start-worker.ps1'
$launcher = @(
  "`$ErrorActionPreference = 'Stop'",
  ('wsl.exe bash -lc "{0}"' -f $bashCommand),
  'exit $LASTEXITCODE'
)
[System.IO.File]::WriteAllText($launcherPath, (($launcher -join "`r`n") + "`r`n"), $utf8NoBom)
# conhost --headless gives the launcher a console with no window, so Windows
# Terminal never shows it as a tab that can be closed by accident.
$action = New-ScheduledTaskAction -Execute 'conhost.exe' `
  -Argument ('--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $launcherPath)
# Restart settings only cover a failed start. When sleep or a WSL shutdown ends the
# running worker, nothing starts it again until the next logon, so a repeating
# trigger re-launches it every 5 minutes. IgnoreNew skips the start while it runs,
# and the worker's own flock keeps a second copy from working the queue.
$logonTrigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$watchdogTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 5)
$trigger = @($logonTrigger, $watchdogTrigger)
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
  -Principal $principal -Description "Runs queued JDSnack loop work items with Codex ($Runner runner)." -Force | Out-Null
Write-Host "Registered '$TaskName'. Worker log: $LoopHome\logs\worker.log"

if (-not $NoStart) {
  Start-ScheduledTask -TaskName $TaskName
  Write-Host "Started '$TaskName'."
}
