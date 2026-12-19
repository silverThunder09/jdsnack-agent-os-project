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
# issue-508 T2: transient-only required CI failures are rerun once.
RERUN_TRANSIENT=false
RERUN_STATE="null"
RUN_INFO=""
MEASURE_LATENCY=false
EVENT_FILE=""
ISSUE_NUMBER=""

# shellcheck source=scripts/loop-common.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/loop-common.sh"

usage() {
    cat <<'USAGE'
Usage: scripts/pr-feedback-detector.sh [--repo OWNER/REPO] [--branch codex/...] [--diff-limit N] [--rerun-transient]
       scripts/pr-feedback-detector.sh [--repo OWNER/REPO] --measure-latency --event FILE --issue N

Checks one time for actionable feedback on a Codex branch.
--rerun-transient reruns a loop PR's transient-only required CI failure once
(issue-508). --measure-latency prints the minutes between the CI failure in a
ci_failed event FILE and its rejection record on issue N.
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
        --argjson rerun "$RERUN_STATE" \
        '{status: "no_action", branch: $branch, repository: $repo, event_key: null, ci: $ci, rerun: $rerun}'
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
        --argjson rerun "$RERUN_STATE" \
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
          ci: $ci,
          rerun: $rerun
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

# ---------------------------------------------------------------------------
# issue-508 T2: transient required CI failure rerun and latency measurement
# ---------------------------------------------------------------------------

run_id_of() {
    # GitHub Actions run ID in a check details URL, or nothing.
    printf '%s' "$1" | sed -nE 's#.*/actions/runs/([0-9]+).*#\1#p'
}

run_info() {
    # Sets RUN_INFO to {id, attempt, status, conclusion, head_sha, url} or fails.
    local payload
    RUN_INFO=""
    payload="$(run_gh_json api "repos/$REPO/actions/runs/$1" 2>/dev/null)" || return 1
    RUN_INFO="$(printf '%s' "$payload" | "$JQ_BIN" -ce '{id, attempt: .run_attempt, status, conclusion, head_sha, url: (.html_url // "")}
        | select((.id | type) == "number" and (.attempt | type) == "number" and (.status | type) == "string" and (.head_sha | type) == "string")' 2>/dev/null)" || return 1
}

first_failure_at() {
    # Completion time of the first attempt of a rerun Actions run, or nothing.
    run_gh_json api "repos/$REPO/actions/runs/$1/attempts/1" 2>/dev/null | "$JQ_BIN" -r '.updated_at // empty' 2>/dev/null || true
}

loop_assigned() {
    # Same evidence as ci_loop_assigned() in file-review-rejection.sh: a trusted
    # worker status comment links this PR on a work item whose dispatcher marker
    # names this branch. Branch names, PR bodies and ordinary comments are not
    # evidence. 0 assigned, 1 not assigned, 2 lookup failed.
    local pr_url since candidates number payload item_branch
    pr_url="$("$JQ_BIN" -r '.url // empty' <<< "$pr_payload")"
    since="$("$JQ_BIN" -r '.createdAt // "1970-01-01T00:00:00Z"' <<< "$pr_payload")"
    [ -n "$pr_url" ] || return 1
    candidates="$(loop_gh api "repos/$REPO/issues/comments?since=${since}&per_page=100" --paginate \
        --jq '.[] | {issue: (.issue_url | split("/") | last), author: .user.login, association: (.author_association // ""), body: (.body // "")}' |
        "$JQ_BIN" -rs --arg trusted "$LOOP_TRUSTED_AUTHOR" --arg status "<!-- $LOOP_STATUS_MARKER -->" --arg line "- PR: $pr_url" '
          map(select(.author == $trusted or (.association | IN("OWNER", "MEMBER", "COLLABORATOR")))
            | select(.body | startswith($status))
            | select(.body | split("\n") | map(sub("\r$"; "")) | index($line) != null)
            | .issue) | unique | .[]')" || return 2
    while IFS= read -r number; do
        [[ "$number" =~ ^[0-9]+$ ]] || continue
        payload="$(GITHUB_REPOSITORY="$REPO" loop_item_payload "$number" || true)"
        [ -n "$payload" ] || continue
        # Same mapping as item_branch() in loop-worker.sh.
        item_branch="$("$JQ_BIN" -r '.decision |
            if .status == "dispatch_codex" then "codex/\(.spec_slug)-\(.ticket_id)"
            elif .status == "reconcile_ticket" then "codex/plan-sync-\(.pull)"
            elif .status == "dispatch_issue" then "codex/issue-\(.issue_number)"
            elif .status == "dispatch_repair" then .branch
            else "" end' <<< "$payload" 2>/dev/null || true)"
        [ "$item_branch" = "$BRANCH" ] && return 0
    done <<< "$candidates"
    return 1
}

retry_gate_reason() {
    # Prints why the PR is not a rerun target, or nothing. Mirrors the CI
    # rejection target rules so non-targets get no rerun request either.
    local reason assigned=0
    reason="$("$JQ_BIN" -r --arg branch "$BRANCH" --arg fallback "$LOOP_LABEL_CLAUDE_FALLBACK" '
        if ((.state // "") | ascii_upcase) != "OPEN" then "pr_not_open"
        elif .isCrossRepository == true then "fork_or_other_repository"
        elif (.headRefName // "") != $branch then "branch_mismatch"
        elif ([.labels[]?.name] | index($fallback)) != null then "claude_fallback_pr"
        else "" end' <<< "$pr_payload")"
    if [ -n "$reason" ]; then
        printf '%s\n' "$reason"
        return 0
    fi
    loop_assigned || assigned=$?
    case "$assigned" in
        0) ;;
        1) printf 'not_loop_assigned\n' ;;
        *) printf 'loop_assignment_unknown\n' ;;
    esac
}

annotate_first_failures() {
    # A general failure on a rerun attempt keeps the first attempt's completion
    # time so the operator can measure from the first failure (AC-06).
    local annotated="[]" check run_id first attempt
    while IFS= read -r check; do
        first=""
        attempt=""
        run_id="$(run_id_of "$("$JQ_BIN" -r '.detailsUrl // empty' <<< "$check")")"
        if [ "$("$JQ_BIN" -r '.category' <<< "$check")" = failure ] && [ -n "$run_id" ] && run_info "$run_id" \
            && [ "$("$JQ_BIN" -r '.head_sha' <<< "$RUN_INFO")" = "$head_oid" ] \
            && [ "$("$JQ_BIN" -r '.attempt' <<< "$RUN_INFO")" -ge 2 ]; then
            attempt="$("$JQ_BIN" -r '.attempt' <<< "$RUN_INFO")"
            first="$(first_failure_at "$run_id")"
        fi
        annotated="$("$JQ_BIN" -c --argjson check "$check" --arg first "$first" --arg attempt "$attempt" '. + [$check
            + (if $attempt == "" then {} else {rerun_attempt: ($attempt | tonumber)} end)
            + (if $first == "" then {} else {first_failed_at: $first} end)]' <<< "$annotated")"
    done < <("$JQ_BIN" -c '.[]' <<< "$failed_checks")
    failed_checks="$annotated"
}

handle_ci_retry() {
    # api-spec "일시적 실패". A general failure files at once. ACTION_REQUIRED
    # goes to a person. Transient-only failures rerun the run once; a failed
    # rerun on the same head becomes a general failure for the rejection path.
    local general transient approvals gate check run_id run_ids results="[]" state first attempt run_head run_status run_url confirmed
    general="$("$JQ_BIN" '[.[] | select(.category == "failure")] | length' <<< "$failed_checks")"
    transient="$("$JQ_BIN" -c '[.[] | select(.category == "transient")]' <<< "$failed_checks")"
    approvals="$("$JQ_BIN" -c '[.[] | select(.category == "action_required")]' <<< "$failed_checks")"
    if [ "$general" -eq 0 ] && [ "$transient" = "[]" ] && [ "$approvals" = "[]" ]; then
        return 0
    fi
    gate="$(retry_gate_reason)"
    if [ -n "$gate" ]; then
        RERUN_STATE="$("$JQ_BIN" -cn --arg reason "$gate" '{action: "skipped", reason: $reason}')"
        return 0
    fi
    if [ "$general" -gt 0 ]; then
        annotate_first_failures
        return 0
    fi
    if [ "$approvals" != "[]" ]; then
        ALERT_URL="$("$JQ_BIN" -r '[.[] | .detailsUrl // empty] | first // empty' <<< "$approvals")"
        ALERT_URL="${ALERT_URL:-$pr_url}"
        emit_needs_human "ci_action_required" "required CI needs approval: $("$JQ_BIN" -r '[.[] | .name // .context] | join(", ")' <<< "$approvals")"
    fi

    while IFS= read -r check; do
        if [ -z "$(run_id_of "$("$JQ_BIN" -r '.detailsUrl // empty' <<< "$check")")" ]; then
            ALERT_URL="$pr_url"
            emit_needs_human "ci_run_unverifiable" "transient check $("$JQ_BIN" -r '.name // .context' <<< "$check") has no GitHub Actions run ID"
        fi
    done < <("$JQ_BIN" -c '.[]' <<< "$transient")

    run_ids="$("$JQ_BIN" -r '.[] | .detailsUrl // empty' <<< "$transient" | sed -nE 's#.*/actions/runs/([0-9]+).*#\1#p' | sort -u)"
    while IFS= read -r run_id; do
        [ -n "$run_id" ] || continue
        if ! run_info "$run_id"; then
            ALERT_URL="$pr_url"
            emit_needs_human "ci_run_unverifiable" "GitHub Actions run $run_id could not be read"
        fi
        attempt="$("$JQ_BIN" -r '.attempt' <<< "$RUN_INFO")"
        run_head="$("$JQ_BIN" -r '.head_sha' <<< "$RUN_INFO")"
        run_status="$("$JQ_BIN" -r '.status | ascii_downcase' <<< "$RUN_INFO")"
        run_url="$("$JQ_BIN" -r '.url' <<< "$RUN_INFO")"
        first=""
        if [ "$run_head" != "$head_oid" ]; then
            state=superseded
        elif [ "$run_status" != completed ]; then
            state=pending
        elif [ "$attempt" -ge 2 ]; then
            state=confirmed
            first="$(first_failure_at "$run_id")"
        else
            # The runner owner's gh login requests the rerun, so the rerun's
            # completion starts this workflow again (GITHUB_TOKEN events do not).
            if ! env -u GH_TOKEN -u GITHUB_TOKEN "$GH_BIN" api -X POST "repos/$REPO/actions/runs/$run_id/rerun" >/dev/null 2>&1; then
                ALERT_URL="${run_url:-$pr_url}"
                emit_needs_human "ci_rerun_failed" "rerun of GitHub Actions run $run_id was refused"
            fi
            state=requested
        fi
        results="$("$JQ_BIN" -c --arg id "$run_id" --arg attempt "$attempt" --arg state "$state" --arg url "$run_url" --arg first "$first" \
            '. + [{run_id: ($id | tonumber), attempt: ($attempt | tonumber), state: $state, url: $url}
                  + (if $first == "" then {} else {first_failed_at: $first} end)]' <<< "$results")"
    done <<< "$run_ids"

    failed_checks="$("$JQ_BIN" -c --argjson results "$results" 'map(. as $check
        | ([($check.detailsUrl // "") | capture("/actions/runs/(?<id>[0-9]+)") | .id] | first // "") as $id
        | ([$results[] | select((.run_id | tostring) == $id and .state == "confirmed")] | first) as $run
        | if $check.category == "transient" and $run != null then
            $check + {category: "failure", rerun_attempt: $run.attempt}
            + (if $run.first_failed_at == null then {} else {first_failed_at: $run.first_failed_at} end)
          else $check end)' <<< "$failed_checks")"
    RERUN_STATE="$("$JQ_BIN" -cn --argjson runs "$results" '{
        action: (if any($runs[]; .state == "confirmed") then "confirmed"
                 elif any($runs[]; .state == "requested") then "requested"
                 elif any($runs[]; .state == "pending") then "pending"
                 else "superseded" end),
        runs: $runs}')"
    confirmed="$("$JQ_BIN" -r '.action' <<< "$RERUN_STATE")"
    if [ "$confirmed" != confirmed ]; then
        # Requested or still running: wait for the rerun's completion event.
        # Superseded by a newer head: that head is judged on its own.
        emit_no_action
    fi
}

measure_latency() {
    # AC-06: minutes from the final failure (and from the first failure of a
    # rerun) to the rejection record GitHub stored for the same PR and head.
    local event issue comments pr head
    [ -f "$EVENT_FILE" ] && [[ "$ISSUE_NUMBER" =~ ^[1-9][0-9]*$ ]] || { usage >&2; exit 2; }
    event="$(cat "$EVENT_FILE")"
    if ! printf '%s' "$event" | "$JQ_BIN" -e '(.pr.number | type) == "number" and (.pr.headRefOid | type) == "string"' >/dev/null 2>&1; then
        "$JQ_BIN" -cn '{status: "unmeasured", reason: "invalid_ci_event"}'
        exit 0
    fi
    pr="$("$JQ_BIN" -r '.pr.number' <<< "$event")"
    head="$("$JQ_BIN" -r '.pr.headRefOid' <<< "$event")"
    if ! issue="$(run_gh_json api "repos/$REPO/issues/$ISSUE_NUMBER" 2>/dev/null)" \
        || ! comments="$(run_gh_json api "repos/$REPO/issues/$ISSUE_NUMBER/comments?per_page=100" --paginate \
            --jq '.[] | {created_at, html_url, body: (.body // "")}' 2>/dev/null | "$JQ_BIN" -cs .)" \
        || ! printf '%s' "$issue" | "$JQ_BIN" -e 'type == "object"' >/dev/null 2>&1; then
        "$JQ_BIN" -cn '{status: "unmeasured", reason: "github_query_failed"}'
        exit 0
    fi
    "$JQ_BIN" -cn --argjson event "$event" --argjson issue "$issue" --argjson comments "$comments" \
        --arg marker "<!-- jdsnack-ci-rejection pr=$pr head=$head -->" '
      def ts: sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601;
      def minutes($start; $end_at): ((($end_at | ts) - ($start | ts)) / 60 | floor);
      ([$event.failed_checks[]? | select((.category // "failure") == "failure") | .completedAt // empty] | max) as $failed
      | ([$event.failed_checks[]? | .first_failed_at // empty] | min) as $first
      | ([{at: $issue.created_at, url: ($issue.html_url // ""), body: ($issue.body // "")}]
         + [$comments[] | {at: .created_at, url: (.html_url // ""), body}]
         | map(select((.body | split("\n")[0] | sub("\r$"; "")) == $marker)) | sort_by(.at) | first) as $record
      | {pr: $event.pr.number, head_sha: $event.pr.headRefOid,
         run_urls: ([$event.failed_checks[]? | .detailsUrl // empty] | unique)}
      + if $record == null then {status: "unmeasured", reason: "rejection_record_not_found"}
        elif $failed == null then {status: "unmeasured", reason: "failure_time_unknown", rejection_url: $record.url, rejected_at: $record.at}
        else {status: "measured", rejection_url: $record.url, failed_at: $failed, rejected_at: $record.at,
              minutes: minutes($failed; $record.at)}
             + (if $first == null then {} else {first_failed_at: $first, minutes_from_first: minutes($first; $record.at)} end)
        end'
    exit 0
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
        --rerun-transient)
            RERUN_TRANSIENT=true
            shift
            ;;
        --measure-latency)
            MEASURE_LATENCY=true
            shift
            ;;
        --event)
            [ "$#" -ge 2 ] || { usage >&2; exit 2; }
            EVENT_FILE="$2"
            shift 2
            ;;
        --issue)
            [ "$#" -ge 2 ] || { usage >&2; exit 2; }
            ISSUE_NUMBER="$2"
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

if [ "$MEASURE_LATENCY" = true ]; then
    measure_latency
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
    if ! pr_payload="$(run_gh_json pr view "$pr_number" --repo "$REPO" --json number,title,url,state,headRefName,baseRefName,headRefOid,isCrossRepository,labels,createdAt,reviewDecision,additions,deletions,changedFiles,statusCheckRollup)"; then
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

if [ "$RERUN_TRANSIENT" = true ] && [ -n "$pr_number" ]; then
    handle_ci_retry
fi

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
