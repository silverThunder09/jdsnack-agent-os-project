[CmdletBinding()]
param(
    [string]$Workspace = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
$sourcePath = Join-Path $Workspace 'scripts/loop-review.ps1'
if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw "Approval script not found: $sourcePath"
}

$tokens = $null
$parseErrors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile(
    $sourcePath,
    [ref]$tokens,
    [ref]$parseErrors
)
if ($parseErrors.Count -gt 0) {
    throw "Approval script parse failed: $sourcePath"
}

# The conditional PR check policy lives in loop-review.ps1 (ADR-045).
$conditionalSkipAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Test-SuccessfulConditionalPrCheckSkip'
    }, $true)
if ($null -eq $conditionalSkipAst) {
    throw 'loop-review.ps1 does not define the shared conditional PR check policy.'
}
. ([scriptblock]::Create($conditionalSkipAst.Extent.Text))
$nativeCommandFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Invoke-NativeCommandWithExitCode'
    }, $true)
if ($null -eq $nativeCommandFunctionAst) {
    throw 'Invoke-NativeCommandWithExitCode function was not found.'
}

$approvalSource = Get-Content -LiteralPath $sourcePath -Raw
$assertCurrentTargetAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Assert-ReviewedPullRequestIsCurrent'
    }, $true)
if ($null -eq $assertCurrentTargetAst) {
    throw 'TC-04: The approval gate must recheck the reviewed SHA.'
}
& {
    # TC-04: the approval gate must reject a SHA change after a reused PASS.
    . ([scriptblock]::Create($assertCurrentTargetAst.Extent.Text))
    $Repository = 'owner/jdsnack'
    $BaseSha = 'a' * 40
    $HeadSha = 'b' * 40
    $current = @{
        state = 'open'
        base = @{ repo = @{ full_name = $Repository }; sha = $BaseSha }
        head = @{ repo = @{ full_name = $Repository }; sha = $HeadSha }
    }
    function Get-CurrentPullRequest { return $current }
    function Stop-NeedsHuman { param([string]$Reason) throw $Reason }
    $null = Assert-ReviewedPullRequestIsCurrent
    foreach ($ref in @('base', 'head')) {
        $reviewedSha = $current[$ref].sha
        $current[$ref].sha = 'c' * 40
        $rejected = $false
        try { $null = Assert-ReviewedPullRequestIsCurrent }
        catch {
            if ($_.Exception.Message -notlike '*changed after the review*') { throw }
            $rejected = $true
        }
        if (-not $rejected) { throw "TC-04: Approval accepted an outdated $ref SHA." }
        $current[$ref].sha = $reviewedSha
    }
}
$humanApprovalOffset = $approvalSource.IndexOf('$approvalSummary = Get-HumanApprovalSummary')
$minimumApprovalOffset = $approvalSource.IndexOf('Assert-MinimumHumanApprovalCount `')
if ($humanApprovalOffset -lt 0 -or $minimumApprovalOffset -lt 0 -or
    $approvalSource.IndexOf('& $script:ghPath pr merge $PullRequestNumber --repo $Repository --squash --delete-branch --match-head-commit $HeadSha') -lt 0 -or
    $approvalSource -match 'pr merge [^\r\n]*--auto' -or
    -not $approvalSource.Contains('Test-SuccessfulConditionalPrCheckSkip') -or
    -not $approvalSource.Contains('Get-ReviewCheckRunsForHead -ExpectedHeadSha $HeadSha') -or
    $approvalSource.Contains('if ([bool]$riskAssessment.dryRun)') -or
    $approvalSource.Contains('Get-OwnerAutoMergeSignoff') -or
    $approvalSource.Contains('Implementation and reviewer backend are both Codex fallback')) {
    throw 'Approval must enforce actual branch protection and Squash merge only the reviewed head without custom dry-run, owner-signoff, or same-backend gates.'
}

$functionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Get-CurrentHeadApprovers'
    }, $true)
if ($null -eq $functionAst) {
    throw 'Get-CurrentHeadApprovers function was not found.'
}
. ([scriptblock]::Create($functionAst.Extent.Text))

$headSha = ('a' * 40) -join ''
$staleSha = ('b' * 40) -join ''
$latestByLogin = @{
    staleReviewer = [pscustomobject]@{ State = 'APPROVED'; CommitOid = $staleSha }
    currentReviewer = [pscustomobject]@{ State = 'APPROVED'; CommitOid = $headSha }
    dismissedReviewer = [pscustomobject]@{ State = 'DISMISSED'; CommitOid = $headSha }
    commentedReviewer = [pscustomobject]@{ State = 'COMMENTED'; CommitOid = $headSha }
    pendingReviewer = [pscustomobject]@{ State = 'PENDING'; CommitOid = $headSha }
    currentRequester = [pscustomobject]@{ State = 'CHANGES_REQUESTED'; CommitOid = $headSha }
}
$approvers = @(Get-CurrentHeadApprovers -LatestByLogin $latestByLogin -ExpectedHeadSha $headSha)
if ($approvers.Count -ne 1 -or $approvers[0] -ne 'currentReviewer') {
    throw 'Stale approvals or non-approvals were counted for the current head.'
}

$minimumApprovalFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Assert-MinimumHumanApprovalCount'
    }, $true)
if ($null -eq $minimumApprovalFunctionAst) {
    throw 'Assert-MinimumHumanApprovalCount function was not found.'
}

$policyFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Assert-FixedApprovalPolicy'
    }, $true)
if ($null -eq $policyFunctionAst) {
    throw 'Assert-FixedApprovalPolicy function was not found.'
}

function Stop-NeedsHuman {
    param([string]$Reason)
    throw $Reason
}
. ([scriptblock]::Create($minimumApprovalFunctionAst.Extent.Text))
$threeApprovalMinimumRejected = $false
try {
    Assert-MinimumHumanApprovalCount -ActualApprovals 2 -RiskMinimumApprovals 2 -BranchProtectionMinimumApprovals 3 -RiskBand 'High-risk'
} catch {
    $threeApprovalMinimumRejected = $true
    if ($_.Exception.Message -notmatch 'at least 3 human approval\(s\); found 2') {
        throw
    }
}
if (-not $threeApprovalMinimumRejected) {
    throw 'Two current-head approvals were accepted when branch protection requires three.'
}
Assert-MinimumHumanApprovalCount -ActualApprovals 3 -RiskMinimumApprovals 2 -BranchProtectionMinimumApprovals 3 -RiskBand 'High-risk'
Assert-MinimumHumanApprovalCount -ActualApprovals 0 -RiskMinimumApprovals 0 -BranchProtectionMinimumApprovals 0 -RiskBand 'High-risk'
$riskMinimumRejected = $false
try {
    Assert-MinimumHumanApprovalCount -ActualApprovals 2 -RiskMinimumApprovals 3 -BranchProtectionMinimumApprovals 2 -RiskBand 'High-risk'
} catch {
    $riskMinimumRejected = $true
    if ($_.Exception.Message -notmatch 'at least 3 human approval\(s\); found 2') {
        throw
    }
}
if (-not $riskMinimumRejected) {
    throw 'Two current-head approvals were accepted when the risk policy requires three.'
}

$reportFieldsFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Assert-UniqueReviewReportFields'
    }, $true)
if ($null -eq $reportFieldsFunctionAst) {
    throw 'Assert-UniqueReviewReportFields function was not found.'
}
. ([scriptblock]::Create($reportFieldsFunctionAst.Extent.Text))
$reportMatchFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Get-ReviewReportFieldMatch'
    }, $true)
if ($null -eq $reportMatchFunctionAst) {
    throw 'Get-ReviewReportFieldMatch function was not found.'
}
. ([scriptblock]::Create($reportMatchFunctionAst.Extent.Text))
$reviewLabelsFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Test-ReviewLabelsMatchAssessment'
    }, $true)
if ($null -eq $reviewLabelsFunctionAst) {
    throw 'Test-ReviewLabelsMatchAssessment function was not found.'
}
. ([scriptblock]::Create($reviewLabelsFunctionAst.Extent.Text))
$validReport = @"
- reviewer backend: claude
- decision: PASS
- score: 4/5
- risk: High-risk
- risk score: 65/100
- risk band: High-risk
- review labels: Security, Architecture
- reviewed base SHA: $headSha
- reviewed head SHA: $headSha
"@
Assert-UniqueReviewReportFields -Report $validReport
$crlfReport = $validReport -replace "`r?`n", "`r`n"
$crlfReviewerBackendMatch = Get-ReviewReportFieldMatch `
    -Report $crlfReport `
    -FieldName 'reviewer backend' `
    -ValuePattern '([^\r\n]+)'
if (-not $crlfReviewerBackendMatch.Success -or $crlfReviewerBackendMatch.Groups[1].Value -ne 'claude') {
    throw 'A CRLF review report did not match the reviewer backend field.'
}
foreach ($duplicateField in @('risk', 'risk score', 'risk band', 'review labels')) {
    $duplicateReport = "$validReport`r`n- ${duplicateField}: conflicting value"
    $duplicateFieldRejected = $false
    try {
        Assert-UniqueReviewReportFields -Report $duplicateReport
    } catch {
        $duplicateFieldRejected = $true
        if ($_.Exception.Message -notmatch 'exactly one') {
            throw
        }
    }
    if (-not $duplicateFieldRejected) {
        throw "A duplicate '$duplicateField' report field was accepted."
    }
}
if (-not (Test-ReviewLabelsMatchAssessment -ReportedLabels @('Security', 'Architecture') -ExpectedLabels @('Architecture', 'Security'))) {
    throw 'A review label set matching deterministic assessment was rejected because of ordering.'
}
foreach ($invalidReviewLabels in @(
        ,@('Security'),
        ,@('Security', 'Performance'),
        ,@('Security', 'Security')
    )) {
    if (Test-ReviewLabelsMatchAssessment -ReportedLabels $invalidReviewLabels -ExpectedLabels @('Security', 'Architecture')) {
        throw 'A missing, extra, or duplicated review label was accepted against deterministic assessment.'
    }
}

. ([scriptblock]::Create($policyFunctionAst.Extent.Text))
$policyPath = Join-Path $Workspace 'scripts/review-policy.json'
$validPolicy = Get-Content -LiteralPath $policyPath -Raw | ConvertFrom-Json
Assert-FixedApprovalPolicy -ReviewPolicy $validPolicy
foreach ($tamperScenario in @('scoring-pattern', 'review-routing', 'size-threshold')) {
    $tamperedPolicy = Get-Content -LiteralPath $policyPath -Raw | ConvertFrom-Json
    switch ($tamperScenario) {
        'scoring-pattern' { $tamperedPolicy.riskScore.pathPatterns.security[0] = '.*' }
        'review-routing' { $tamperedPolicy.reviewRouting.Security[0] = '.*' }
        'size-threshold' { $tamperedPolicy.riskScore.size.small.maxChangedLines = 101 }
    }
    $tamperedPolicyRejected = $false
    try {
        Assert-FixedApprovalPolicy -ReviewPolicy $tamperedPolicy
    } catch {
        $tamperedPolicyRejected = $true
        if ($_.Exception.Message -notmatch 'fixed policy digest') {
            throw
        }
    }
    if (-not $tamperedPolicyRejected) {
        throw "Assert-FixedApprovalPolicy accepted a tampered $tamperScenario field."
    }
}
$invalidDryRunPolicy = Get-Content -LiteralPath $policyPath -Raw | ConvertFrom-Json
$invalidDryRunPolicy.dryRun = $true
$dryRunRejected = $false
try {
    Assert-FixedApprovalPolicy -ReviewPolicy $invalidDryRunPolicy
} catch {
    $dryRunRejected = $true
    if ($_.Exception.Message -notmatch 'dryRun must be false') {
        throw
    }
}
if (-not $dryRunRejected) {
    throw 'Assert-FixedApprovalPolicy accepted dryRun=true.'
}

$needsHumanFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Test-NeedsHumanLabel'
    }, $true)
if ($null -eq $needsHumanFunctionAst) {
    throw 'Test-NeedsHumanLabel function was not found.'
}
. ([scriptblock]::Create($needsHumanFunctionAst.Extent.Text))
if (-not (Test-NeedsHumanLabel -PullRequest ([pscustomobject]@{ labels = @([pscustomobject]@{ name = 'risk:Light' }, [pscustomobject]@{ name = 'needs-human' }) }))) {
    throw 'A PR with the needs-human label was not detected before auto-merge.'
}
if (Test-NeedsHumanLabel -PullRequest ([pscustomobject]@{ labels = @([pscustomobject]@{ name = 'loop:needs-review' }) })) {
    throw 'A PR without the needs-human label was treated as stopped.'
}
if (Test-NeedsHumanLabel -PullRequest ([pscustomobject]@{ labels = @() })) {
    throw 'A PR without labels was treated as stopped.'
}
$needsHumanGuardIndex = $approvalSource.IndexOf('if (Test-NeedsHumanLabel -PullRequest $pullRequestBeforeMerge)')
$queueMergeIndex = $approvalSource.IndexOf('$mergeResult = Merge-ReviewedHead -MergeState $mergeState')
$disableAutoIndex = $approvalSource.IndexOf('Disable-QueuedAutoMerge -MergeState $mergeState')
if ($needsHumanGuardIndex -lt 0 -or $queueMergeIndex -lt 0 -or $needsHumanGuardIndex -gt $queueMergeIndex -or
    $disableAutoIndex -lt 0 -or $disableAutoIndex -gt $needsHumanGuardIndex) {
    throw 'The approval script must disable an existing auto-merge request and stop before merging a needs-human PR.'
}

$branchProtectionFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Get-BranchProtectionApprovalRequirement'
    }, $true)
if ($null -eq $branchProtectionFunctionAst) {
    throw 'Get-BranchProtectionApprovalRequirement function was not found.'
}
. ([scriptblock]::Create($branchProtectionFunctionAst.Extent.Text))
$reviewCheckRunsFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Get-ReviewCheckRunsForHead'
    }, $true)
if ($null -eq $reviewCheckRunsFunctionAst) {
    throw 'Get-ReviewCheckRunsForHead function was not found.'
}
. ([scriptblock]::Create($reviewCheckRunsFunctionAst.Extent.Text))
$requiredCheckMatchFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Assert-RequiredChecksMatchBranchProtection'
    }, $true)
if ($null -eq $requiredCheckMatchFunctionAst) {
    throw 'Assert-RequiredChecksMatchBranchProtection function was not found.'
}
. ([scriptblock]::Create($requiredCheckMatchFunctionAst.Extent.Text))
$requiredPrGatesFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Assert-RequiredPrGatesPassing'
    }, $true)
if ($null -eq $requiredPrGatesFunctionAst) {
    throw 'Assert-RequiredPrGatesPassing function was not found.'
}
. ([scriptblock]::Create($requiredPrGatesFunctionAst.Extent.Text))
$currentReviewCheckFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Test-CurrentRunReviewCheck'
    }, $true)
if ($null -eq $currentReviewCheckFunctionAst) {
    throw 'Test-CurrentRunReviewCheck function was not found.'
}
. ([scriptblock]::Create($currentReviewCheckFunctionAst.Extent.Text))
$canonicalReviewCheckFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Get-CanonicalReviewChecks'
    }, $true)
if ($null -eq $canonicalReviewCheckFunctionAst) {
    throw 'Get-CanonicalReviewChecks function was not found.'
}
. ([scriptblock]::Create($canonicalReviewCheckFunctionAst.Extent.Text))
$currentRunReviewGateFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Assert-CurrentRunReviewGate'
    }, $true)
if ($null -eq $currentRunReviewGateFunctionAst) {
    throw 'Assert-CurrentRunReviewGate function was not found.'
}
. ([scriptblock]::Create($currentRunReviewGateFunctionAst.Extent.Text))
$selectedReviewChecks = @(Get-CanonicalReviewChecks -Checks @(
        [pscustomobject]@{ name = 'review'; state = 'SUCCESS'; bucket = 'pass' }
        [pscustomobject]@{ name = 'Codex Branch Review / run_review'; state = 'SUCCESS'; bucket = 'pass' }
        [pscustomobject]@{ name = 'publish_review_check'; state = 'SUCCESS'; bucket = 'pass' }
    ))
if ($selectedReviewChecks.Count -ne 1 -or $selectedReviewChecks[0].name -cne 'review') {
    throw 'The canonical PR-head review check was not isolated from the reviewer job check.'
}
$duplicateReviewChecks = @(Get-CanonicalReviewChecks -Checks @(
        [pscustomobject]@{ name = 'review'; state = 'SUCCESS'; bucket = 'pass' }
        [pscustomobject]@{ name = 'review'; state = 'SUCCESS'; bucket = 'pass' }
    ))
if ($duplicateReviewChecks.Count -ne 2) {
    throw 'Duplicate canonical review checks were not preserved for ambiguity rejection.'
}
$eligibleHumanApproverFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Test-EligibleHumanApprover'
    }, $true)
if ($null -eq $eligibleHumanApproverFunctionAst) {
    throw 'Test-EligibleHumanApprover function was not found.'
}
. ([scriptblock]::Create($eligibleHumanApproverFunctionAst.Extent.Text))
$humanApprovalFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Get-HumanApprovalSummary'
    }, $true)
if ($null -eq $humanApprovalFunctionAst) {
    throw 'Get-HumanApprovalSummary function was not found.'
}
. ([scriptblock]::Create($humanApprovalFunctionAst.Extent.Text))
$unresolvedChangesFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Assert-NoUnresolvedChangeRequests'
    }, $true)
if ($null -eq $unresolvedChangesFunctionAst) {
    throw 'Assert-NoUnresolvedChangeRequests function was not found.'
}
. ([scriptblock]::Create($unresolvedChangesFunctionAst.Extent.Text))
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('jdsnack-approval-contract-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null
try {
    if ([string]::IsNullOrWhiteSpace($env:SystemRoot)) {
        Write-Output 'Skipping the Windows PowerShell 5.1 stderr probe on a non-Windows host.'
    } else {
        $legacyPowerShell = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
        if (-not (Test-Path -LiteralPath $legacyPowerShell -PathType Leaf)) {
            throw 'Windows PowerShell 5.1 is required to verify native stderr handling on Windows.'
        }
        $nativeCommandProbePath = Join-Path $tempRoot 'native-command-probe.ps1'
        $nativeCommandProbeStdout = Join-Path $tempRoot 'native-command-probe.stdout.txt'
        $nativeCommandProbeStderr = Join-Path $tempRoot 'native-command-probe.stderr.txt'
        $python = (Get-Command python -ErrorAction Stop).Source
        $escapedPythonPath = $python.Replace("'", "''")
        $nativeCommandProbe = @"
`$ErrorActionPreference = 'Stop'
$($nativeCommandFunctionAst.Extent.Text)
`$successfulStderrArguments = @('-c', 'import sys;sys.stderr.write(chr(70));sys.exit(0)')
try {
    `$successfulExitCode = Invoke-NativeCommandWithExitCode -ExecutablePath '$escapedPythonPath' -Arguments `$successfulStderrArguments
} catch {
    [Console]::Error.WriteLine("Unexpected error for a successful command with stderr: `$(`$_.FullyQualifiedErrorId)")
    exit 41
}
if (`$successfulExitCode -ne 0) { exit 42 }
`$failedStderrArguments = @('-c', 'import sys;sys.stderr.write(chr(70));sys.exit(19)')
`$failedExitCode = Invoke-NativeCommandWithExitCode -ExecutablePath '$escapedPythonPath' -Arguments `$failedStderrArguments
if (`$failedExitCode -ne 19 -or `$ErrorActionPreference -ne 'Stop') { exit 43 }
`$global:LASTEXITCODE = 0
`$missingExecutablePath = Join-Path `$env:TEMP ('jdsnack-missing-native-' + [guid]::NewGuid().ToString('N') + '.exe')
`$missingExecutableExitCode = Invoke-NativeCommandWithExitCode -ExecutablePath `$missingExecutablePath -Arguments @()
if (`$missingExecutableExitCode -eq 0 -or `$global:LASTEXITCODE -ne 0 -or `$ErrorActionPreference -ne 'Stop') { exit 44 }
exit 0
"@
        Set-Content -LiteralPath $nativeCommandProbePath -Value $nativeCommandProbe -Encoding ASCII
        $probeArguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ("`"{0}`"" -f $nativeCommandProbePath))
        $probeProcess = Start-Process -FilePath $legacyPowerShell -ArgumentList $probeArguments -PassThru -Wait -WindowStyle Hidden `
            -RedirectStandardOutput $nativeCommandProbeStdout -RedirectStandardError $nativeCommandProbeStderr
        if ($probeProcess.ExitCode -ne 0) {
            $probeError = if (Test-Path -LiteralPath $nativeCommandProbeStderr) { Get-Content -LiteralPath $nativeCommandProbeStderr -Raw } else { '' }
            throw "Native command stderr contract failed in Windows PowerShell 5.1 (exit $($probeProcess.ExitCode)): $probeError"
        }
    }

    $fakeGhPath = Join-Path $tempRoot 'gh.ps1'
    @'
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$Arguments
)
$global:LASTEXITCODE = 0
if ($Arguments -contains 'graphql') {
    $cursorArgument = @($Arguments | Where-Object { [string]$_ -like 'cursor=*' } | Select-Object -Last 1)
    $hasNextPage = $false
    $endCursor = $null
    $reviewNodes = @([pscustomobject]@{
        author = [pscustomobject]@{ login = 'contributor' }
        authorAssociation = 'CONTRIBUTOR'
        commit = [pscustomobject]@{ oid = $env:JDSNACK_FAKE_HEAD_SHA }
        databaseId = 1
        id = 'R1'
        state = 'APPROVED'
        submittedAt = '2026-10-02T00:00:00Z'
        createdAt = '2026-10-02T00:00:00Z'
    })
    function New-SyntheticReview {
        param(
            [string]$Id,
            [string]$State,
            [string]$CommitOid,
            [string]$Timestamp
        )
        [pscustomobject]@{
            author = [pscustomobject]@{ login = 'contributor' }
            authorAssociation = 'CONTRIBUTOR'
            commit = [pscustomobject]@{ oid = $CommitOid }
            databaseId = [int]($Id -replace '\D', '')
            id = $Id
            state = $State
            submittedAt = if ($State -eq 'PENDING') { $null } else { $Timestamp }
            createdAt = $Timestamp
        }
    }
    switch ($env:JDSNACK_FAKE_REVIEW_SCENARIO) {
        'commented' {
            $reviewNodes += [pscustomobject]@{
                author = [pscustomobject]@{ login = 'contributor' }
                authorAssociation = 'CONTRIBUTOR'
                commit = [pscustomobject]@{ oid = $env:JDSNACK_FAKE_HEAD_SHA }
                databaseId = 2
                id = 'R2'
                state = 'COMMENTED'
                submittedAt = '2026-10-02T01:00:00Z'
                createdAt = '2026-10-02T01:00:00Z'
            }
        }
        'pending' {
            $reviewNodes += [pscustomobject]@{
                author = [pscustomobject]@{ login = 'contributor' }
                authorAssociation = 'CONTRIBUTOR'
                commit = [pscustomobject]@{ oid = $env:JDSNACK_FAKE_HEAD_SHA }
                databaseId = 2
                id = 'R2'
                state = 'PENDING'
                submittedAt = $null
                createdAt = '2026-10-02T01:00:00Z'
            }
        }
        'changes-requested' {
            $reviewNodes += [pscustomobject]@{
                author = [pscustomobject]@{ login = 'contributor' }
                authorAssociation = 'CONTRIBUTOR'
                commit = [pscustomobject]@{ oid = $env:JDSNACK_FAKE_HEAD_SHA }
                databaseId = 2
                id = 'R2'
                state = 'CHANGES_REQUESTED'
                submittedAt = '2026-10-02T01:00:00Z'
                createdAt = '2026-10-02T01:00:00Z'
            }
        }
        'paginated-changes-requested' {
            if ($cursorArgument.Count -gt 0 -and [string]$cursorArgument[0] -eq 'cursor=review-page-2') {
                $reviewNodes = @([pscustomobject]@{
                    author = [pscustomobject]@{ login = 'contributor' }
                    authorAssociation = 'CONTRIBUTOR'
                    commit = [pscustomobject]@{ oid = $env:JDSNACK_FAKE_HEAD_SHA }
                    databaseId = 2
                    id = 'R2'
                    state = 'CHANGES_REQUESTED'
                    submittedAt = '2026-10-02T01:00:00Z'
                    createdAt = '2026-10-02T01:00:00Z'
                })
            } else {
                $hasNextPage = $true
                $endCursor = 'review-page-2'
            }
        }
        'same-timestamp-conflict' {
            $reviewNodes += [pscustomobject]@{
                author = [pscustomobject]@{ login = 'contributor' }
                authorAssociation = 'CONTRIBUTOR'
                commit = [pscustomobject]@{ oid = $env:JDSNACK_FAKE_HEAD_SHA }
                databaseId = 2
                id = 'R2'
                state = 'COMMENTED'
                submittedAt = '2026-10-02T00:00:00Z'
                createdAt = '2026-10-02T00:00:00Z'
            }
        }
        'stale-current-head' {
            $reviewNodes += [pscustomobject]@{
                author = [pscustomobject]@{ login = 'contributor' }
                authorAssociation = 'CONTRIBUTOR'
                commit = [pscustomobject]@{ oid = $env:JDSNACK_FAKE_STALE_SHA }
                databaseId = 2
                id = 'R2'
                state = 'APPROVED'
                submittedAt = '2026-10-02T01:00:00Z'
                createdAt = '2026-10-02T01:00:00Z'
            }
        }
        'stale-changes-requested-commented' {
            $reviewNodes = @(
                (New-SyntheticReview -Id 'R1' -State 'CHANGES_REQUESTED' -CommitOid $env:JDSNACK_FAKE_STALE_SHA -Timestamp '2026-10-02T00:00:00Z'),
                (New-SyntheticReview -Id 'R2' -State 'COMMENTED' -CommitOid $env:JDSNACK_FAKE_HEAD_SHA -Timestamp '2026-10-02T01:00:00Z')
            )
        }
        'stale-changes-requested-pending' {
            $reviewNodes = @(
                (New-SyntheticReview -Id 'R1' -State 'CHANGES_REQUESTED' -CommitOid $env:JDSNACK_FAKE_STALE_SHA -Timestamp '2026-10-02T00:00:00Z'),
                (New-SyntheticReview -Id 'R2' -State 'PENDING' -CommitOid $env:JDSNACK_FAKE_HEAD_SHA -Timestamp '2026-10-02T01:00:00Z')
            )
        }
        'stale-changes-requested-stale-approved' {
            $reviewNodes = @(
                (New-SyntheticReview -Id 'R1' -State 'CHANGES_REQUESTED' -CommitOid $env:JDSNACK_FAKE_STALE_SHA -Timestamp '2026-10-02T00:00:00Z'),
                (New-SyntheticReview -Id 'R2' -State 'APPROVED' -CommitOid $env:JDSNACK_FAKE_STALE_SHA -Timestamp '2026-10-02T01:00:00Z')
            )
        }
        'stale-changes-requested-current-approved' {
            $reviewNodes = @(
                (New-SyntheticReview -Id 'R1' -State 'CHANGES_REQUESTED' -CommitOid $env:JDSNACK_FAKE_STALE_SHA -Timestamp '2026-10-02T00:00:00Z'),
                (New-SyntheticReview -Id 'R2' -State 'APPROVED' -CommitOid $env:JDSNACK_FAKE_HEAD_SHA -Timestamp '2026-10-02T01:00:00Z')
            )
        }
        'stale-changes-requested-dismissed' {
            $reviewNodes = @(
                (New-SyntheticReview -Id 'R1' -State 'DISMISSED' -CommitOid $env:JDSNACK_FAKE_STALE_SHA -Timestamp '2026-10-02T00:00:00Z')
            )
        }
        'case-variant-same-user' {
            $reviewNodes += [pscustomobject]@{
                author = [pscustomobject]@{ login = 'Contributor' }
                authorAssociation = 'CONTRIBUTOR'
                commit = [pscustomobject]@{ oid = $env:JDSNACK_FAKE_HEAD_SHA }
                databaseId = 2
                id = 'R2'
                state = 'COMMENTED'
                submittedAt = '2026-10-02T01:00:00Z'
                createdAt = '2026-10-02T01:00:00Z'
            }
        }
        'case-variant-change-request-approved' {
            $latestApproval = New-SyntheticReview -Id 'R2' -State 'APPROVED' -CommitOid $env:JDSNACK_FAKE_HEAD_SHA -Timestamp '2026-10-02T01:00:00Z'
            $latestApproval.author.login = 'Contributor'
            $reviewNodes = @(
                (New-SyntheticReview -Id 'R1' -State 'CHANGES_REQUESTED' -CommitOid $env:JDSNACK_FAKE_STALE_SHA -Timestamp '2026-10-02T00:00:00Z'),
                $latestApproval
            )
        }
    }
    $review = [pscustomobject]@{
        data = [pscustomobject]@{
            repository = [pscustomobject]@{
                pullRequest = [pscustomobject]@{
                    author = [pscustomobject]@{ login = 'author' }
                    reviews = [pscustomobject]@{
                        nodes = @($reviewNodes)
                        pageInfo = [pscustomobject]@{ hasNextPage = $hasNextPage; endCursor = $endCursor }
                    }
                }
            }
        }
    }
    $review | ConvertTo-Json -Depth 10 -Compress
    exit 0
}
if ($Arguments.Count -ge 2 -and $Arguments[0] -eq 'api' -and ([string]$Arguments[1]) -match '^repos/.+/collaborators/.+/permission$') {
    if ($env:JDSNACK_FAKE_REVIEWER_PERMISSION -eq 'not-found') {
        Write-Output 'gh: Not Found (HTTP 404)'
        exit 1
    }
    [pscustomobject]@{ permission = $env:JDSNACK_FAKE_REVIEWER_PERMISSION } | ConvertTo-Json -Compress
    exit 0
}
if ($Arguments.Count -ge 2 -and $Arguments[0] -eq 'api' -and ([string]$Arguments[1]) -match '^repos/.+/commits/([0-9a-fA-F]{40})/check-runs\?check_name=review&per_page=100$') {
    $requestedHeadSha = $Matches[1]
    if (-not [string]::IsNullOrWhiteSpace($env:JDSNACK_FAKE_REVIEW_CHECK_RUNS_CAPTURE)) {
        Set-Content -LiteralPath $env:JDSNACK_FAKE_REVIEW_CHECK_RUNS_CAPTURE -Value ([string]$Arguments[1]) -Encoding Ascii
    }
    $checkHeadSha = if ([string]::IsNullOrWhiteSpace($env:JDSNACK_FAKE_REVIEW_CHECK_HEAD_SHA)) { $requestedHeadSha } else { $env:JDSNACK_FAKE_REVIEW_CHECK_HEAD_SHA }
    $checkRunId = if ([string]::IsNullOrWhiteSpace($env:JDSNACK_FAKE_REVIEW_CHECK_RUN_ID)) { '111111111' } else { $env:JDSNACK_FAKE_REVIEW_CHECK_RUN_ID }
    $reviewCheckRun = [pscustomobject]@{
        id = [long]$checkRunId
        name = 'review'
        head_sha = $checkHeadSha
        external_id = "jdsnack-review:silverThunder09/jdsnack-agent-os-project:$checkHeadSha"
        status = 'completed'
        conclusion = 'success'
        details_url = 'https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/123456789'
        html_url = "https://github.com/silverThunder09/jdsnack-agent-os-project/runs/$checkRunId"
    }
    [pscustomobject]@{ total_count = 1; check_runs = @($reviewCheckRun) } | ConvertTo-Json -Depth 5 -Compress
    exit 0
}
if ($Arguments.Count -ge 2 -and $Arguments[0] -eq 'api' -and ([string]$Arguments[1]) -match '^repos/.+/branches/.+/protection$' -and -not [string]::IsNullOrWhiteSpace($env:JDSNACK_FAKE_BRANCH_PROTECTION_CAPTURE)) {
    Set-Content -LiteralPath $env:JDSNACK_FAKE_BRANCH_PROTECTION_CAPTURE -Value ([string]$Arguments[1]) -Encoding Ascii
}
if ($env:JDSNACK_FAKE_ZERO_APPROVALS -eq 'true') {
    $requiredReviews = [pscustomobject]@{ required_approving_review_count = 0; dismiss_stale_reviews = $false }
} elseif ($env:JDSNACK_FAKE_DISMISS_STALE -eq 'true') {
    $requiredApprovalCount = 2
    if ($env:JDSNACK_FAKE_REQUIRED_APPROVAL_COUNT) {
        $requiredApprovalCount = [int]$env:JDSNACK_FAKE_REQUIRED_APPROVAL_COUNT
    }
    $requiredReviews = [pscustomobject]@{ required_approving_review_count = $requiredApprovalCount; dismiss_stale_reviews = $true }
} else {
    $requiredReviews = [pscustomobject]@{ required_approving_review_count = 2; dismiss_stale_reviews = $false }
}
$protection = [ordered]@{ required_pull_request_reviews = $requiredReviews }
if ($env:JDSNACK_FAKE_STATUS_CHECKS -ne 'missing') {
    $requiredContexts = @('Validate Agent OS docs', 'Test and build backend', 'Build backend container', 'Test and build frontend')
    if ($env:JDSNACK_FAKE_CASE_VARIANT_CONTEXTS -eq 'true') {
        $requiredContexts += 'validate Agent OS docs'
    }
    $protection['required_status_checks'] = [pscustomobject]@{
        contexts = $requiredContexts
        checks = @([pscustomobject]@{ context = 'review'; app_id = 1 })
    }
}
$protection | ConvertTo-Json -Depth 10 -Compress
'@ | Set-Content -LiteralPath $fakeGhPath -Encoding utf8
    $script:ghPath = $fakeGhPath
    $script:Repository = 'silverThunder09/jdsnack-agent-os-project'
    $script:PullRequestNumber = 220
    $env:JDSNACK_FAKE_DISMISS_STALE = 'true'
    $env:JDSNACK_FAKE_STATUS_CHECKS = 'present'
    $protection = Get-BranchProtectionApprovalRequirement -BaseBranch 'main'
    if ([int]$protection.RequiredApprovals -ne 2 -or $protection.DismissStaleReviews -ne $true) {
        throw 'Valid branch protection was not returned as an enforced approval requirement.'
    }
    $env:JDSNACK_FAKE_REQUIRED_APPROVAL_COUNT = '3'
    $threeApprovalProtection = Get-BranchProtectionApprovalRequirement -BaseBranch 'main'
    if ([int]$threeApprovalProtection.RequiredApprovals -ne 3) {
        throw 'A branch-protection requirement greater than two approvals was not preserved.'
    }
    Remove-Item Env:JDSNACK_FAKE_REQUIRED_APPROVAL_COUNT -ErrorAction SilentlyContinue
    $env:JDSNACK_FAKE_ZERO_APPROVALS = 'true'
    $zeroApprovalProtection = Get-BranchProtectionApprovalRequirement -BaseBranch 'main'
    if ([int]$zeroApprovalProtection.RequiredApprovals -ne 0 -or $zeroApprovalProtection.DismissStaleReviews -ne $false) {
        throw 'A zero-approval branch without stale-review dismissal was rejected.'
    }
    Remove-Item Env:JDSNACK_FAKE_ZERO_APPROVALS -ErrorAction SilentlyContinue
    $branchProtectionCapturePath = Join-Path $tempRoot 'branch-protection-api-path.txt'
    $env:JDSNACK_FAKE_BRANCH_PROTECTION_CAPTURE = $branchProtectionCapturePath
    [void](Get-BranchProtectionApprovalRequirement -BaseBranch 'release/2026')
    $branchProtectionApiPath = (Get-Content -LiteralPath $branchProtectionCapturePath -Raw).Trim()
    if ($branchProtectionApiPath -ne 'repos/silverThunder09/jdsnack-agent-os-project/branches/release%2F2026/protection') {
        throw "A slash-containing base branch was not encoded as one API path segment: $branchProtectionApiPath"
    }
    Remove-Item Env:JDSNACK_FAKE_BRANCH_PROTECTION_CAPTURE -ErrorAction SilentlyContinue
    $reviewCheckRunsCapturePath = Join-Path $tempRoot 'review-check-runs-api-path.txt'
    $env:JDSNACK_FAKE_REVIEW_CHECK_RUNS_CAPTURE = $reviewCheckRunsCapturePath
    $currentHeadReviewRuns = @(Get-ReviewCheckRunsForHead -ExpectedHeadSha $headSha)
    $reviewCheckRunsApiPath = (Get-Content -LiteralPath $reviewCheckRunsCapturePath -Raw).Trim()
    Remove-Item Env:JDSNACK_FAKE_REVIEW_CHECK_RUNS_CAPTURE -ErrorAction SilentlyContinue
    $expectedReviewCheckRunsApiPath = "repos/silverThunder09/jdsnack-agent-os-project/commits/$headSha/check-runs?check_name=review&per_page=100"
    if ($reviewCheckRunsApiPath -cne $expectedReviewCheckRunsApiPath -or $currentHeadReviewRuns.Count -ne 1 -or $currentHeadReviewRuns[0].head_sha -ine $headSha) {
        throw 'Review check runs were not queried for the exact expected PR head SHA.'
    }
    $env:JDSNACK_FAKE_REVIEW_CHECK_HEAD_SHA = $staleSha
    $staleHeadReviewRunsRejected = $false
    try {
        [void](Get-ReviewCheckRunsForHead -ExpectedHeadSha $headSha)
    } catch {
        $staleHeadReviewRunsRejected = $true
        if ($_.Exception.Message -notmatch 'different PR head SHA') {
            throw
        }
    }
    Remove-Item Env:JDSNACK_FAKE_REVIEW_CHECK_HEAD_SHA -ErrorAction SilentlyContinue
    if (-not $staleHeadReviewRunsRejected) {
        throw 'A review check run for a different PR head SHA was returned as current.'
    }
    $expectedRequiredCheckContexts = @(
        'Validate Agent OS docs'
        'Build backend container'
        'review'
        'Test and build backend'
        'Test and build frontend'
    )
    if ($protection.RequiredCheckContexts.Count -ne $expectedRequiredCheckContexts.Count -or @($expectedRequiredCheckContexts | Where-Object { $_ -notin $protection.RequiredCheckContexts }).Count -gt 0) {
        throw 'Branch protection required check contexts were not returned completely.'
    }
    $matchingRequiredChecks = @($expectedRequiredCheckContexts | ForEach-Object { [pscustomobject]@{ name = $_; bucket = 'pass' } })
    $env:JDSNACK_FAKE_CASE_VARIANT_CONTEXTS = 'true'
    $caseVariantProtection = Get-BranchProtectionApprovalRequirement -BaseBranch 'main'
    Remove-Item Env:JDSNACK_FAKE_CASE_VARIANT_CONTEXTS -ErrorAction SilentlyContinue
    if ($caseVariantProtection.RequiredCheckContexts.Count -ne ($expectedRequiredCheckContexts.Count + 1) -or
        @($caseVariantProtection.RequiredCheckContexts | Where-Object { $_ -ceq 'Validate Agent OS docs' }).Count -ne 1 -or
        @($caseVariantProtection.RequiredCheckContexts | Where-Object { $_ -ceq 'validate Agent OS docs' }).Count -ne 1) {
        throw 'Branch protection check contexts that differ only by case were collapsed.'
    }
    $caseVariantCompleteChecks = @($matchingRequiredChecks + [pscustomobject]@{ name = 'validate Agent OS docs'; bucket = 'pass' })
    Assert-RequiredChecksMatchBranchProtection -ExpectedContexts $caseVariantProtection.RequiredCheckContexts -RequiredChecks $caseVariantCompleteChecks
    $missingCaseVariantRejected = $false
    try {
        Assert-RequiredChecksMatchBranchProtection -ExpectedContexts $caseVariantProtection.RequiredCheckContexts -RequiredChecks $matchingRequiredChecks
    } catch {
        $missingCaseVariantRejected = $true
        if ($_.Exception.Message -notmatch 'does not match gh pr checks --required') {
            throw
        }
    }
    if (-not $missingCaseVariantRejected) {
        throw 'A required context that differs only by case and is absent from gh pr checks was accepted.'
    }
    Assert-RequiredChecksMatchBranchProtection -ExpectedContexts $protection.RequiredCheckContexts -RequiredChecks $matchingRequiredChecks
    $missingRequiredCheckRejected = $false
    try {
        Assert-RequiredChecksMatchBranchProtection -ExpectedContexts $protection.RequiredCheckContexts -RequiredChecks @($matchingRequiredChecks | Where-Object { $_.name -ne 'review' })
    } catch {
        $missingRequiredCheckRejected = $true
        if ($_.Exception.Message -notmatch 'does not match gh pr checks --required') {
            throw
        }
    }
    if (-not $missingRequiredCheckRejected) {
        throw 'A branch-protection required check missing from gh pr checks was accepted.'
    }
    $caseVariantRequiredChecks = @($matchingRequiredChecks | ForEach-Object {
            if ($_.name -ceq 'Validate Agent OS docs') {
                [pscustomobject]@{ name = 'validate Agent OS docs'; bucket = 'pass' }
            } else {
                $_
            }
        })
    $caseVariantRequiredCheckRejected = $false
    try {
        Assert-RequiredChecksMatchBranchProtection -ExpectedContexts $protection.RequiredCheckContexts -RequiredChecks $caseVariantRequiredChecks
    } catch {
        $caseVariantRequiredCheckRejected = $true
        if ($_.Exception.Message -notmatch 'does not match gh pr checks --required') {
            throw
        }
    }
    if (-not $caseVariantRequiredCheckRejected) {
        throw 'A case-mismatched required check context was accepted as an exact match.'
    }
    $skippedOptionalRequiredChecks = @($matchingRequiredChecks | ForEach-Object {
            if ($_.name -in @('Validate Agent OS docs', 'Test and build backend', 'Test and build frontend', 'Build backend container')) {
                [pscustomobject]@{ name = $_.name; bucket = 'skipping' }
            } else {
                $_
            }
        })
    Assert-RequiredChecksMatchBranchProtection -ExpectedContexts $protection.RequiredCheckContexts -RequiredChecks $skippedOptionalRequiredChecks
    $unknownRequiredContext = 'Unrecognized path-selected job'
    $unknownExpectedContexts = @($protection.RequiredCheckContexts + $unknownRequiredContext)
    $unknownSkippedRequiredChecks = @($matchingRequiredChecks + [pscustomobject]@{ name = $unknownRequiredContext; bucket = 'skipping' })
    $unknownSkipRejected = $false
    try {
        Assert-RequiredChecksMatchBranchProtection -ExpectedContexts $unknownExpectedContexts -RequiredChecks $unknownSkippedRequiredChecks
    } catch {
        $unknownSkipRejected = $true
        if ($_.Exception.Message -notmatch 'not passing') {
            throw
        }
    }
    if (-not $unknownSkipRejected) {
        throw 'An unrecognized skipped required context was accepted.'
    }
    foreach ($nonPassingBucket in @('pending', 'fail', 'cancel', 'skipping')) {
        $nonPassingChecks = @($matchingRequiredChecks | ForEach-Object {
                if ($_.name -eq 'review') { [pscustomobject]@{ name = $_.name; bucket = $nonPassingBucket } }
                else { $_ }
            })
        $nonPassingCheckRejected = $false
        try {
            Assert-RequiredChecksMatchBranchProtection -ExpectedContexts $protection.RequiredCheckContexts -RequiredChecks $nonPassingChecks
        } catch {
            $nonPassingCheckRejected = $true
            if ($_.Exception.Message -notmatch 'not passing') {
                throw
            }
        }
        if (-not $nonPassingCheckRejected) {
            throw "A required check with bucket '$nonPassingBucket' was accepted."
        }
    }
    $uppercasePassRequiredChecks = @($matchingRequiredChecks | ForEach-Object {
            if ($_.name -ceq 'Validate Agent OS docs') { [pscustomobject]@{ name = $_.name; bucket = 'PASS' } }
            else { $_ }
        })
    $uppercasePassRequiredCheckRejected = $false
    try {
        Assert-RequiredChecksMatchBranchProtection -ExpectedContexts $protection.RequiredCheckContexts -RequiredChecks $uppercasePassRequiredChecks
    } catch {
        $uppercasePassRequiredCheckRejected = $true
        if ($_.Exception.Message -notmatch 'not passing') { throw }
    }
    if (-not $uppercasePassRequiredCheckRejected) {
        throw 'A required check with a non-canonical uppercase PASS bucket was accepted.'
    }
    $passingPrGates = @(
        [pscustomobject]@{ name = 'Validate PR contract'; bucket = 'pass' }
        [pscustomobject]@{ name = 'PR CI Gate'; bucket = 'pass' }
    )
    Assert-RequiredPrGatesPassing -Checks $passingPrGates
    $caseVariantPrGates = @(
        [pscustomobject]@{ name = 'validate PR contract'; bucket = 'pass' }
        [pscustomobject]@{ name = 'PR CI Gate'; bucket = 'pass' }
    )
    $caseVariantPrGateRejected = $false
    try {
        Assert-RequiredPrGatesPassing -Checks $caseVariantPrGates
    } catch {
        $caseVariantPrGateRejected = $true
    }
    if (-not $caseVariantPrGateRejected) {
        throw 'A case-mismatched PR gate name was accepted.'
    }
    $uppercasePassPrGates = @(
        [pscustomobject]@{ name = 'Validate PR contract'; bucket = 'PASS' }
        [pscustomobject]@{ name = 'PR CI Gate'; bucket = 'pass' }
    )
    $uppercasePassPrGateRejected = $false
    try {
        Assert-RequiredPrGatesPassing -Checks $uppercasePassPrGates
    } catch {
        $uppercasePassPrGateRejected = $true
    }
    if (-not $uppercasePassPrGateRejected) {
        throw 'A PR gate with a non-canonical uppercase PASS bucket was accepted.'
    }
    foreach ($coreGateName in @('Validate PR contract', 'PR CI Gate')) {
        $skippedCoreGate = @($passingPrGates | ForEach-Object {
                if ($_.name -eq $coreGateName) { [pscustomobject]@{ name = $_.name; bucket = 'skipping' } }
                else { $_ }
            })
        $skippedCoreGateRejected = $false
        try {
            Assert-RequiredPrGatesPassing -Checks $skippedCoreGate
        } catch {
            $skippedCoreGateRejected = $true
            if ($_.Exception.Message -notmatch 'not passing') {
                throw
            }
        }
        if (-not $skippedCoreGateRejected) {
            throw "A skipped core PR gate '$coreGateName' was accepted."
        }
    }
    $currentReviewCheck = [pscustomobject]@{
        name = 'review'
        state = 'SUCCESS'
        bucket = 'pass'
        link = 'https://github.com/silverThunder09/jdsnack-agent-os-project/runs/111111111'
    }
    $currentReviewCheckRun = $currentHeadReviewRuns[0]
    if (-not (Test-CurrentRunReviewCheck -Check $currentReviewCheck -ReviewCheckRun $currentReviewCheckRun -ReviewJobResult 'success' -Repository 'silverThunder09/jdsnack-agent-os-project' -ServerUrl 'https://github.com' -ExpectedHeadSha $headSha)) {
        throw 'A completed successful review check from this workflow run was not recognized.'
    }
    $detailsUrlReviewCheck = $currentReviewCheck | Select-Object *
    $detailsUrlReviewCheck.link = 'https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/123456789'
    if (-not (Test-CurrentRunReviewCheck -Check $detailsUrlReviewCheck -ReviewCheckRun $currentReviewCheckRun -ReviewJobResult 'success' -Repository 'silverThunder09/jdsnack-agent-os-project' -ServerUrl 'https://github.com' -ExpectedHeadSha $headSha)) {
        throw 'The current head review check details URL was not matched to its exact check-run metadata.'
    }
    Assert-CurrentRunReviewGate -Checks @($currentReviewCheck) -ReviewCheckRuns $currentHeadReviewRuns -ReviewJobResult 'success' -Repository 'silverThunder09/jdsnack-agent-os-project' -ServerUrl 'https://github.com' -ExpectedHeadSha $headSha
    $uppercaseConclusionReviewCheckRun = $currentReviewCheckRun | Select-Object *
    $uppercaseConclusionReviewCheckRun.conclusion = 'SUCCESS'
    if (Test-CurrentRunReviewCheck -Check $currentReviewCheck -ReviewCheckRun $uppercaseConclusionReviewCheckRun -ReviewJobResult 'success' -Repository 'silverThunder09/jdsnack-agent-os-project' -ServerUrl 'https://github.com' -ExpectedHeadSha $headSha) {
        throw 'A review check run with a non-canonical uppercase success conclusion was accepted.'
    }
    $previousHeadReviewCheckRun = [pscustomobject]@{
        name = 'review'
        head_sha = $staleSha
        external_id = "jdsnack-review:silverThunder09/jdsnack-agent-os-project:$staleSha"
        status = 'completed'
        conclusion = 'success'
    }
    $previousHeadReviewRejected = $false
    try {
        Assert-CurrentRunReviewGate -Checks @($currentReviewCheck) -ReviewCheckRuns @($previousHeadReviewCheckRun) -ReviewJobResult 'success' -Repository 'silverThunder09/jdsnack-agent-os-project' -ServerUrl 'https://github.com' -ExpectedHeadSha $headSha
    } catch {
        $previousHeadReviewRejected = $true
        if ($_.Exception.Message -notmatch 'different PR head') {
            throw
        }
    }
    if (-not $previousHeadReviewRejected) {
        throw 'A successful review check run for a previous PR head SHA was accepted.'
    }
    $stalePassedReviewCheck = [pscustomobject]@{
        name = 'review'
        state = 'SUCCESS'
        bucket = 'pass'
        link = 'https://github.com/silverThunder09/jdsnack-agent-os-project/runs/987654321'
    }
    $staleReviewRejected = $false
    try {
        Assert-CurrentRunReviewGate -Checks @($stalePassedReviewCheck) -ReviewCheckRuns $currentHeadReviewRuns -ReviewJobResult 'success' -Repository 'silverThunder09/jdsnack-agent-os-project' -ServerUrl 'https://github.com' -ExpectedHeadSha $headSha
    } catch {
        $staleReviewRejected = $true
        if ($_.Exception.Message -notmatch 'stale') {
            throw
        }
    }
    if (-not $staleReviewRejected) {
        throw 'A successful review check from a previous workflow run was accepted.'
    }
    foreach ($invalidCurrentReviewCheck in @(
            [pscustomobject]@{ name = 'review'; state = 'IN_PROGRESS'; bucket = 'pending'; link = 'https://github.com/silverThunder09/jdsnack-agent-os-project/runs/987654321' },
            [pscustomobject]@{ name = 'review'; state = 'IN_PROGRESS'; bucket = 'pending'; link = 'https://github.com/silverThunder09/jdsnack-agent-os-project/runs/111111111' },
            [pscustomobject]@{ name = 'review'; state = 'SUCCESS'; bucket = 'skipping'; link = 'https://github.com/silverThunder09/jdsnack-agent-os-project/runs/111111111' },
            [pscustomobject]@{ name = 'review'; state = 'SUCCESS'; bucket = 'PASS'; link = 'https://github.com/silverThunder09/jdsnack-agent-os-project/runs/111111111' },
            [pscustomobject]@{ name = 'review'; state = 'SUCCESS'; bucket = 'fail'; link = 'https://github.com/silverThunder09/jdsnack-agent-os-project/runs/111111111' },
            [pscustomobject]@{ name = 'PR CI Gate'; state = 'IN_PROGRESS'; bucket = 'pending'; link = 'https://github.com/silverThunder09/jdsnack-agent-os-project/runs/111111111' },
            [pscustomobject]@{ name = 'review'; state = 'SUCCESS'; bucket = 'pass'; link = "https://evil.example/silverThunder09/jdsnack-agent-os-project/runs/111111111" },
            [pscustomobject]@{ name = 'review'; state = 'SUCCESS'; bucket = 'pass'; link = 'http://github.com/silverThunder09/jdsnack-agent-os-project/runs/111111111' },
            [pscustomobject]@{ name = 'review'; state = 'SUCCESS'; bucket = 'pass'; link = 'https://github.com/other/repository/runs/111111111' },
            [pscustomobject]@{ name = 'review'; state = 'FAILURE'; bucket = 'fail'; link = 'https://github.com/silverThunder09/jdsnack-agent-os-project/runs/111111111' }
        )) {
        if (Test-CurrentRunReviewCheck -Check $invalidCurrentReviewCheck -ReviewCheckRun $currentReviewCheckRun -ReviewJobResult 'success' -Repository 'silverThunder09/jdsnack-agent-os-project' -ServerUrl 'https://github.com' -ExpectedHeadSha $headSha) {
            throw 'A pending, failed, unrelated host, repository, or run review check was accepted as the current workflow review.'
        }
    }
    if (Test-CurrentRunReviewCheck -Check $currentReviewCheck -ReviewCheckRun $currentReviewCheckRun -ReviewJobResult 'failure' -Repository 'silverThunder09/jdsnack-agent-os-project' -ServerUrl 'https://github.com' -ExpectedHeadSha $headSha) {
        throw 'A completed review check was accepted without a successful upstream review job.'
    }
    foreach ($malformedRequiredCheck in @(
            [pscustomobject]@{ name = ''; bucket = 'pass' },
            [pscustomobject]@{ bucket = 'pass' }
        )) {
        $malformedRequiredCheckRejected = $false
        try {
            Assert-RequiredChecksMatchBranchProtection -ExpectedContexts $protection.RequiredCheckContexts -RequiredChecks @($matchingRequiredChecks + $malformedRequiredCheck)
        } catch {
            $malformedRequiredCheckRejected = $true
            if ($_.Exception.Message -notmatch 'empty or malformed check name') {
                throw
            }
        }
        if (-not $malformedRequiredCheckRejected) {
            throw 'An empty or malformed gh pr checks --required name was accepted.'
        }
    }
    $env:JDSNACK_FAKE_HEAD_SHA = $headSha
    $env:JDSNACK_FAKE_STALE_SHA = $staleSha
    $env:JDSNACK_FAKE_REVIEWER_PERMISSION = 'read'
    $approvalSummary = Get-HumanApprovalSummary -ExpectedHeadSha $headSha
    if ($approvalSummary.Count -ne 0) {
        throw 'A read-only contributor review was counted as a protected-branch human approval.'
    }
    $env:JDSNACK_FAKE_REVIEWER_PERMISSION = 'not-found'
    $nonCollaboratorSummary = Get-HumanApprovalSummary -ExpectedHeadSha $headSha
    if ($nonCollaboratorSummary.Count -ne 0) {
        throw 'A non-collaborator review was counted as a protected-branch human approval.'
    }
    foreach ($eligiblePermission in @('admin', 'maintain', 'push', 'write')) {
        $env:JDSNACK_FAKE_REVIEWER_PERMISSION = $eligiblePermission
        $approvalSummary = Get-HumanApprovalSummary -ExpectedHeadSha $headSha
        if ($approvalSummary.Count -ne 1 -or $approvalSummary.Logins[0] -ne 'contributor') {
            throw "A '$eligiblePermission'-level collaborator review was not counted as a current-head human approval."
        }
    }
    $env:JDSNACK_FAKE_REVIEW_SCENARIO = 'commented'
    $commentedReviewSummary = Get-HumanApprovalSummary -ExpectedHeadSha $headSha
    if ($commentedReviewSummary.Count -ne 0 -or $commentedReviewSummary.ChangesRequested.Count -ne 0) {
        throw 'A later COMMENTED review did not supersede an earlier approval.'
    }
    $env:JDSNACK_FAKE_REVIEW_SCENARIO = 'pending'
    $pendingReviewSummary = Get-HumanApprovalSummary -ExpectedHeadSha $headSha
    if ($pendingReviewSummary.Count -ne 0 -or $pendingReviewSummary.ChangesRequested.Count -ne 0) {
        throw 'A later PENDING review without submittedAt did not supersede an earlier approval.'
    }
    $env:JDSNACK_FAKE_REVIEW_SCENARIO = 'changes-requested'
    $changesRequestedSummary = Get-HumanApprovalSummary -ExpectedHeadSha $headSha
    if ($changesRequestedSummary.Count -ne 0 -or $changesRequestedSummary.ChangesRequested.Count -ne 1 -or $changesRequestedSummary.ChangesRequested[0] -ne 'contributor') {
        throw 'A later CHANGES_REQUESTED review did not revoke approval and remain blocking.'
    }
    $env:JDSNACK_FAKE_REVIEW_SCENARIO = 'paginated-changes-requested'
    $paginatedSummary = Get-HumanApprovalSummary -ExpectedHeadSha $headSha
    if ($paginatedSummary.Count -ne 0 -or $paginatedSummary.ChangesRequested.Count -ne 1 -or $paginatedSummary.ChangesRequested[0] -ne 'contributor') {
        throw 'A later CHANGES_REQUESTED review on a subsequent page was not applied.'
    }
    foreach ($case in @(
            [pscustomobject]@{ Scenario = 'stale-changes-requested-commented'; ExpectedApprovals = 0; ShouldBlock = $true },
            [pscustomobject]@{ Scenario = 'stale-changes-requested-pending'; ExpectedApprovals = 0; ShouldBlock = $true },
            [pscustomobject]@{ Scenario = 'stale-changes-requested-stale-approved'; ExpectedApprovals = 0; ShouldBlock = $true },
            [pscustomobject]@{ Scenario = 'stale-changes-requested-current-approved'; ExpectedApprovals = 1; ShouldBlock = $false },
            [pscustomobject]@{ Scenario = 'stale-changes-requested-dismissed'; ExpectedApprovals = 0; ShouldBlock = $false }
        )) {
        $env:JDSNACK_FAKE_REVIEW_SCENARIO = $case.Scenario
        $summary = Get-HumanApprovalSummary -ExpectedHeadSha $headSha
        if ($summary.Count -ne $case.ExpectedApprovals) {
            throw "Unexpected approval count for change-request lifecycle '$($case.Scenario)'."
        }
        $isBlocked = $false
        try {
            Assert-NoUnresolvedChangeRequests -ApprovalSummary $summary
        } catch {
            $isBlocked = $_.Exception.Message -match 'Unresolved human change request'
            if (-not $isBlocked) {
                throw
            }
        }
        if ($isBlocked -ne $case.ShouldBlock) {
            throw "Unexpected unresolved change-request state for '$($case.Scenario)'."
        }
        if (($summary.ChangesRequested.Count -gt 0) -ne $case.ShouldBlock) {
            throw "Unexpected change-request summary for '$($case.Scenario)'."
        }
    }
    $env:JDSNACK_FAKE_REVIEW_SCENARIO = 'same-timestamp-conflict'
    $sameTimestampConflictRejected = $false
    try {
        [void](Get-HumanApprovalSummary -ExpectedHeadSha $headSha)
    } catch {
        $sameTimestampConflictRejected = $true
        if ($_.Exception.Message -notmatch 'conflicting states or commits at the same timestamp') {
            throw
        }
    }
    if (-not $sameTimestampConflictRejected) {
        throw 'Conflicting review states at the same timestamp were not rejected.'
    }
    $env:JDSNACK_FAKE_REVIEW_SCENARIO = 'stale-current-head'
    $staleCurrentHeadSummary = Get-HumanApprovalSummary -ExpectedHeadSha $headSha
    if ($staleCurrentHeadSummary.Count -ne 0) {
        throw 'A newer approval on a stale commit was counted for the current head.'
    }
    $env:JDSNACK_FAKE_REVIEW_SCENARIO = 'case-variant-same-user'
    $caseVariantSummary = Get-HumanApprovalSummary -ExpectedHeadSha $headSha
    if ($caseVariantSummary.Count -ne 0) {
        throw 'Case-variant GitHub logins were treated as separate reviewers.'
    }
    $env:JDSNACK_FAKE_REVIEW_SCENARIO = 'case-variant-change-request-approved'
    $caseVariantChangeRequestSummary = Get-HumanApprovalSummary -ExpectedHeadSha $headSha
    if ($caseVariantChangeRequestSummary.Count -ne 1 -or $caseVariantChangeRequestSummary.ChangesRequested.Count -ne 0) {
        throw 'A current-head approval with different login capitalization did not resolve the earlier change request from the same human reviewer.'
    }
    Remove-Item Env:JDSNACK_FAKE_REVIEW_SCENARIO -ErrorAction SilentlyContinue
    $env:JDSNACK_FAKE_STATUS_CHECKS = 'missing'
    $missingStatusChecksRejected = $false
    try {
        [void](Get-BranchProtectionApprovalRequirement -BaseBranch 'main')
    } catch {
        $missingStatusChecksRejected = $true
        if ($_.Exception.Message -notmatch 'has no required status check protection') {
            throw
        }
    }
    if (-not $missingStatusChecksRejected) {
        throw 'Branch protection without required status checks was accepted.'
    }
    $env:JDSNACK_FAKE_STATUS_CHECKS = 'present'
    $env:JDSNACK_FAKE_DISMISS_STALE = 'false'
    $staleProtectionRejected = $false
    try {
        [void](Get-BranchProtectionApprovalRequirement -BaseBranch 'main')
    } catch {
        $staleProtectionRejected = $true
        if ($_.Exception.Message -notmatch 'does not dismiss stale') {
            throw
        }
    }
    if (-not $staleProtectionRejected) {
        throw 'Branch protection without stale-review dismissal was accepted.'
    }
} finally {
    Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item Env:JDSNACK_FAKE_DISMISS_STALE -ErrorAction SilentlyContinue
    Remove-Item Env:JDSNACK_FAKE_HEAD_SHA -ErrorAction SilentlyContinue
    Remove-Item Env:JDSNACK_FAKE_STALE_SHA -ErrorAction SilentlyContinue
    Remove-Item Env:JDSNACK_FAKE_REVIEWER_PERMISSION -ErrorAction SilentlyContinue
    Remove-Item Env:JDSNACK_FAKE_REVIEW_SCENARIO -ErrorAction SilentlyContinue
    Remove-Item Env:JDSNACK_FAKE_STATUS_CHECKS -ErrorAction SilentlyContinue
    Remove-Item Env:JDSNACK_FAKE_BRANCH_PROTECTION_CAPTURE -ErrorAction SilentlyContinue
}


# ADR-054: only the reviewed commit merges. A moved main updates the branch and
# sends the new head through CI and review again; auto-merge is never queued.
foreach ($functionName in @('Get-MergeState', 'Disable-QueuedAutoMerge', 'Merge-ReviewedHead')) {
    $mergeAst = $ast.Find({
            param($node)
            $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
            $node.Name -eq $functionName
        }, $true)
    if ($null -eq $mergeAst) {
        throw "$functionName function was not found."
    }
    . ([scriptblock]::Create($mergeAst.Extent.Text))
}
& {
    $Repository = 'owner/jdsnack'
    $PullRequestNumber = 605
    $HeadSha = 'b' * 40
    $script:ghPath = 'Invoke-FakeMergeGh'
    function Stop-NeedsHuman { param([string]$Reason) throw $Reason }
    function Invoke-FakeMergeGh {
        $line = $args -join ' '
        $script:mergeCalls += $line
        $global:LASTEXITCODE = 0
        if ($line -like 'pr view*') {
            $state = $script:mergeStates[0]
            if ($script:mergeStates.Count -gt 1) { $script:mergeStates = @($script:mergeStates | Select-Object -Skip 1) }
            return ($state | ConvertTo-Json -Compress)
        }
        foreach ($pattern in $script:mergeFailures) {
            if ($line -like $pattern) { $global:LASTEXITCODE = 1 }
        }
    }
    function New-MergeState {
        param([string]$Status, [string]$State = 'OPEN', [string]$Head = $HeadSha, $Auto = $null)
        return [pscustomobject]@{ state = $State; mergeStateStatus = $Status; headRefOid = $Head; autoMergeRequest = $Auto }
    }
    $merge = "pr merge 605 --repo owner/jdsnack --squash --delete-branch --match-head-commit $HeadSha"
    $update = "api -X PUT repos/owner/jdsnack/pulls/605/update-branch -f expected_head_sha=$HeadSha"
    $open = New-MergeState 'CLEAN'
    $merged = New-MergeState 'UNKNOWN' 'MERGED'
    $behind = New-MergeState 'BEHIND'
    $scenarios = @(
        @{ Name = 'clean head merges'; States = @($open, $merged); Expected = 'merged'; Writes = @($merge) },
        @{ Name = 'already merged'; States = @($merged); Expected = 'merged'; Writes = @() },
        @{ Name = 'behind main updates the branch and does not merge'; States = @($behind); Expected = 'updated'; Writes = @($update) },
        @{ Name = 'main moves during the merge'; States = @($open, $behind); Failures = @('pr merge*'); Expected = 'updated'; Writes = @($merge, $update) },
        @{ Name = 'mergeability is computed late'; States = @((New-MergeState 'UNKNOWN'), $open, $merged); Expected = 'merged'; Writes = @($merge) },
        @{ Name = 'new head after the review'; States = @((New-MergeState 'CLEAN' 'OPEN' ('c' * 40))); Error = '*changed after the review*'; Writes = @() },
        @{ Name = 'new head merged elsewhere'; States = @((New-MergeState 'CLEAN' 'MERGED' ('c' * 40))); Error = '*changed after the review*'; Writes = @() },
        @{ Name = 'conflict with main'; States = @((New-MergeState 'DIRTY')); Error = '*conflicts with main*'; Writes = @() },
        @{ Name = 'closed PR'; States = @((New-MergeState 'UNKNOWN' 'CLOSED')); Error = '*not open*'; Writes = @() },
        @{ Name = 'branch update fails'; States = @($behind); Failures = @('api*'); Error = '*could not be updated*'; Writes = @($update) },
        @{ Name = 'merge keeps failing'; States = @($open); Failures = @('pr merge*'); Error = '*could not be Squash merged*'; Writes = @($merge, $merge, $merge, $merge, $merge) }
    )
    foreach ($scenario in $scenarios) {
        $script:mergeCalls = @()
        $script:mergeStates = @($scenario.States)
        $script:mergeFailures = @($scenario.Failures | Where-Object { $_ })
        $actual = $null
        $failure = ''
        try { $actual = Merge-ReviewedHead -MergeState (Get-MergeState) -RetryDelaySeconds 0 } catch { $failure = $_.Exception.Message }
        $writes = @($script:mergeCalls | Where-Object { $_ -notlike 'pr view*' })
        if ($scenario.Error) {
            if ($failure -notlike $scenario.Error) { throw "ADR-054 $($scenario.Name): unexpected result '$actual' / '$failure'." }
        } elseif ($failure -or $actual -cne $scenario.Expected) {
            throw "ADR-054 $($scenario.Name): expected '$($scenario.Expected)', got '$actual' / '$failure'."
        }
        if (($writes -join '|') -cne (@($scenario.Writes) -join '|')) {
            throw "ADR-054 $($scenario.Name): unexpected GitHub writes: $($writes -join '|')"
        }
    }

    $script:mergeCalls = @()
    $script:mergeFailures = @()
    Disable-QueuedAutoMerge -MergeState $open
    if ($script:mergeCalls.Count -ne 0) { throw 'ADR-054: nothing was queued, so nothing may be disabled.' }
    $queued = New-MergeState 'BLOCKED' 'OPEN' $HeadSha ([pscustomobject]@{ mergeMethod = 'SQUASH' })
    Disable-QueuedAutoMerge -MergeState $queued
    if ($script:mergeCalls.Count -ne 1 -or $script:mergeCalls[0] -notlike '*--disable-auto') {
        throw 'ADR-054: an existing auto-merge request must be disabled.'
    }
    $script:mergeFailures = @('pr merge*')
    $failure = ''
    try { Disable-QueuedAutoMerge -MergeState $queued } catch { $failure = $_.Exception.Message }
    if ($failure -notlike '*could not be disabled*') { throw 'ADR-054: a failed disable must stop the merge.' }
    $global:LASTEXITCODE = 0
}

# ADR-046 (#588): after the Squash merge, a COMMENT handled as PASS
# files its P2/P3 findings as one follow-up bug issue per PR.
foreach ($functionName in @('Get-ReviewFindingLines', 'New-ReviewFollowUpIssueBody', 'Publish-ReviewFollowUpIssue')) {
    $followUpAst = $ast.Find({
            param($node)
            $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
            $node.Name -eq $functionName
        }, $true)
    if ($null -eq $followUpAst) {
        throw "$functionName function was not found."
    }
    . ([scriptblock]::Create($followUpAst.Extent.Text))
}
$queueIndex = $approvalSource.IndexOf('$mergeResult = Merge-ReviewedHead -MergeState $mergeState')
$followUpIndex = $approvalSource.IndexOf('$followUpIssue = Publish-ReviewFollowUpIssue -Report $report')
if ($queueIndex -lt 0 -or $followUpIndex -lt $queueIndex) {
    throw '#588: the follow-up issue must be filed only after the Squash merge.'
}
$workflowSource = [System.IO.File]::ReadAllText((Join-Path $Workspace '.github/workflows/codex-branch-review.yml'), [System.Text.Encoding]::UTF8)
if ($workflowSource -notmatch '(?s)  queue_squash:.*?permissions:\s*\r?\n(?:\s+[a-z-]+: (?:read|write)\r?\n)*?\s+issues: write') {
    throw '#588: queue_squash needs issues: write to file the follow-up issue.'
}

$followUpTempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('jdsnack-review-followup-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $followUpTempRoot -Force | Out-Null
try {
    & {
        $PullRequestNumber = 579
        $Repository = 'owner/jdsnack'
        $script:ghPath = Join-Path $followUpTempRoot 'gh.ps1'
        $env:JDSNACK_FOLLOWUP_LOG = Join-Path $followUpTempRoot 'gh.log'
        $env:JDSNACK_FOLLOWUP_ISSUES = Join-Path $followUpTempRoot 'issues.json'
        $env:JDSNACK_FOLLOWUP_BODY = Join-Path $followUpTempRoot 'body.md'
        @'
$arguments = @($args | ForEach-Object { [string]$_ })
Add-Content -LiteralPath $env:JDSNACK_FOLLOWUP_LOG -Value ($arguments -join '|')
if ($arguments[0] -eq 'api' -and $arguments[1] -eq 'user') { Write-Output 'owner'; $global:LASTEXITCODE = 0; return }
if ($arguments -contains '--paginate') { Get-Content -LiteralPath $env:JDSNACK_FOLLOWUP_ISSUES -Raw; $global:LASTEXITCODE = 0; return }
if ($arguments -contains 'POST') {
    $bodyArgument = $arguments | Where-Object { $_ -like 'body=@*' } | Select-Object -First 1
    Copy-Item -LiteralPath $bodyArgument.Substring(6) -Destination $env:JDSNACK_FOLLOWUP_BODY
    Write-Output '901'; $global:LASTEXITCODE = 0; return
}
$global:LASTEXITCODE = 1
'@ | Set-Content -LiteralPath $script:ghPath -Encoding utf8

        $mergedReport = @"
# Review Result

- decision: PASS
- decision note: COMMENT 4/5 with only P2/P3 findings is handled as PASS; the findings go to a follow-up bug issue (ADR-046)
- score: 4/5
- reviewed head SHA: $('b' * 40)

## Findings

- P2 빈 목록 집계가 0 대신 오류를 냅니다.
- P3 로그 문구가 다른 단계와 다릅니다.

## Summary

- conclusion: 남은 P2·P3는 머지를 막지 않습니다.
"@
        '[[]]' | Set-Content -LiteralPath $env:JDSNACK_FOLLOWUP_ISSUES -Encoding utf8
        $created = Publish-ReviewFollowUpIssue -Report $mergedReport
        $log = @(Get-Content -LiteralPath $env:JDSNACK_FOLLOWUP_LOG)
        $post = @($log | Where-Object { $_ -match '\|POST\|' })
        if ($created -ne 901 -or $post.Count -ne 1 -or $post[0] -notmatch [regex]::Escape('title=[Bug] 리뷰 후속: PR #579 남은 P2·P3 지적') -or $post[0] -match 'labels') {
            throw "#588: the follow-up bug issue was not created once without labels: $($log -join ' / ')"
        }
        $body = [System.IO.File]::ReadAllText($env:JDSNACK_FOLLOWUP_BODY, [System.Text.Encoding]::UTF8)
        foreach ($expected in @('<!-- jdsnack-review-followup:pr-579 -->', '### Work type', 'Bug', '### Problem or requirement', '/owner/jdsnack/pull/579', '- P2 빈 목록 집계', '- P3 로그 문구', '### Acceptance notes')) {
            if (-not $body.Contains($expected)) { throw "#588: the follow-up issue body is missing '$expected'." }
        }

        # A rerun reuses the existing issue instead of opening a duplicate.
        Clear-Content -LiteralPath $env:JDSNACK_FOLLOWUP_LOG
        "[[{`"number`": 900, `"body`": `"<!-- jdsnack-review-followup:pr-579 -->\nold`"}]]" | Set-Content -LiteralPath $env:JDSNACK_FOLLOWUP_ISSUES -Encoding utf8
        $reused = Publish-ReviewFollowUpIssue -Report $mergedReport
        if ($reused -ne 900 -or @(Get-Content -LiteralPath $env:JDSNACK_FOLLOWUP_LOG | Where-Object { $_ -match '\|POST\|' }).Count -ne 0) {
            throw '#588: a rerun opened a duplicate follow-up issue.'
        }

        # A plain PASS (no decision note) files nothing.
        Clear-Content -LiteralPath $env:JDSNACK_FOLLOWUP_LOG
        if ($null -ne (Publish-ReviewFollowUpIssue -Report ($mergedReport -replace '(?m)^- decision note:.*\r?\n', '')) -or
            @(Get-Content -LiteralPath $env:JDSNACK_FOLLOWUP_LOG).Count -ne 0) {
            throw '#588: a plain PASS filed a follow-up issue.'
        }
    }
} finally {
    Remove-Item -LiteralPath $followUpTempRoot -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item Env:JDSNACK_FOLLOWUP_LOG, Env:JDSNACK_FOLLOWUP_ISSUES, Env:JDSNACK_FOLLOWUP_BODY -ErrorAction SilentlyContinue
}

Write-Output 'Complete review approval contract tests passed'
