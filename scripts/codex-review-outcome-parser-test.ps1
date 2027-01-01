[CmdletBinding()]
param(
    [string]$Workspace = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
$workflowPath = Join-Path $Workspace '.github/workflows/codex-branch-review.yml'
$workflow = Get-Content -LiteralPath $workflowPath -Raw
$step = [regex]::Match($workflow, '(?ms)^ {6}- name: Export structured review outcome\r?\n.*?^ {8}run: \|\r?\n(?<body>(?:^ {10}[^\r\n]*\r?\n|^\r?\n)*)')
if (-not $step.Success) { throw 'Review outcome export step was not found.' }
$exportOutcome = [scriptblock]::Create(($step.Groups['body'].Value -replace '(?m)^ {10}', ''))

$tempDirectory = Join-Path ([IO.Path]::GetTempPath()) ('jdsnack-review-outcome-test-' + [guid]::NewGuid())
$env:RUNNER_TEMP = $tempDirectory
$env:PR_NUMBER = '42'
$env:GITHUB_RUN_ID = '11'
$env:GITHUB_RUN_ATTEMPT = '1'
$env:GITHUB_OUTPUT = Join-Path $tempDirectory 'output.txt'
$env:REUSE_MESSAGE = ''
$reportDirectory = Join-Path $tempDirectory 'jdsnack-review-backend-fallback'
$reportPath = Join-Path $reportDirectory 'review-42.md'
$provenancePath = Join-Path $tempDirectory 'review-provenance-11-1/provenance.json'

try {
    New-Item -ItemType Directory -Path $reportDirectory -Force | Out-Null
    foreach ($newline in @("`n", "`r`n")) {
        foreach ($backend in @('claude', 'codex', 'codex-fallback', 'codex-other')) {
            foreach ($decision in @('PASS', 'REQUEST_CHANGES')) {
                $score = if ($decision -eq 'PASS') { 4 } else { 2 }
                $passed = if ($decision -eq 'PASS') { 'true' } else { 'false' }
                $report = @('# Review Result', '', "- reviewer backend: $backend", "- decision: $decision", "- score: $score/5", '') -join $newline
                [IO.File]::WriteAllText($reportPath, $report)
                [IO.File]::WriteAllText($env:GITHUB_OUTPUT, '')

                if ($backend -eq 'codex-other') {
                    $rejected = $false
                    try { & $exportOutcome } catch {
                        if ($_.Exception.Message -ne 'Review report does not identify the configured model backend.') { throw }
                        $rejected = $true
                    }
                    if (-not $rejected -or (Get-Item -LiteralPath $env:GITHUB_OUTPUT).Length -ne 0) {
                        throw 'An unknown reviewer must fail without exporting a review outcome.'
                    }
                    continue
                }

                & $exportOutcome
                $outputs = ConvertFrom-StringData ((Get-Content -LiteralPath $env:GITHUB_OUTPUT -Raw).Trim())
                $provenance = Get-Content -LiteralPath $provenancePath -Raw | ConvertFrom-Json
                if ($outputs.decision -cne $decision -or $outputs.score -cne [string]$score -or $outputs.passed -cne $passed -or
                    $provenance.reviewerBackend -cne $backend -or $provenance.decision -cne $decision -or $provenance.score -ne $score) {
                    throw "Wrong outcome or provenance for $backend $decision $score/5."
                }
            }
        }
    }
    Write-Output 'Review outcome LF/CRLF export and reviewer provenance tests passed.'
} finally {
    $resolvedDirectory = (Resolve-Path -LiteralPath $tempDirectory -ErrorAction SilentlyContinue).Path
    if ($resolvedDirectory -eq $tempDirectory) {
        Remove-Item -LiteralPath $resolvedDirectory -Recurse -Force
    }
}
