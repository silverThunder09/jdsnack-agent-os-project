#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKFLOW="$ROOT_DIR/.github/workflows/codex-branch-review.yml"
CLAUDE_SKILL="$ROOT_DIR/.claude/skills/review-loop/SKILL.md"
AGENTS_SKILL="$ROOT_DIR/.agents/skills/review-loop/SKILL.md"

fail() {
    printf 'FAIL: %s\n' "$1" >&2
    exit 1
}

contract_failures=()

record_contract_failure() {
    contract_failures+=("$1")
}

assert_file_contains() {
    local file="$1"
    local expected="$2"
    local description="$3"

    if ! grep -Fq -- "$expected" "$file"; then
        record_contract_failure "$description: $expected ($file)"
    fi
}

report_contract_failures() {
    if ((${#contract_failures[@]} == 0)); then
        return 0
    fi

    printf 'FAIL: %d CI contract assertion(s) failed:\n' "${#contract_failures[@]}" >&2
    printf '  - %s\n' "${contract_failures[@]}" >&2
    return 1
}

test_contract_failure_aggregation() {
    contract_failures=()
    assert_file_contains '/dev/null' 'first missing contract' 'fixture'
    assert_file_contains '/dev/null' 'second missing contract' 'fixture'

    local report
    if report="$(report_contract_failures 2>&1)"; then
        fail 'CI contract diagnostics unexpectedly passed with missing contracts.'
    fi
    [[ "$report" == *'2 CI contract assertion(s) failed'* ]] \
        || fail 'CI contract diagnostics did not report the total missing assertion count.'
    [[ "$report" == *'first missing contract'* && "$report" == *'second missing contract'* ]] \
        || fail 'CI contract diagnostics did not include every missing assertion.'

    contract_failures=()
}

test_contract_failure_aggregation

pwsh -NoProfile -File "$ROOT_DIR/scripts/loop-review-reuse-test.ps1" -Workspace "$ROOT_DIR"

assert_contains() {
    assert_file_contains "$WORKFLOW" "$1" 'Codex branch review workflow contract is missing'
}

assert_not_contains() {
    local unexpected="$1"
    if grep -Fq -- "$unexpected" "$WORKFLOW"; then
        fail "신뢰되지 않은 PR 실행을 허용하는 계약이 있습니다: $unexpected"
    fi
}

assert_contains "  pull_request_target:"
assert_contains "    types: [auto_merge_enabled]"
assert_contains "  workflow_run:"
assert_contains "    workflows: [PR CI Router]"
assert_contains "    types: [completed]"
assert_contains "github.event.workflow_run.name == 'PR CI Router'"
assert_contains "github.event.workflow_run.conclusion == 'success'"
assert_contains "github.event.workflow_run.head_repository.full_name == github.repository"
assert_contains "startsWith(github.event.workflow_run.head_branch, 'codex/')"
assert_contains "  workflow_dispatch:"
assert_contains "      pr_number:"
assert_contains "        required: true"
assert_contains "        type: string"
assert_contains "permissions:"
assert_contains "      actions: read"
assert_contains "      checks: read"
assert_contains 'JDSNACK_CI_EVIDENCE_TOKEN: ${{ github.token }}'
assert_contains "concurrency:"
assert_contains "  group: jdsnack-review-pr-"
assert_contains "      contents: read"
assert_contains "      checks: read"
assert_contains "      pull-requests: write"
assert_contains "  queue_squash:"
assert_contains "  run_review:"
assert_contains "    needs: [run_review]"
assert_contains "    if: needs.run_review.result == 'success'"
assert_contains "      contents: write"
assert_contains "      pull-requests: write"
# Keep GitHub `${{ ... }}` expressions single-quoted so Bash does not expand them.
assert_contains '      pr_number: ${{ steps.resolve.outputs.pr_number }}'
assert_contains '      base_sha: ${{ steps.resolve.outputs.base_sha }}'
assert_contains '      head_sha: ${{ steps.resolve.outputs.head_sha }}'
assert_contains "uses: actions/upload-artifact@v4"
assert_contains "uses: actions/download-artifact@v4"
assert_contains "scripts/loop-review.ps1"
assert_contains "github.event_name == 'pull_request_target'"
assert_contains "github.event.pull_request.head.repo.full_name == github.repository"
assert_contains "github.event.pull_request.base.repo.full_name == github.repository"
assert_contains "github.event.pull_request.author_association"
assert_contains "uses: actions/checkout@v4"
assert_contains "Check out trusted review base"
assert_contains "ref: \${{ github.event_name == 'pull_request_target' && github.event.pull_request.base.sha || github.event.repository.default_branch }}"
assert_contains "fetch-depth: 0"
assert_contains "Resolve and fetch review target"
assert_contains "git fetch --no-tags origin"
assert_contains "refs/remotes/origin/review-base"
assert_contains "refs/remotes/origin/review-head"
assert_contains "REVIEW_BASE_SHA"
assert_contains "REVIEW_HEAD_SHA"
assert_contains "pullRequest.state -ne 'open'"
assert_contains "pullRequest.base.repo.full_name -ne \$env:REPOSITORY"
assert_contains "pullRequest.head.repo.full_name -ne \$env:REPOSITORY"
assert_contains "Review target SHA is invalid"
assert_not_contains "refs/pull/{0}/head"
assert_contains "shell: powershell"
assert_contains 'Join-Path $env:GITHUB_WORKSPACE'
assert_contains 'Run configured reviewer with Codex fallback'
assert_contains 'review_decision: ${{ steps.review_outcome.outputs.decision }}'
assert_contains 'review_score: ${{ steps.review_outcome.outputs.score }}'
assert_contains 'review_passed: ${{ steps.review_outcome.outputs.passed }}'
# COMMENT and scores below 4 must finish run_review successfully with the gate
# not passed, so file_rejection_issue hands the findings to the repair loop.
# loop-review.ps1 holds the Review and Approve steps in one file (ADR-045).
# The separation-of-duties checks below read each step's own part.
LOOP_REVIEW="$ROOT_DIR/scripts/loop-review.ps1"
[[ -f "$LOOP_REVIEW" ]] || fail "루프 리뷰 연결부가 없습니다: $LOOP_REVIEW"
LOOP_REVIEW_PARTS="$(mktemp -d)"
trap 'rm -rf "$LOOP_REVIEW_PARTS"' EXIT
awk '
  /^# --- Step Approve: functions/ { part = "approve" }
  /^# --- Steps / { part = "" }
  /^if \(\$Step -eq .Approve.\) \{/ { part = "approve" }
  /^# Step Review$/ { part = "" }
  part == "approve" { print > approve; next }
  { print > review }
' review="$LOOP_REVIEW_PARTS/review.ps1" approve="$LOOP_REVIEW_PARTS/approve.ps1" "$LOOP_REVIEW"
grep -Fq 'ghPath pr merge' "$LOOP_REVIEW_PARTS/approve.ps1" || fail 'Approve 단계 범위를 나누지 못했습니다.'
grep -Fq '$claudeBin = ' "$LOOP_REVIEW_PARTS/review.ps1" || fail 'Review 단계 범위를 나누지 못했습니다.'
FALLBACK_SCRIPT="$LOOP_REVIEW_PARTS/review.ps1"
grep -Fq "if (\$decision -eq 'COMMENT' -or (\$decision -ne 'NEEDS_HUMAN' -and \$score -lt 4)) {" "$FALLBACK_SCRIPT" \
    || fail 'COMMENT·4점 미만 리뷰가 반려 이슈로 이어지지 않습니다.'
if grep -Fq 'returned COMMENT; the review gate is not satisfied.' "$FALLBACK_SCRIPT"; then
    fail 'COMMENT 리뷰가 needs-human으로 멈추면 수정 루프가 끊깁니다.'
fi
assert_contains "(?:-[ \\t]*)?decision:"
assert_contains "(?:-[ \\t]*)?score:"
assert_contains "(?:[ \\t]*/[ \\t]*5)?"
assert_contains 'The successful review job did not export a valid structured outcome.'
assert_contains "REVIEW_PASSED -eq 'true'"
assert_contains 'Verify GitHub review identity'
assert_contains "gh api user --jq '.login'"
assert_contains 'github.repository_owner'
assert_contains '$actualLogin -ne $expectedLogin'
assert_contains 'throw "Review runner identity mismatch: expected $expectedLogin, got $actualLogin"'
assert_contains 'Run configured reviewer with Codex fallback'
assert_contains 'CLAUDE_BIN: claude'
assert_contains 'CODEX_BIN: codex'
assert_contains 'PR_NUMBER_INPUT: ${{ github.event.pull_request.number || inputs.pr_number ||'
assert_contains 'EVENT_HEAD_SHA: ${{ github.event.pull_request.head.sha || github.event.workflow_run.head_sha ||'
assert_contains 'EVENT_HEAD_REF: ${{ github.event.workflow_run.head_branch ||'
assert_contains 'commits/$headSha/pulls'
assert_contains '$_.head.sha -eq $headSha'
assert_contains '$_.author_association -in @('
assert_contains "'OWNER', 'MEMBER', 'COLLABORATOR'"
assert_contains 'scripts/loop-review.ps1'
assert_contains '-PullRequestNumber'
assert_contains '-BaseSha'
assert_contains '-HeadSha'
assert_contains '$pullRequestNumber = $env:PR_NUMBER'
assert_contains "-notmatch '^\\d+\$'"
assert_not_contains "\$pullRequestNumber = '\${{ github.event.pull_request.number || inputs.pr_number }}'"
assert_contains 'GH_TOKEN: ${{ github.token }}'
assert_not_contains 'claude --model sonnet --effort medium -p'
FALLBACK_SCRIPT="$LOOP_REVIEW_PARTS/review.ps1"
[[ -f "$FALLBACK_SCRIPT" ]] || fail "리뷰 backend fallback 스크립트가 없습니다: $FALLBACK_SCRIPT"
[[ -f "$ROOT_DIR/scripts/review-policy.json" ]] || fail "리뷰 정책 파일이 없습니다: scripts/review-policy.json"
[[ -f "$ROOT_DIR/scripts/review-risk.ps1" ]] || fail "결정론적 위험도 계산기가 없습니다: scripts/review-risk.ps1"
cmp -s "$ROOT_DIR/.agents/skills/review-loop/SKILL.md" "$ROOT_DIR/.claude/skills/review-loop/SKILL.md" \
  || fail 'Codex와 Claude review-loop skill 내용이 동기화되지 않았습니다.'
grep -Fq -- '현재 primary reviewer는 Claude입니다.' "$ROOT_DIR/.agents/skills/review-loop/SKILL.md" \
  || fail 'review-loop skill이 Claude 우선 리뷰 경로를 설명하지 않습니다.'
grep -Fq -- 'code-reviewer.md' "$ROOT_DIR/.agents/skills/review-loop/SKILL.md" \
  || fail 'review-loop skill이 루브릭 정본 문서를 가리키지 않습니다.'
grep -Fq -- 'PASS와 score 4 이상이면 review report를 artifact로 넘깁니다.' "$ROOT_DIR/.agents/skills/review-loop/SKILL.md" \
  || fail 'review-loop skill이 PASS 점수와 report artifact 조건을 설명하지 않습니다.'
[[ -f "$ROOT_DIR/.agent-os/operations/review-routing.md" ]] || fail "리뷰 라우팅 문서가 없습니다."
[[ -f "$ROOT_DIR/.agent-os/operations/branch-protection-provisioning.md" ]] || fail "branch protection provisioning 문서가 없습니다."
grep -Fq -- 'PowerShell-only fallback runtime was not selected when pwsh was unavailable.' "$ROOT_DIR/scripts/review-risk-test.ps1" \
  || fail '위험도 계약 테스트가 powershell.exe 대체 실행기를 검증하지 않습니다.'
grep -Fq -- 'required_pull_request_reviews' "$ROOT_DIR/.agent-os/operations/branch-protection-provisioning.md" || fail 'branch protection 문서가 required_pull_request_reviews를 설명하지 않습니다.'
grep -Fq -- 'branches/$BASE_BRANCH/protection' "$ROOT_DIR/.agent-os/operations/branch-protection-provisioning.md" || fail 'branch protection 문서가 live protection endpoint를 검증하지 않습니다.'
jq -e '
    .version == 1
    and .primaryReviewer == "claude"
    and .dryRun == false
    and .riskScore.weights.security == 30
    and .riskScore.weights.apiDbEnvironment == 20
    and .riskScore.weights.sizeScope == 15
    and .riskScore.weights.testGap == 15
    and .riskScore.weights.migration == 20
    and (.reviewRouting as $routing | (["Security", "Performance", "Test Coverage", "Architecture"] | all(.[]; ($routing[.] | type) == "array")))
' "$ROOT_DIR/scripts/review-policy.json" >/dev/null || fail 'review-policy.json의 위험도/라우팅 정책이 올바르지 않습니다.'
for fallback_contract in \
    'Get-ConfiguredClaudeReviewSettings' \
    "'--model', [string]\$claudeModelConfig.Model" \
    "'--effort', [string]\$claudeModelConfig.Effort" \
    "'codex'" \
    "'exec'" \
    "'--ephemeral'" \
    'Get-ConfiguredCodexReviewSettings' \
    'Get-ExactlyOneStructuredMatch' \
    'failed\s+to\s+authenticate' \
    'oauth\s+session\s+expired' \
    "'backends.json'" \
    "'review-fallback'" \
    "'--config', ('model_reasoning_effort=\"{0}\"' -f \$codexReviewEffort)" \
    "'--sandbox', 'read-only'" \
    "'--ignore-user-config'" \
    "'--config', 'web_search=\"disabled\"'" \
    "'--disable', 'shell_tool'" \
    "'--disable', 'apps'" \
    "'--disable', 'remote_plugin'" \
    "'--disable', 'multi_agent'" \
    "'--disable', 'memories'" \
    "'--disable', 'hooks'" \
    "'--disable', 'goals'" \
    "'--disable', 'browser_use'" \
    "'--disable', 'browser_use_external'" \
    "'--disable', 'browser_use_full_cdp_access'" \
    "'--disable', 'computer_use'" \
    "'--disable', 'plugins'" \
    "'--disable', 'skill_search'" \
    "'--disable', 'skill_mcp_dependency_install'" \
    "'--disable', 'code_mode_host'" \
    "'--disable', 'auth_elicitation'" \
    "'--skip-git-repo-check'" \
    '$null | & $ToolPath @ToolArguments' \
    'ConvertFrom-Json' \
    'Set-Location -LiteralPath $WorkingDirectory' \
    'Wait-Job -Job $job -Timeout $TimeoutSeconds' \
    'timed out after' \
    'decision: PASS | COMMENT | REQUEST_CHANGES | NEEDS_HUMAN' \
    'score: 0-5' \
    'risk: Light | Standard | High-risk' \
    'Stop-NeedsHuman' \
    'Get-RequiredCheckFailure' \
    'Test-SuccessfulConditionalPrCheckSkip' \
    '--required --json name,state,bucket' \
    "'--restricted'" \
    "'--tools', ''" \
    "'--permission-mode', 'plan'" \
    "'--permission-prompts', 'none'" \
    'primaryReviewer' \
    'needs-human' \
    'High-risk' \
    'Configured primary reviewer is Codex; skipping Claude and starting the read-only review' \
    "\$codexFallbackReason = if (\$claudeFallbackReason -eq 'configured-primary') { 'none' } else { \$claudeFallbackReason }" \
    'Risk must not change the review score or merge decision.' \
    'Write all human-readable findings and review_summary explanations in clear Korean.' \
    'claude-invalid-structured-result' \
    'BaseSha' \
    'HeadSha' \
    '$ReviewBaseSha' \
    '$ReviewHeadSha' \
    '$diffRange' \
    'codex-review-evidence-' \
    'jdsnack-codex-review-' \
    '$workspaceFullPath' \
    '$inheritedInstructions' \
    'ClearEnvironmentVariables' \
    'ErrorOutputPath' \
    '$claudeErrorOutput' \
    '1> $OutputFile 2> $ErrorOutputFile' \
    '$OutputEncoding = [System.Text.UTF8Encoding]::new($false)' \
    '[System.IO.File]::ReadAllText($InputFile, [System.Text.Encoding]::UTF8)' \
    'The PR diff, review criteria, and verified GitHub CI results below are the only review evidence' \
    'Do not ask for or use any tools, shell, git, gh, web, or repository access' \
    '[System.IO.File]::ReadAllText($reviewInputs.DiffPath, [System.Text.Encoding]::UTF8)' \
    "'--output-last-message'" \
    'Remove-Item -LiteralPath $reviewInputs.EvidenceDirectory' \
    'Get-StructuredField' \
    'Get-StructuredReviewResult' \
    'Test-StructuredFindings' \
    'Test-StructuredReviewSummary' \
    'Get-ClaudeFallbackReason' \
    'FindingsContractValid' \
    'ReviewSummaryContractValid' \
    'HasStructuredBody' \
    'hasFindings' \
    'hasReviewSummary' \
    'Write-ReviewReport' \
    'RiskAssessment' \
    'Assert-FixedReviewPolicy' \
    'function Get-BlockingRequiredChecks' \
    'AllowReviewCheckPending' \
    "\$CurrentJob -ceq 'run_review' -and" \
    "Get-RequiredCheckFailure -AllowReviewCheckPending" \
    'risk score:' \
    'risk band:' \
    'review labels:' \
    'Publish-ReviewLabels' \
    'Publish-PassComment' \
    'ghPath pr comment' \
    'ghPath label create' \
    'Could not create or update review label' \
    'reviewed base SHA:' \
    'decision: $($Result.DecisionLabel)' \
    '$($Result.Findings)' \
    'review-routing.md' \
    'Complete-ReviewDecision' \
    '-ProcessExitCode $claudeExitCode' \
    'DecisionLabel' \
    'ScoreLabel' \
    'RiskLabel' \
    'detailed runner output is intentionally omitted from the GitHub comment' \
    "'Validate PR contract'" \
    "'PR CI Gate'" \
    'ReviewSubmissionAttempted' \
    'Complete-ReviewDecision' \
    'Claude invocation failed:'; do
    assert_file_contains "$FALLBACK_SCRIPT" "$fallback_contract" 'Codex review fallback script contract is missing'
done
fallback_classifier_line="$(grep -nF -- 'function Get-ClaudeFallbackReason' "$FALLBACK_SCRIPT" | cut -d: -f1)"
structured_result_line="$(grep -nF -- '$claudeHasStructuredResult = $claudeResult.DecisionMatch.Success -and $claudeResult.ScoreMatch.Success -and $claudeResult.RiskMatch.Success -and $claudeResult.HasStructuredBody -and $claudeResult.FindingsContractValid -and $claudeResult.ReviewSummaryContractValid' "$FALLBACK_SCRIPT" | cut -d: -f1)"
claude_success_line="$(grep -nF -- '$claudeReviewSucceeded = ($claudeExitCode -eq 0) -and $claudeHasStructuredResult' "$FALLBACK_SCRIPT" | cut -d: -f1)"
primary_reviewer_line="$(grep -nF -- "if (\$reviewInputs.RiskAssessment.primaryReviewer -eq 'claude')" "$FALLBACK_SCRIPT" | cut -d: -f1)"
direct_codex_line="$(grep -nF -- 'Configured primary reviewer is Codex; skipping Claude and starting the read-only review' "$FALLBACK_SCRIPT" | cut -d: -f1)"
fallback_reason_line="$(grep -nF -- '-HasStructuredResult $claudeHasStructuredResult' "$FALLBACK_SCRIPT" | cut -d: -f1)"
codex_fallback_route_line="$(grep -nF -- 'Claude did not produce a usable structured review' "$FALLBACK_SCRIPT" | cut -d: -f1)"
[[ -n "$fallback_classifier_line" && -n "$structured_result_line" && -n "$claude_success_line" && -n "$primary_reviewer_line" && -n "$direct_codex_line" && -n "$fallback_reason_line" && -n "$codex_fallback_route_line" \
    && "$fallback_classifier_line" -lt "$primary_reviewer_line" \
    && "$primary_reviewer_line" -lt "$structured_result_line" \
    && "$structured_result_line" -lt "$claude_success_line" \
    && "$claude_success_line" -lt "$fallback_reason_line" ]] \
    || fail 'Codex must be the direct configured reviewer, and Claude missing/invalid results must route to Codex.'
grep -Fq -- 'Malformed Claude output mentioning a timeout was not routed as an invalid result.' "$ROOT_DIR/scripts/loop-review-review-test.ps1" \
    || fail 'malformed Claude review output fallback 회귀 테스트가 없습니다.'
grep -Fq -- 'Invoke-Tool did not preserve separate stdout/stderr for fallback classification' "$ROOT_DIR/scripts/loop-review-review-test.ps1" \
    || fail 'Claude CLI 표준 출력과 오류 출력 분리 계약 테스트가 없습니다.'
grep -Fq -- "return 'claude-invalid-structured-result'" "$FALLBACK_SCRIPT" \
    || fail 'Malformed or missing Claude structured output must route to Codex fallback.'
for check_json_parse in \
    'ConvertFrom-Json -InputObject $checksEnvelopeJson' \
    '$checks = @($checksEnvelope.checks)' \
    'ConvertFrom-Json -InputObject $allChecksEnvelopeJson' \
    '$allChecks = @($allChecksEnvelope.checks)'; do
    grep -Fq -- "$check_json_parse" "$FALLBACK_SCRIPT" \
        || fail "Codex review fallback must parse check JSON as an explicit input object: $check_json_parse"
done
if grep -Fq -- '$checksJson | ConvertFrom-Json' "$FALLBACK_SCRIPT" || grep -Fq -- '$allChecksJson | ConvertFrom-Json' "$FALLBACK_SCRIPT"; then
    fail 'PR check JSON arrays must not be piped into ConvertFrom-Json on Windows PowerShell.'
fi
pre_review_gate_line="$(grep -nF -- '$verifiedCiEvidence = Get-VerifiedReviewCiEvidence' "$FALLBACK_SCRIPT" | cut -d: -f1)"
reviewer_start_line="$(grep -nF -- '$claudeBin = ' "$FALLBACK_SCRIPT" | cut -d: -f1)"
[[ -n "$pre_review_gate_line" && -n "$reviewer_start_line" && "$pre_review_gate_line" -lt "$reviewer_start_line" ]] \
    || fail 'Codex/Claude review must not start before required CI and PR gates pass.'
if grep -Fq -- '--ignore-rules' "$FALLBACK_SCRIPT"; then
    fail 'Codex fallback must not bypass repository rules.'
fi
if grep -Fq -- "(Join-Path \$ReviewWorkspace 'AGENTS.md')" "$FALLBACK_SCRIPT" || grep -Fq -- '## $contextPath' "$FALLBACK_SCRIPT"; then
    fail 'Codex review evidence must not include inherited repository instructions or local file paths.'
fi
if grep -Fq -- '--approve' "$FALLBACK_SCRIPT" || grep -Fq -- 'ghPath pr merge' "$FALLBACK_SCRIPT"; then
    fail 'The review job must defer approval and merge to the dependent approval job.'
fi
if [[ "$(grep -Fc -- "Submit-Review '--request-changes'" "$FALLBACK_SCRIPT")" -ne 1 ]]; then
    fail 'REQUEST_CHANGES must have exactly one GitHub review submission site.'
fi
if grep -Fq -- "-replace '\s+' ' '" "$FALLBACK_SCRIPT" || grep -Fq -- 'MaximumCharacters = 2000' "$FALLBACK_SCRIPT"; then
    fail 'Structured findings must retain all lines and content.'
fi
grep -Fq -- '$summaryLines.Count -ne 7' "$FALLBACK_SCRIPT" || fail 'review_summary는 정확히 7개의 구조화 줄만 허용해야 합니다.'
grep -Fq -- '$rubricMatches.Count -ne 1' "$FALLBACK_SCRIPT" || fail 'review_summary rubric 중복을 차단하지 않습니다.'
grep -Fq -- "summarySeparatorPattern = '(?:\\u2014|:)'" "$FALLBACK_SCRIPT" || fail 'review_summary must accept only the current and transition separators.'
grep -Fq -- '(PASS|FAIL)\s*$summarySeparatorPattern\s+.{10,}$' "$FALLBACK_SCRIPT" || fail 'review_summary rubric은 지원하는 구분자로 PASS·FAIL을 제한해야 합니다.'
grep -Fq -- 'if ($passCount -ne $Score)' "$FALLBACK_SCRIPT" || fail 'review_summary 점수는 PASS rubric 개수와 같아야 합니다.'
grep -Fq -- 'score rationale:\s+$($Score)/5\s*$summarySeparatorPattern\s+.{10,}$' "$FALLBACK_SCRIPT" || fail 'review_summary 점수 설명도 지원하는 구분자로 제한해야 합니다.'
grep -Fq -- '"<rubric>: PASS: ..."' "$FALLBACK_SCRIPT" || fail 'trusted review prompt는 ASCII colon 구분자를 요청해야 합니다.'
grep -Fq -- '"score rationale: <reported score>/5: ..."' "$FALLBACK_SCRIPT" || fail 'trusted score prompt는 ASCII colon 구분자를 요청해야 합니다.'
grep -Fq -- '$conclusionMatches.Count -ne 1' "$FALLBACK_SCRIPT" || fail 'review_summary conclusion 중복을 차단하지 않습니다.'
grep -Fq -- '-Findings $findings' "$FALLBACK_SCRIPT" || fail 'review_summary 검증에 구조화 findings가 전달되지 않습니다.'
grep -Fq -- 'When findings contain P2 or P3 items, mention every present severity in the score rationale or conclusion.' "$FALLBACK_SCRIPT" || fail 'review prompt가 P2/P3 finding의 summary 참조를 요구하지 않습니다.'
grep -Fq -- 'A P2 finding without a summary reference was not isolated as a summary contract failure.' "$ROOT_DIR/scripts/loop-review-review-test.ps1" || fail 'P2 finding과 summary 불일치 회귀 테스트가 없습니다.'
grep -Fq -- 'api --paginate --slurp $commentsEndpoint' "$FALLBACK_SCRIPT" || fail 'PASS 댓글 중복 방지를 위해 모든 PR 댓글을 조회하지 않습니다.'
if grep -Fq -- 'api --paginate --slurp --jq' "$FALLBACK_SCRIPT"; then
    fail 'gh api --slurp와 --jq를 함께 사용하면 GitHub CLI가 댓글 조회를 거부합니다.'
fi
grep -Fq -- 'Get-PaginatedJsonItems -Json $commentsJson' "$FALLBACK_SCRIPT" || fail '페이지 단위 PR 댓글 JSON을 PowerShell에서 평탄화하지 않습니다.'
grep -Fq -- 'Get-ExistingPassComment -Comments $existingComments -Login $reviewLogin -HeadSha $HeadSha' "$FALLBACK_SCRIPT" || fail 'PASS 댓글 조회가 작성자와 현재 head SHA에 결합되지 않습니다.'
grep -Fq -- 'api -X PATCH "repos/$Repository/issues/comments/$($existingComment.id)" -F "body=@$commentPath"' "$FALLBACK_SCRIPT" || fail '기존 PASS 댓글을 갱신하는 경로가 없습니다.'
grep -Fq -- 'same-author PASS comment for the current head was not updated in place.' "$ROOT_DIR/scripts/loop-review-review-test.ps1" || fail '동일 head의 PASS 댓글 갱신 회귀 테스트가 없습니다.'
grep -Fq -- '$claudeResult.FindingsContractValid' "$FALLBACK_SCRIPT" || fail 'Claude 구조화 findings 계약이 fallback 판단에 반영되지 않습니다.'
grep -Fq -- '$claudeResult.ReviewSummaryContractValid' "$FALLBACK_SCRIPT" || fail 'Claude 구조화 summary 계약이 fallback 판단에 반영되지 않습니다.'
APPROVAL_SCRIPT="$LOOP_REVIEW_PARTS/approve.ps1"
[[ -f "$APPROVAL_SCRIPT" ]] || fail "분리된 승인 게이트 스크립트가 없습니다: $APPROVAL_SCRIPT"
for approval_regression in \
    'paginated-changes-requested' \
    'same-timestamp-conflict' \
    'stale-current-head' \
    'case-variant-same-user'; do
    grep -Fq -- "'$approval_regression'" "$ROOT_DIR/scripts/loop-review-approve-test.ps1" \
        || fail "승인 계약 회귀 테스트가 누락되었습니다: $approval_regression"
done
for approval_contract in \
    'Assert-ReviewedPullRequestIsCurrent' \
    'Assert-FixedApprovalPolicy' \
    'Review policy dryRun must be false to enable score-based auto-merge.' \
    'expectedWeights' \
    'expectedBands' \
    "'Validate PR contract'" \
    "'PR CI Gate'" \
    "'review'" \
    'Required checks are not passing' \
    'The review report must have a PASS result with score 4 or higher.' \
    'The review report must include deterministic risk score, risk band, and labels.' \
    'review-risk.ps1' \
    'Get-CurrentHeadApprovers' \
    'Test-EligibleHumanApprover' \
    'Get-HumanApprovalSummary' \
    'Assert-RequiredChecksMatchBranchProtection' \
    'Get-CanonicalReviewChecks' \
    "[string]\$_.name -ceq 'review'" \
    "reportedBucket -cne 'pass'" \
    'Branch-required check' \
    'Test-ReviewLabelsMatchAssessment' \
    "'review labels'" \
    'Assert-NoUnresolvedChangeRequests' \
    'api' \
    'graphql' \
    'reviews(first: 100, after: $cursor)' \
    'pageInfo { hasNextPage endCursor }' \
    'hasNextPage' \
    'endCursor' \
    'Human review pagination did not provide a deterministic next cursor.' \
    'createdAt' \
    'Human review data is missing a submittedAt and createdAt timestamp' \
    'conflicting states or commits at the same timestamp' \
    'Timestamp = $reviewTimestamp' \
    'CommitOid = [string]$review.commit.oid' \
    'Get-CurrentHeadApprovers -LatestByLogin $eligibleLatestByLogin -ExpectedHeadSha $ExpectedHeadSha' \
    'collaborators/$encodedLogin/permission' \
    "@('admin', 'maintain', 'push', 'write')" \
    '$latest.State -eq '\''APPROVED'\'' -and $latest.CommitOid -eq $ExpectedHeadSha' \
    '$latestChangeRequestEventByLogin[$reviewEvent.Login] = $reviewEvent' \
    'COMMENTED, PENDING, and approvals on stale commits do not resolve it.' \
    'Get-BranchProtectionApprovalRequirement' \
    'required_status_checks' \
    'RequiredCheckContexts' \
    'Branch protection required check set does not match gh pr checks --required' \
    'required_approving_review_count' \
    'effectiveMinimumApprovals' \
    'DismissStaleReviews' \
    'dismiss_stale_reviews' \
    'does not dismiss stale pull request reviews' \
    'ExpectedHeadSha' \
    'commit.oid' \
    'reviewState' \
    "authorAssociation -eq 'MANNEQUIN'" \
    'CONTRIBUTOR' \
    'authorAssociation' \
    'review.id' \
    'review.databaseId' \
    'CompareOrdinal' \
    'ReviewId' \
    'riskMatch.Groups[1].Value -ne [string]$riskAssessment.riskBand' \
    'The normalized review risk label does not match the deterministic label.' \
    'minimumApprovals' \
    'autoMergePolicy' \
    ' --match-head-commit $HeadSha' \
    'pulls/$PullRequestNumber/update-branch' \
    "'--json', 'name,state,bucket,link'" \
    'Test-CurrentRunReviewCheck' \
    "[string]\$Check.state -cne 'SUCCESS'" \
    "[string]\$Check.bucket -cne 'pass'" \
    "[string]\$ReviewCheckRun.conclusion -cne 'success'" \
    'ConvertFrom-Json -InputObject $checksEnvelopeJson' \
    '$checks = @($checksEnvelope.checks)' \
    'return ,$checks'; do
    grep -Fq -- "$approval_contract" "$APPROVAL_SCRIPT" \
        || fail "분리된 승인 게이트에 다음 계약이 없습니다: $approval_contract"
done
grep -Fq -- "currentJobCheckPending = \$currentJobCheck -and [string]\$_.bucket -ceq 'pending'" "$FALLBACK_SCRIPT" \
    || fail 'The reviewer must exempt its own check only while it is pending.'
grep -Fq -- "[string]\$_.bucket -cne 'pass'" "$FALLBACK_SCRIPT" \
    || fail 'Only the canonical pass bucket may satisfy the reviewer precheck.'
grep -Fq -- 'Get-PrGateFailure -Checks $allChecks' "$FALLBACK_SCRIPT" \
    || fail 'Reviewer precheck must validate the exact required PR gate names.'
grep -Fq -- '[string]$_.name -ceq $gateName' "$FALLBACK_SCRIPT" \
    || fail 'Reviewer precheck must compare required PR gate names case-sensitively.'
grep -Fq -- 'REVIEW_JOB_RESULT: ${{ needs.run_review.result }}' "$ROOT_DIR/.github/workflows/codex-branch-review.yml" \
    || fail '승인 job에 상위 review job의 검증된 결과가 전달되지 않습니다.'
grep -Fq -- '-ReviewJobResult $env:REVIEW_JOB_RESULT' "$ROOT_DIR/.github/workflows/codex-branch-review.yml" \
    || fail '승인 게이트가 상위 review job 결과를 사용하지 않습니다.'
grep -Fq -- "State = 'DISMISSED'" "$ROOT_DIR/scripts/loop-review-approve-test.ps1" \
    || fail '승인 계약 테스트가 dismissed review state를 검증하지 않습니다.'
grep -Fq -- "Scenario = 'stale-changes-requested-commented'" "$ROOT_DIR/scripts/loop-review-approve-test.ps1" \
    || fail '승인 계약 테스트가 후속 COMMENTED 뒤에도 stale change request를 차단하지 않습니다.'
grep -Fq -- "Scenario = 'stale-changes-requested-dismissed'" "$ROOT_DIR/scripts/loop-review-approve-test.ps1" \
    || fail '승인 계약 테스트가 change request 명시적 dismissal 해제를 검증하지 않습니다.'
grep -Fq -- 'Get-BranchProtectionApprovalRequirement -BaseBranch' "$ROOT_DIR/scripts/loop-review-approve-test.ps1" \
    || fail '승인 계약 테스트가 branch protection live 검증 경로를 실행하지 않습니다.'
grep -Fq -- 'Assert-FixedApprovalPolicy -ReviewPolicy' "$ROOT_DIR/scripts/loop-review-approve-test.ps1" \
    || fail '승인 계약 테스트가 고정 리뷰 정책 검증 경로를 실행하지 않습니다.'
grep -Fq -- 'JDSNACK_FAKE_REVIEWER_PERMISSION' "$ROOT_DIR/scripts/loop-review-approve-test.ps1" \
    || fail '승인 계약 테스트가 reviewer repository permission 경로를 실행하지 않습니다.'
grep -Fq -- 'JDSNACK_FAKE_STATUS_CHECKS' "$ROOT_DIR/scripts/loop-review-approve-test.ps1" \
    || fail '승인 계약 테스트가 branch protection required check 경로를 실행하지 않습니다.'
if grep -Fq -- "if (\$reviewState -ieq 'DISMISSED')" "$APPROVAL_SCRIPT"; then
    fail 'Dismissed human reviews must remain in latest-state selection so they revoke earlier approvals.'
fi
unresolved_changes_line="$(grep -nF -- 'Assert-NoUnresolvedChangeRequests -ApprovalSummary $approvalSummary' "$APPROVAL_SCRIPT" | cut -d: -f1)"
merge_command_line="$(grep -nF -- '$mergeResult = Merge-ReviewedHead -MergeState $mergeState' "$APPROVAL_SCRIPT" | cut -d: -f1)"
[[ -n "$unresolved_changes_line" && -n "$merge_command_line" && "$unresolved_changes_line" -lt "$merge_command_line" ]] \
    || fail 'Unresolved change requests must be rejected before the Squash merge.'
RISK_SCRIPT="$ROOT_DIR/scripts/review-risk.ps1"
grep -Fq -- 'expectedScoringPathPatterns' "$RISK_SCRIPT" || fail '위험도 계산기가 source/test scoring path patterns를 고정하지 않습니다.'
grep -Fq -- 'Review policy dryRun must be false to enable score-based auto-merge.' "$RISK_SCRIPT" || fail '위험도 계산기가 dryRun=false 정책을 고정하지 않습니다.'
grep -Fq -- 'scripts/.*-test' "$ROOT_DIR/scripts/review-policy.json" || fail 'PowerShell test path가 위험도 정책에 포함되지 않았습니다.'
grep -Fq -- 'ChangesRequested' "$APPROVAL_SCRIPT" || fail '승인 게이트가 unresolved change request를 차단하지 않습니다.'
approval_summary_line="$(grep -nF -- '$approvalSummary = Get-HumanApprovalSummary' "$APPROVAL_SCRIPT" | head -n 1 | cut -d: -f1)"
[[ -n "$approval_summary_line" ]] \
    || fail '승인 게이트가 미해결 변경요청 및 GitHub branch protection 승인을 검증하지 않습니다.'
if grep -Fq -- '--admin' "$APPROVAL_SCRIPT"; then
    fail '분리된 승인 게이트는 관리자 우회 머지를 포함하면 안 됩니다.'
fi
if grep -Eq -- 'pr merge .*--auto' "$APPROVAL_SCRIPT"; then
    fail '자동 머지 예약은 리뷰하지 않은 새 커밋을 머지할 수 있어 쓰지 않습니다(ADR-054).'
fi
if ! grep -Fq -- 'pr merge' "$APPROVAL_SCRIPT"; then
    fail 'PASS와 필수 게이트 통과 후 리뷰한 커밋을 Squash 머지하는 경로가 없습니다.'
fi
if grep -Fq -- 'pulls/$PullRequestNumber/reviews' "$APPROVAL_SCRIPT" || grep -Fq -- "event = 'APPROVE'" "$APPROVAL_SCRIPT"; then
    fail '저장소 소유자가 자기 PR에 별도 GitHub APPROVE 리뷰를 제출하도록 요구하지 않습니다.'
fi
assert_not_contains '--dangerously-skip-permissions'
for unsafe_report_contract in \
    '- decision: $($decisionMatch.Value)' \
    '- score: $($scoreMatch.Value)' \
    '- risk: $($riskMatch.Value)' \
    '- evidence: $($reviewInputs.DiffPath), $($reviewInputs.CriteriaPath)' \
    '## Codex report'; do
    if grep -Fq -- "$unsafe_report_contract" "$FALLBACK_SCRIPT"; then
        fail "Codex 리뷰 댓글에 원시 출력 또는 임시 경로를 포함하는 포맷이 남아 있습니다: $unsafe_report_contract"
    fi
done
if grep -Fq -- '--admin' "$FALLBACK_SCRIPT"; then
    fail 'Codex review fallback은 관리자 우회 머지를 포함하면 안 됩니다.'
fi
[[ -f "$CLAUDE_SKILL" ]] || fail "저장소의 Claude review-loop 스킬 파일이 없습니다: $CLAUDE_SKILL"
[[ -f "$AGENTS_SKILL" ]] || fail "저장소의 .agents review-loop 스킬 파일이 없습니다: $AGENTS_SKILL"
diff -u <(sed 's/\r$//' "$CLAUDE_SKILL") <(sed 's/\r$//' "$AGENTS_SKILL") >/dev/null || fail ".claude와 .agents의 review-loop 스킬이 서로 다릅니다."
for skill_contract in \
    'bash scripts/pr-contract-test.sh <N>' \
    '현재 primary reviewer는 Claude입니다.' \
    'PASS와 score 4 이상이면 review report를 artifact로 넘깁니다.' \
    'REQUEST_CHANGES는 GitHub review로 한 번 제출합니다.' \
    'COMMENT, NEEDS_HUMAN, score 4 미만은 정식 comment review를 남기고 자동 병합을 중단합니다.' \
    '위험도는 라벨일 뿐 PASS 기준이나 승인 수를 바꾸지 않습니다.' \
    'approval job은 report와 최신 PR이 리뷰한 base/head SHA, Validate PR contract' \
    'PR head에 게시된 review check' \
    '위험도 구간별 추가 사람 승인은 요구하지 않습니다.' \
    '리뷰한 커밋을 Squash 머지합니다.' \
    'gh pr view의 state가 MERGED이고 mergedAt이 있을 때만 완료로 보고합니다.' \
    'needs-human으로 멈춥니다.' \
    '현재 실행의 review check도 GitHub가 SUCCESS/pass로 완료한 경우에만 인정하며' \
    'check-run의 `head_sha`·`external_id`가 현재 PR head와 일치하는지 확인합니다.' \
    'Claude는 기본 PR 리뷰와 Codex 한도 시 폴백'; do
    assert_file_contains "$CLAUDE_SKILL" "$skill_contract" 'review-loop skill contract is missing'
done
if grep -Fq -- 'gh pr review <N> --approve' "$CLAUDE_SKILL" || grep -Fq -- 'gh pr merge <N>' "$CLAUDE_SKILL"; then
    fail 'The review skill must defer automatic approval to its gated dependent job.'
fi
assert_not_contains "shell: bash"
assert_not_contains "  push:"
assert_not_contains "github.event_name == 'push'"
assert_not_contains 'Join-Path $env:USERPROFILE'

for review_check_contract in \
    '  publish_review_check:' \
    'needs: [run_review]' \
    'checks: write' \
    'head_sha = $env:REVIEW_HEAD_SHA' \
    'external_id = $externalId' \
    'name = '\''review'\''' \
    'needs: [run_review, publish_review_check]' \
    "if: needs.run_review.result == 'success' && needs.publish_review_check.result == 'success'"; do
    assert_file_contains "$ROOT_DIR/.github/workflows/codex-branch-review.yml" "$review_check_contract" 'PR head review-check publisher contract is missing'
done
for review_reuse_contract in \
    'PREVIOUS_REVIEW_RUN_ID: ${{ steps.reuse.outputs.previous_run_id }}' \
    'PREVIOUS_REVIEW_RUN_ATTEMPT: ${{ steps.reuse.outputs.previous_run_attempt }}' \
    'name: review-provenance-${{ github.run_id }}-${{ github.run_attempt }}' \
    'overwrite: true'; do
    assert_file_contains "$ROOT_DIR/.github/workflows/codex-branch-review.yml" "$review_reuse_contract" 'Review reuse provenance or retry artifact contract is missing'
done
for real_e2e_contract in \
    '  real_url_e2e:' \
    "needs: [run_review, publish_review_check, real_url_e2e]" \
    "needs.real_url_e2e.result == 'success'" \
    'bash scripts/real-url-e2e.sh' \
    'JDSNACK_REAL_E2E_ENV_FILE: ${{ vars.JDSNACK_REAL_E2E_ENV_FILE }}' \
    "steps.head.outputs.runtime_changed == 'true'" \
    'git worktree remove --force $env:E2E_WORKTREE'; do
    assert_file_contains "$ROOT_DIR/.github/workflows/codex-branch-review.yml" "$real_e2e_contract" 'Real URL e2e gate before Squash merge is missing'
done
# #556: self-hosted review/e2e jobs must not inherit the runner host's production DB URL,
# otherwise `./gradlew test` enables PostgresMigrationTest against production Neon.
for db_isolated_job in run_review real_url_e2e; do
    if ! awk -v job="  ${db_isolated_job}:" '
        $0 == job { in_job = 1; next }
        in_job && /^  [A-Za-z_]+:$/ { exit }
        in_job && $0 == "      JDSNACK_DB_URL: '"''"'" { found = 1 }
        END { exit found ? 0 : 1 }
    ' "$ROOT_DIR/.github/workflows/codex-branch-review.yml"; then
        record_contract_failure "Self-hosted job $db_isolated_job must blank JDSNACK_DB_URL so tests never reach the production DB"
    fi
done
grep -Fq -- 'Get-ReviewCheckRunsForHead -ExpectedHeadSha $HeadSha' "$ROOT_DIR/scripts/loop-review.ps1" \
    || fail 'Approval must verify review check metadata on the exact current PR head SHA.'
grep -Fq -- 'ReviewCheckRun.head_sha' "$ROOT_DIR/scripts/loop-review.ps1" \
    || fail 'Approval must compare the review check run head SHA with the current PR head.'
grep -Fq -- 'approval job은 check-run의 `head_sha`·`external_id`와 PR check 목록의 URL을 대조하고' "$ROOT_DIR/.agent-os/operations/review-backend-fallback.md" \
    || fail 'Review operations documentation must describe current-head and current-run check verification.'
if grep -Fq -- 'Verify Claude review skill' "$ROOT_DIR/.github/workflows/codex-branch-review.yml"; then
    fail 'Codex-primary workflow must not require the unused Claude review skill.'
fi
if grep -Eq '^  review:$' "$ROOT_DIR/.github/workflows/codex-branch-review.yml"; then
    fail 'The reviewer job must not share the required review check name with the PR-head check publisher.'
fi

report_contract_failures || exit 1
printf 'Codex branch review workflow contract passed\n'
