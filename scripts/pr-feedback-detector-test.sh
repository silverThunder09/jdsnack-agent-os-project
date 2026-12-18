#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DETECTOR="$ROOT_DIR/scripts/pr-feedback-detector.sh"
FIXTURE_GH="$ROOT_DIR/scripts/test-fixtures/pr-feedback-detector/gh"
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
        bash "$DETECTOR" --branch "$branch"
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
        bash "$DETECTOR" --branch codex/example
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
    bash "$DETECTOR" --branch codex/example
)"
exit_code=$?
set -e
assert_eq 20 "$exit_code" "invalid diff limit exit code"
assert_eq needs_human "$(printf '%s' "$output" | jq -r .status)" "invalid diff limit status"

set +e
bash "$DETECTOR" --branch codex/example --diff-limit not-a-number >/dev/null 2>&1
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
    bash "$DETECTOR" --branch codex/example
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
    bash "$DETECTOR" --branch codex/example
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
    bash "$DETECTOR" --branch codex/example
)"
exit_code=$?
set -e
assert_eq 20 "$exit_code" "jq unavailable exit code"
assert_eq needs_human "$(printf '%s' "$output" | jq -r .status)" "jq unavailable status"

run_detector no_action feature/not-codex
assert_eq 0 "$exit_code" "non-Codex branch exit code"
assert_eq no_action "$(printf '%s' "$output" | jq -r .status)" "non-Codex branch status"

printf 'PR feedback detector tests passed\n'
