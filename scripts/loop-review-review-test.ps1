[CmdletBinding()]
param(
    [string]$Workspace = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
$sourcePath = Join-Path $Workspace 'scripts/loop-review.ps1'
if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw "Fallback script not found: $sourcePath"
}
$scriptSourcePaths = @(
    $sourcePath
    (Join-Path $Workspace 'scripts/loop-review-review-test.ps1')
)
foreach ($scriptSourcePath in $scriptSourcePaths) {
    $scriptBytes = [System.IO.File]::ReadAllBytes($scriptSourcePath)
    $hasUtf8Bom = $scriptBytes.Length -ge 3 -and
        $scriptBytes[0] -eq 0xEF -and
        $scriptBytes[1] -eq 0xBB -and
        $scriptBytes[2] -eq 0xBF
    if (-not $hasUtf8Bom) {
        throw "Windows PowerShell 5.1 requires a UTF-8 BOM on script source: $scriptSourcePath"
    }
}

$tokens = $null
$parseErrors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile(
    $sourcePath,
    [ref]$tokens,
    [ref]$parseErrors
)
if ($parseErrors.Count -gt 0) {
    throw "Fallback script parse failed: $sourcePath"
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
$fallbackSource = Get-Content -LiteralPath $sourcePath -Raw
if (-not $fallbackSource.Contains('$successfulConditionalSkip = Test-SuccessfulConditionalPrCheckSkip')) {
    throw 'Fallback script does not load and use the shared conditional PR check policy.'
}
$ciEvidenceMarker = '--- BEGIN VERIFIED GITHUB CI EVIDENCE ---'
$ciEvidenceMarkerCount = [regex]::Matches($fallbackSource, [regex]::Escape($ciEvidenceMarker)).Count
$ciEvidenceInterpolationCount = [regex]::Matches($fallbackSource, '\$verifiedCiEvidence\r?\n--- END VERIFIED GITHUB CI EVIDENCE ---').Count
if ($ciEvidenceMarkerCount -ne 2 -or $ciEvidenceInterpolationCount -ne 2) {
    throw 'Both review prompts must include the verified GitHub CI evidence.'
}

if ([regex]::Matches($fallbackSource, 'do not deduct points solely because that local execution is missing').Count -ne 2) {
    throw 'TC-04: Both prompts must accept confirmed CI execution of the same scenario.'
}
if ($fallbackSource.IndexOf('Remove-Item Env:JDSNACK_CI_EVIDENCE_TOKEN') -lt 0 -or
    $fallbackSource.IndexOf('Remove-Item Env:JDSNACK_CI_EVIDENCE_TOKEN') -gt $fallbackSource.IndexOf('$claudePrompt =')) {
    throw 'TC-05: evidence token must be removed before model invocation.'
}

$rubricPrompt = '<rubric>: PASS: ...'
$scorePrompt = 'score rationale: <reported score>/5: ...'
$rubricPromptCount = [regex]::Matches($fallbackSource, [regex]::Escape($rubricPrompt)).Count
$scorePromptCount = [regex]::Matches($fallbackSource, [regex]::Escape($scorePrompt)).Count
if ($rubricPromptCount -ne 1 -or $scorePromptCount -ne 1 -or
    $fallbackSource.Contains('<rubric>: PASS — ...') -or
    -not $fallbackSource.Contains("'--output-schema'") -or
    -not $fallbackSource.Contains('$codexOutputSchemaPath')) {
    throw 'Claude must retain the Markdown contract while Codex uses the trusted JSON output schema.'
}

$functionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Test-StructuredReviewSummary'
    }, $true)
if ($null -eq $functionAst) {
    throw 'Test-StructuredReviewSummary function was not found.'
}
. ([scriptblock]::Create($functionAst.Extent.Text))
$reviewFunctionNames = @(
    'Get-ReviewRubricTokens'
    'Get-MarkdownSection'
    'Get-ReviewRules'
    'Get-ReviewSpecPaths'
    'Resolve-ToolPath'
    'Invoke-Tool'
    'Read-ToolOutput'
    'Invoke-GitUtf8Output'
    'ConvertFrom-CodexReviewJson'
    'Get-StructuredField'
    'Get-ExactlyOneStructuredMatch'
    'Test-KoreanReviewText'
    'Test-StructuredFindings'
    'Get-StructuredReviewResult'
    'Get-ClaudeFallbackReason'
    'Get-ConfiguredCodexReviewSettings'
    'Test-SelfReviewSubmissionFailure'
    'Get-BlockingRequiredChecks'
    'Get-PrGateFailure'
    'Get-PaginatedJsonItems'
    'Get-RequiredCheckFailure'
    'Assert-CurrentReviewTarget'
    'Get-ReviewCiCitation'
    'Get-VerifiedReviewCiEvidence'
    'Write-ReviewReport'
    'Get-PreviousFindingsLabel'
)
foreach ($functionName in $reviewFunctionNames) {
    $dependencyAst = $ast.Find({
            param($node)
            $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
            $node.Name -eq $functionName
        }, $true)
    if ($null -eq $dependencyAst) {
        throw "$functionName function was not found."
    }
    . ([scriptblock]::Create($dependencyAst.Extent.Text))
}

& {
    $BaseSha = 'a' * 40
    $HeadSha = 'b' * 40
    $PullRequestNumber = 268
    $Repository = 'fixture/repo'
    $currentPullRequest = @{ state = 'OPEN'; baseRefOid = $BaseSha; headRefOid = $HeadSha }
    $requests = [System.Collections.Generic.List[string]]::new()

    function Get-ReviewCiDetail {
        return 'CI-2-1: Workflow CI | bash scripts/loop-worker-test.sh | Loop worker tests passed | success | https://github.com/fixture/repo/actions/runs/10/job/2'
    }
    function Resolve-ToolPath { return 'Invoke-FixtureGitHub' }
    function Invoke-FixtureGitHub {
        $global:LASTEXITCODE = 0
        switch ($args[1]) {
            'view' {
                $requests.Add('refs')
                if ($requests.Count -eq 4) {
                    $lastPullRequest | ConvertTo-Json -Compress
                } else {
                    $currentPullRequest | ConvertTo-Json -Compress
                }
            }
            'checks' {
                $requests.Add($(if ($args -contains '--required') { 'required' } else { 'gates' }))
                ConvertTo-Json -InputObject $fixtureChecks -Compress
            }
            default { throw 'Unexpected GitHub command in CI evidence contract.' }
        }
    }

    $fixtureChecks = @(
        @{ name = 'Validate PR contract'; bucket = 'pass' }
        @{ name = 'PR CI Gate'; bucket = 'pass' }
        @{ name = 'Test and build backend'; bucket = 'skipping' }
    )
    $lastPullRequest = $currentPullRequest
    $lastExitCodeBeforeFixture = $global:LASTEXITCODE
    try {
        $evidence = Get-VerifiedReviewCiEvidence
        if ($evidence -notmatch $BaseSha -or $evidence -notmatch $HeadSha -or
            $evidence -notmatch 'Validate PR contract and PR CI Gate passed' -or
            $evidence -notmatch 'Loop worker tests passed' -or
            ($requests -join ',') -cne 'refs,required,gates,refs') {
            throw 'Verified evidence was not scoped to the current PR and its passing CI checks.'
        }

        # TC-04: cite only a supplied suite identifier, never fabricate a link.
        $used = Get-ReviewCiCitation -Summary 'tests: PASS: CI used: CI-2-1' -Evidence $evidence
        if ($used -notmatch 'CI used' -or $used -notmatch 'actions/runs/10/job/2') { throw 'CI citation missing.' }
        # TC-06/TC-07: the command has a citeable GitHub step, report rows are supplemental.
        $browserEvidence = @'
CI-20-3: Playwright fixture browser evidence | frontend: npm run test:e2e -- --reporter=json | Playwright fixture (route mocks) | success | tool-reported passed=1, failed=0, skipped=1 | https://github.com/fixture/repo/actions/runs/10/job/20
Playwright fixture report (CI-20-3) | admin-ai-usage.spec.ts | 관리자 메뉴 | passed (tool-reported)
'@
        $browserCitation = Get-ReviewCiCitation -Summary 'tests: PASS: CI used: CI-20-3' -Evidence $browserEvidence
        if ($browserCitation -notmatch 'Playwright fixture \(route mocks\)' -or $browserCitation -notmatch 'actions/runs/10/job/20' -or $browserCitation -match '관리자 메뉴') {
            throw 'Browser citation must reference the verified fixture command with its report provenance.'
        }
        if ($evidence -notmatch 'supplemental data' -or $evidence -notmatch 'do not establish real URL or Gemini execution') {
            throw 'Review evidence must distinguish tool reports and fixture execution from independent evidence.'
        }
        if ((Get-ReviewCiCitation -Summary 'tests: PASS: CI used: CI-9-9' -Evidence $evidence) -notmatch 'unverifiable') { throw 'Invented CI citation accepted.' }
        if ((Get-ReviewCiCitation -Summary 'tests: PASS: CI unused: scenario mismatch' -Evidence $evidence) -notmatch 'no verified suite cited') { throw 'Unused evidence missing.' }
        if ((Get-ReviewCiCitation -Summary 'tests: PASS: CI unavailable: missing summary' -Evidence '') -notmatch 'unavailable') { throw 'Unknown evidence missing.' }
        $structuredSummary = [pscustomobject]@{ tests = 'CI used: CI-2-1'; correctness = 'CI used: CI-9-9' }
        $structuredCitation = Get-ReviewCiCitation -Summary $structuredSummary -Evidence $evidence
        if ($structuredCitation -notmatch 'CI used \(reviewer citation\): CI-2-1' -or $structuredCitation -notmatch 'actions/runs/10/job/2') {
            throw 'Structured tests field did not preserve the verified CI citation.'
        }
        $structuredSummary.tests = 'CI used: CI-9-9'
        if ((Get-ReviewCiCitation -Summary $structuredSummary -Evidence $evidence) -notmatch 'unverifiable') { throw 'Invented structured CI citation accepted.' }
        $structuredSummary.tests = 'CI unused: scenario mismatch'
        $structuredSummary.correctness = 'CI used: CI-2-1'
        if ((Get-ReviewCiCitation -Summary $structuredSummary -Evidence $evidence) -notmatch 'no verified suite cited') { throw 'Non-tests fields must not determine CI citation.' }
        $structuredSummary.tests = 'CI unavailable: missing summary'
        if ((Get-ReviewCiCitation -Summary $structuredSummary -Evidence '') -notmatch 'unavailable') { throw 'Structured unavailable evidence missing.' }
        $requests.Clear()
        $lastPullRequest = $currentPullRequest.Clone()
        $lastPullRequest.headRefOid = 'c' * 40
        try {
            $null = Get-VerifiedReviewCiEvidence
            throw 'A moving PR head produced verified CI evidence.'
        } catch {
            if ($_.Exception.Message -notmatch 'PR base, head, or state changed') { throw }
        }

        $requests.Clear()
        $lastPullRequest = $currentPullRequest
        $fixtureChecks[1].bucket = 'fail'
        try {
            $null = Get-VerifiedReviewCiEvidence
            throw 'A failing CI gate produced verified CI evidence.'
        } catch {
            if ($_.Exception.Message -notmatch 'PR CI Gate=fail') { throw }
        }
    } finally {
        $global:LASTEXITCODE = $lastExitCodeBeforeFixture
    }
}

$gitEncodingTempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('jdsnack-git-utf8-contract-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $gitEncodingTempRoot -Force | Out-Null
try {
    $gitPath = (Get-Command git -ErrorAction Stop).Source
    $fixturePath = Join-Path $gitEncodingTempRoot '요구사항.md'
    [System.IO.File]::WriteAllText($fixturePath, "요구사항: 한국어 원문 보존`n", [System.Text.UTF8Encoding]::new($false))
    & $gitPath -C $gitEncodingTempRoot init --quiet
    if ($LASTEXITCODE -ne 0) { throw 'Could not initialize the Git UTF-8 fixture repository.' }
    & $gitPath -C $gitEncodingTempRoot -c user.name='JDSnack Test' -c user.email='test@example.invalid' add -- '요구사항.md'
    if ($LASTEXITCODE -ne 0) { throw 'Could not stage the Git UTF-8 fixture.' }
    & $gitPath -C $gitEncodingTempRoot -c user.name='JDSnack Test' -c user.email='test@example.invalid' commit --quiet -m 'test: initial Korean fixture'
    if ($LASTEXITCODE -ne 0) { throw 'Could not commit the Git UTF-8 fixture.' }
    [System.IO.File]::WriteAllText($fixturePath, "요구사항: 한국어 원문과 수용 기준을 보존합니다`n", [System.Text.UTF8Encoding]::new($false))
    $koreanDiff = Invoke-GitUtf8Output -GitPath $gitPath -Arguments "-C `"$gitEncodingTempRoot`" -c core.quotepath=false diff --no-ext-diff --unified=0 HEAD"
    if ($koreanDiff -notmatch '한국어 원문과 수용 기준을 보존합니다' -or $koreanDiff -match '\?{3,}') {
        throw 'Git diff evidence did not preserve Korean REQ/AC text through strict UTF-8 decoding.'
    }
} finally {
    Remove-Item -LiteralPath $gitEncodingTempRoot -Recurse -Force -ErrorAction SilentlyContinue
}

$codexSchemaPath = Join-Path $Workspace 'scripts/codex-review-output.schema.json'
if (-not (Test-Path -LiteralPath $codexSchemaPath -PathType Leaf)) {
    throw 'The trusted Codex review output schema was not found.'
}
$codexSchema = Get-Content -LiteralPath $codexSchemaPath -Raw | ConvertFrom-Json
if ($codexSchema.type -ne 'object' -or
    $codexSchema.additionalProperties -ne $false -or
    @($codexSchema.required).Count -ne 5 -or
    $codexSchema.properties.decision.enum -notcontains 'NEEDS_HUMAN' -or
    $codexSchema.properties.findings.items.properties.severity.enum -notcontains 'P1' -or
    @($codexSchema.properties.review_summary.required).Count -ne 7 -or
    $codexSchema.properties.review_summary.properties.contract.properties.result.enum -notcontains 'FAIL' -or
    $codexSchema.properties.review_summary.properties.contract.properties.text.minLength -lt 10 -or
    (@($codexSchema.properties.review_summary.required)[0..4] -join ',') -ne ((Get-ReviewRubricTokens) -join ',') -or
    $codexSchema.properties.review_summary.properties.conclusion.minLength -lt 20) {
    throw 'The Codex review schema does not enforce the complete structured review shape.'
}

$activeSpecFixture = @('.agent-os/specs/issue-582', '.agent-os/specs/issue-583')
$byPath = @(Get-ReviewSpecPaths -ActiveSpecPaths $activeSpecFixture -ChangedPaths ".agent-os/specs/issue-583/traceability.md`nbackend/src/A.java" -CommitSubjects 'docs: 추적성 갱신')
if (($byPath -join ',') -ne '.agent-os/specs/issue-583') { throw "A PR changing issue-583 Spec files received: $($byPath -join ', ')" }
$bySubject = @(Get-ReviewSpecPaths -ActiveSpecPaths $activeSpecFixture -ChangedPaths 'frontend/src/App.jsx' -CommitSubjects "feat(issue-583): T1 구현`nfix: 리뷰 반영")
if (($bySubject -join ',') -ne '.agent-os/specs/issue-583') { throw "A PR whose commits name issue-583 received: $($bySubject -join ', ')" }
$noPrefixMatch = @(Get-ReviewSpecPaths -ActiveSpecPaths @('.agent-os/specs/issue-58', '.agent-os/specs/issue-583') -ChangedPaths 'README.md' -CommitSubjects 'feat(issue-583): T1 구현')
if (($noPrefixMatch -join ',') -ne '.agent-os/specs/issue-583') { throw "A Spec name prefix matched another issue: $($noPrefixMatch -join ', ')" }
$unmatched = @(Get-ReviewSpecPaths -ActiveSpecPaths $activeSpecFixture -ChangedPaths 'scripts/a.sh' -CommitSubjects 'chore: 정리')
if (($unmatched -join ',') -ne ($activeSpecFixture -join ',')) { throw "An unmatched PR did not receive every active Spec: $($unmatched -join ', ')" }

$reviewRules = Get-ReviewRules -ReviewWorkspace $Workspace
foreach ($expectedRuleText in @(
        '### What to review: .claude/agents/code-reviewer.md ## 루브릭'
        '(`error_handling`)'
        '### Finding severity: .claude/agents/code-reviewer.md ## 심각도'
        '### Decision and merge: .agent-os/operations/pr-review-gate.md ## 리뷰 결정'
        '`REQUEST_CHANGES`: `P0`'
    )) {
    if (-not $reviewRules.Contains($expectedRuleText)) {
        throw "Review rules did not include the document text: $expectedRuleText"
    }
}
$ruleFixtureRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('jdsnack-review-rules-contract-' + [guid]::NewGuid().ToString('N'))
try {
    New-Item -ItemType Directory -Path (Join-Path $ruleFixtureRoot '.claude/agents') -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $ruleFixtureRoot '.agent-os/operations') -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $Workspace '.agent-os/operations/pr-review-gate.md') -Destination (Join-Path $ruleFixtureRoot '.agent-os/operations/pr-review-gate.md')
    $reviewerSource = [System.IO.File]::ReadAllText((Join-Path $Workspace '.claude/agents/code-reviewer.md'), [System.Text.Encoding]::UTF8)
    [System.IO.File]::WriteAllText((Join-Path $ruleFixtureRoot '.claude/agents/code-reviewer.md'), $reviewerSource.Replace('(`scope`)', '(`boundaries`)'), [System.Text.UTF8Encoding]::new($false))
    $tokenMismatchRejected = $false
    try {
        $null = Get-ReviewRules -ReviewWorkspace $ruleFixtureRoot
    } catch {
        $tokenMismatchRejected = $_.Exception.Message -match 'do not match the review output contract'
    }
    if (-not $tokenMismatchRejected) {
        throw 'A code-reviewer.md rubric token change was accepted without the matching output contract.'
    }
    [System.IO.File]::WriteAllText((Join-Path $ruleFixtureRoot '.claude/agents/code-reviewer.md'), $reviewerSource.Replace('## 심각도', '## 기타'), [System.Text.UTF8Encoding]::new($false))
    $missingSectionRejected = $false
    try {
        $null = Get-ReviewRules -ReviewWorkspace $ruleFixtureRoot
    } catch {
        $missingSectionRejected = $_.Exception.Message -match "'## 심각도' is missing"
    }
    if (-not $missingSectionRejected) {
        throw 'A missing code-reviewer.md severity section was accepted.'
    }
} finally {
    Remove-Item -LiteralPath $ruleFixtureRoot -Recurse -Force -ErrorAction SilentlyContinue
}
if ([regex]::Matches($fallbackSource, 'Review rules \(source of truth\)').Count -lt 3 -or
    $fallbackSource.Contains('Apply the 5-point review rubric') -or
    $fallbackSource.Contains("'correctness'") -or
    $fallbackSource.Contains('Use PASS only when the change is safe and complete at score 4 or higher')) {
    throw 'Review prompts must take the rubric and decision rules from the review rule documents, not hardcoded text.'
}
if (-not $fallbackSource.Contains('-WorkingDirectory $claudeWorkspace') -or
    -not $fallbackSource.Contains('$claudeLog 600 $claudePromptPath') -or
    $fallbackSource.Contains("'-p', `$claudePrompt")) {
    throw 'Claude must read the prompt from stdin in an empty workspace outside the checkout.'
}

if (-not (Test-SelfReviewSubmissionFailure -Output 'GraphQL: Review Can not request changes on your own pull request')) {
    throw 'The GitHub self-review REQUEST_CHANGES rejection was not recognized.'
}
if (-not (Test-SelfReviewSubmissionFailure -Output 'GraphQL: cannot request changes on your own pull request')) {
    throw 'The lowercase GitHub self-review REQUEST_CHANGES rejection was not recognized.'
}
if (Test-SelfReviewSubmissionFailure -Output 'GraphQL: review submission failed for another reason') {
    throw 'An unrelated review submission failure was treated as a self-review rejection.'
}
$fallbackSource = Get-Content -LiteralPath $sourcePath -Raw
if (-not $fallbackSource.Contains("`$ErrorActionPreference = 'Continue'")) {
    throw 'Review submission must capture native GitHub CLI stderr without terminating the PowerShell fallback.'
}
$workflowSource = Get-Content -LiteralPath (Join-Path $Workspace '.github/workflows/codex-branch-review.yml') -Raw
$decisionPattern = '(?im)^[ \t]*(?:-[ \t]*)?decision:[ \t]*(PASS|COMMENT|REQUEST_CHANGES|NEEDS_HUMAN)[ \t]*\r?$'
$scorePattern = '(?im)^[ \t]*(?:-[ \t]*)?score:[ \t]*([0-5])(?:[ \t]*/[ \t]*5)?[ \t]*\r?$'
if (-not $workflowSource.Contains($scorePattern)) {
    throw 'Workflow review score parser does not accept both score: N and score: N/5 formats.'
}
foreach ($reviewOutput in @(
        "decision: PASS`nscore: 4"
        "- decision: PASS`n- score: 4/5"
        "- decision: PASS`r`n- score: 4/5`r`n"
    )) {
    $decisionMatch = [regex]::Match($reviewOutput, $decisionPattern)
    $scoreMatch = [regex]::Match($reviewOutput, $scorePattern)
    if (-not $decisionMatch.Success -or -not $scoreMatch.Success) {
        throw "Workflow review outcome parser rejected a valid output fixture: $reviewOutput"
    }
}
if ([regex]::Match("decision: PASS`nreview score: 4/5", $scorePattern).Success) {
    throw 'Workflow review outcome parser accepted an unsupported review score alias.'
}

$paginatedComments = @(Get-PaginatedJsonItems -Json '[[{"id":101,"body":"first"}],[{"id":202,"body":"second"}]]')
if ($paginatedComments.Count -ne 2 -or
    [int]$paginatedComments[0].id -ne 101 -or
    [int]$paginatedComments[1].id -ne 202) {
    throw 'Paginated PR comments were not flattened into individual comments.'
}
$invalidCommentsRejected = $false
try {
    Get-PaginatedJsonItems -Json '{not-json}' | Out-Null
} catch {
    $invalidCommentsRejected = $_.Exception.Message -match 'invalid JSON'
}
if (-not $invalidCommentsRejected) {
    throw 'Invalid paginated PR comment JSON was not rejected.'
}

$pendingReviewChecks = @(
    [pscustomobject]@{ name = 'review'; bucket = 'pending' }
    [pscustomobject]@{ name = 'Codex Branch Review / run_review'; bucket = 'pending' }
    [pscustomobject]@{ name = 'Validate PR contract'; bucket = 'pass' }
    [pscustomobject]@{ name = 'PR CI Gate'; bucket = 'pass' }
)
$validPrGateChecks = @(
    [pscustomobject]@{ name = 'Validate PR contract'; bucket = 'pass' }
    [pscustomobject]@{ name = 'PR CI Gate'; bucket = 'pass' }
)
if (-not [string]::IsNullOrWhiteSpace((Get-PrGateFailure -Checks $validPrGateChecks))) {
    throw 'Exact passing PR gates were rejected before reviewer execution.'
}
$caseVariantPrGateFailure = Get-PrGateFailure -Checks @(
    [pscustomobject]@{ name = 'validate PR contract'; bucket = 'pass' }
    [pscustomobject]@{ name = 'PR CI Gate'; bucket = 'pass' }
)
if ($caseVariantPrGateFailure -notmatch 'Expected exactly one ''Validate PR contract'' check, found 0') {
    throw 'A case-mismatched PR gate name was accepted before reviewer execution.'
}
$uppercasePrGateFailure = Get-PrGateFailure -Checks @(
    [pscustomobject]@{ name = 'Validate PR contract'; bucket = 'PASS' }
    [pscustomobject]@{ name = 'PR CI Gate'; bucket = 'pass' }
)
if ($uppercasePrGateFailure -notmatch 'PR gate ''Validate PR contract'' is not passing') {
    throw 'A non-canonical uppercase PASS bucket was accepted before reviewer execution.'
}
$preReviewBlockingChecks = @(Get-BlockingRequiredChecks -Checks $pendingReviewChecks -CurrentJob 'run_review' -AllowReviewCheckPending)
if ($preReviewBlockingChecks.Count -ne 0) {
    throw 'A pending PR-head review check blocked the reviewer job before it could publish its result.'
}
$skippedCurrentReviewJob = @($pendingReviewChecks | ForEach-Object {
        if ($_.name -eq 'Codex Branch Review / run_review') { [pscustomobject]@{ name = $_.name; bucket = 'skipping' } }
        else { $_ }
    })
$preReviewBlockingChecks = @(Get-BlockingRequiredChecks -Checks $skippedCurrentReviewJob -CurrentJob 'run_review' -AllowReviewCheckPending)
if ($preReviewBlockingChecks.Count -ne 1 -or $preReviewBlockingChecks[0].name -ne 'Codex Branch Review / run_review') {
    throw 'A skipped current reviewer job was ignored instead of blocking review approval.'
}
$obsoleteReviewJobAlias = @($pendingReviewChecks + [pscustomobject]@{ name = 'Codex Branch Review / review'; bucket = 'pending' })
$preReviewBlockingChecks = @(Get-BlockingRequiredChecks -Checks $obsoleteReviewJobAlias -CurrentJob 'run_review' -AllowReviewCheckPending)
if ($preReviewBlockingChecks.Count -ne 1 -or $preReviewBlockingChecks[0].name -ne 'Codex Branch Review / review') {
    throw 'An obsolete review-job alias was exempted from pre-review checks.'
}
$skippedOptionalChecks = @($pendingReviewChecks + @(
        [pscustomobject]@{ name = 'Test and build backend'; bucket = 'skipping' }
        [pscustomobject]@{ name = 'Test and build frontend'; bucket = 'skipping' }
        [pscustomobject]@{ name = 'Validate Agent OS docs'; bucket = 'skipping' }
        [pscustomobject]@{ name = 'Build backend container'; bucket = 'skipping' }
        [pscustomobject]@{ name = 'Run compose smoke test'; bucket = 'skipping' }
        [pscustomobject]@{ name = 'Verify Flyway migrations on PostgreSQL'; bucket = 'skipping' }
        [pscustomobject]@{ name = 'Workflow CI'; bucket = 'skipping' }
    ))
$preReviewBlockingChecks = @(Get-BlockingRequiredChecks -Checks $skippedOptionalChecks -CurrentJob 'run_review' -AllowReviewCheckPending)
if ($preReviewBlockingChecks.Count -ne 0) {
    throw 'Conditionally skipped path-selected jobs blocked review despite passing PR contract and CI gates.'
}
$unrelatedFailureChecks = @($pendingReviewChecks + [pscustomobject]@{ name = 'Backend tests'; bucket = 'fail' })
$preReviewBlockingChecks = @(Get-BlockingRequiredChecks -Checks $unrelatedFailureChecks -CurrentJob 'run_review' -AllowReviewCheckPending)
if ($preReviewBlockingChecks.Count -ne 1 -or $preReviewBlockingChecks[0].name -ne 'Backend tests') {
    throw 'Allowing the not-yet-published review check also bypassed an unrelated required failure.'
}
$skippedReviewCheck = @($pendingReviewChecks | ForEach-Object {
        if ($_.name -eq 'review') { [pscustomobject]@{ name = $_.name; bucket = 'skipping' } }
        else { $_ }
    })
$preReviewBlockingChecks = @(Get-BlockingRequiredChecks -Checks $skippedReviewCheck -CurrentJob 'run_review' -AllowReviewCheckPending)
if ($preReviewBlockingChecks.Count -ne 1 -or $preReviewBlockingChecks[0].name -ne 'review') {
    throw 'A skipped required review check was treated as a successful review.'
}
$skippedPrGate = @($pendingReviewChecks | ForEach-Object {
        if ($_.name -eq 'PR CI Gate') { [pscustomobject]@{ name = $_.name; bucket = 'skipping' } }
        else { $_ }
    })
$preReviewBlockingChecks = @(Get-BlockingRequiredChecks -Checks $skippedPrGate -CurrentJob 'run_review' -AllowReviewCheckPending)
if ($preReviewBlockingChecks.Count -ne 1 -or $preReviewBlockingChecks[0].name -ne 'PR CI Gate') {
    throw 'A skipped PR CI Gate was treated as a successful gate.'
}
$unknownSkippedCheck = @($pendingReviewChecks + [pscustomobject]@{ name = 'Unrecognized required check'; bucket = 'skipping' })
$preReviewBlockingChecks = @(Get-BlockingRequiredChecks -Checks $unknownSkippedCheck -CurrentJob 'run_review' -AllowReviewCheckPending)
if ($preReviewBlockingChecks.Count -ne 1 -or $preReviewBlockingChecks[0].name -ne 'Unrecognized required check') {
    throw 'An unrecognized skipped required check was treated as successful.'
}
$skippedCanonicalReview = @($pendingReviewChecks + [pscustomobject]@{ name = 'review'; bucket = 'skipping' })
$preReviewBlockingChecks = @(Get-BlockingRequiredChecks -Checks $skippedCanonicalReview -CurrentJob 'run_review' -AllowReviewCheckPending)
if ($preReviewBlockingChecks.Count -ne 1 -or $preReviewBlockingChecks[0].name -ne 'review') {
    throw 'A skipped canonical review check was treated as successful.'
}
$allowedConditionalPrChecks = @(
    'Validate Agent OS docs'
    'Test and build backend'
    'Verify Flyway migrations on PostgreSQL'
    'Test and build frontend'
    'Build backend container'
    'Run compose smoke test'
    'Workflow CI'
)
foreach ($checkName in $allowedConditionalPrChecks) {
    if (-not (Test-SuccessfulConditionalPrCheckSkip -CheckName $checkName -Bucket 'skipping')) {
        throw "Path-selected PR check '$checkName' was not recognized as conditionally skippable."
    }
}
foreach ($checkName in @('Validate PR contract', 'PR CI Gate', 'review', 'Unrecognized required check', 'test and build backend')) {
    if (Test-SuccessfulConditionalPrCheckSkip -CheckName $checkName -Bucket 'skipping') {
        throw "Non-optional PR check '$checkName' was recognized as conditionally skippable."
    }
}
$uppercasePassingCheck = @([pscustomobject]@{ name = 'Unrecognized required check'; bucket = 'PASS' })
$preReviewBlockingChecks = @(Get-BlockingRequiredChecks -Checks $uppercasePassingCheck -CurrentJob 'run_review')
if ($preReviewBlockingChecks.Count -ne 1) {
    throw 'A non-canonical uppercase PASS bucket was accepted as a successful required check.'
}
$withoutReviewExemption = @(Get-BlockingRequiredChecks -Checks $pendingReviewChecks -CurrentJob 'run_review')
if ($withoutReviewExemption.Count -ne 1 -or $withoutReviewExemption[0].name -ne 'review') {
    throw 'A non-review gate was able to ignore a pending required review check.'
}

$modelFixtureRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('jdsnack-review-model-contract-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $modelFixtureRoot -Force | Out-Null
try {
    $modelFixture = @{
        workers = @{
            codex = @{
                'review-fallback' = @{
                    model = 'gpt-6-luna'
                    effort = 'max'
                }
            }
        }
    }
    $modelFixture | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $modelFixtureRoot 'backends.json') -Encoding utf8
    $configuredModel = Get-ConfiguredCodexReviewSettings -ReviewWorkspace $modelFixtureRoot
    if ($configuredModel.Model -ne 'gpt-6-luna' -or $configuredModel.Effort -ne 'max') {
        throw 'The configured Codex reviewer model and effort were not preserved.'
    }
    $modelFixture.workers.codex.'review-fallback'.effort = 'unsupported'
    $modelFixture | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $modelFixtureRoot 'backends.json') -Encoding utf8
    $unsupportedEffortRejected = $false
    try {
        Get-ConfiguredCodexReviewSettings -ReviewWorkspace $modelFixtureRoot | Out-Null
    } catch {
        $unsupportedEffortRejected = $_.Exception.Message -match 'unsupported'
    }
    if (-not $unsupportedEffortRejected) {
        throw 'An unsupported Codex reviewer effort was accepted.'
    }
} finally {
    Remove-Item -LiteralPath $modelFixtureRoot -Recurse -Force -ErrorAction SilentlyContinue
}

$validSummary = @(
    '- contract: PASS: 세 링크 경로가 각 문서 위치와 일치합니다.'
    '- tests: PASS: 문서 링크 검증과 diff 검사가 통과했습니다.'
    '- error_handling: PASS: 실패 경로에 영향을 주지 않는 문서 변경입니다.'
    '- scope: PASS: 변경이 보관 요구사항 문서의 링크 수정으로 제한됩니다.'
    '- security: PASS: 보안 동작과 설정에 영향이 없습니다.'
    '- score rationale: 5/5: 변경 범위가 명확하고 추가 문제가 없습니다.'
    '- conclusion: 수정된 링크는 대상 문서를 가리키며 변경이 안전합니다.'
)
if (-not (Test-StructuredReviewSummary -Summary ($validSummary -join [Environment]::NewLine) -Score 5)) {
    throw 'A valid seven-line review summary was rejected.'
}
$emDash = [string][char]0x2014
$colonSummary = @($validSummary)
if (-not (Test-StructuredReviewSummary -Summary ($colonSummary -join [Environment]::NewLine) -Score 5)) {
    throw 'A valid seven-line review summary using ASCII colon separators was rejected.'
}
$questionMarkSummary = @($validSummary | ForEach-Object { ([string]$_).Replace('PASS:', 'PASS ?').Replace('/5:', '/5 ?') })
if (-not $questionMarkSummary[0].Contains('?') -or (Test-StructuredReviewSummary -Summary ($questionMarkSummary -join [Environment]::NewLine) -Score 5)) {
    throw 'A review summary using question-mark separators was accepted.'
}
$unbulletedSummary = @($validSummary | ForEach-Object { ([string]$_) -replace '^\s*-\s*', '' })
if (-not (Test-StructuredReviewSummary -Summary ($unbulletedSummary -join [Environment]::NewLine) -Score 5)) {
    throw 'A valid seven-line review summary without bullet prefixes was rejected.'
}
$noSpaceBulletSummary = @($validSummary | ForEach-Object { ([string]$_) -replace '^\s*-\s+', '-' })
if (Test-StructuredReviewSummary -Summary ($noSpaceBulletSummary -join [Environment]::NewLine) -Score 5) {
    throw 'A malformed review summary with a hyphen directly attached to its field name was accepted.'
}

foreach ($severity in @('P2', 'P3')) {
    $finding = "- $severity — 경미한 발견사항은 리뷰 요약에도 반영해야 합니다."
    if (Test-StructuredReviewSummary -Summary ($validSummary -join [Environment]::NewLine) -Score 5 -Findings $finding) {
        throw "A $severity finding was accepted without a matching summary reference."
    }

    $referencedSummary = @($validSummary)
    $referencedSummary[6] = "- conclusion: $severity 발견사항을 유지하고 검토 근거를 기록했습니다."
    if (-not (Test-StructuredReviewSummary -Summary ($referencedSummary -join [Environment]::NewLine) -Score 5 -Findings $finding)) {
        throw "A $severity finding referenced in the conclusion was rejected."
    }
}

foreach ($nonPassStatus in @('OK', 'SATISFIED')) {
    $weakerRubricSummary = @($validSummary)
    $weakerRubricSummary[0] = $weakerRubricSummary[0].Replace(': PASS:', ": ${nonPassStatus}:")
    if (Test-StructuredReviewSummary -Summary ($weakerRubricSummary -join [Environment]::NewLine) -Score 5) {
        throw "A rubric line using $nonPassStatus instead of PASS was accepted."
    }
}

$failRubricSummary = @($validSummary)
$failRubricSummary[1] = '- tests: FAIL: 새 분기에 대응하는 테스트가 없습니다.'
$failRubricSummary[5] = '- score rationale: 4/5: 테스트 항목 하나가 미흡해 4점입니다. P2 지적을 남겼습니다.'
$failRubricFinding = '- P2 — 새 분기 테스트를 추가해야 합니다.'
if (-not (Test-StructuredReviewSummary -Summary ($failRubricSummary -join [Environment]::NewLine) -Score 4 -Findings $failRubricFinding)) {
    throw 'A FAIL rubric with a matching score and finding was rejected.'
}
if (Test-StructuredReviewSummary -Summary ($failRubricSummary -join [Environment]::NewLine) -Score 5 -Findings $failRubricFinding) {
    throw 'A score that differs from the number of PASS rubric lines was accepted.'
}
if (Test-StructuredReviewSummary -Summary ($failRubricSummary -join [Environment]::NewLine) -Score 4 -Findings '- none') {
    throw 'A FAIL rubric without any finding was accepted.'
}
$legacyRubricSummary = @($validSummary)
$legacyRubricSummary[2] = '- maintainability: PASS: 관련 문서로 이동하는 경로가 명확합니다.'
if (Test-StructuredReviewSummary -Summary ($legacyRubricSummary -join [Environment]::NewLine) -Score 5) {
    throw 'A rubric token outside code-reviewer.md was accepted.'
}

$questionMarkSeparatorSummary = @($validSummary)
$questionMarkSeparatorSummary[0] = $questionMarkSeparatorSummary[0].Replace('PASS:', 'PASS ?')
if (Test-StructuredReviewSummary -Summary ($questionMarkSeparatorSummary -join [Environment]::NewLine) -Score 5) {
    throw 'A rubric line with a question-mark separator was accepted.'
}
$emDashSeparatorSummary = @($validSummary | ForEach-Object { ([string]$_).Replace('PASS:', "PASS $emDash").Replace('/5:', "/5 $emDash") })
if (-not $emDashSeparatorSummary[0].Contains("PASS $emDash ") -or
    -not $emDashSeparatorSummary[5].Contains("/5 $emDash ")) {
    throw 'The em-dash separator fixture did not contain U+2014.'
}
if (-not (Test-StructuredReviewSummary -Summary ($emDashSeparatorSummary -join [Environment]::NewLine) -Score 5)) {
    throw 'A valid review summary using em-dash separators was rejected.'
}
$questionMarkScoreSeparatorSummary = @($validSummary)
$questionMarkScoreSeparatorSummary[5] = $questionMarkScoreSeparatorSummary[5].Replace('5/5:', '5/5 ?')
if (Test-StructuredReviewSummary -Summary ($questionMarkScoreSeparatorSummary -join [Environment]::NewLine) -Score 5) {
    throw 'A score rationale with a question-mark separator was accepted.'
}

$duplicateRubric = @($validSummary[0..4] + $validSummary[0] + $validSummary[5..6])
if (Test-StructuredReviewSummary -Summary ($duplicateRubric -join [Environment]::NewLine) -Score 5) {
    throw 'A duplicate rubric line was accepted.'
}

$duplicateConclusion = @($validSummary[0..5] + $validSummary[6] + $validSummary[6])
if (Test-StructuredReviewSummary -Summary ($duplicateConclusion -join [Environment]::NewLine) -Score 5) {
    throw 'A duplicate conclusion line was accepted.'
}

$extraLine = @($validSummary + '- unrelated extra evidence must be rejected.')
if (Test-StructuredReviewSummary -Summary ($extraLine -join [Environment]::NewLine) -Score 5) {
    throw 'An extra summary line was accepted.'
}
$englishOnlySummary = @($validSummary)
$englishOnlySummary[0] = '- contract: PASS: all three links reach their intended documents.'
if (Test-StructuredReviewSummary -Summary ($englishOnlySummary -join [Environment]::NewLine) -Score 5) {
    throw 'An English-only review explanation was accepted.'
}
$garbledSummary = @($validSummary)
$garbledSummary[0] = '- contract: PASS: 寃쎈맂 링크 경로는 정상입니다.'
if (Test-StructuredReviewSummary -Summary ($garbledSummary -join [Environment]::NewLine) -Score 5) {
    throw 'A mixed CJK and Hangul review explanation was accepted.'
}
$englishHeavySummary = @($validSummary)
$englishHeavySummary[0] = '- contract: PASS: The output is valid and all checks passed. 한글.'
if (Test-StructuredReviewSummary -Summary ($englishHeavySummary -join [Environment]::NewLine) -Score 5) {
    throw 'An English-dominant review explanation with a Hangul suffix was accepted.'
}

$validKoreanFinding = '- P2 — UTF-8 결과가 정상적으로 저장됩니다.'
if (-not (Test-StructuredFindings -Findings $validKoreanFinding -Decision 'COMMENT')) {
    throw 'A Korean finding with a supported technical term was rejected.'
}
$validKoreanTechnicalFinding = '- P2 — Controller에서 DTO mapping을 수행합니다.'
if (-not (Test-StructuredFindings -Findings $validKoreanTechnicalFinding -Decision 'COMMENT')) {
    throw 'A Korean finding with ordinary English technical terms was rejected.'
}
$englishHeavyFinding = '- P2 — The output is valid and all checks passed. 한글.'
if (Test-StructuredFindings -Findings $englishHeavyFinding -Decision 'COMMENT') {
    throw 'An English-dominant finding with a Hangul suffix was accepted.'
}
$shortEnglishFinding = '- P2 — No error. 한글.'
if (Test-StructuredFindings -Findings $shortEnglishFinding -Decision 'COMMENT') {
    throw 'A short English finding with a two-syllable Hangul suffix was accepted.'
}
$garbledFinding = '- P2 — 寃쎈맂 경로가 수정되었습니다.'
if (Test-StructuredFindings -Findings $garbledFinding -Decision 'COMMENT') {
    throw 'A mixed CJK and Hangul finding was accepted.'
}
$koreanTechnicalSummary = @($validSummary)
$koreanTechnicalSummary[0] = '- contract: PASS: Controller에서 DTO mapping을 수행합니다.'
if (-not (Test-StructuredReviewSummary -Summary ($koreanTechnicalSummary -join [Environment]::NewLine) -Score 5)) {
    throw 'A Korean summary line with ordinary English technical terms was rejected.'
}
$shortEnglishSummary = @($validSummary)
$shortEnglishSummary[0] = '- contract: PASS: No error. 한글.'
if (Test-StructuredReviewSummary -Summary ($shortEnglishSummary -join [Environment]::NewLine) -Score 5) {
    throw 'A short English summary with a two-syllable Hangul suffix was accepted.'
}

$validReview = @(
    'decision: PASS'
    'score: 5/5'
    'risk: Light'
    'findings:'
    '- none'
    'review_summary:'
    $validSummary
) -join [Environment]::NewLine
$validResult = Get-StructuredReviewResult -Text $validReview -ReviewerBackend 'claude' -FallbackReason 'none'
if (-not $validResult.FindingsContractValid -or -not $validResult.ReviewSummaryContractValid) {
    throw "A valid structured review result did not preserve both contract-valid flags (decision=$($validResult.DecisionMatch.Success), score=$($validResult.ScoreMatch.Success), risk=$($validResult.RiskMatch.Success), findings=$($validResult.FindingsContractValid), summary=$($validResult.ReviewSummaryContractValid))."
}
$validCodexReviewJson = @'
{
  "decision": "PASS",
  "score": 4,
  "risk": "Standard",
  "findings": [{"severity": "P3", "text": "관련 없는 정리는 별도 PR로 나누는 편이 좋습니다."}],
  "review_summary": {
    "contract": { "result": "PASS", "text": "기존 계약과 출력 조건을 지킵니다." },
    "tests": { "result": "PASS", "text": "관련 회귀 검증이 동작을 확인합니다. CI used: CI-2-1" },
    "error_handling": { "result": "PASS", "text": "실패 경로를 기존과 같이 처리합니다." },
    "scope": { "result": "FAIL", "text": "변경 범위에 관련 없는 정리가 섞였습니다." },
    "security": { "result": "PASS", "text": "신뢰된 입력과 읽기 전용 경계를 유지합니다." },
    "score_rationale": "범위 항목 하나가 미흡해 네 점이며 P3 지적을 남겼습니다.",
    "conclusion": "현재 검토 근거에서 병합을 막을 결함은 확인되지 않았습니다."
  }
}
'@
$normalizedCodexReview = ConvertFrom-CodexReviewJson -Json $validCodexReviewJson
$codexJsonResult = Get-StructuredReviewResult -Text $normalizedCodexReview.Text -Summary $normalizedCodexReview.ReviewSummary -ReviewerBackend 'codex' -FallbackReason 'none'
if ($normalizedCodexReview.Text -notmatch '(?m)^scope: FAIL: ' -or $normalizedCodexReview.ReviewSummary.tests -notmatch 'CI used: CI-2-1') {
    throw 'Codex JSON rubric results were not normalized into PASS/FAIL summary lines.'
}
$legacyShapeJsonRejected = $false
try {
    $null = ConvertFrom-CodexReviewJson -Json ([regex]::Replace($validCodexReviewJson, '"contract": \{[^}]+\}', '"contract": "기존 계약과 출력 조건을 지킵니다."'))
} catch {
    $legacyShapeJsonRejected = $true
}
if (-not $legacyShapeJsonRejected) {
    throw 'A Codex rubric item without a PASS/FAIL result was accepted.'
}
if (-not $codexJsonResult.DecisionMatch.Success -or
    -not $codexJsonResult.ScoreMatch.Success -or
    -not $codexJsonResult.RiskMatch.Success -or
    -not $codexJsonResult.FindingsContractValid -or
    -not $codexJsonResult.ReviewSummaryContractValid) {
    throw 'A schema-shaped Codex JSON review did not pass the existing review contract checks.'
}
$invalidCodexJsonRejected = $false
try {
    $null = ConvertFrom-CodexReviewJson -Json '{"decision":'
} catch {
    $invalidCodexJsonRejected = $true
}
if (-not $invalidCodexJsonRejected) {
    throw 'Malformed Codex JSON was accepted as a structured review.'
}
$stringScoreJsonRejected = $false
try {
    $null = ConvertFrom-CodexReviewJson -Json $validCodexReviewJson.Replace('"score": 4', '"score": "4"')
} catch {
    $stringScoreJsonRejected = $true
}
if (-not $stringScoreJsonRejected) {
    throw 'A string score was accepted despite the integer score schema.'
}
$shortConclusionJson = [regex]::Replace($validCodexReviewJson, '"conclusion":\s*"[^"]+"', '"conclusion": "승인합니다."')
$shortConclusionJsonRejected = $false
try {
    $null = ConvertFrom-CodexReviewJson -Json $shortConclusionJson
} catch {
    $shortConclusionJsonRejected = $true
}
if (-not $shortConclusionJsonRejected) {
    throw 'A review conclusion shorter than the published contract was accepted.'
}
$passWithP1Json = $validCodexReviewJson.Replace('"severity": "P3"', '"severity": "P1"')
$passWithP1Text = ConvertFrom-CodexReviewJson -Json $passWithP1Json
$passWithP1Result = Get-StructuredReviewResult -Text $passWithP1Text.Text -Summary $passWithP1Text.ReviewSummary -ReviewerBackend 'codex' -FallbackReason 'none'
if ($passWithP1Result.FindingsContractValid) {
    throw 'A PASS Codex result containing a P1 finding was accepted.'
}
$splitDecisionReview = $validReview.Replace('decision: PASS', "decision:`nPASS")
$splitDecisionResult = Get-StructuredReviewResult -Text $splitDecisionReview -ReviewerBackend 'claude' -FallbackReason 'none'
if ($splitDecisionResult.DecisionMatch.Success) {
    throw 'A decision value split onto another line was accepted as a valid scalar field.'
}
$conflictingDecisionReview = $validReview.Replace('decision: PASS', "decision: MAYBE`ndecision: PASS")
$conflictingDecisionResult = Get-StructuredReviewResult -Text $conflictingDecisionReview -ReviewerBackend 'claude' -FallbackReason 'none'
if ($conflictingDecisionResult.DecisionMatch.Success) {
    throw 'Conflicting decision headers were accepted as a valid structured result.'
}
$unreferencedFindingReview = $validReview.Replace('- none', '- P2 — 보관 요구사항 문서의 링크 한 곳이 여전히 잘못된 경로를 가리킵니다.')
$unreferencedFindingResult = Get-StructuredReviewResult -Text $unreferencedFindingReview -ReviewerBackend 'claude' -FallbackReason 'none'
if (-not $unreferencedFindingResult.FindingsContractValid -or $unreferencedFindingResult.ReviewSummaryContractValid) {
    throw 'A P2 finding without a summary reference was not isolated as a summary contract failure.'
}
$malformedFindingsReview = $validReview.Replace('- none', '- informational finding')
$malformedFindingsResult = Get-StructuredReviewResult -Text $malformedFindingsReview -ReviewerBackend 'claude' -FallbackReason 'none'
if ($malformedFindingsResult.FindingsContractValid) {
    throw 'Malformed findings were marked contract-valid.'
}
$malformedSummaryReview = $validReview.Replace('- conclusion: 수정된 링크는 대상 문서를 가리키며 변경이 안전합니다.', '- conclusion: 수정된 링크는 대상 문서를 가리키며 변경이 안전합니다.' + [Environment]::NewLine + '- conclusion: 중복 결론')
$malformedSummaryResult = Get-StructuredReviewResult -Text $malformedSummaryReview -ReviewerBackend 'claude' -FallbackReason 'none'
if ($malformedSummaryResult.ReviewSummaryContractValid) {
    throw 'Malformed review_summary was marked contract-valid.'
}

if ((Get-ClaudeFallbackReason -Output 'ERROR: Claude subscription access is disabled.') -ne 'claude-subscription') {
    throw 'A Claude subscription outage was not classified for fallback.'
}
if ((Get-ClaudeFallbackReason -Output 'ERROR: Authentication failed because the credential expired.') -ne 'claude-auth') {
    throw 'A Claude authentication outage was not classified for fallback.'
}
if ((Get-ClaudeFallbackReason -Output 'JDSNACK RUNNER: tool timed out after 120 seconds (claude).' -ExitCode 124) -ne 'claude-unavailable') {
    throw 'A Claude execution outage was not classified for fallback.'
}
if ((Get-ClaudeFallbackReason -Output 'JDSNACK RUNNER: tool unavailable on PATH (claude).' -ExitCode 127) -ne 'claude-unavailable') {
    throw 'An unavailable Claude executable was not classified for fallback.'
}
if ((Get-ClaudeFallbackReason -Output 'review output mentions a timeout' -ExitCode 124) -ne 'claude-execution-failed') {
    throw 'An unclassified Claude process failure did not route to the Codex reviewer.'
}
if ((Get-ClaudeFallbackReason -Output 'review output mentions an unavailable executable' -ExitCode 127) -ne 'claude-execution-failed') {
    throw 'An unclassified Claude process failure did not route to the Codex reviewer.'
}
if ((Get-ClaudeFallbackReason -Output 'API ERROR: Claude rate limit exceeded.') -ne 'claude-quota') {
    throw 'An explicit Claude quota error was not classified for fallback.'
}
if ((Get-ClaudeFallbackReason -Output 'Claude exited with an internal review error.' -ExitCode 1) -ne 'claude-execution-failed') {
    throw 'An unclassified Claude runner failure was not routed to Codex fallback.'
}
if ((Get-ClaudeFallbackReason -Output '' -ExitCode 0 -HasStructuredResult $false) -ne 'claude-invalid-structured-result') {
    throw 'A missing Claude result was not routed to Codex fallback.'
}
$malformedReviewWithAvailabilityPhrase = "decision: NEEDS_HUMAN`nscore: 1/5`nrisk: Standard`nfindings:`n- P2 — the review timed out in a quoted example.`nreview_summary:`nnot a valid summary"
if ((Get-ClaudeFallbackReason -Output $malformedReviewWithAvailabilityPhrase -ExitCode 0 -HasStructuredResult $false) -ne 'claude-invalid-structured-result') {
    throw 'Malformed Claude output mentioning a timeout was not routed as an invalid result.'
}
$ioTempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('jdsnack-tool-stream-contract-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $ioTempRoot -Force | Out-Null
$ioFixturePath = Join-Path $ioTempRoot 'native-stream-fixture.ps1'
$ioOutputPath = Join-Path $ioTempRoot 'native-stream.stdout.log'
$ioErrorPath = Join-Path $ioTempRoot 'native-stream.stderr.log'
$utf8ReviewPath = Join-Path $ioTempRoot 'review-no-bom.md'
try {
$utf8ReviewText = "review_summary:`n- contract: PASS: 한글 검토 결과가 UTF-8로 유지됩니다."
[System.IO.File]::WriteAllText($utf8ReviewPath, $utf8ReviewText, [System.Text.UTF8Encoding]::new($false))
$decodedReviewText = Read-ToolOutput -Path $utf8ReviewPath
if ($decodedReviewText -cne $utf8ReviewText) {
    throw 'UTF-8 reviewer output without a BOM was not read without character corruption.'
}
@'
$utf8InputReader = New-Object System.IO.StreamReader([System.Console]::OpenStandardInput(), [System.Text.UTF8Encoding]::new($false, $true))
$receivedInput = $utf8InputReader.ReadToEnd()
if (-not $receivedInput.Contains('한글 검토 결과가 UTF-8로 유지됩니다')) {
    [System.Console]::Error.WriteLine('KOREAN INPUT WAS CORRUPTED')
    exit 17
}
[System.Console]::Out.WriteLine('review text mentions a timeout, but is standard output')
[System.Console]::Error.WriteLine('ERROR: Claude subscription access is disabled.')
'@ | Set-Content -LiteralPath $ioFixturePath -Encoding utf8
$nativePowerShell = if ($PSVersionTable.PSEdition -eq 'Desktop') { 'powershell.exe' } else { 'pwsh' }
$ioExitCode = Invoke-Tool -Name $nativePowerShell -Arguments @('-NoProfile', '-File', $ioFixturePath) -OutputPath $ioOutputPath -TimeoutSeconds 30 -InputPath $utf8ReviewPath -ErrorOutputPath $ioErrorPath
$ioStandardOutput = Get-Content -LiteralPath $ioOutputPath -Raw
$ioStandardError = Get-Content -LiteralPath $ioErrorPath -Raw
if ($ioExitCode -ne 0 -or
    $ioStandardOutput -notmatch 'standard output' -or
    $ioStandardError -notmatch 'ERROR: Claude subscription access is disabled' -or
    $ioStandardError -match 'KOREAN INPUT WAS CORRUPTED' -or
    $ioStandardError -match 'standard output') {
    throw "Invoke-Tool did not preserve separate stdout/stderr for fallback classification (exit=$ioExitCode, stdout=$ioStandardOutput, stderr=$ioStandardError)."
}
} finally {
    Remove-Item -LiteralPath $ioTempRoot -Recurse -Force -ErrorAction SilentlyContinue
}

$passCommentFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Get-ExistingPassComment'
    }, $true)
if ($null -eq $passCommentFunctionAst) {
    throw 'Get-ExistingPassComment function was not found.'
}
. ([scriptblock]::Create($passCommentFunctionAst.Extent.Text))
$publishPassCommentFunctionAst = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'Publish-PassComment'
    }, $true)
if ($null -eq $publishPassCommentFunctionAst) {
    throw 'Publish-PassComment function was not found.'
}
. ([scriptblock]::Create($publishPassCommentFunctionAst.Extent.Text))

$passCommentTempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('jdsnack-pass-comment-contract-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $passCommentTempRoot -Force | Out-Null
try {
    $script:fallbackRoot = $passCommentTempRoot
    $script:Repository = 'silverThunder09/jdsnack-agent-os-project'
    $script:PullRequestNumber = 220
    $script:passCommentFakeGhPath = Join-Path $passCommentTempRoot 'gh.ps1'
    $passCommentLog = Join-Path $passCommentTempRoot 'gh-commands.log'
    $passCommentFixture = Join-Path $passCommentTempRoot 'comments.json'
    @'
$arguments = @($args | ForEach-Object { [string]$_ })
Add-Content -LiteralPath $env:JDSNACK_PASS_GH_LOG -Value ($arguments -join '|')
if ($arguments.Count -ge 2 -and $arguments[0] -eq 'api' -and $arguments[1] -eq 'user') {
    Write-Output $env:JDSNACK_PASS_GH_LOGIN
    $global:LASTEXITCODE = 0
    return
}
if ($arguments.Count -gt 0 -and $arguments[-1] -match '^repos/.+/issues/\d+/comments$') {
    Get-Content -LiteralPath $env:JDSNACK_PASS_GH_COMMENTS -Raw
    $global:LASTEXITCODE = 0
    return
}
$global:LASTEXITCODE = 0
'@ | Set-Content -LiteralPath $script:passCommentFakeGhPath -Encoding utf8
    function Resolve-ToolPath {
        param([string]$Name)
        if ($Name -eq 'gh') {
            return $script:passCommentFakeGhPath
        }
        return $null
    }
    $env:JDSNACK_PASS_GH_LOG = $passCommentLog
    $env:JDSNACK_PASS_GH_LOGIN = 'silverThunder09'
    $env:JDSNACK_PASS_GH_COMMENTS = $passCommentFixture

    $headSha = 'abcdef0123456789'
    $riskAssessment = [pscustomobject]@{
        componentScores = [pscustomobject]@{ security = 10; performance = 10 }
        riskScore = 20
        riskBand = 'Light'
        reviewLabels = @('Security')
        autoMergePolicy = 'allowed-after-passing-review-and-required-checks'
        dryRun = $false
    }
    $reviewInputs = [pscustomobject]@{ RiskAssessment = $riskAssessment }
    $reviewResult = [pscustomobject]@{
        ReviewerBackend = 'claude'
        FallbackReason = 'none'
        DecisionLabel = 'PASS'
        ScoreLabel = '5/5'
        ReviewSummary = ''
        Findings = '- none'
    }
    $reviewSummaryLines = @(
        '- correctness: PASS: 코드 경로와 동작이 일치합니다.'
        '- contract: PASS: 기존 API 계약을 유지합니다.'
        '- tests: PASS: 변경 범위의 검증이 완료됐습니다.'
        '- security: PASS: 보안 경계를 바꾸지 않습니다.'
        '- maintainability: PASS: 책임이 명확하게 유지됩니다.'
        '- score rationale: 5/5: 모든 항목에 구체적인 근거가 있습니다.'
        '- conclusion: 변경은 검토 기준을 충족합니다.'
    )
    $reviewResult.ReviewSummary = $reviewSummaryLines[0] + "`r`n" + $reviewSummaryLines[1] + "`n" + $reviewSummaryLines[2] + "`r" + $reviewSummaryLines[3] + "`n" + $reviewSummaryLines[4] + "`r`n" + $reviewSummaryLines[5] + "`n" + $reviewSummaryLines[6]
    $reviewResult | Add-Member -NotePropertyName ReviewSummaryText -NotePropertyValue $reviewResult.ReviewSummary

    $matchingMarker = "<!-- jdsnack-review-result head:$headSha -->`n## JDSnack 리뷰 PASS"
    @(
        [pscustomobject]@{ id = 120; user = [pscustomobject]@{ login = 'another-user' }; body = $matchingMarker },
        [pscustomobject]@{ id = 121; user = [pscustomobject]@{ login = 'silverThunder09' }; body = '<!-- jdsnack-review-result head:older-head -->' },
        [pscustomobject]@{ id = 130; user = [pscustomobject]@{ login = 'silverThunder09' }; body = $matchingMarker },
        [pscustomobject]@{ id = 131; user = [pscustomobject]@{ login = 'silverThunder09' }; body = $matchingMarker }
    ) | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $passCommentFixture -Encoding utf8
    Publish-PassComment -Result $reviewResult -ReviewInputs $reviewInputs -BaseSha 'base-sha' -HeadSha $headSha
    $publishedCommentPath = Join-Path $passCommentTempRoot 'pass-comment-220.md'
    $publishedComment = [System.IO.File]::ReadAllText($publishedCommentPath, [System.Text.Encoding]::UTF8)
    if ($publishedComment.Contains("`r") -or -not $publishedComment.Contains("`n")) {
        throw 'Published PASS comment does not use canonical LF line endings.'
    }
    if ($publishedComment -notmatch 'correctness: PASS: 코드 경로와 동작이 일치합니다\.' -or
        $publishedComment -match 'PASS \?') {
        throw 'Published PASS comment did not preserve the canonical ASCII review-summary separator.'
    }
    $updateCommands = @(Get-Content -LiteralPath $passCommentLog)
    if (-not ($updateCommands | Where-Object { $_ -match 'api\|-X\|PATCH\|repos/silverThunder09/jdsnack-agent-os-project/issues/comments/131\|-F\|body=@' })) {
        throw 'A same-author PASS comment for the current head was not updated in place.'
    }
    if ($updateCommands | Where-Object { $_ -match '^pr\|comment\|' }) {
        throw 'An existing PASS comment generated a duplicate comment instead of an update.'
    }

    Clear-Content -LiteralPath $passCommentLog
    @(
        [pscustomobject]@{ id = 140; user = [pscustomobject]@{ login = 'another-user' }; body = $matchingMarker },
        [pscustomobject]@{ id = 141; user = [pscustomobject]@{ login = 'silverThunder09' }; body = '<!-- jdsnack-review-result head:older-head -->' }
    ) | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $passCommentFixture -Encoding utf8
    Publish-PassComment -Result $reviewResult -ReviewInputs $reviewInputs -BaseSha 'base-sha' -HeadSha $headSha
    $createCommands = @(Get-Content -LiteralPath $passCommentLog)
    if (-not ($createCommands | Where-Object { $_ -match '^pr\|comment\|220\|' })) {
        throw 'A new head without an owned PASS comment did not create a comment.'
    }
    if ($createCommands | Where-Object { $_ -match '\|-X\|PATCH\|' }) {
        throw 'A comment from another author or an older head was overwritten.'
    }

    # TC-04: exercise parsed backend results through the report and the mocked PASS publication.
    $verifiedCiEvidence = 'CI-2-1: Workflow CI | bash scripts/loop-worker-test.sh | Loop worker tests passed | success | https://github.com/fixture/repo/actions/runs/10/job/2'
    $claudeCitationReview = $validReview.Replace($validSummary[1], '- tests: PASS: 관련 회귀 검증이 동작을 확인합니다. CI used: CI-2-1')
    $claudeCitationResult = Get-StructuredReviewResult -Text $claudeCitationReview -ReviewerBackend 'claude' -FallbackReason 'none'
    if ($codexJsonResult.ReviewSummary.tests -notmatch 'CI used: CI-2-1' -or -not $claudeCitationResult.ReviewSummaryContractValid) {
        throw 'Parsed backend results did not preserve the citation fixture.'
    }
    $expectedCitation = 'CI used (reviewer citation): CI-2-1 Workflow CI | bash scripts/loop-worker-test.sh | Loop worker tests passed | success https://github.com/fixture/repo/actions/runs/10/job/2'
    foreach ($citationResult in @($codexJsonResult, $claudeCitationResult)) {
        $reportPath = Join-Path $passCommentTempRoot 'review-report.md'
        Write-ReviewReport -Result $citationResult -ReviewInputs $reviewInputs -ReportPath $reportPath -BaseSha 'base-sha' -HeadSha $headSha
        Publish-PassComment -Result $citationResult -ReviewInputs $reviewInputs -BaseSha 'base-sha' -HeadSha $headSha
        foreach ($outputPath in @($reportPath, $publishedCommentPath)) {
            $output = Get-Content -LiteralPath $outputPath -Raw -Encoding UTF8
            $evidenceLine = @($output -split '\r?\n' | Where-Object { $_ -clike '- evidence:*' })
            if ($evidenceLine.Count -ne 1 -or -not $evidenceLine[0].EndsWith($expectedCitation) -or $output -notmatch 'tests: PASS: .+CI used: CI-2-1') {
                throw "TC-04: $($citationResult.ReviewerBackend) citation or summary missing from $outputPath."
            }
        }
    }
} finally {
    Remove-Item -LiteralPath $passCommentTempRoot -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item Env:JDSNACK_PASS_GH_LOG -ErrorAction SilentlyContinue
    Remove-Item Env:JDSNACK_PASS_GH_LOGIN -ErrorAction SilentlyContinue
    Remove-Item Env:JDSNACK_PASS_GH_COMMENTS -ErrorAction SilentlyContinue
}

# ADR-046 (#589): previous review context for a re-review of the same PR.
foreach ($functionName in @('Get-ReviewFindingLines', 'Select-PreviousReview', 'New-PreviousReviewPromptBlock', 'Set-ReviewReportPassFromComment', 'Complete-ReviewDecision')) {
    $dependencyAst = $ast.Find({
            param($node)
            $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
            $node.Name -eq $functionName
        }, $true)
    if ($null -eq $dependencyAst) {
        throw "$functionName function was not found."
    }
    . ([scriptblock]::Create($dependencyAst.Extent.Text))
}
if ([regex]::Matches($fallbackSource, [regex]::Escape('$previousReviewBlock--- BEGIN PR DIFF ---')).Count -ne 2) {
    throw '#589: both review prompts must carry the previous review block before the PR diff.'
}
if ([regex]::Matches($fallbackSource, 'Report every P0-P2 problem you confirm in this one review; do not keep only the most important one\.').Count -ne 2) {
    throw '#589: both review prompts must ask for every P0-P2 finding at once.'
}
$reviewGateSource = [System.IO.File]::ReadAllText((Join-Path $Workspace '.agent-os/operations/pr-review-gate.md'), [System.Text.Encoding]::UTF8)
$decisionRules = Get-MarkdownSection -Path (Join-Path $Workspace '.agent-os/operations/pr-review-gate.md') -Heading '리뷰 결정'
if ($decisionRules -notmatch '한 번에 모두' -or $decisionRules -notmatch '이전 지적: 해결 N / 미해결 M' -or $decisionRules -notmatch 'ADR-046') {
    throw '#589/#588: the injected decision rules must state the all-at-once, re-review, and mergeable COMMENT rules.'
}

$currentHead = 'c' * 40
$previousHead = 'b' * 40
$olderHead = 'a' * 40
$previousReport = @"
# Review Result

- decision: COMMENT
- score: 3/5
- reviewed head SHA: $previousHead

## Findings

- P1 CI 인용 파서가 위조된 결과를 그대로 믿습니다.
- P2 집계 함수가 빈 목록에서 0 대신 오류를 냅니다.

## Summary

- tests: FAIL: 실패 경로 테스트가 없습니다.
"@
$reviewItems = @(
    [pscustomobject]@{ id = 1; user = [pscustomobject]@{ login = 'silverThunder09' }; submitted_at = '2026-12-20T00:00:00Z'; body = $previousReport.Replace($previousHead, $olderHead) }
    [pscustomobject]@{ id = 2; user = [pscustomobject]@{ login = 'silverThunder09' }; submitted_at = '2026-12-20T01:00:00Z'; body = $previousReport }
    [pscustomobject]@{ id = 3; user = [pscustomobject]@{ login = 'another-user' }; submitted_at = '2026-12-20T02:00:00Z'; body = $previousReport.Replace($previousHead, 'd' * 40) }
    [pscustomobject]@{ id = 4; user = [pscustomobject]@{ login = 'silverThunder09' }; updated_at = '2026-12-20T03:00:00Z'; body = "<!-- jdsnack-review-reuse head:$previousHead -->`n`n$($previousReport.Replace($previousHead, 'e' * 40))" }
    [pscustomobject]@{ id = 5; user = [pscustomobject]@{ login = 'silverThunder09' }; submitted_at = '2026-12-20T04:00:00Z'; body = "# Review Result`n`n- reviewed head SHA: $('f' * 40)`n`n## Findings`n`nStructured review findings were not returned." }
    [pscustomobject]@{ id = 6; user = [pscustomobject]@{ login = 'silverThunder09' }; submitted_at = '2026-12-20T05:00:00Z'; body = $previousReport.Replace($previousHead, $currentHead) }
)
$selectedPrevious = Select-PreviousReview -Items $reviewItems -Login 'silverthunder09' -HeadSha $currentHead
if ($null -eq $selectedPrevious -or $selectedPrevious.HeadSha -ne $previousHead -or $selectedPrevious.FindingLines.Count -ne 2) {
    throw '#589: the latest owned review of an earlier head with two findings was not selected.'
}
if ($null -ne (Select-PreviousReview -Items @($reviewItems[5]) -Login 'silverThunder09' -HeadSha $currentHead)) {
    throw '#589: a review of the current head was used as the previous review.'
}
$previousContext = [pscustomobject]@{
    HeadSha = $selectedPrevious.HeadSha
    Findings = $selectedPrevious.FindingLines -join "`n"
    FindingCount = $selectedPrevious.FindingLines.Count
    Changes = "diff --git a/scripts/a.ps1 b/scripts/a.ps1`n+fixed"
}
$previousBlock = New-PreviousReviewPromptBlock -PreviousReview $previousContext
if ($previousBlock -notmatch [regex]::Escape("previous review head SHA: $previousHead") -or
    $previousBlock -notmatch 'P1 CI 인용 파서' -or $previousBlock -notmatch 'P2 집계 함수' -or
    $previousBlock -notmatch 'BEGIN CHANGES SINCE PREVIOUS REVIEW' -or $previousBlock -notmatch '이전 지적: 해결 N / 미해결 M') {
    throw '#589: the re-review prompt block did not carry the previous head, both findings, and the changes since then.'
}
Write-Output "Previous review prompt block for two findings: $($previousBlock.Length) characters"
if ((New-PreviousReviewPromptBlock -PreviousReview $null) -ne '') {
    throw '#589: a first review must keep the prompt unchanged.'
}
if ((Get-PreviousFindingsLabel -PreviousReview $previousContext -Summary '- conclusion: 이전 지적: 해결 1 / 미해결 1, 남은 P2를 고쳐야 합니다.') -ne 'resolved 1 / unresolved 1' -or
    (Get-PreviousFindingsLabel -PreviousReview $previousContext -Summary '- conclusion: 다시 봤습니다.') -ne '2 previous; not reported' -or
    (Get-PreviousFindingsLabel -PreviousReview $null -Summary '') -ne 'none') {
    throw '#589: the previous findings report line was not derived from the conclusion.'
}

# ADR-046 (#588): COMMENT 4/5 with only P2/P3 findings merges like PASS.
$decisionTempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('jdsnack-mergeable-comment-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $decisionTempRoot -Force | Out-Null
try {
    & {
        $script:decisionCalls = [System.Collections.Generic.List[string]]::new()
        $script:requiredFailure = ''
        function Submit-Review { param([string]$Action, [string]$ReportPath) $script:decisionCalls.Add("review $Action"); return 0 }
        function Get-RequiredCheckFailure { param([switch]$AllowReviewCheckPending) return $script:requiredFailure }
        function Publish-ReviewLabels { param($ReviewInputs) $script:decisionCalls.Add('labels') }
        function Publish-PassComment { param($Result, $ReviewInputs, $BaseSha, $HeadSha) $script:decisionCalls.Add("pass-comment $($Result.DecisionLabel)") }
        function Add-StepSummary { param([string]$Text) }
        function Stop-NeedsHuman { param([string]$Reason) throw "needs-human: $Reason" }

        $commentSummary = @(
            '- contract: PASS: 계약 문서와 구현이 일치합니다.'
            '- tests: FAIL: 빈 목록 집계 테스트가 빠졌습니다.'
            '- error_handling: PASS: 실패 경로가 오류를 그대로 알립니다.'
            '- scope: PASS: 변경이 티켓 범위 안에 있습니다.'
            '- security: PASS: 보안 경계를 바꾸지 않습니다.'
            '- score rationale: 4/5: tests 항목에 P2 지적이 하나 남았습니다.'
            '- conclusion: 이전 지적: 해결 2 / 미해결 0, 남은 P2는 작은 집계 오류입니다.'
        )
        function New-DecisionFixture {
            param([string]$Findings)
            $text = (@('decision: COMMENT', 'score: 4/5', 'risk: Light', 'findings:', $Findings, 'review_summary:') + $commentSummary) -join "`n"
            $result = Get-StructuredReviewResult -Text $text -ReviewerBackend 'claude' -FallbackReason 'none'
            $reportPath = Join-Path $decisionTempRoot ('review-' + [guid]::NewGuid().ToString('N') + '.md')
            [System.IO.File]::WriteAllText($reportPath, "# Review Result`n`n- reviewer backend: claude`n- decision: COMMENT`n- score: 4/5`n`n## Findings`n`n$Findings`n", [System.Text.UTF8Encoding]::new($false))
            return [pscustomobject]@{ Result = $result; ReportPath = $reportPath }
        }
        $inputs = [pscustomobject]@{ RiskAssessment = [pscustomobject]@{ riskBand = 'Light' } }

        # P2 only and every required check passing: PASS path, no repair issue.
        $fixture = New-DecisionFixture -Findings '- P2 빈 목록 집계가 0 대신 오류를 냅니다.'
        if (-not $fixture.Result.FindingsContractValid -or -not $fixture.Result.ReviewSummaryContractValid) { throw "#588 fixture is not a valid structured review (findings=$($fixture.Result.FindingsContractValid), summary=$($fixture.Result.ReviewSummaryContractValid), decision=$($fixture.Result.DecisionMatch.Success))." }
        Complete-ReviewDecision -Result $fixture.Result -ReviewInputs $inputs -ReportPath $fixture.ReportPath -BaseSha ('a' * 40) -HeadSha ('b' * 40) -ProcessExitCode 0
        $report = [System.IO.File]::ReadAllText($fixture.ReportPath, [System.Text.Encoding]::UTF8)
        if ($report -notmatch '(?m)^- decision: PASS$' -or $report -match '(?m)^- decision: COMMENT' -or $report -notmatch '(?m)^- decision note: COMMENT 4/5 with only P2/P3') {
            throw '#588: COMMENT 4/5 with only P2 was not rewritten to PASS with a decision note.'
        }
        if (($script:decisionCalls -join ',') -ne 'labels,pass-comment PASS') {
            throw "#588: COMMENT 4/5 with only P2 did not take the PASS path: $($script:decisionCalls -join ',')"
        }
        $outcome = [regex]::Match($report, '(?im)^[ \t]*(?:-[ \t]*)?decision:[ \t]*(PASS|COMMENT|REQUEST_CHANGES|NEEDS_HUMAN)[ \t]*\r?$')
        if (-not $outcome.Success -or $outcome.Groups[1].Value -ne 'PASS') {
            throw '#588: the workflow outcome parser would not read the rewritten decision as PASS.'
        }

        # A P1 finding keeps the repair path.
        $script:decisionCalls.Clear()
        $fixture = New-DecisionFixture -Findings "- P1 저장 실패가 조용히 무시됩니다.`n- P2 빈 목록 집계가 0 대신 오류를 냅니다."
        Complete-ReviewDecision -Result $fixture.Result -ReviewInputs $inputs -ReportPath $fixture.ReportPath -BaseSha ('a' * 40) -HeadSha ('b' * 40) -ProcessExitCode 0
        $report = [System.IO.File]::ReadAllText($fixture.ReportPath, [System.Text.Encoding]::UTF8)
        if (($script:decisionCalls -join ',') -ne 'review --comment' -or $report -notmatch '(?m)^- decision: COMMENT$') {
            throw "#588: COMMENT 4/5 with a P1 left the repair path: $($script:decisionCalls -join ',')"
        }

        # A failing required check keeps the repair path.
        $script:decisionCalls.Clear()
        $script:requiredFailure = 'Required checks are not passing: Backend CI=fail'
        $fixture = New-DecisionFixture -Findings '- P2 빈 목록 집계가 0 대신 오류를 냅니다.'
        Complete-ReviewDecision -Result $fixture.Result -ReviewInputs $inputs -ReportPath $fixture.ReportPath -BaseSha ('a' * 40) -HeadSha ('b' * 40) -ProcessExitCode 0
        $report = [System.IO.File]::ReadAllText($fixture.ReportPath, [System.Text.Encoding]::UTF8)
        if (($script:decisionCalls -join ',') -ne 'review --comment' -or $report -notmatch '(?m)^- decision: COMMENT$') {
            throw "#588: COMMENT 4/5 with a failing required check took the merge path: $($script:decisionCalls -join ',')"
        }
        # The decision reads only this review, never the repair count, so the
        # same COMMENT 4/5 P2-only result after three repairs also takes the
        # PASS path and the rejection script (repair limit) is never reached.
        if ((Get-Command Complete-ReviewDecision).Parameters.Keys -match '(?i)repair|attempt') {
            throw '#588: the mergeable COMMENT rule must not depend on the repair count.'
        }
    }
} finally {
    Remove-Item -LiteralPath $decisionTempRoot -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Output 'Review backend fallback contract tests passed'
