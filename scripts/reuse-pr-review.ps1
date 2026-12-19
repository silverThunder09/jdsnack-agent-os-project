param(
    [Parameter(Mandatory = $true)][int]$PullRequestNumber,
    [Parameter(Mandatory = $true)][string]$Repository,
    [Parameter(Mandatory = $true)][string]$Workspace,
    [Parameter(Mandatory = $true)][string]$BaseSha,
    [Parameter(Mandatory = $true)][string]$HeadSha
)

$ErrorActionPreference = 'Stop'
$shaPattern = '^[0-9a-f]{40}$'
. (Join-Path $Workspace 'scripts/pr-check-policy.ps1')

function Invoke-ReviewGit {
    $result = & git --no-replace-objects -C $Workspace @args
    if ($LASTEXITCODE -ne 0) { throw 'Could not verify review Git history.' }
    return $result
}

function Invoke-ReviewGitHub {
    $result = & gh @args
    if ($LASTEXITCODE -ne 0) { throw 'Could not verify review evidence through GitHub.' }
    return ($result -join "`n")
}

function Get-CurrentPullRequest {
    $pr = Invoke-ReviewGitHub api "repos/$Repository/pulls/$PullRequestNumber" | ConvertFrom-Json
    if ($pr.number -ne $PullRequestNumber -or $pr.state -cne 'open' -or
        $pr.head.repo.full_name -ine $Repository -or $pr.base.repo.full_name -ine $Repository -or
        $pr.base.ref -cne 'main' -or $pr.base.sha -ne $BaseSha -or $pr.head.sha -ne $HeadSha) {
        throw 'The current PR target could not be verified.'
    }
    return $pr
}

function Publish-ReusedReviewComment {
    param([string]$Report, [string]$TempDirectory)

    $authorId = Invoke-ReviewGitHub api user --jq '.id'
    if ($authorId -notmatch '^[1-9][0-9]*$') { throw 'Could not identify the review comment author.' }

    $commentsEndpoint = "repos/$Repository/issues/$PullRequestNumber/comments"
    $marker = "<!-- jdsnack-review-reuse head:$HeadSha -->"
    $pages = Invoke-ReviewGitHub api --paginate --slurp "${commentsEndpoint}?per_page=100"
    $existing = (ConvertFrom-Json -InputObject ('{"pages":' + $pages + '}')).pages |
        ForEach-Object { $_ } | Where-Object {
            [string]$_.user.id -ceq $authorId -and (([string]$_.body -split '\r?\n', 2)[0] -ceq $marker)
        } | Select-Object -First 1

    $commentPath = Join-Path $TempDirectory 'reuse-comment.md'
    [IO.File]::WriteAllText($commentPath, "$marker`n`n$Report", [Text.UTF8Encoding]::new($false))
    if ($null -ne $existing) {
        if ([string]$existing.id -notmatch '^[1-9][0-9]*$') { throw 'Invalid review comment ID.' }
        $null = Invoke-ReviewGitHub api -X PATCH "repos/$Repository/issues/comments/$($existing.id)" -F "body=@$commentPath"
    } else {
        $null = Invoke-ReviewGitHub pr comment $PullRequestNumber --repo $Repository --body-file $commentPath
    }
}

function Get-PreviousReview {
    param($PullRequest)

    $prRunTitle = "JDSnack review PR #$PullRequestNumber"
    $branchRunTitle = "JDSnack review branch $($PullRequest.head.ref)"
    $createdAfter = [uri]::EscapeDataString('>=' + ([DateTimeOffset]$PullRequest.created_at).UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ'))
    $pages = Invoke-ReviewGitHub api --paginate --slurp "repos/$Repository/actions/workflows/codex-branch-review.yml/runs?created=$createdAfter&per_page=100"
    $pageList = (ConvertFrom-Json -InputObject ('{"pages":' + $pages + '}')).pages
    $runs = @($pageList | ForEach-Object { $_.workflow_runs })
    if ($pageList.Count -eq 0 -or $runs.Count -ne $pageList[0].total_count) {
        throw 'The workflow run history is incomplete.'
    }

    # Pick the latest completed run before inspecting its result or attempting a download.
    $previousRun = $runs | Where-Object {
        [string]$_.id -ne $env:GITHUB_RUN_ID -and $_.status -ceq 'completed' -and
        $_.display_title -cin @($prRunTitle, $branchRunTitle)
    } | Sort-Object -Property @{ Expression = { [DateTimeOffset]$_.updated_at }; Descending = $true },
        @{ Expression = { [long]$_.run_number }; Descending = $true } | Select-Object -First 1
    return Get-ReviewRecord -Run $previousRun
}

function Get-ReviewRecord {
    param($Run)

    $workflowPath = '.github/workflows/codex-branch-review.yml'
    if ($null -eq $Run -or $Run.status -cne 'completed' -or $Run.conclusion -cne 'success' -or
        $Run.repository.full_name -ine $Repository -or $Run.head_repository.full_name -ine $Repository -or
        $Run.head_branch -cne 'main' -or
        $Run.path -cnotin @($workflowPath, "$workflowPath@main", "$workflowPath@refs/heads/main") -or
        $Run.event -cnotin @('workflow_run', 'pull_request_target', 'workflow_dispatch') -or
        $Run.head_sha -notmatch $shaPattern -or
        [string]$Run.id -notmatch '^[1-9][0-9]*$' -or [string]$Run.run_attempt -notmatch '^[1-9][0-9]*$') {
        throw 'A completed review is unavailable or untrusted.'
    }
    Invoke-ReviewGit merge-base --is-ancestor $Run.head_sha $BaseSha

    $repoEndpoint = "repos/$Repository"
    $runId = [string]$Run.id
    $attempt = [string]$Run.run_attempt
    $recordDirectory = Join-Path $tempDirectory "$runId-$attempt"
    New-Item -ItemType Directory -Path $recordDirectory | Out-Null
    $null = Invoke-ReviewGitHub run download $runId --repo $Repository --name "review-provenance-$runId-$attempt" --dir $recordDirectory
    $record = Get-Content -LiteralPath (Join-Path $recordDirectory 'provenance.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($record.schema -ne 1 -or $record.repository -ine $Repository -or $record.prNumber -ne $PullRequestNumber -or
        $record.runId -ne $runId -or $record.runAttempt -ne $attempt -or
        $record.headSha -notmatch $shaPattern -or $record.baseSha -notmatch $shaPattern -or
        $record.kind -cnotin @('model', 'reused') -or $record.decision -cne 'PASS' -or [string]$record.score -notmatch '^[45]$' -or
        $record.reviewerBackend -cnotin @('claude', 'codex')) {
        throw 'A completed review has no reusable PASS for this PR.'
    }

    $reviewedHead = $record.headSha
    $runUrl = "$($env:GITHUB_SERVER_URL)/$Repository/actions/runs/$runId"
    $checks = Invoke-ReviewGitHub api "$repoEndpoint/commits/$reviewedHead/check-runs?check_name=review&filter=latest&per_page=100" | ConvertFrom-Json
    $published = @($checks.check_runs | Where-Object {
        $_.name -ceq 'review' -and $_.external_id -ceq "jdsnack-review:${Repository}:$reviewedHead"
    })
    if ($published.Count -ne 1 -or $published[0].head_sha -ne $reviewedHead -or
        $published[0].app.slug -cne 'github-actions' -or $published[0].status -cne 'completed' -or
        $published[0].conclusion -cne 'success' -or $published[0].details_url -cne $runUrl) {
        throw 'The recorded run did not publish a successful review for its head.'
    }
    return $record
}

function Get-LinkedReview {
    param($ReusedReview)

    $runId = [string]$ReusedReview.previousRunId
    $attempt = [string]$ReusedReview.previousRunAttempt
    if ($runId -notmatch '^[1-9][0-9]*$' -or $attempt -notmatch '^[1-9][0-9]*$') {
        throw 'The reused review is missing its source run attempt.'
    }
    $run = Invoke-ReviewGitHub api "repos/$Repository/actions/runs/$runId/attempts/$attempt" | ConvertFrom-Json
    if ([string]$run.id -cne $runId -or [string]$run.run_attempt -cne $attempt) {
        throw 'The source run attempt did not match the reuse record.'
    }
    $source = Get-ReviewRecord -Run $run
    if ($source.score -ne $ReusedReview.score -or $source.reviewerBackend -cne $ReusedReview.reviewerBackend) {
        throw 'The reused score or reviewer does not match its source.'
    }
    return $source
}

function Get-CleanBaseUpdate {
    param([string]$UpdatedBase, [string]$UpdatedHead)

    $parents = (Invoke-ReviewGit rev-list --parents -n 1 $UpdatedHead) -split ' '
    if ($parents.Count -ne 3 -or $parents[2] -ne $UpdatedBase) {
        throw 'The head is not a single merge of main into the reviewed head.'
    }
    $mergeTree = & git --no-replace-objects -C $Workspace merge-tree --write-tree --no-messages $parents[1] $UpdatedBase
    if ($LASTEXITCODE -eq 1) { return [pscustomobject]@{ Conflict = $true } }
    if ($LASTEXITCODE -ne 0) { throw 'Could not verify the base merge tree.' }
    if ($mergeTree -cne (Invoke-ReviewGit rev-parse "${UpdatedHead}^{tree}")) {
        throw 'The head tree differs from the clean base update.'
    }
    return [pscustomobject]@{ Conflict = $false; PreviousHead = $parents[1] }
}

function Assert-UnchangedReview {
    param($Record, [string]$PreviousHead, [string]$UpdatedBase, [string]$PatchId)

    if ($Record.headSha -ne $PreviousHead -or $Record.baseSha -eq $UpdatedBase) {
        throw 'The recorded review does not precede this base update.'
    }
    Invoke-ReviewGit merge-base --is-ancestor $Record.baseSha $UpdatedBase
    if ((Get-StablePatchId -DiffBase $Record.baseSha -DiffHead $Record.headSha -TempDirectory $tempDirectory) -cne $PatchId) {
        throw 'The stable PR patch ID changed.'
    }
}

function Get-StablePatchId {
    param([string]$DiffBase, [string]$DiffHead, [string]$TempDirectory)

    $fork = @(Invoke-ReviewGit merge-base --all $DiffBase $DiffHead)
    if ($fork.Count -ne 1 -or $fork[0] -notmatch $shaPattern) {
        throw 'The reviewed diff has no unique merge base.'
    }
    $patchPath = Join-Path $TempDirectory 'review.patch'
    $null = Invoke-ReviewGit diff --no-ext-diff --no-textconv --no-color --no-renames --binary --full-index "--output=$patchPath" $fork[0] $DiffHead --
    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = (Get-Command git -CommandType Application | Select-Object -First 1).Source
    $startInfo.Arguments = 'patch-id --stable'
    $startInfo.WorkingDirectory = $Workspace
    $startInfo.UseShellExecute = $false
    $startInfo.RedirectStandardInput = $true
    $startInfo.RedirectStandardOutput = $true
    $process = [System.Diagnostics.Process]::Start($startInfo)
    try {
        $patch = [IO.File]::OpenRead($patchPath)
        try { $patch.CopyTo($process.StandardInput.BaseStream) }
        finally { $patch.Dispose(); $process.StandardInput.Close() }
        $output = $process.StandardOutput.ReadToEnd().Trim()
        $process.WaitForExit()
        if ($process.ExitCode -ne 0 -or $output -notmatch '^([0-9a-f]{40}) [0-9a-f]{40}$') {
            throw 'The reviewed diff has no valid stable patch ID.'
        }
        return $Matches[1]
    } finally {
        $process.Dispose()
    }
}

function Assert-RequiredCurrentChecks {
    $protection = Invoke-ReviewGitHub api "repos/$Repository/branches/main/protection" | ConvertFrom-Json
    $policy = $protection.required_status_checks
    $contexts = @(@($policy.contexts) + @($policy.checks | ForEach-Object { $_.context }) |
        Where-Object { -not [string]::IsNullOrWhiteSpace($_) } | Sort-Object -Unique -CaseSensitive)
    if ($contexts.Count -eq 0) { throw 'Branch-required checks could not be verified.' }

    $requiredJson = Invoke-ReviewGitHub pr checks $PullRequestNumber --repo $Repository --required --json name,bucket
    $allJson = Invoke-ReviewGitHub pr checks $PullRequestNumber --repo $Repository --json name,bucket
    $required = (ConvertFrom-Json -InputObject ('{"checks":' + $requiredJson + '}')).checks
    $all = (ConvertFrom-Json -InputObject ('{"checks":' + $allJson + '}')).checks
    foreach ($name in @('Validate PR contract', 'PR CI Gate')) {
        $gate = @($all | Where-Object { $_.name -ceq $name })
        if ($gate.Count -ne 1 -or $gate[0].bucket -cne 'pass') {
            throw 'A current-head PR gate is missing or did not pass.'
        }
    }
    foreach ($name in @($contexts + @($required | ForEach-Object { $_.name }) | Sort-Object -Unique -CaseSensitive)) {
        $check = @($required | Where-Object { $_.name -ceq $name })
        # This job publishes the review check only after the prerequisites pass.
        if ($name -ceq 'review' -and ($check.Count -eq 0 -or ($check.Count -eq 1 -and $check[0].bucket -ceq 'pending'))) { continue }
        if ($check.Count -ne 1 -or ($check[0].bucket -cne 'pass' -and
            -not (Test-SuccessfulConditionalPrCheckSkip -CheckName $name -Bucket $check[0].bucket))) {
            throw 'A current-head branch-required check is missing or did not pass.'
        }
    }
}

if ($BaseSha -notmatch $shaPattern -or $HeadSha -notmatch $shaPattern -or
    $PullRequestNumber -le 0 -or $Repository -notmatch '^[\w.-]+/[\w.-]+$') {
    throw 'Invalid review target.'
}

$tempDirectory = Join-Path ([IO.Path]::GetTempPath()) ('jdsnack-review-reuse-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tempDirectory | Out-Null
try {
    try {
        $pr = Get-CurrentPullRequest
        $update = Get-CleanBaseUpdate -UpdatedBase $BaseSha -UpdatedHead $HeadSha
        if ($update.Conflict) {
            return [pscustomobject]@{ Conflict = $true; Message = "Main update has merge conflicts for PR #$PullRequestNumber at head $HeadSha." }
        }

        $currentPatchId = Get-StablePatchId -DiffBase $BaseSha -DiffHead $HeadSha -TempDirectory $tempDirectory
        $record = Get-PreviousReview -PullRequest $pr
        if ($record.headSha -eq $HeadSha -and $record.baseSha -eq $BaseSha -and $record.kind -ceq 'reused') {
            # A separate run for the same head republishes the same link.
            $record = Get-LinkedReview -ReusedReview $record
        }
        Assert-UnchangedReview -Record $record -PreviousHead $update.PreviousHead -UpdatedBase $BaseSha -PatchId $currentPatchId
        $source = $record
        while ($record.kind -ceq 'reused') {
            $historicalUpdate = Get-CleanBaseUpdate -UpdatedBase $record.baseSha -UpdatedHead $record.headSha
            if ($historicalUpdate.Conflict) { throw 'A historical base update had merge conflicts.' }
            $previous = Get-LinkedReview -ReusedReview $record
            Assert-UnchangedReview -Record $previous -PreviousHead $historicalUpdate.PreviousHead -UpdatedBase $record.baseSha -PatchId $currentPatchId
            $record = $previous
        }

        $riskJson = & (Join-Path $Workspace 'scripts/review-risk.ps1') -Workspace $Workspace -BaseSha $BaseSha -HeadSha $HeadSha
        if ($LASTEXITCODE -ne 0) { throw 'Could not recalculate deterministic risk.' }
        $risk = ConvertFrom-Json -InputObject ($riskJson -join "`n")
        $null = Get-CurrentPullRequest
        Assert-RequiredCurrentChecks
        $null = Get-CurrentPullRequest
    } catch {
        Write-Host "Previous review not reused. $($_.Exception.Message)"
        return
    }

    $message = "변경 없음, 이전 리뷰(head $($record.headSha.Substring(0, 7))) 재사용"
    $report = @"
# Review Result

- reviewer backend: $($record.reviewerBackend)
- decision: PASS
- score: $($record.score)/5
- risk: $($risk.riskBand)
- risk score: $($risk.riskScore)/100
- risk band: $($risk.riskBand)
- review labels: $(@($risk.reviewLabels) -join ', ')
- reviewed base SHA: $BaseSha
- reviewed head SHA: $HeadSha
- original review head SHA: $($record.headSha)
- original review run: $($record.runId)
- evidence: reused model review at head $($record.headSha), source https://github.com/$Repository/actions/runs/$($record.runId); current-head required checks verified separately; no new model CI citations

## Summary

$message
"@
    $reportDirectory = Join-Path $env:RUNNER_TEMP 'jdsnack-review-backend-fallback'
    New-Item -ItemType Directory -Path $reportDirectory -Force | Out-Null
    $reportPath = Join-Path $reportDirectory "review-$PullRequestNumber.md"
    Set-Content -LiteralPath $reportPath -Value $report -Encoding UTF8
    Publish-ReusedReviewComment -Report $report -TempDirectory $tempDirectory
    return [pscustomobject]@{
        Conflict = $false
        Message = $message
        PreviousRunId = $source.runId
        PreviousRunAttempt = $source.runAttempt
    }
} finally {
    $resolvedDirectory = (Resolve-Path -LiteralPath $tempDirectory).Path
    if ($resolvedDirectory -eq $tempDirectory) {
        Remove-Item -LiteralPath $resolvedDirectory -Recurse -Force
    }
}
