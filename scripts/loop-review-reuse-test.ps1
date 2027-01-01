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
        'repos/*/actions/runs/*/attempts/*' {
            return ($fixture.attempts[$endpoint] | ConvertTo-Json -Depth 8 -Compress)
        }
        'repos/*/commits/*/check-runs?*' {
            return (@{ check_runs = @($fixture.checksByHead[($endpoint -split '/')[4]]) } | ConvertTo-Json -Depth 8 -Compress)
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
                $record = $fixture.records[$args[2]]
                if ($fixture.recordMissing -or $null -eq $record) {
                    $global:LASTEXITCODE = 1
                    return
                }
                if ($args -notcontains "review-provenance-$($record.runId)-$($record.runAttempt)") {
                    $global:LASTEXITCODE = 1
                    return
                }
                $record | ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $endpoint 'provenance.json')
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
    $result = @{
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
    $result.records = @{ '11' = $result.record; '10' = $result.record }
    $result.attempts = @{ "repos/$repository/actions/runs/11/attempts/1" = $run }
    $result.checksByHead = @{ $oldHead = $result.previousCheck }
    return $result
}

function Assert-Case {
    param([string]$CaseName, [bool]$ExpectedReuse, [switch]$Conflict, [string]$PreviousRunId = '11', [string]$PreviousAttempt = '1')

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

    $reuseOutputs = ConvertFrom-StringData ((Get-Content $env:GITHUB_OUTPUT -Raw -Encoding UTF8).Trim())
    $env:REUSE_MESSAGE = $reuseOutputs.message
    $env:PREVIOUS_REVIEW_RUN_ID = $reuseOutputs.previous_run_id
    $env:PREVIOUS_REVIEW_RUN_ATTEMPT = $reuseOutputs.previous_run_attempt
    & $exportStep
    $outputs = ConvertFrom-StringData ((Get-Content $env:GITHUB_OUTPUT -Raw -Encoding UTF8).Trim())
    $env:REVIEW_JOB_RESULT = 'success'
    $env:REVIEW_DECISION = $outputs.decision
    $env:REVIEW_SCORE = $outputs.score
    $env:REVIEW_PASSED = $outputs.passed
    $env:REVIEW_REUSE_MESSAGE = $outputs.message
    & $publishStep
    $provenance = Get-Content -Raw (Join-Path $env:RUNNER_TEMP "review-provenance-$($env:GITHUB_RUN_ID)-$($env:GITHUB_RUN_ATTEMPT)/provenance.json") | ConvertFrom-Json
    $check = $fixture.published[0]
    if ($fixture.published.Count -ne 1 -or $check.head_sha -ne $fixture.pr.head.sha -or
        $check.conclusion -ne 'success' -or $check.details_url -ne $env:REVIEW_RUN_URL -or
        $check.output.summary -notlike "*$($outputs.message)*PASS $($fixture.record.score)/5*" -or
        $outputs.message -notlike "*$($oldHead.Substring(0, 7))*" -or
        $fixture.comments[0].body -notlike "*original review head SHA: $oldHead*$($outputs.message)*" -or
        $fixture.comments[0].body -notlike "*evidence: reused model review at head $oldHead*current-head required checks verified separately*no new model CI citations*" -or
        $provenance.kind -ne 'reused' -or $provenance.headSha -ne $fixture.pr.head.sha -or
        $provenance.baseSha -ne $fixture.pr.base.sha -or $provenance.prNumber -ne 42 -or
        $provenance.reviewerBackend -cne $fixture.record.reviewerBackend -or
        $provenance.previousRunId -cne $PreviousRunId -or $provenance.previousRunAttempt -cne $PreviousAttempt) {
        throw "$CaseName failed the current-head publication contract."
    }
    return $provenance
}

function Add-CompletedReuse {
    param($Fixture, $Provenance, $PublishedCheck)

    $run = $Fixture.runs[0].Clone()
    $run.id = [long]$Provenance.runId
    $run.run_attempt = [int]$Provenance.runAttempt
    $run.run_number += 1
    $run.updated_at = ([DateTimeOffset]$run.updated_at).AddHours(1).ToString('o')
    $run.head_sha = $Provenance.baseSha
    $Fixture.runs = @($run) + $Fixture.runs
    $Fixture.attempts["repos/$repository/actions/runs/$($run.id)/attempts/$($run.run_attempt)"] = $run
    $Fixture.records[$Provenance.runId] = $Provenance
    $PublishedCheck | Add-Member -NotePropertyName app -NotePropertyValue @{ slug = 'github-actions' }
    $Fixture.checksByHead[$Provenance.headSha] = $PublishedCheck
}

function Set-CurrentRun {
    param([string]$Id, [string]$Attempt = '1')
    $env:GITHUB_RUN_ID = $Id
    $env:GITHUB_RUN_ATTEMPT = $Attempt
    $env:REVIEW_RUN_URL = "$server/$repository/actions/runs/$Id"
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

    $null = Invoke-FixtureGit checkout -q main
    $null = Invoke-FixtureGit commit --allow-empty -qm 'advance main again'
    $nextBase = Invoke-FixtureGit rev-parse HEAD
    $null = Invoke-FixtureGit checkout -qb second-update $updatedHead
    $null = Invoke-FixtureGit merge --no-edit -q main
    $nextHead = Invoke-FixtureGit rev-parse HEAD
    $nextTree = Invoke-FixtureGit rev-parse "${nextHead}^{tree}"
    $nextDirectMerge = Invoke-FixtureGit commit-tree $nextTree -p $directHead -p $nextBase -m 'merge after direct commit'

    $null = Invoke-FixtureGit checkout -qb context-base $oldBase
    Set-Content -Encoding ASCII $featurePath ($originalLines -replace '^seven$', 'new context')
    $null = Invoke-FixtureGit commit -qam 'change nearby patch context'
    $contextBase = Invoke-FixtureGit rev-parse HEAD
    $contextTree = Invoke-FixtureGit merge-tree --write-tree --no-messages $oldHead $contextBase
    $contextMerge = Invoke-FixtureGit commit-tree $contextTree -p $oldHead -p $contextBase -m 'merge with changed patch context'

    $fixtureScripts = New-Item -ItemType Directory -Path (Join-Path $repo 'scripts')
    foreach ($name in @('review-risk.ps1', 'review-policy.json')) {
        Copy-Item (Join-Path $Workspace "scripts/$name") $fixtureScripts.FullName
    }
    Copy-Item (Join-Path $Workspace 'scripts/loop-review.ps1') (Join-Path $fixtureScripts.FullName 'loop-review-real.ps1')
    # The Review step stands in for a model call; Reuse runs the real connector.
    @'
param($Step, $PullRequestNumber, $Repository, $Workspace, $BaseSha, $HeadSha)
if ($Step -eq 'Review') {
    $fixture.modelCalls.Add($HeadSha)
    return
}
& (Join-Path $PSScriptRoot 'loop-review-real.ps1') -Step $Step -PullRequestNumber $PullRequestNumber -Repository $Repository -Workspace $Workspace -BaseSha $BaseSha -HeadSha $HeadSha
'@ | Set-Content -Encoding ASCII (Join-Path $fixtureScripts.FullName 'loop-review.ps1')

    $env:GITHUB_WORKSPACE = $repo
    $env:RUNNER_TEMP = $tempDirectory
    $env:GITHUB_OUTPUT = New-Item -ItemType File -Path (Join-Path $tempDirectory 'output.txt') | Select-Object -ExpandProperty FullName
    $env:GITHUB_STEP_SUMMARY = New-Item -ItemType File -Path (Join-Path $tempDirectory 'summary.txt') | Select-Object -ExpandProperty FullName
    $env:GITHUB_REPOSITORY = $repository
    $env:REPOSITORY = $repository
    $env:PR_NUMBER = [string]$prNumber
    Set-CurrentRun '22'
    $env:GITHUB_SERVER_URL = $server
    $env:GH_API_URL = 'https://api.github.com'
    $env:GH_TOKEN = 'fixture-only'
    $reuseStep = Join-Path $tempDirectory 'reuse-step.ps1'
    Get-WorkflowStep 'Reuse an eligible model review after a main update' |
        Set-Content -LiteralPath $reuseStep -Encoding UTF8
    $modelStep = Get-WorkflowStep 'Run configured reviewer with Codex fallback'
    $exportStep = Get-WorkflowStep 'Export structured review outcome'
    $publishStep = Get-WorkflowStep 'Publish required review check on the reviewed PR head'

    foreach ($backend in @('claude', 'codex-fallback', 'codex-other')) {
        $fixture = New-Fixture $updatedHead $base
        $fixture.record.reviewerBackend = $backend
        $null = Assert-Case "TC-01 and TC-02 reviewer $backend" ($backend -ne 'codex-other')
    }
    foreach ($score in @(4, 5)) {
        $fixture = New-Fixture $updatedHead $base $score
        $null = Assert-Case "TC-01 and TC-03 score $score" $true
    }
    $fixture.otherComments = @(
        @{ id = 457; user = @{ id = 999 }; body = $fixture.comments[0].body },
        @{ id = 458; user = @{ id = 123 }; body = "<!-- jdsnack-review-reuse head:$oldHead -->`nAn earlier result." }
    )
    $fixture.comments[0].body = "<!-- jdsnack-review-reuse head:$updatedHead -->`nStale text to replace."
    $env:GITHUB_RUN_ATTEMPT = '2'
    $firstReuse = Assert-Case 'TC-03 same-head publication retry' $true
    $firstCheck = $fixture.published[0]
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
    # ADR-053: a merge whose conflicts were resolved by hand is new code, so it gets a full model
    # review (no reuse comment) instead of stopping for a person.
    Assert-Case 'TC-05 resolved conflicting base merge' $false
    $fixture = New-Fixture $resolvedConflict $conflictingBase
    $fixture.runs = @()
    Assert-Case 'TC-05 resolved conflicting base merge with no previous review' $false

    $unrelatedBase = Invoke-FixtureGit commit-tree $oldTree -m 'unrelated root'
    $unrelatedMerge = Invoke-FixtureGit commit-tree $oldTree -p $oldHead -p $unrelatedBase -m 'unrelated merge'
    $fixture = New-Fixture $unrelatedMerge $unrelatedBase
    Assert-Case 'TC-02 merge-tree history error' $false

    Set-CurrentRun '33'
    $fixture = New-Fixture $nextHead $nextBase 5
    Add-CompletedReuse $fixture $firstReuse $firstCheck
    $secondReuse = Assert-Case 'TC-06 second update resolves the original model review' $true -PreviousRunId '22' -PreviousAttempt '2'
    Set-CurrentRun '33' '2'
    $secondReuse = Assert-Case 'TC-06 rerun of the second update' $true -PreviousRunId '22' -PreviousAttempt '2'
    Add-CompletedReuse $fixture $secondReuse $fixture.published[0]
    Set-CurrentRun '44'
    $null = Assert-Case 'TC-06 new workflow run for the same head' $true -PreviousRunId '22' -PreviousAttempt '2'
    if ($fixture.commentCreates -ne 1 -or $fixture.commentUpdates -ne 2 -or $fixture.checkUpdates -ne 2) {
        throw 'TC-06 must reuse the same check and comment across runs and attempts.'
    }

    foreach ($change in @('missing source link', 'missing source artifact', 'source attempt mismatch',
            'wrong source PR', 'source check failed', 'altered score', 'direct commit between updates')) {
        $fixture = New-Fixture $nextHead $nextBase 5
        $reuseRecord = $firstReuse | Select-Object *
        Add-CompletedReuse $fixture $reuseRecord ($firstCheck | Select-Object * -ExcludeProperty app)
        switch ($change) {
            'missing source link' { $reuseRecord.previousRunId = $null }
            'missing source artifact' { $fixture.records.Remove('11') }
            'source attempt mismatch' { $fixture.attempts["repos/$repository/actions/runs/11/attempts/1"].run_attempt = 2 }
            'wrong source PR' { $fixture.record.prNumber = 43 }
            'source check failed' { $fixture.previousCheck.conclusion = 'failure' }
            'altered score' { $reuseRecord.score = 4 }
            'direct commit between updates' { $fixture.pr.head.sha = $nextDirectMerge }
        }
        Assert-Case "TC-06 $change falls back to the model" $false
    }
    Write-Output 'Review reuse workflow tests passed (TC-01 through TC-06).'
} finally {
    $resolvedDirectory = (Resolve-Path -LiteralPath $tempDirectory).Path
    if ($resolvedDirectory -eq $tempDirectory) {
        Remove-Item -LiteralPath $resolvedDirectory -Recurse -Force
    }
}
