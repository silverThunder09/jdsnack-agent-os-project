#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DETECTOR="$ROOT_DIR/scripts/loop-feedback.sh"
FIXTURE_GH="$ROOT_DIR/scripts/test-fixtures/loop-feedback/gh"
ALERT_FIXTURE="$ROOT_DIR/scripts/test-fixtures/needs-human-alert/notify"

assert_eq() {
    local expected="$1"
    local actual="$2"
    local label="$3"
    if [ "$expected" != "$actual" ]; then
        printf 'FAIL: %s (expected %s, got %s)\n' "$label" "$expected" "$actual" >&2
        exit 1
    fi
}

run_detector() {
    local scenario="$1"
    local branch="${2:-codex/example}"
    set +e
    output="$(
        GH_BIN="$FIXTURE_GH" \
        GH_REPO=fixture/repo \
        PR_FEEDBACK_FIXTURE_SCENARIO="$scenario" \
        bash "$DETECTOR" detect --branch "$branch"
    )"
    exit_code=$?
    set -e
}

run_detector no_action
assert_eq 0 "$exit_code" "no-action exit code"
assert_eq no_action "$(printf '%s' "$output" | jq -r .status)" "no-action status"

run_detector issue_rejection
assert_eq 10 "$exit_code" "issue rejection exit code"
assert_eq actionable "$(printf '%s' "$output" | jq -r .status)" "issue rejection status"
assert_eq review_rejection_issue "$(printf '%s' "$output" | jq -r .event_type)" "issue rejection event"
assert_eq 110 "$(printf '%s' "$output" | jq -r .issue.number)" "issue number"

run_detector pr_review
assert_eq 10 "$exit_code" "review rejection exit code"
assert_eq review_changes_requested "$(printf '%s' "$output" | jq -r .event_type)" "review rejection event"

run_detector ci_failure
assert_eq 10 "$exit_code" "CI failure exit code"
assert_eq ci_failed "$(printf '%s' "$output" | jq -r .event_type)" "CI failure event"
assert_eq backend "$(printf '%s' "$output" | jq -r .failed_checks[0].name)" "failed check name"

# The PC worker's gh and jq live under "/mnt/c/Program Files/..."; paths with a
# space must still run (an unquoted $GH_BIN failed every scan with
# "/mnt/c/Program: No such file or directory").
SPACE_DIR="$(mktemp -d)/Program Files"
mkdir -p "$SPACE_DIR"
ln -s "$FIXTURE_GH" "$SPACE_DIR/gh"
ln -s "$(command -v jq)" "$SPACE_DIR/jq"
set +e
output="$(GH_BIN="$SPACE_DIR/gh" JQ_BIN="$SPACE_DIR/jq" GH_REPO=fixture/repo \
    PR_FEEDBACK_FIXTURE_SCENARIO=ci_failure bash "$DETECTOR" detect --branch codex/example)"
exit_code=$?
set -e
assert_eq 10 "$exit_code" "gh/jq paths with a space exit code"
assert_eq ci_failed "$(printf '%s' "$output" | jq -r .event_type)" "gh/jq paths with a space event"

run_detector ci_error
assert_eq 10 "$exit_code" "CI ERROR exit code"
assert_eq ci_failed "$(printf '%s' "$output" | jq -r .event_type)" "CI ERROR event"

run_detector ci_status_matrix
assert_eq 10 "$exit_code" "CI status matrix exit code"
assert_eq 6 "$(printf '%s' "$output" | jq '.failed_checks | length')" "CI status matrix failed checks"

# issue-508 TC-01/TC-05 input: each failed required check carries its category.
assert_eq '["failure","failure","transient","transient","action_required","transient"]' \
    "$(printf '%s' "$output" | jq -c '[.failed_checks[].category]')" "CI status matrix categories"
assert_eq 7 "$(printf '%s' "$output" | jq -r .ci.pr_number)" "CI summary PR number"
assert_eq false "$(printf '%s' "$output" | jq -r .ci.required_passed)" "failed CI is not a pass"

# issue-508 TC-04: the review check is not CI and a required CI pass is reported
# so the CI rejection streak can reset. pr view is replaced, the rest is the fixture.
pr_view_wrapper="$(mktemp "${TMPDIR:-/tmp}/jdsnack-detector-gh.XXXXXX")"
cat > "$pr_view_wrapper" <<SH
#!/usr/bin/env bash
if [ "\$1" = pr ] && [ "\$2" = view ]; then
    printf '%s\n' "\$FAKE_PR_VIEW"
    exit 0
fi
exec "$FIXTURE_GH" "\$@"
SH
chmod +x "$pr_view_wrapper"
run_pr_view() {
    set +e
    output="$(
        GH_BIN="$pr_view_wrapper" \
        GH_REPO=fixture/repo \
        PR_FEEDBACK_FIXTURE_SCENARIO=ci_failure \
        PR_FEEDBACK_REQUIRED_CHECKS=backend,review \
        FAKE_PR_VIEW="$1" \
        bash "$DETECTOR" detect --branch codex/example
    )"
    exit_code=$?
    set -e
}
pr_view_with() {
    printf '{"number":7,"title":"T2","url":"https://example.test/pr/7","state":"OPEN","headRefName":"codex/example","baseRefName":"main","headRefOid":"abc123","reviewDecision":"","additions":10,"deletions":2,"changedFiles":2,"statusCheckRollup":%s}' "$1"
}

run_pr_view "$(pr_view_with '[{"name":"backend","conclusion":"SUCCESS"},{"name":"review","conclusion":"FAILURE","detailsUrl":"https://example.test/check/review"}]')"
assert_eq 10 "$exit_code" "review-only failure exit code"
assert_eq review "$(printf '%s' "$output" | jq -r '.failed_checks[0].category')" "review check category"
assert_eq true "$(printf '%s' "$output" | jq -r .ci.required_passed)" "CI passed while only review failed"
assert_eq abc123 "$(printf '%s' "$output" | jq -r .ci.head_sha)" "CI summary head"

run_pr_view "$(pr_view_with '[{"name":"backend","conclusion":"SUCCESS"}]')"
assert_eq 0 "$exit_code" "passing CI exit code"
assert_eq true "$(printf '%s' "$output" | jq -r .ci.required_passed)" "no-action output reports the CI pass"

run_pr_view "$(pr_view_with '[{"name":"backend","conclusion":null,"status":"IN_PROGRESS"}]')"
assert_eq false "$(printf '%s' "$output" | jq -r .ci.required_passed)" "pending CI is not a pass"

run_pr_view "$(pr_view_with '[]')"
assert_eq false "$(printf '%s' "$output" | jq -r .ci.required_passed)" "missing CI is not a pass"
rm -f "$pr_view_wrapper"

run_detector ci_optional
assert_eq 0 "$exit_code" "optional check exit code"
assert_eq no_action "$(printf '%s' "$output" | jq -r .status)" "optional check status"

run_detector diff_over_limit
assert_eq 10 "$exit_code" "diff over limit exit code"
assert_eq diff_over_limit "$(printf '%s' "$output" | jq -r .event_type)" "diff over limit event"

set +e
output="$(
    GH_BIN="$FIXTURE_GH" \
    GH_REPO=fixture/repo \
    PR_DIFF_LIMIT=not-a-number \
    bash "$DETECTOR" detect --branch codex/example
)"
exit_code=$?
set -e
assert_eq 20 "$exit_code" "invalid diff limit exit code"
assert_eq needs_human "$(printf '%s' "$output" | jq -r .status)" "invalid diff limit status"

set +e
bash "$DETECTOR" detect --branch codex/example --diff-limit not-a-number >/dev/null 2>&1
exit_code=$?
set -e
assert_eq 2 "$exit_code" "invalid CLI diff limit exit code"

run_detector required_checks_unavailable
assert_eq 20 "$exit_code" "required check lookup exit code"
assert_eq needs_human "$(printf '%s' "$output" | jq -r .status)" "required check lookup status"

alert_arguments_file="$(mktemp "${TMPDIR:-/tmp}/jdsnack-detector-alert.XXXXXX")"
set +e
output="$(
    GH_BIN="$FIXTURE_GH" \
    GH_REPO=fixture/repo \
    PR_FEEDBACK_FIXTURE_SCENARIO=required_checks_unavailable \
    NEEDS_HUMAN_ALERT_SCRIPT="$ALERT_FIXTURE" \
    PR_FEEDBACK_ALERT_ARGUMENTS_FILE="$alert_arguments_file" \
    bash "$DETECTOR" detect --branch codex/example
)"
exit_code=$?
set -e
assert_eq 20 "$exit_code" "alerted required check lookup exit code"
assert_eq --source "$(sed -n '1p' "$alert_arguments_file")" "alert source option"
assert_eq pr-feedback-detector "$(sed -n '2p' "$alert_arguments_file")" "alert source"
assert_eq --reason "$(sed -n '7p' "$alert_arguments_file")" "alert reason option"
assert_eq required_checks_unknown "$(sed -n '8p' "$alert_arguments_file")" "alert reason"
assert_eq --url "$(sed -n '11p' "$alert_arguments_file")" "alert URL option"
assert_eq https://example.test/pr/7 "$(sed -n '12p' "$alert_arguments_file")" "alert URL"
rm -f "$alert_arguments_file"

set +e
output="$(
    GH_BIN="$FIXTURE_GH" \
    GH_REPO=fixture/repo \
    PR_FEEDBACK_FIXTURE_SCENARIO=required_checks_unavailable \
    PR_FEEDBACK_REQUIRED_CHECKS=backend \
    bash "$DETECTOR" detect --branch codex/example
)"
exit_code=$?
set -e
assert_eq 10 "$exit_code" "required check override exit code"
assert_eq ci_failed "$(printf '%s' "$output" | jq -r .event_type)" "required check override event"

run_detector ci_priority
assert_eq 10 "$exit_code" "CI priority exit code"
assert_eq ci_failed "$(printf '%s' "$output" | jq -r .event_type)" "CI failure must precede review issue and requested changes"

run_detector issue_no_ci
assert_eq 10 "$exit_code" "rejection issue exit code without CI failure"
assert_eq review_rejection_issue "$(printf '%s' "$output" | jq -r .event_type)" "rejection issue event after CI passes"

run_detector malformed
assert_eq 20 "$exit_code" "malformed GitHub response exit code"
assert_eq needs_human "$(printf '%s' "$output" | jq -r .status)" "malformed GitHub response status"

run_detector invalid_shape
assert_eq 20 "$exit_code" "invalid GitHub response shape exit code"
assert_eq needs_human "$(printf '%s' "$output" | jq -r .status)" "invalid GitHub response shape status"

run_detector invalid_pr_shape
assert_eq 20 "$exit_code" "invalid PR response shape exit code"
assert_eq needs_human "$(printf '%s' "$output" | jq -r .status)" "invalid PR response shape status"

run_detector invalid_pr_metrics
assert_eq 20 "$exit_code" "invalid PR metrics response shape exit code"
assert_eq needs_human "$(printf '%s' "$output" | jq -r .status)" "invalid PR metrics response shape status"

run_detector invalid_required_shape
assert_eq 20 "$exit_code" "invalid required checks response shape exit code"
assert_eq needs_human "$(printf '%s' "$output" | jq -r .status)" "invalid required checks response shape status"

run_detector invalid_issue_shape
assert_eq 20 "$exit_code" "invalid issue response shape exit code"
assert_eq needs_human "$(printf '%s' "$output" | jq -r .status)" "invalid issue response shape status"

set +e
output="$(
    GH_BIN="$FIXTURE_GH" \
    JQ_BIN=missing-jq \
    GH_REPO=fixture/repo \
    bash "$DETECTOR" detect --branch codex/example
)"
exit_code=$?
set -e
assert_eq 20 "$exit_code" "jq unavailable exit code"
assert_eq needs_human "$(printf '%s' "$output" | jq -r .status)" "jq unavailable status"

run_detector no_action feature/not-codex
assert_eq 0 "$exit_code" "non-Codex branch exit code"
assert_eq no_action "$(printf '%s' "$output" | jq -r .status)" "non-Codex branch status"

# ---------------------------------------------------------------------------
# issue-508 T2: transient rerun (TC-05) and latency measurement (TC-06)
# ---------------------------------------------------------------------------
# GitHub stand-in: pr view comes from FAKE_PR_VIEW, Actions runs, issues and
# comments from the FAKE_STATE JSON file, and every call is logged.
T2_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jdsnack-detector-t2.XXXXXX")"
trap 'rm -rf "$T2_ROOT"' EXIT
t2_gh="$T2_ROOT/gh"
cat > "$t2_gh" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAKE_GH_LOG"
if [ "$1" = pr ] && [ "$2" = view ]; then
    printf '%s\n' "$FAKE_PR_VIEW"
    exit 0
fi
if [ "$1" != api ]; then
    exec "$FIXTURE_GH" "$@"
fi
shift
method=GET path="" jq_expr=""
while [ "$#" -gt 0 ]; do
    case "$1" in
        -X) method="$2"; shift 2 ;;
        --jq) jq_expr="$2"; shift 2 ;;
        -H) shift 2 ;;
        --paginate) shift ;;
        *) path="$1"; shift ;;
    esac
done
path="${path#repos/fixture/repo/}"
path="${path%%\?*}"
case "$method $path" in
    "POST actions/runs/"*"/rerun")
        jq -e '.rerun_refused != true' "$FAKE_STATE" >/dev/null || { echo 'HTTP 403' >&2; exit 1; }
        exit 0
        ;;
    "GET actions/runs/"*"/attempts/1")
        key="${path#actions/runs/}"; filter=".attempts[\"${key%%/*}\"]" ;;
    "GET actions/runs/"*)
        filter=".runs[\"${path#actions/runs/}\"]" ;;
    "GET issues/comments")
        filter='.comments // []' ;;
    "GET issues/"*"/comments")
        key="${path#issues/}"; filter=".issue_comments[\"${key%%/*}\"] // []" ;;
    "GET issues/"*)
        filter=".issues[\"${path#issues/}\"]" ;;
    *)
        echo "t2 fake gh: unsupported $method $path" >&2
        exit 2
        ;;
esac
payload="$(jq -c "$filter" "$FAKE_STATE")"
[ "$payload" != null ] || { echo 'HTTP 404' >&2; exit 1; }
if [ -n "$jq_expr" ]; then
    printf '%s' "$payload" | jq -r "$jq_expr"
else
    printf '%s\n' "$payload"
fi
SH
chmod +x "$t2_gh"

T2_BRANCH=codex/issue-508-T2
T2_PR_URL=https://github.com/fixture/repo/pull/7
T2_RUN_URL=https://github.com/fixture/repo/actions/runs/9001
t2_marker="$(printf '{"version":1,"kind":"ticket","key":"ticket:issue-508:T2","decision":{"status":"dispatch_codex","spec_slug":"issue-508","ticket_id":"T2"}}' | base64 | tr -d '\r\n')"
t2_status="$(printf '<!-- jdsnack-loop-status -->\n**자율 루프 워커** · 완료 · 슬롯 1\n\n- 브랜치: `%s`\n- PR: %s\n' "$T2_BRANCH" "$T2_PR_URL")"

t2_state() {
    # $1 run 9001 JSON overrides. Loop-assigned PR 7 whose run 9001 ended on head abc123.
    jq -n --arg marker "<!-- jdsnack-loop-item:$t2_marker -->" --arg status "$t2_status" --argjson run "${1:-null}" '{
      runs: {"9001": ({id: 9001, run_attempt: 1, status: "completed", conclusion: "cancelled", head_sha: "abc123",
                       html_url: "https://github.com/fixture/repo/actions/runs/9001", updated_at: "2026-12-16T10:05:00Z"} + ($run // {}))},
      attempts: {"9001": {id: 9001, run_attempt: 1, updated_at: "2026-12-16T10:00:00Z"}},
      comments: [{issue_url: "https://api.github.com/repos/fixture/repo/issues/300", user: {login: "silverThunder09"},
                  author_association: "OWNER", body: $status}],
      issues: {"300": {number: 300, user: {login: "github-actions[bot]"}, body: ("자율 루프 작업 항목입니다.\n\n" + $marker)}},
      issue_comments: {"300": []}
    }' > "$T2_ROOT/state.json"
    : > "$T2_ROOT/gh.log"
}

t2_check() {
    # $1 name, $2 conclusion, $3 run ID or "" for a non-Actions URL, $4 completedAt
    local url="https://example.test/check/$1"
    [ -z "$3" ] || url="https://github.com/fixture/repo/actions/runs/$3/job/12"
    jq -cn --arg name "$1" --arg conclusion "$2" --arg url "$url" --arg at "${4:-2026-12-16T10:05:00Z}" \
        '{name: $name, workflowName: "PR CI Router", conclusion: $conclusion, detailsUrl: $url, completedAt: $at}'
}

t2_pr_view() {
    # $1 statusCheckRollup JSON, $2 extra PR fields JSON
    jq -cn --arg br "$T2_BRANCH" --arg url "$T2_PR_URL" --argjson rollup "$1" --argjson extra "${2:-null}" '{
      number: 7, title: "T2", url: $url, state: "OPEN", headRefName: $br, baseRefName: "main", headRefOid: "abc123",
      isCrossRepository: false, labels: [], createdAt: "2026-12-16T09:00:00Z", reviewDecision: "",
      additions: 10, deletions: 2, changedFiles: 2, statusCheckRollup: $rollup} + ($extra // {})'
}

run_t2() {
    # $1 rollup JSON, $2 extra PR fields JSON, remaining: detector options
    local rollup="$1" extra="$2"
    shift 2
    set +e
    output="$(
        GH_BIN="$t2_gh" \
        GH_REPO=fixture/repo \
        FIXTURE_GH="$FIXTURE_GH" \
        PR_FEEDBACK_FIXTURE_SCENARIO=ci_failure \
        PR_FEEDBACK_REQUIRED_CHECKS='PR CI Gate,Container Flow,review' \
        NEEDS_HUMAN_ALERT_SCRIPT=/nonexistent \
        JDSNACK_LOOP_TRUSTED_AUTHOR='github-actions[bot]' \
        FAKE_STATE="$T2_ROOT/state.json" \
        FAKE_GH_LOG="$T2_ROOT/gh.log" \
        FAKE_PR_VIEW="$(t2_pr_view "$rollup" "$extra")" \
        bash "$DETECTOR" detect --branch "$T2_BRANCH" "$@"
    )"
    exit_code=$?
    set -e
}
rerun_posts() { grep -c -- '-X POST repos/fixture/repo/actions/runs/[0-9]*/rerun' "$T2_ROOT/gh.log" || true; }

cancelled="[$(t2_check 'PR CI Gate' CANCELLED 9001)]"

# TC-05. First completion of a transient failure: one rerun request, then wait.
t2_state
run_t2 "$cancelled" '{}' --rerun-transient
assert_eq 0 "$exit_code" "transient first run exit code"
assert_eq no_action "$(printf '%s' "$output" | jq -r .status)" "transient first run waits for the rerun"
assert_eq requested "$(printf '%s' "$output" | jq -r .rerun.action)" "transient first run requests a rerun"
assert_eq 9001 "$(printf '%s' "$output" | jq -r .rerun.runs[0].run_id)" "rerun names the run"
assert_eq "$T2_RUN_URL" "$(printf '%s' "$output" | jq -r .rerun.runs[0].url)" "rerun keeps the run link"
assert_eq 1 "$(rerun_posts)" "exactly one rerun request"

# TC-05. Two transient checks of the same run still request the run once.
t2_state
run_t2 "[$(t2_check 'PR CI Gate' CANCELLED 9001),$(t2_check 'Container Flow' TIMED_OUT 9001)]" '{}' --rerun-transient
assert_eq requested "$(printf '%s' "$output" | jq -r .rerun.action)" "same-run transient checks request a rerun"
assert_eq 1 "$(rerun_posts)" "same run is rerun once"

# TC-05. Duplicate completion event while the rerun is queued or running: no new request.
for run_status in queued in_progress; do
    t2_state "{\"run_attempt\":2,\"status\":\"$run_status\",\"conclusion\":null}"
    run_t2 "$cancelled" '{}' --rerun-transient
    assert_eq 0 "$exit_code" "duplicate event during $run_status exit code"
    assert_eq pending "$(printf '%s' "$output" | jq -r .rerun.action)" "duplicate event during $run_status waits"
    assert_eq 0 "$(rerun_posts)" "duplicate event during $run_status must not rerun again"
done

# TC-05. The rerun failed again on the same head: hand the failure to the rejection path.
t2_state '{"run_attempt":2,"updated_at":"2026-12-16T10:05:00Z"}'
run_t2 "$cancelled" '{}' --rerun-transient
assert_eq 10 "$exit_code" "failed rerun exit code"
assert_eq ci_failed "$(printf '%s' "$output" | jq -r .event_type)" "failed rerun becomes a CI rejection"
assert_eq failure "$(printf '%s' "$output" | jq -r .failed_checks[0].category)" "failed rerun is a general failure"
assert_eq 2 "$(printf '%s' "$output" | jq -r .failed_checks[0].rerun_attempt)" "failed rerun keeps its attempt"
assert_eq 2026-12-16T10:00:00Z "$(printf '%s' "$output" | jq -r .failed_checks[0].first_failed_at)" "failed rerun keeps the first failure time"
assert_eq confirmed "$(printf '%s' "$output" | jq -r .rerun.action)" "failed rerun is confirmed"
assert_eq 0 "$(rerun_posts)" "failed rerun must not rerun a second time"

# TC-05. The rerun ended with an ordinary FAILURE: rejection path with the first failure time.
t2_state '{"run_attempt":2,"conclusion":"failure"}'
run_t2 "[$(t2_check 'PR CI Gate' FAILURE 9001)]" '{}' --rerun-transient
assert_eq ci_failed "$(printf '%s' "$output" | jq -r .event_type)" "rerun FAILURE becomes a CI rejection"
assert_eq 2026-12-16T10:00:00Z "$(printf '%s' "$output" | jq -r .failed_checks[0].first_failed_at)" "rerun FAILURE keeps the first failure time"
assert_eq 0 "$(rerun_posts)" "rerun FAILURE must not rerun"

# TC-05. The rerun passed: nothing to reject.
t2_state '{"run_attempt":2,"conclusion":"success"}'
run_t2 "[$(t2_check 'PR CI Gate' SUCCESS 9001),$(t2_check 'Container Flow' SUCCESS 9001)]" '{}' --rerun-transient
assert_eq 0 "$exit_code" "passed rerun exit code"
assert_eq true "$(printf '%s' "$output" | jq -r .ci.required_passed)" "passed rerun is a CI pass"
assert_eq 0 "$(rerun_posts)" "passed rerun must not rerun"

# TC-05. The run belongs to an older head (head replaced during the rerun): end without rerun.
t2_state '{"head_sha":"def456"}'
run_t2 "$cancelled" '{}' --rerun-transient
assert_eq 0 "$exit_code" "superseded run exit code"
assert_eq superseded "$(printf '%s' "$output" | jq -r .rerun.action)" "superseded run ends"
assert_eq 0 "$(rerun_posts)" "superseded run must not rerun"

# TC-05. No Actions run ID: needs a human, no rerun.
t2_state
run_t2 "[$(t2_check 'PR CI Gate' CANCELLED '')]" '{}' --rerun-transient
assert_eq 20 "$exit_code" "missing run ID exit code"
assert_eq ci_run_unverifiable "$(printf '%s' "$output" | jq -r .reason)" "missing run ID reason"
assert_eq 0 "$(rerun_posts)" "missing run ID must not rerun"

# TC-05. The run cannot be read: needs a human.
t2_state
jq 'del(.runs)' "$T2_ROOT/state.json" > "$T2_ROOT/state.next" && mv "$T2_ROOT/state.next" "$T2_ROOT/state.json"
run_t2 "$cancelled" '{}' --rerun-transient
assert_eq 20 "$exit_code" "unreadable run exit code"
assert_eq ci_run_unverifiable "$(printf '%s' "$output" | jq -r .reason)" "unreadable run reason"

# TC-05. The rerun request is refused (no permission): needs a human with the reason.
t2_state
jq '.rerun_refused = true' "$T2_ROOT/state.json" > "$T2_ROOT/state.next" && mv "$T2_ROOT/state.next" "$T2_ROOT/state.json"
run_t2 "$cancelled" '{}' --rerun-transient
assert_eq 20 "$exit_code" "refused rerun exit code"
assert_eq ci_rerun_failed "$(printf '%s' "$output" | jq -r .reason)" "refused rerun reason"

# TC-05. ACTION_REQUIRED needs a person's approval: needs-human, no rerun.
t2_state
run_t2 "[$(t2_check 'PR CI Gate' ACTION_REQUIRED 9001)]" '{}' --rerun-transient
assert_eq 20 "$exit_code" "action required exit code"
assert_eq ci_action_required "$(printf '%s' "$output" | jq -r .reason)" "action required reason"
assert_eq 0 "$(rerun_posts)" "action required must not rerun"

# TC-05. A general failure next to a transient one is rejected at once, without a rerun.
t2_state
run_t2 "[$(t2_check 'PR CI Gate' FAILURE 9002),$(t2_check 'Container Flow' CANCELLED 9001)]" '{}' --rerun-transient
assert_eq 10 "$exit_code" "general plus transient exit code"
assert_eq ci_failed "$(printf '%s' "$output" | jq -r .event_type)" "general failure is rejected at once"
assert_eq 0 "$(rerun_posts)" "general failure must not wait for a rerun"

# TC-01/TC-05. Non-targets get no rerun request; the T1 rejection path skips them itself.
for case_extra in '{"labels":[{"name":"claude-fallback"}]}:claude_fallback_pr' \
                  '{"isCrossRepository":true}:fork_or_other_repository' \
                  '{"state":"CLOSED"}:pr_not_open'; do
    t2_state
    run_t2 "$cancelled" "${case_extra%:*}" --rerun-transient
    assert_eq skipped "$(printf '%s' "$output" | jq -r .rerun.action)" "non-target ${case_extra##*:} is skipped"
    assert_eq "${case_extra##*:}" "$(printf '%s' "$output" | jq -r .rerun.reason)" "non-target reason ${case_extra##*:}"
    assert_eq 0 "$(rerun_posts)" "non-target ${case_extra##*:} must not rerun"
done
t2_state
jq '.comments = []' "$T2_ROOT/state.json" > "$T2_ROOT/state.next" && mv "$T2_ROOT/state.next" "$T2_ROOT/state.json"
run_t2 "$cancelled" '{}' --rerun-transient
assert_eq not_loop_assigned "$(printf '%s' "$output" | jq -r .rerun.reason)" "codex branch without loop assignment is skipped"
assert_eq 0 "$(rerun_posts)" "unassigned codex branch must not rerun"

# Without --rerun-transient the detector stays read-only (T1 behaviour).
t2_state
run_t2 "$cancelled" '{}'
assert_eq ci_failed "$(printf '%s' "$output" | jq -r .event_type)" "read-only detector keeps the T1 event"
assert_eq transient "$(printf '%s' "$output" | jq -r .failed_checks[0].category)" "read-only detector keeps the category"
assert_eq 0 "$(rerun_posts)" "read-only detector must not rerun"

# TC-06. Failure completed 3 minutes before the rejection issue was created.
t2_head_marker='<!-- jdsnack-ci-rejection pr=7 head=abc123 -->'
measure() {
    # $1 event failed_checks JSON, $2 issue number
    jq -n --argjson checks "$1" '{event_type: "ci_failed", pr: {number: 7, headRefOid: "abc123"}, failed_checks: $checks}' > "$T2_ROOT/event.json"
    set +e
    output="$(
        GH_BIN="$t2_gh" GH_REPO=fixture/repo FAKE_STATE="$T2_ROOT/state.json" FAKE_GH_LOG="$T2_ROOT/gh.log" \
        bash "$DETECTOR" detect --measure-latency --event "$T2_ROOT/event.json" --issue "$2"
    )"
    exit_code=$?
    set -e
}
t2_state
jq --arg marker "$t2_head_marker" '.issues["1000"] = {number: 1000, created_at: "2026-12-16T10:08:00Z",
    html_url: "https://github.com/fixture/repo/issues/1000", body: ($marker + "\nCI 실패")}
  | .issues["310"] = {number: 310, created_at: "2026-12-16T09:30:00Z", html_url: "https://github.com/fixture/repo/issues/310", body: "리뷰 반려 원문"}
  | .issue_comments["310"] = [{created_at: "2026-12-16T10:08:00Z", html_url: "https://github.com/fixture/repo/issues/310#issuecomment-5000", body: ($marker + "\nCI 실패")}]
  | .issue_comments["1000"] = []' "$T2_ROOT/state.json" > "$T2_ROOT/state.next" && mv "$T2_ROOT/state.next" "$T2_ROOT/state.json"
failure_check='[{"name":"PR CI Gate","category":"failure","completedAt":"2026-12-16T10:05:00Z","detailsUrl":"https://github.com/fixture/repo/actions/runs/9001/job/12"}]'
measure "$failure_check" 1000
assert_eq 0 "$exit_code" "latency exit code"
assert_eq measured "$(printf '%s' "$output" | jq -r .status)" "latency status"
assert_eq 3 "$(printf '%s' "$output" | jq -r .minutes)" "failure to new issue is 3 minutes"
assert_eq https://github.com/fixture/repo/issues/1000 "$(printf '%s' "$output" | jq -r .rejection_url)" "latency keeps the issue link"
assert_eq https://github.com/fixture/repo/actions/runs/9001/job/12 "$(printf '%s' "$output" | jq -r .run_urls[0])" "latency keeps the run link"
assert_eq null "$(printf '%s' "$output" | jq -r .minutes_from_first)" "no rerun, no first-failure time"

# TC-06. Comment update on an open rejection issue: measured from the comment.
measure "$failure_check" 310
assert_eq 3 "$(printf '%s' "$output" | jq -r .minutes)" "failure to comment is 3 minutes"
assert_eq https://github.com/fixture/repo/issues/310#issuecomment-5000 "$(printf '%s' "$output" | jq -r .rejection_url)" "latency keeps the comment link"

# TC-06. Rerun case: first failure 5 minutes earlier -> 3 minutes from the final failure, 8 from the first.
measure '[{"name":"PR CI Gate","category":"failure","completedAt":"2026-12-16T10:05:00Z","first_failed_at":"2026-12-16T10:00:00Z","rerun_attempt":2}]' 1000
assert_eq 3 "$(printf '%s' "$output" | jq -r .minutes)" "rerun case final failure is 3 minutes"
assert_eq 8 "$(printf '%s' "$output" | jq -r .minutes_from_first)" "rerun case first failure is 8 minutes"
assert_eq 2026-12-16T10:00:00Z "$(printf '%s' "$output" | jq -r .first_failed_at)" "rerun case keeps the first failure time"

# TC-06. No rejection record for this head: unmeasured, never a guessed number.
jq '.issues["1000"].body = "다른 기록"' "$T2_ROOT/state.json" > "$T2_ROOT/state.next" && mv "$T2_ROOT/state.next" "$T2_ROOT/state.json"
measure "$failure_check" 1000
assert_eq 0 "$exit_code" "missing record exit code"
assert_eq rejection_record_not_found "$(printf '%s' "$output" | jq -r .reason)" "missing record is unmeasured"

printf 'PR feedback detector tests passed\n'
