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
    param($PullRequest, [string]$PreviousHead, [string]$TempDirectory)

    $workflowPath = '.github/workflows/codex-branch-review.yml'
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
    if ($null -eq $previousRun -or $previousRun.conclusion -cne 'success' -or
        $previousRun.repository.full_name -ine $Repository -or $previousRun.head_repository.full_name -ine $Repository -or
        $previousRun.head_branch -cne 'main' -or
        $previousRun.path -cnotin @($workflowPath, "$workflowPath@main", "$workflowPath@refs/heads/main") -or
        $previousRun.event -cnotin @('workflow_run', 'pull_request_target', 'workflow_dispatch') -or
        $previousRun.head_sha -notmatch $shaPattern -or
        [string]$previousRun.id -notmatch '^[1-9][0-9]*$' -or
        [string]$previousRun.run_attempt -notmatch '^[1-9][0-9]*$') {
        throw 'The latest completed review is unavailable or untrusted.'
    }
    Invoke-ReviewGit merge-base --is-ancestor $previousRun.head_sha $BaseSha

    $repoEndpoint = "repos/$Repository"
    $runId = [string]$previousRun.id
    $attempt = [string]$previousRun.run_attempt
    $runUrl = "$($env:GITHUB_SERVER_URL)/$Repository/actions/runs/$runId"
    $checks = Invoke-ReviewGitHub api "$repoEndpoint/commits/$PreviousHead/check-runs?check_name=review&filter=latest&per_page=100" | ConvertFrom-Json
    $published = @($checks.check_runs | Where-Object {
        $_.name -ceq 'review' -and $_.external_id -ceq "jdsnack-review:${Repository}:$PreviousHead"
    })
    if ($published.Count -ne 1 -or $published[0].head_sha -ne $PreviousHead -or
        $published[0].app.slug -cne 'github-actions' -or $published[0].status -cne 'completed' -or
        $published[0].conclusion -cne 'success' -or $published[0].details_url -cne $runUrl) {
        throw 'The previous run did not publish a successful review for the previous head.'
    }

    $null = Invoke-ReviewGitHub run download $runId --repo $Repository --name "review-provenance-$runId-$attempt" --dir $TempDirectory
    $record = Get-Content -LiteralPath (Join-Path $TempDirectory 'provenance.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($record.schema -ne 1 -or $record.repository -ine $Repository -or $record.prNumber -ne $PullRequestNumber -or
        $record.runId -ne $runId -or $record.runAttempt -ne $attempt -or
        $record.headSha -ne $PreviousHead -or $record.baseSha -notmatch $shaPattern -or
        $record.kind -cne 'model' -or $record.decision -cne 'PASS' -or [string]$record.score -notmatch '^[45]$' -or
        $record.reviewerBackend -cnotin @('claude', 'codex')) {
        throw 'The latest review has no reusable model PASS for this PR.'
    }
    return $record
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
        $parents = (Invoke-ReviewGit rev-list --parents -n 1 $HeadSha) -split ' '
        if ($parents.Count -ne 3 -or $parents[2] -ne $BaseSha) {
            throw 'The current head is not a single merge of the current main into the reviewed head.'
        }
        $previousHead = $parents[1]
        $mergeTree = & git --no-replace-objects -C $Workspace merge-tree --write-tree --no-messages $previousHead $BaseSha
        if ($LASTEXITCODE -eq 1) {
            return [pscustomobject]@{ Conflict = $true; Message = "Main update has merge conflicts for PR #$PullRequestNumber at head $HeadSha." }
        }
        if ($LASTEXITCODE -ne 0) { throw 'Could not verify the base merge tree.' }

        $record = Get-PreviousReview -PullRequest $pr -PreviousHead $previousHead -TempDirectory $tempDirectory
        if ($record.baseSha -eq $BaseSha) { throw 'Main has not advanced since the previous review.' }
        Invoke-ReviewGit merge-base --is-ancestor $record.baseSha $BaseSha

        if ($mergeTree -cne (Invoke-ReviewGit rev-parse "${HeadSha}^{tree}")) {
            throw 'The head tree differs from the clean base update.'
        }
        $previousPatchId = Get-StablePatchId -DiffBase $record.baseSha -DiffHead $previousHead -TempDirectory $tempDirectory
        $currentPatchId = Get-StablePatchId -DiffBase $BaseSha -DiffHead $HeadSha -TempDirectory $tempDirectory
        if ($previousPatchId -cne $currentPatchId) { throw 'The stable PR patch ID changed.' }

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

    $message = "변경 없음, 이전 리뷰(head $($previousHead.Substring(0, 7))) 재사용"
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
- original review head SHA: $previousHead
- original review run: $($record.runId)

## Summary

$message
"@
    $reportDirectory = Join-Path $env:RUNNER_TEMP 'jdsnack-review-backend-fallback'
    New-Item -ItemType Directory -Path $reportDirectory -Force | Out-Null
    $reportPath = Join-Path $reportDirectory "review-$PullRequestNumber.md"
    Set-Content -LiteralPath $reportPath -Value $report -Encoding UTF8
    Publish-ReusedReviewComment -Report $report -TempDirectory $tempDirectory
    return [pscustomobject]@{ Conflict = $false; Message = $message }
} finally {
    $resolvedDirectory = (Resolve-Path -LiteralPath $tempDirectory).Path
    if ($resolvedDirectory -eq $tempDirectory) {
        Remove-Item -LiteralPath $resolvedDirectory -Recurse -Force
    }
}
