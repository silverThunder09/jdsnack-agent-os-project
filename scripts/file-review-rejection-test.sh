#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jdsnack-review-rejection-test.XXXXXX")"
trap 'rm -rf "$TEST_ROOT"' EXIT

export GH_BIN="$ROOT_DIR/scripts/test-fixtures/fake-gh/gh" GITHUB_REPOSITORY=fixture/repo
export FAKE_GH_STATE="$TEST_ROOT/gh-state.json" FAKE_GH_LOG="$TEST_ROOT/gh.log"

fail() { printf 'review rejection test failed: %s\n' "$1" >&2; cat "$FAKE_GH_STATE" >&2 || true; exit 1; }
set_state() { printf '%s\n' "$1" > "$FAKE_GH_STATE"; }
printf -- '- decision: NEEDS_HUMAN\n- score: 3\n\n[P2] parser misses the inline heading\n' > "$TEST_ROOT/review.md"
file_issue() {
  bash "$ROOT_DIR/scripts/file-review-rejection.sh" --pr "$1" --report "$TEST_ROOT/review.md" \
    --decision NEEDS_HUMAN --score 3 --run-url https://example.test/run/1
}
pulls='"pulls":[{"number":400,"head":"codex/current-T1","state":"open"},{"number":401,"head":"claude/x","state":"open"}]'

# 1. First rejection: a new issue the loop dispatcher can pick up.
set_state "{$pulls,\"issues\":[]}"
out="$(file_issue 400)"
[ "$(jq -r '.status + " " + (.attempt | tostring)' <<<"$out")" = 'created 1' ] || fail "first rejection: $out"
issue="$(jq -c '.issues[0]' "$FAKE_GH_STATE")"
[ "$(jq -r '.title' <<<"$issue")" = '리뷰 반려: codex/current-T1' ] || fail 'issue title'
[ "$(jq -r '.labels | length' <<<"$issue")" = 0 ] || fail 'first issue must not carry needs-human'
jq -r '.body' <<<"$issue" | grep -q 'parser misses the inline heading' || fail 'issue must carry the review findings'
jq -r '.body' <<<"$issue" | grep -q '자동 수정 시도: 1/3' || fail 'issue must count the attempt'

# 2. A rejection while the issue is still open adds a comment instead of a duplicate.
out="$(file_issue 400)"
[ "$(jq -r '.status' <<<"$out")" = updated ] || fail "open issue: $out"
[ "$(jq '.issues | length' "$FAKE_GH_STATE")" = 1 ] || fail 'open issue must not be duplicated'
[ "$(jq '.comments | length' "$FAKE_GH_STATE")" = 1 ] || fail 'open issue must get the new report as a comment'

# 3. After three closed repair issues the next one goes to the developer.
closed='{"title":"리뷰 반려: codex/current-T1","body":"","labels":["loop:done"],"state":"closed","author":"silverThunder09"}'
set_state "{$pulls,\"issues\":[$(jq -c '.number = 1' <<<"$closed"),$(jq -c '.number = 2' <<<"$closed"),$(jq -c '.number = 3' <<<"$closed")]}"
out="$(file_issue 400)"
[ "$(jq -r '.status' <<<"$out")" = needs_human ] || fail "fourth rejection: $out"
jq -e '.issues[] | select(.state == "open") | .labels | index("needs-human")' "$FAKE_GH_STATE" >/dev/null || fail 'fourth issue must carry needs-human'

# 4. Non-codex branches are left alone.
set_state "{$pulls,\"issues\":[]}"
out="$(file_issue 401)"
[ "$(jq -r '.status' <<<"$out")" = skipped ] || fail "non-codex branch: $out"
[ "$(jq '.issues | length' "$FAKE_GH_STATE")" = 0 ] || fail 'non-codex branch must not file an issue'

echo 'Review rejection filing tests passed'
