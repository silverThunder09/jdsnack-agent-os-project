param([Parameter(Mandatory)][string]$Worktree)

$worktreePath = [IO.Path]::GetFullPath($Worktree).TrimEnd('\')
$worktreePrefix = "$worktreePath\"
$comparison = [StringComparison]::OrdinalIgnoreCase

function Test-WorktreeCommandLine([string]$CommandLine) {
    # Keep quoted arguments together so a sibling with spaces stays a single path.
    foreach ($argument in [regex]::Matches($CommandLine, '(?:"[^"]*"|[^\s"])+')) {
        $path = $argument.Value.Replace('"', '').Replace('/', '\') -replace '^-[^=]+=', ''
        if ($path -notmatch '^(?:[A-Z]:\\|\\\\)') { continue }

        try {
            $path = [IO.Path]::GetFullPath($path)
        } catch [ArgumentException] {
            continue
        } catch [NotSupportedException], [IO.PathTooLongException] {
            continue
        }

        if ($path.Equals($worktreePath, $comparison) -or $path.StartsWith($worktreePrefix, $comparison)) {
            return $true
        }
    }
    return $false
}

Get-CimInstance Win32_Process | Where-Object {
    $_.ProcessId -ne $PID -and $_.CommandLine -and (Test-WorktreeCommandLine $_.CommandLine)
} | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}
