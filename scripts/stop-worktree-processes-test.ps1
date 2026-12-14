# AC-04 / TC-05: fake CIM and Stop-Process so no real process is stopped.
$ErrorActionPreference = 'Stop'
$stopped = [System.Collections.Generic.List[int]]::new()
function Get-CimInstance {
    @(
        @{ ProcessId = 101; CommandLine = 'java "-Dgradle.user.home=c:/Loop Data/worktrees/item-12/jdsnack-ticket.TEST/backend/.gradle"' }
        @{ ProcessId = 102; CommandLine = 'codex --cd "C:\Loop Data\worktrees\item-12\jdsnack-ticket.TEST"' }
        @{ ProcessId = 103; CommandLine = 'java "-Dgradle.user.home=C:\Loop Data\worktrees\item-120\jdsnack-ticket.TEST\backend\.gradle"' }
        @{ ProcessId = 104; CommandLine = 'codex --cd "C:\Loop Data\worktrees\item-12\jdsnack-ticket.TEST active"' }
        @{ ProcessId = 105; CommandLine = 'node "C:\Loop Data\worktrees\item-12\jdsnack-ticket.TEST-OTHER\vite.js"' }
        @{ ProcessId = 106; CommandLine = 'node "C:\Loop Data\worktrees\item-12\jdsnack-ticket.TEST\..\other\vite.js"' }
        @{ ProcessId = 107; CommandLine = 'java org.gradle.launcher.daemon.bootstrap.GradleDaemon' }
        @{ ProcessId = $PID; CommandLine = 'powershell -Worktree "C:\Loop Data\worktrees\item-12\jdsnack-ticket.TEST"' }
    ) | ForEach-Object { [pscustomobject]$_ }
}
function Stop-Process {
    [CmdletBinding()]
    param([int]$Id, [switch]$Force)
    $stopped.Add($Id)
}

& "$PSScriptRoot/stop-worktree-processes.ps1" -Worktree 'C:\Loop Data\worktrees\item-12\jdsnack-ticket.TEST'
$actual = ($Stopped | Sort-Object) -join ','
if ($actual -ne '101,102') { throw "Expected processes 101 and 102 to stop, got $actual" }
Write-Output 'Worktree process cleanup test passed (TC-05)'
