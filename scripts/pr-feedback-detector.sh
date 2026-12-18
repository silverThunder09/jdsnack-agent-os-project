#!/usr/bin/env bash
set -euo pipefail

readonly ACTIONABLE_EXIT=10
readonly NEEDS_HUMAN_EXIT=20
readonly DEFAULT_DIFF_LIMIT=1000

GH_BIN="${GH_BIN:-gh}"
JQ_BIN="${JQ_BIN:-jq}"
REPO="${GH_REPO:-}"
BRANCH="${PR_FEEDBACK_BRANCH:-}"
DIFF_LIMIT="${PR_DIFF_LIMIT:-$DEFAULT_DIFF_LIMIT}"
DIFF_LIMIT_SOURCE="environment"
ALERT_SCRIPT="${NEEDS_HUMAN_ALERT_SCRIPT:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/notify-needs-human.sh}"
ALERT_URL=""
# Required checks published by the model review. They are review results, not
# CI, so the CI rejection path ignores them and they never reset the CI streak.
REVIEW_CHECK_NAMES="${JDSNACK_REVIEW_CHECK_NAMES:-review}"
CI_STATE="null"

usage() {
    cat <<'USAGE'
Usage: scripts/pr-feedback-detector.sh [--repo OWNER/REPO] [--branch codex/...] [--diff-limit N]

Checks one time for actionable feedback on a Codex branch.
Exit codes:
  0  no actionable feedback
  10 actionable PR/CI/review feedback found
  20 detector cannot determine state and needs a human
  2  invalid command-line arguments
USAGE
}

emit_no_action() {
    "$JQ_BIN" -n \
        --arg branch "$BRANCH" \
        --arg repo "$REPO" \
        --argjson ci "$CI_STATE" \
        '{status: "no_action", branch: $branch, repository: $repo, event_key: null, ci: $ci}'
    exit 0
}

emit_needs_human() {
    local reason="$1"
    local details="${2:-}"
    if [ -x "$ALERT_SCRIPT" ]; then
        local alert_args=(
            --source pr-feedback-detector
            --repository "$REPO"
            --branch "$BRANCH"
            --reason "$reason"
            --event-key "needs-human:${REPO:-unknown}:${BRANCH:-unknown}:$reason"
        )
        if [ -n "$ALERT_URL" ]; then
            alert_args+=(--url "$ALERT_URL")
        fi
        "$ALERT_SCRIPT" "${alert_args[@]}" >/dev/null 2>&1 || true
    fi
    if command -v "$JQ_BIN" >/dev/null 2>&1; then
        "$JQ_BIN" -n \
            --arg branch "$BRANCH" \
            --arg repo "$REPO" \
            --arg reason "$reason" \
            --arg details "$details" \
            '{status: "needs_human", branch: $branch, repository: $repo, reason: $reason, details: $details}'
    else
        printf '{"status":"needs_human","reason":"%s"}\n' "$reason"
    fi
    exit "$NEEDS_HUMAN_EXIT"
}

emit_actionable() {
    local event_type="$1"
    local event_key="$2"
    local reason="$3"
    local prompt="$4"
    local failed_checks="$5"
    local pr_ref="$6"
    local issue_ref="$7"

    "$JQ_BIN" -n \
        --arg status "actionable" \
        --arg branch "$BRANCH" \
        --arg repo "$REPO" \
        --arg event_type "$event_type" \
        --arg event_key "$event_key" \
        --arg reason "$reason" \
        --arg prompt "$prompt" \
        --argjson failed_checks "$failed_checks" \
        --argjson pr "$pr_ref" \
        --argjson issue "$issue_ref" \
        --argjson ci "$CI_STATE" \
        '{
          status: $status,
          branch: $branch,
          repository: $repo,
          event_type: $event_type,
          event_key: $event_key,
          reason: $reason,
          prompt: $prompt,
          failed_checks: $failed_checks,
          pr: $pr,
          issue: $issue,
          ci: $ci
        }'
    exit "$ACTIONABLE_EXIT"
}

run_gh_json() {
    local output
    if ! output="$($GH_BIN "$@")"; then
        return 1
    fi
    printf '%s' "$output"
}

validate_json() {
    local payload="$1"
    local source="$2"
    local predicate="${3:-.}"
    if ! printf '%s' "$payload" | "$JQ_BIN" -e "$predicate" >/dev/null 2>&1; then
        emit_needs_human "github_response_invalid" "$source returned malformed JSON"
    fi
}

while [ "$#" -gt 0 ]; do
    case "$1" in
        --repo)
            [ "$#" -ge 2 ] || { usage >&2; exit 2; }
            REPO="$2"
            shift 2
            ;;
        --branch)
            [ "$#" -ge 2 ] || { usage >&2; exit 2; }
            BRANCH="$2"
            shift 2
            ;;
        --diff-limit)
            [ "$#" -ge 2 ] || { usage >&2; exit 2; }
            DIFF_LIMIT="$2"
            DIFF_LIMIT_SOURCE="cli"
            shift 2
            ;;
        --help|-h)
            usage
            exit 0
            ;;
        *)
            usage >&2
            exit 2
            ;;
    esac
done

command -v "$GH_BIN" >/dev/null 2>&1 || emit_needs_human "gh_unavailable"
command -v "$JQ_BIN" >/dev/null 2>&1 || emit_needs_human "jq_unavailable"

case "$DIFF_LIMIT" in
    ''|*[!0-9]*)
        if [ "$DIFF_LIMIT_SOURCE" = "cli" ]; then
            usage >&2
            exit 2
        fi
        emit_needs_human "invalid_diff_limit" "PR_DIFF_LIMIT must be a positive integer"
        ;;
esac
if [ "$DIFF_LIMIT" -le 0 ]; then
    if [ "$DIFF_LIMIT_SOURCE" = "cli" ]; then
        usage >&2
        exit 2
    fi
    emit_needs_human "invalid_diff_limit" "PR_DIFF_LIMIT must be a positive integer"
fi

if [ -z "$REPO" ]; then
    if ! repo_payload="$(run_gh_json repo view --json nameWithOwner)"; then
        emit_needs_human "github_query_failed" "repo view failed"
    fi
    validate_json "$repo_payload" "repo view" '(.nameWithOwner | type) == "string" and (.nameWithOwner | length) > 0'
    REPO="$($JQ_BIN -r '.nameWithOwner // empty' <<EOF
$repo_payload
EOF
)"
    [ -n "$REPO" ] || emit_needs_human "repository_unknown"
fi

if [ -z "$BRANCH" ]; then
    BRANCH="$(git branch --show-current 2>/dev/null || true)"
fi

case "$BRANCH" in
    codex/*) ;;
    *) emit_no_action ;;
esac

if ! pr_list="$(run_gh_json pr list --repo "$REPO" --head "$BRANCH" --state open --json number --limit 1)"; then
    emit_needs_human "github_query_failed" "pr list failed"
fi
validate_json "$pr_list" "pr list" 'type == "array" and all(.[]; (.number | type) == "number")'
pr_number="$($JQ_BIN -r '.[0].number // empty' <<EOF
$pr_list
EOF
)"
pr_payload="null"
if [ -n "$pr_number" ]; then
    if ! pr_payload="$(run_gh_json pr view "$pr_number" --repo "$REPO" --json number,title,url,state,headRefName,baseRefName,headRefOid,reviewDecision,additions,deletions,changedFiles,statusCheckRollup)"; then
        emit_needs_human "github_query_failed" "pr view failed"
    fi
    validate_json "$pr_payload" "pr view" 'type == "object" and (.number | type) == "number" and (.baseRefName | type) == "string" and (.headRefOid | type) == "string" and (.additions | type) == "number" and (.deletions | type) == "number" and ((.reviewDecision == null) or ((.reviewDecision | type) == "string")) and (.statusCheckRollup | type) == "array" and all(.statusCheckRollup[]; type == "object" and ((.name == null) or ((.name | type) == "string")) and ((.workflowName == null) or ((.workflowName | type) == "string")) and ((.context == null) or ((.context | type) == "string")) and ((.conclusion == null) or ((.conclusion | type) == "string")) and ((.state == null) or ((.state | type) == "string")))'
fi

if ! issue_list="$(run_gh_json issue list --repo "$REPO" --state open --search "\"리뷰 반려: $BRANCH\" in:title" --json number,title,url,updatedAt --limit 20)"; then
    emit_needs_human "github_query_failed" "issue list failed"
fi
validate_json "$issue_list" "issue list" 'type == "array" and all(.[]; (.number | type) == "number" and (.title | type) == "string" and (.updatedAt | type) == "string")'
issue_number="$($JQ_BIN -r --arg title "리뷰 반려: $BRANCH" 'map(select(.title == $title)) | sort_by(.updatedAt) | last | .number // empty' <<EOF
$issue_list
EOF
)"
issue_payload="null"
if [ -n "$issue_number" ]; then
    if ! issue_payload="$(run_gh_json issue view "$issue_number" --repo "$REPO" --json number,title,url,body,comments,updatedAt)"; then
        emit_needs_human "github_query_failed" "issue view failed"
    fi
    validate_json "$issue_payload" "issue view" 'type == "object" and (.number | type) == "number" and (.title | type) == "string" and (.updatedAt | type) == "string" and ((.body == null) or ((.body | type) == "string")) and (.comments | type) == "array" and all(.comments[]; type == "object" and (.createdAt | type) == "string" and (.author.login | type) == "string" and (.body | type) == "string")'
fi

pr_ref="$($JQ_BIN -c 'if . == null then null else {
    number, title, url, state, headRefName, baseRefName, headRefOid,
    reviewDecision, additions, deletions, changedFiles
} end' <<EOF
$pr_payload
EOF
)"
issue_ref="$($JQ_BIN -c 'if . == null then null else {
    number, title, url, updatedAt,
    latestComment: (if ((.comments // []) | length) == 0 then null else ((.comments // []) | sort_by(.createdAt) | last | {author: .author.login, createdAt, body}) end)
} end' <<EOF
$issue_payload
EOF
)"

issue_url="$($JQ_BIN -r '.url // empty' <<EOF
$issue_payload
EOF
)"
pr_url="$($JQ_BIN -r '.url // empty' <<EOF
$pr_payload
EOF
)"
ALERT_URL="${issue_url:-$pr_url}"

issue_body="$($JQ_BIN -r '.body // empty' <<EOF
$issue_payload
EOF
)"
issue_updated_at="$($JQ_BIN -r '.updatedAt // empty' <<EOF
$issue_payload
EOF
)"
feedback_summary="$(printf '%s' "$issue_body" | tr '\n' ' ' | cut -c 1-500)"

required_checks='[]'
if [ -n "$pr_number" ]; then
    base_branch="$($JQ_BIN -r '.baseRefName // empty' <<EOF
$pr_payload
EOF
)"
    if [ -n "${PR_FEEDBACK_REQUIRED_CHECKS:-}" ]; then
        required_checks="$(printf '%s' "$PR_FEEDBACK_REQUIRED_CHECKS" | tr ',' '\n' | "$JQ_BIN" -Rsc 'split("\n") | map(select(length > 0))')"
    else
        if ! required_payload="$(run_gh_json api "repos/$REPO/branches/$base_branch/protection/required_status_checks" 2>/dev/null)"; then
            emit_needs_human "required_checks_unknown" "main branch protection could not be read; set PR_FEEDBACK_REQUIRED_CHECKS to override"
        fi
        validate_json "$required_payload" "required status checks" 'type == "object" and (.contexts | type) == "array" and all(.contexts[]; type == "string") and (.checks | type) == "array" and all(.checks[]; type == "object" and (.context | type) == "string")'
        required_checks="$($JQ_BIN -c '([.contexts[]?, .checks[]?.context] | map(select(. != null)) | unique)' <<EOF
$required_payload
EOF
)"
    fi
fi

review_checks="$(printf '%s' "$REVIEW_CHECK_NAMES" | tr ',' '\n' | "$JQ_BIN" -Rsc 'split("\n") | map(select(length > 0))')"

# category: failure (FAILURE/ERROR), transient (runner/cancel/timeout),
# action_required (needs a person), or review (model review check, not CI).
failed_checks="$($JQ_BIN -c --argjson required "$required_checks" --argjson review "$review_checks" 'if . == null then [] else [.statusCheckRollup[]? | . as $check | select(
    (($required | index($check.name)) != null or ($required | index($check.workflowName)) != null or ($required | index($check.context)) != null)
    and (((.conclusion // .state // "") | ascii_upcase)
      | IN("FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"))
  ) | ((.conclusion // .state // "") | ascii_upcase) as $result
  | {name: (.name // .context), context, workflowName, conclusion: (.conclusion // .state), detailsUrl, completedAt,
     category: (if (($review | index($check.name)) != null or ($review | index($check.context)) != null) then "review"
                elif ($result | IN("FAILURE", "ERROR")) then "failure"
                elif $result == "ACTION_REQUIRED" then "action_required"
                else "transient" end)}] end' <<EOF
$pr_payload
EOF
)"

# Whether every required CI check (review excluded) passed on the current head.
# A pass resets the consecutive CI rejection count (api-spec: 중복과 연속 실패).
CI_STATE="$($JQ_BIN -c --argjson required "$required_checks" --argjson review "$review_checks" 'if . == null then null else
  . as $pr
  | ($required | map(select(. as $name | ($review | index($name)) == null))) as $ci_required
  | {pr_number: .number, head_sha: .headRefOid,
     required_passed: (($ci_required | length) > 0 and all($ci_required[]; . as $name
       | [$pr.statusCheckRollup[] | select(.name == $name or .workflowName == $name or .context == $name)] as $matches
       | ($matches | length) > 0
         and all($matches[]; ((.conclusion // .state // "") | ascii_upcase) | IN("SUCCESS", "NEUTRAL", "SKIPPED"))))}
  end' <<EOF
$pr_payload
EOF
)"

pr_diff_total="$($JQ_BIN -r 'if . == null then 0 else ((.additions // 0) + (.deletions // 0)) end' <<EOF
$pr_payload
EOF
)"
pr_review_decision="$($JQ_BIN -r '.reviewDecision // empty' <<EOF
$pr_payload
EOF
)"
head_oid="$($JQ_BIN -r '.headRefOid // "no-pr"' <<EOF
$pr_payload
EOF
)"

if [ "$($JQ_BIN 'length' <<EOF
$failed_checks
EOF
)" -gt 0 ]; then
    event_key="pr:${pr_number}:${head_oid}:checks-failed"
    emit_actionable \
        "ci_failed" \
        "$event_key" \
        "PR #${pr_number} has failed required checks." \
        "Read the failed CI logs, reproduce the failure locally, fix it on the same branch, run the relevant tests, commit, and push." \
        "$failed_checks" \
        "$pr_ref" \
        "$issue_ref"
fi

if [ -n "$issue_number" ]; then
    event_key="issue:${issue_number}:${issue_updated_at}"
    emit_actionable \
        "review_rejection_issue" \
        "$event_key" \
        "${feedback_summary:-리뷰 반려 Issue가 열려 있습니다.}" \
        "Read Issue #${issue_number} for branch ${BRANCH}, fix the requested changes on the same branch, run the relevant tests, commit, and push. Preserve business coverage and do not weaken assertions." \
        "[]" \
        "$pr_ref" \
        "$issue_ref"
fi

if [ "$pr_review_decision" = "CHANGES_REQUESTED" ]; then
    event_key="pr:${pr_number}:${head_oid}:changes-requested"
    emit_actionable \
        "review_changes_requested" \
        "$event_key" \
        "PR #${pr_number} has requested changes." \
        "Read the latest PR review, fix the requested changes on the same branch, run the relevant tests, commit, and push. Preserve business coverage and do not weaken assertions." \
        "$failed_checks" \
        "$pr_ref" \
        "$issue_ref"
fi

if [ "$pr_diff_total" -gt "$DIFF_LIMIT" ]; then
    event_key="pr:${pr_number}:${head_oid}:diff-over-limit:${pr_diff_total}"
    emit_actionable \
        "diff_over_limit" \
        "$event_key" \
        "PR #${pr_number} changes ${pr_diff_total} lines, over the ${DIFF_LIMIT}-line limit." \
        "Rebase the branch onto the current base and split unrelated concerns into reviewable branches or PRs. Preserve the requested feature and tests, then push the corrected branch." \
        "$failed_checks" \
        "$pr_ref" \
        "$issue_ref"
fi

emit_no_action
