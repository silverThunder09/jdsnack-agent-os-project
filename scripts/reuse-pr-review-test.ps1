param([string]$Workspace = (Split-Path -Parent $PSScriptRoot))

$ErrorActionPreference = 'Stop'
$workflow = Get-Content -Raw -Encoding UTF8 (Join-Path $Workspace '.github/workflows/codex-branch-review.yml')
$tempDirectory = Join-Path ([IO.Path]::GetTempPath()) ('jdsnack-reuse-test-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tempDirectory | Out-Null
$repo = Join-Path $tempDirectory 'repo'
$repository = 'owner/jdsnack'
$server = 'https://github.com'
$prNumber = 42

function Invoke-FixtureGit {
    $result = & git -C $repo @args
    if ($LASTEXITCODE -ne 0) { throw "Fixture git failed: $args" }
    return $result
}

function Get-WorkflowStep {
    param([string]$Name)
    $match = [regex]::Match($workflow, '(?ms)^ {6}- name: ' + [regex]::Escape($Name) + '\r?\n.*?^ {8}run: \|\r?\n(?<body>(?:^ {10}[^\r\n]*\r?\n|^\r?\n)*)')
    if (-not $match.Success) { throw "Workflow step was not found: $Name" }
    $body = $match.Groups['body'].Value -replace '(?m)^ {10}', ''
    $body = $body.Replace('${{ github.repository }}', $repository)
    return [scriptblock]::Create($body)
}

function gh {
    $global:LASTEXITCODE = 0
    $endpoint = [string]$args[-1]
    if ($args -contains 'user' -and $endpoint -eq '.id') { return '123' }
    switch -Wildcard ($endpoint) {
        'repos/*/pulls/42' { return ($fixture.pr | ConvertTo-Json -Depth 8 -Compress) }
        'repos/*/actions/workflows/*/runs?*' {
            return ('[' + (@{ total_count = $fixture.runs.Count; workflow_runs = $fixture.runs } | ConvertTo-Json -Depth 8 -Compress) + ']')
        }
        'repos/*/commits/*/check-runs?*' {
            return (@{ check_runs = @($fixture.previousCheck) } | ConvertTo-Json -Depth 8 -Compress)
        }
        'repos/*/branches/main/protection' {
            return (@{ required_status_checks = @{ contexts = @('PR CI Gate', 'Workflow CI', 'review') } } | ConvertTo-Json -Depth 8 -Compress)
        }
        'repos/*/issues/42/comments?per_page=100' {
            if ($args -notcontains '--paginate' -or $args -notcontains '--slurp') {
                throw 'The reuse comment lookup must include all pages.'
            }
            $firstPage = ConvertTo-Json -InputObject $fixture.otherComments -Depth 8 -Compress
            $secondPage = ConvertTo-Json -InputObject ($fixture.comments.ToArray()) -Depth 8 -Compress
            return "[$firstPage,$secondPage]"
        }
        default {
            if ($args[0] -eq 'run' -and $args[1] -eq 'download') {
                if ($fixture.recordMissing) {
                    $global:LASTEXITCODE = 1
                    return
                }
                if ($args -notcontains "review-provenance-$($fixture.record.runId)-$($fixture.record.runAttempt)") {
                    throw 'The selected run attempt did not match the artifact.'
                }
                $fixture.record | ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $endpoint 'provenance.json')
                return
            }
            if ($args[0] -eq 'pr' -and $args[1] -eq 'checks') {
                $checks = if ($args -contains '--required') { $fixture.requiredChecks } else { $fixture.allChecks }
                return (ConvertTo-Json -InputObject @($checks) -Compress)
            }
            if ($args[0] -eq 'pr' -and $args[1] -eq 'comment') {
                $fixture.commentCreates++
                $fixture.comments.Add(@{ id = 456; user = @{ id = 123 }; body = [IO.File]::ReadAllText($endpoint) })
                return
            }
            if ($args[0] -eq 'api' -and $args -contains 'PATCH' -and $args -contains "repos/$repository/issues/comments/456" -and
                $endpoint.StartsWith('body=@')) {
                $fixture.commentUpdates++
                $fixture.comments[0].body = [IO.File]::ReadAllText($endpoint.Substring('body=@'.Length))
                return
            }
            throw "Unrecognized gh fixture call: $args"
        }
    }
}

function Invoke-RestMethod {
    param($Method, $Uri, $Headers, $TimeoutSec, $ContentType, $Body)
    if ($Method -eq 'Get' -and $Uri -like "*/commits/$($fixture.pr.head.sha)/check-runs?*") {
        return @{ check_runs = $fixture.published.ToArray() }
    }
    if ($Method -eq 'Post' -and $Uri -like "*/repos/$repository/check-runs") {
        $fixture.published.Add(($Body | ConvertFrom-Json))
        $fixture.published[0] | Add-Member -NotePropertyName id -NotePropertyValue 1234
        return
    }
    if ($Method -eq 'Patch' -and $Uri -like "*/repos/$repository/check-runs/1234") {
        $update = $Body | ConvertFrom-Json
        if ($null -ne $update.head_sha) { throw 'A check update cannot change the head.' }
        $update | Add-Member -NotePropertyName head_sha -NotePropertyValue $fixture.published[0].head_sha
        $update | Add-Member -NotePropertyName id -NotePropertyValue 1234
        $fixture.published[0] = $update
        $fixture.checkUpdates++
        return
    }
    throw "Unrecognized Checks API fixture call: $Method $Uri"
}

function New-Fixture {
    param([string]$CurrentHead, [string]$CurrentBase, [int]$Score = 4)

    $run = @{
        id = 11; run_attempt = 1; run_number = 5; updated_at = '2026-12-16T01:00:00Z'
        status = 'completed'; conclusion = 'success'; head_branch = 'main'; head_sha = $oldBase
        event = 'workflow_run'; path = '.github/workflows/codex-branch-review.yml@refs/heads/main'
        repository = @{ full_name = $repository }; head_repository = @{ full_name = $repository }
        display_title = 'JDSnack review branch codex/issue-471-T1'
    }
    $ci = @{ name = 'PR CI Gate'; bucket = 'pass' }
    $workflowCi = @{ name = 'Workflow CI'; bucket = 'pass' }
    $olderRun = $run.Clone()
    $olderRun.id = 10
    $olderRun.run_number = 4
    $olderRun.updated_at = '2026-12-16T00:30:00Z'
    return @{
        pr = @{
            number = $prNumber; state = 'open'; created_at = '2026-12-16T00:00:00Z'
            base = @{ ref = 'main'; sha = $CurrentBase; repo = @{ full_name = $repository } }
            head = @{ ref = 'codex/issue-471-T1'; sha = $CurrentHead; repo = @{ full_name = $repository } }
        }
        runs = @($run, $olderRun)
        record = @{
            schema = 1; repository = $repository; prNumber = $prNumber; runId = '11'; runAttempt = '1'
            baseSha = $oldBase; headSha = $oldHead; kind = 'model'; decision = 'PASS'
            score = $Score; reviewerBackend = 'codex'
        }
        previousCheck = @{
            name = 'review'; external_id = "jdsnack-review:${repository}:$oldHead"; head_sha = $oldHead
            app = @{ slug = 'github-actions' }; status = 'completed'; conclusion = 'success'
            details_url = "$server/$repository/actions/runs/11"
        }
        requiredChecks = @($ci, $workflowCi)
        allChecks = @($ci, $workflowCi, @{ name = 'Validate PR contract'; bucket = 'pass' })
        otherComments = @()
        comments = New-Object 'System.Collections.Generic.List[object]'
        commentCreates = 0
        commentUpdates = 0
        published = New-Object 'System.Collections.Generic.List[object]'
        checkUpdates = 0
        modelCalls = New-Object 'System.Collections.Generic.List[string]'
    }
}

function Assert-Case {
    param([string]$CaseName, [bool]$ExpectedReuse, [switch]$Conflict)

    $env:REVIEW_BASE_SHA = $fixture.pr.base.sha
    $env:REVIEW_HEAD_SHA = $fixture.pr.head.sha
    Clear-Content -LiteralPath $env:GITHUB_OUTPUT
    Clear-Content -LiteralPath $env:GITHUB_STEP_SUMMARY
    & $reuseStep
    $reuseExit = $LASTEXITCODE
    $message = Get-Content -Encoding UTF8 $env:GITHUB_OUTPUT | Where-Object { $_ -like 'message=*' }
    $reused = -not [string]::IsNullOrWhiteSpace($message)
    if ($Conflict) {
        if ($reuseExit -ne 20 -or $reused -or (Get-Content -Raw $env:GITHUB_STEP_SUMMARY) -notlike '*review needs-human:*merge conflicts*' -or
            $fixture.modelCalls.Count -ne 0 -or $fixture.comments.Count -ne 0) {
            throw "$CaseName did not stop for human action."
        }
        $env:REVIEW_JOB_RESULT = 'failure'
        $env:REVIEW_REUSE_MESSAGE = ''
        & $publishStep
        if ($fixture.published.Count -ne 1 -or $fixture.published[0].head_sha -ne $fixture.pr.head.sha -or
            $fixture.published[0].conclusion -ne 'failure') {
            throw "$CaseName must publish a blocking check for the current head."
        }
        return
    }
    if ($reuseExit -ne 0) { throw "$CaseName stopped unexpectedly with exit code $reuseExit." }
    if (-not $reused) {
        & $modelStep
    }
    if ($reused -ne $ExpectedReuse -or $fixture.modelCalls.Count -ne [int](-not $ExpectedReuse) -or
        $fixture.comments.Count -ne [int]$ExpectedReuse) {
        throw "$CaseName selected the wrong review path."
    }
    if (-not $reused) { return }

    $env:REUSE_MESSAGE = $message.Substring('message='.Length)
    & $exportStep
    $outputs = ConvertFrom-StringData ((Get-Content $env:GITHUB_OUTPUT -Raw -Encoding UTF8).Trim())
    $env:REVIEW_JOB_RESULT = 'success'
    $env:REVIEW_DECISION = $outputs.decision
    $env:REVIEW_SCORE = $outputs.score
    $env:REVIEW_PASSED = $outputs.passed
    $env:REVIEW_REUSE_MESSAGE = $outputs.message
    & $publishStep
    $provenance = Get-Content -Raw (Join-Path $env:RUNNER_TEMP "review-provenance-22-$($env:GITHUB_RUN_ATTEMPT)/provenance.json") | ConvertFrom-Json
    $check = $fixture.published[0]
    if ($fixture.published.Count -ne 1 -or $check.head_sha -ne $fixture.pr.head.sha -or
        $check.conclusion -ne 'success' -or $check.details_url -ne $env:REVIEW_RUN_URL -or
        $check.output.summary -notlike "*$($outputs.message)*PASS $($fixture.record.score)/5*" -or
        $outputs.message -notlike "*$($oldHead.Substring(0, 7))*" -or
        $fixture.comments[0].body -notlike "*$($outputs.message)*" -or
        $provenance.kind -ne 'reused' -or $provenance.headSha -ne $fixture.pr.head.sha -or
        $provenance.baseSha -ne $fixture.pr.base.sha -or $provenance.prNumber -ne 42) {
        throw "$CaseName failed the current-head publication contract."
    }
}

try {
    $null = New-Item -ItemType Directory -Path $repo
    $null = Invoke-FixtureGit init -q -b main
    $null = Invoke-FixtureGit config user.email fixture@example.test
    $null = Invoke-FixtureGit config user.name Fixture
    $null = Invoke-FixtureGit config core.autocrlf false
    $featurePath = Join-Path $repo 'feature.txt'
    $originalLines = @('one', 'two', 'three', 'four', 'original', 'six', 'seven', 'eight', 'nine')
    Set-Content -Encoding ASCII $featurePath $originalLines
    $null = Invoke-FixtureGit add .
    $null = Invoke-FixtureGit commit -qm base
    $oldBase = Invoke-FixtureGit rev-parse HEAD
    $null = Invoke-FixtureGit checkout -qb feature
    Set-Content -Encoding ASCII $featurePath ($originalLines -replace '^original$', 'feature')
    $null = Invoke-FixtureGit commit -qam feature
    $oldHead = Invoke-FixtureGit rev-parse HEAD
    $null = Invoke-FixtureGit checkout -q main
    Set-Content -Encoding ASCII (Join-Path $repo 'main.txt') 'new base'
    $null = Invoke-FixtureGit add .
    $null = Invoke-FixtureGit commit -qm 'advance main'
    $base = Invoke-FixtureGit rev-parse HEAD
    $null = Invoke-FixtureGit checkout -q feature
    $null = Invoke-FixtureGit merge --no-edit -q main
    $updatedHead = Invoke-FixtureGit rev-parse HEAD
    $null = Invoke-FixtureGit commit --allow-empty -qm 'direct empty commit'
    $directHead = Invoke-FixtureGit rev-parse HEAD
    Set-Content -Encoding ASCII $featurePath 'other feature'
    $null = Invoke-FixtureGit commit -qam 'direct change'
    $modifiedTree = Invoke-FixtureGit rev-parse 'HEAD^{tree}'
    $modifiedMerge = Invoke-FixtureGit commit-tree $modifiedTree -p $oldHead -p $base -m 'merge with edits'

    $null = Invoke-FixtureGit checkout -qb context-base $oldBase
    Set-Content -Encoding ASCII $featurePath ($originalLines -replace '^seven$', 'new context')
    $null = Invoke-FixtureGit commit -qam 'change nearby patch context'
    $contextBase = Invoke-FixtureGit rev-parse HEAD
    $contextTree = Invoke-FixtureGit merge-tree --write-tree --no-messages $oldHead $contextBase
    $contextMerge = Invoke-FixtureGit commit-tree $contextTree -p $oldHead -p $contextBase -m 'merge with changed patch context'

    $fixtureScripts = New-Item -ItemType Directory -Path (Join-Path $repo 'scripts')
    foreach ($name in @('reuse-pr-review.ps1', 'pr-check-policy.ps1', 'review-risk.ps1', 'review-policy.json')) {
        Copy-Item (Join-Path $Workspace "scripts/$name") $fixtureScripts.FullName
    }
    @'
param($PullRequestNumber, $Repository, $Workspace, $BaseSha, $HeadSha)
$fixture.modelCalls.Add($HeadSha)
'@ | Set-Content -Encoding ASCII (Join-Path $fixtureScripts.FullName 'review-backend-fallback.ps1')

    $env:GITHUB_WORKSPACE = $repo
    $env:RUNNER_TEMP = $tempDirectory
    $env:GITHUB_OUTPUT = New-Item -ItemType File -Path (Join-Path $tempDirectory 'output.txt') | Select-Object -ExpandProperty FullName
    $env:GITHUB_STEP_SUMMARY = New-Item -ItemType File -Path (Join-Path $tempDirectory 'summary.txt') | Select-Object -ExpandProperty FullName
    $env:GITHUB_REPOSITORY = $repository
    $env:REPOSITORY = $repository
    $env:PR_NUMBER = [string]$prNumber
    $env:GITHUB_RUN_ID = '22'
    $env:GITHUB_RUN_ATTEMPT = '1'
    $env:GITHUB_SERVER_URL = $server
    $env:GH_API_URL = 'https://api.github.com'
    $env:GH_TOKEN = 'fixture-only'
    $env:REVIEW_RUN_URL = "$server/$repository/actions/runs/22"
    $reuseStep = Join-Path $tempDirectory 'reuse-step.ps1'
    Get-WorkflowStep 'Reuse an eligible model review after a main update' |
        Set-Content -LiteralPath $reuseStep -Encoding UTF8
    $modelStep = Get-WorkflowStep 'Run configured reviewer with Codex fallback'
    $exportStep = Get-WorkflowStep 'Export structured review outcome'
    $publishStep = Get-WorkflowStep 'Publish required review check on the reviewed PR head'

    foreach ($score in @(4, 5)) {
        $fixture = New-Fixture $updatedHead $base $score
        Assert-Case "TC-01 and TC-03 score $score" $true
    }
    $fixture.otherComments = @(
        @{ id = 457; user = @{ id = 999 }; body = $fixture.comments[0].body },
        @{ id = 458; user = @{ id = 123 }; body = "<!-- jdsnack-review-reuse head:$oldHead -->`nAn earlier result." }
    )
    $fixture.comments[0].body = "<!-- jdsnack-review-reuse head:$updatedHead -->`nStale text to replace."
    $env:GITHUB_RUN_ATTEMPT = '2'
    Assert-Case 'TC-03 same-head publication retry' $true
    if ($fixture.commentCreates -ne 1 -or $fixture.commentUpdates -ne 1 -or $fixture.checkUpdates -ne 1) {
        throw 'TC-03 must update the existing reuse comment and check on retry.'
    }
    $env:GITHUB_RUN_ATTEMPT = '1'
    $env:REVIEW_REUSE_MESSAGE = ''
    $fixture.published.Clear()
    & $publishStep
    if ($fixture.published.Count -ne 1 -or $fixture.published[0].output.summary -notlike 'The configured reviewer returned PASS*') {
        throw 'TC-03 changed the normal review check summary.'
    }
    foreach ($change in @('no prior run', 'download failure', 'wrong PR', 'wrong run', 'untrusted run', 'stale check',
            'failure', 'NEEDS_HUMAN', 'COMMENT', 'REQUEST_CHANGES', 'low score', 'reused', 'missing history',
            'direct commit', 'merge edits', 'patch ID mismatch', 'missing required', 'failed required', 'missing contract', 'failed CI')) {
        $fixture = New-Fixture $updatedHead $base
        switch ($change) {
            'no prior run' { $fixture.runs = @() }
            'download failure' { $fixture.recordMissing = $true }
            'wrong PR' { $fixture.record.prNumber = 43 }
            'wrong run' { $fixture.record.runAttempt = 2 }
            'untrusted run' { $fixture.runs[0].head_branch = 'feature' }
            'stale check' { $fixture.previousCheck.details_url += '0' }
            'failure' { $fixture.runs[0].conclusion = 'failure' }
            'low score' { $fixture.record.score = 3 }
            'reused' { $fixture.record.kind = 'reused' }
            'missing history' { $fixture.record.baseSha = '1000000000000000000000000000000000000000' }
            'direct commit' { $fixture.pr.head.sha = $directHead }
            'merge edits' { $fixture.pr.head.sha = $modifiedMerge }
            'patch ID mismatch' { $fixture.pr.head.sha = $contextMerge; $fixture.pr.base.sha = $contextBase }
            'missing required' { $fixture.requiredChecks = @($fixture.requiredChecks[0]) }
            'failed required' { $fixture.requiredChecks[1].bucket = 'fail' }
            'missing contract' { $fixture.allChecks = $fixture.requiredChecks }
            'failed CI' { $fixture.allChecks[0].bucket = 'fail' }
            default { $fixture.record.decision = $change }
        }
        Assert-Case "TC-02 and TC-04 $change" $false
    }

    $null = Invoke-FixtureGit checkout -qb conflicting-base $oldBase
    Set-Content -Encoding ASCII $featurePath ($originalLines -replace '^original$', 'conflicting base')
    $null = Invoke-FixtureGit commit -qam 'same-line base change'
    $conflictingBase = Invoke-FixtureGit rev-parse HEAD
    $oldTree = Invoke-FixtureGit rev-parse "${oldHead}^{tree}"
    $resolvedConflict = Invoke-FixtureGit commit-tree $oldTree -p $oldHead -p $conflictingBase -m 'resolved conflict'
    $fixture = New-Fixture $resolvedConflict $conflictingBase
    Assert-Case 'TC-05 conflicting base merge' $false -Conflict
    $fixture = New-Fixture $resolvedConflict $conflictingBase
    $fixture.runs = @()
    Assert-Case 'TC-05 conflicting base merge with no previous review' $false -Conflict

    $unrelatedBase = Invoke-FixtureGit commit-tree $oldTree -m 'unrelated root'
    $unrelatedMerge = Invoke-FixtureGit commit-tree $oldTree -p $oldHead -p $unrelatedBase -m 'unrelated merge'
    $fixture = New-Fixture $unrelatedMerge $unrelatedBase
    Assert-Case 'TC-02 merge-tree history error' $false
    Write-Output 'Review reuse workflow tests passed (TC-01 through TC-05).'
} finally {
    $resolvedDirectory = (Resolve-Path -LiteralPath $tempDirectory).Path
    if ($resolvedDirectory -eq $tempDirectory) {
        Remove-Item -LiteralPath $resolvedDirectory -Recurse -Force
    }
}
