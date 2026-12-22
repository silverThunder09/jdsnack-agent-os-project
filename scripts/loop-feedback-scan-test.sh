#!/usr/bin/env bash
set -euo pipefail

# loop-feedback scan (thin loop step 5, ADR-047): the owner-PC worker checks
# every open loop PR, files one CI result per head, and the workflow that ran
# per CI completion is gone.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jdsnack-feedback-scan-test.XXXXXX")"
trap 'rm -rf "$TEST_ROOT"' EXIT
fail() { printf 'loop-feedback scan test failed: %s\n' "$1" >&2; cat "$TEST_ROOT/calls.log" >&2 2>/dev/null || true; exit 1; }

# Copy the connector and load test doubles for the detect and file modes just
# before its mode dispatch. scan runs those modes as new processes of the copy.
mkdir -p "$TEST_ROOT/scripts"
cp "$ROOT_DIR/scripts/loop-common.sh" "$TEST_ROOT/scripts/"
awk '/^case "\$\{1:-\}" in$/ { print "[ -z \"${FEEDBACK_TEST_OVERRIDES:-}\" ] || . \"$FEEDBACK_TEST_OVERRIDES\"" } { print }' \
  "$ROOT_DIR/scripts/loop-feedback.sh" > "$TEST_ROOT/scripts/loop-feedback.sh"
grep -q 'FEEDBACK_TEST_OVERRIDES' "$TEST_ROOT/scripts/loop-feedback.sh" || fail 'mode dispatch was not found'

cat > "$TEST_ROOT/overrides.sh" <<'SH'
feedback_detect() {
  printf 'detect %s\n' "$*" >> "$CALLS"
  case "$*" in *--measure-latency*) printf '{"status":"measured","minutes":3}\n'; exit 0 ;; esac
  local branch=""
  while [ "$#" -gt 0 ]; do [ "$1" = --branch ] && branch="$2"; shift; done
  case "$branch" in
    codex/a|codex/f) printf '{"status":"actionable","event_type":"ci_failed","ci":{"required_passed":false}}\n'; exit 10 ;;
    codex/b) printf '{"status":"no_action","ci":{"pr_number":702,"head_sha":"b1","required_passed":true},"rerun":null}\n'; exit 0 ;;
    *) printf '{"status":"no_action","ci":{"required_passed":false},"rerun":{"action":"pending"}}\n'; exit 0 ;;
  esac
}
feedback_file() {
  printf 'file %s\n' "$*" >> "$CALLS"
  case "$*" in
    *--run-pr-numbers\ 707*) printf '{"status":"deferred","reason":"no_general_failure:transient"}\n' ;;
    *--ci-event*) printf '{"status":"created","issue":900}\n' ;;
    *) printf '{"status":"reset","issue":901}\n' ;;
  esac
  exit 0
}
SH

cat > "$TEST_ROOT/gh" <<'SH'
#!/usr/bin/env bash
printf 'gh %s\n' "$*" >> "$CALLS"
filter=""
while [ "$#" -gt 0 ]; do [ "$1" = --jq ] && filter="$2"; shift; done
jq -c "$filter" "$PULLS"
SH
chmod +x "$TEST_ROOT/gh"
cat > "$TEST_ROOT/pulls.json" <<'JSON'
[
  {"number": 701, "head": {"ref": "codex/a", "sha": "a1", "repo": {"full_name": "fixture/repo"}}, "labels": []},
  {"number": 702, "head": {"ref": "codex/b", "sha": "b1", "repo": {"full_name": "fixture/repo"}}, "labels": [{"name": "Risk: Light"}]},
  {"number": 703, "head": {"ref": "codex/c", "sha": "c1", "repo": {"full_name": "fixture/repo"}}, "labels": [{"name": "needs-human"}]},
  {"number": 704, "head": {"ref": "codex/d", "sha": "d1", "repo": {"full_name": "someone/fork"}}, "labels": []},
  {"number": 705, "head": {"ref": "feature/x", "sha": "e1", "repo": {"full_name": "fixture/repo"}}, "labels": []},
  {"number": 706, "head": {"ref": "codex/e", "sha": "f1", "repo": {"full_name": "fixture/repo"}}, "labels": []},
  {"number": 707, "head": {"ref": "codex/f", "sha": "g1", "repo": {"full_name": "fixture/repo"}}, "labels": []}
]
JSON

export CALLS="$TEST_ROOT/calls.log" PULLS="$TEST_ROOT/pulls.json" GH_BIN="$TEST_ROOT/gh" GITHUB_REPOSITORY=fixture/repo
export FEEDBACK_TEST_OVERRIDES="$TEST_ROOT/overrides.sh"
state="$TEST_ROOT/state/feedback-seen"
scan() { bash "$TEST_ROOT/scripts/loop-feedback.sh" scan --state "$state"; }

: > "$CALLS"
out="$(scan)" || fail 'scan exited non-zero'
detected="$(grep -o '^detect --repo fixture/repo --branch [^ ]* --rerun-transient$' "$CALLS" | awk '{print $5}' | sort | tr '\n' ' ')"
[ "$detected" = "codex/a codex/b codex/e codex/f " ] || fail "only this repository's codex/ PRs without needs-human are checked, with a transient rerun: $detected"
grep -qx 'file --ci-event .* --run-head-sha a1 --run-head-repo fixture/repo --run-pr-numbers 701' "$CALLS" || fail 'a CI failure must be filed for the current head'
grep -q '^detect --repo fixture/repo --measure-latency --event .* --issue 900$' "$CALLS" || fail 'a filed CI rejection must record its latency'
grep -qx 'file --ci-pass --pr 702 --head-sha b1 --run-head-sha b1 --run-head-repo fixture/repo' "$CALLS" || fail 'a required CI pass must reset the CI repair count'
if grep -q -- '--run-pr-numbers 706\|--pr 706' "$CALLS"; then fail 'a pending CI result must file nothing'; fi
printf '%s\n' "$out" | jq -e 'select(.pr == 701) | .action == "ci_failed" and .result.latency.minutes == 3' >/dev/null || fail "scan must report the filed result: $out"
printf '%s\n' "$out" | jq -e 'select(.pr == 706) | .action == "none" and .rerun.action == "pending"' >/dev/null || fail "scan must report the rerun state: $out"
grep -qx '701 a1 ci_failed' "$state" && grep -qx '702 b1 ci_passed' "$state" || fail 'filed heads must be remembered'
if grep -q '^707 ' "$state"; then fail 'a deferred result must be retried'; fi

: > "$CALLS"
scan >/dev/null || fail 'second scan exited non-zero'
if grep -q -- '--run-pr-numbers 701\|--ci-pass --pr 702' "$CALLS"; then fail 'a head already filed must not be filed again'; fi
grep -q -- '--run-pr-numbers 707' "$CALLS" || fail 'a deferred head must be filed again on the next scan'

# A failed PR listing stops the scan with a needs_human result.
printf 'not json' > "$PULLS"
set +e
out="$(scan 2>/dev/null)"
code=$?
set -e
[ "$code" = 20 ] && printf '%s' "$out" | jq -e '.reason == "pull_request_list_failed"' >/dev/null || fail "a failed PR listing must stop with needs_human: $code $out"

# Wiring: loop-run runs the scan on its own pass; no workflow runs per CI completion.
runner="$ROOT_DIR/scripts/loop-run.mjs"
grep -Fq "feedbackSeconds: intEnv('JDSNACK_LOOP_FEEDBACK_SECONDS', 300)" "$runner" || fail 'loop-run must scan every 5 minutes by default'
grep -Fq "'scripts/loop-feedback.sh'), 'scan', '--state'" "$runner" || fail 'loop-run must run the scan with its own state file'
grep -Fq "path.join(this.cfg.stateDir, 'feedback-seen')" "$runner" || fail 'loop-run must keep the scan state in its state directory'
awk '/async tick\(\)/ { tick = NR } tick && /ensureToken\(\)/ && !token { token = NR } tick && /await this.feedbackScan\(\)/ && !scan { scan = NR } tick && /this.fillSlots\(\)/ && !fill { fill = NR } END { exit !(token && scan > token && fill > scan) }' "$runner" \
  || fail 'loop-run must scan after it has a token and before it takes an item'
[ ! -e "$ROOT_DIR/.github/workflows/pr-feedback-detector.yml" ] || fail 'the per-CI-run feedback workflow must be removed'
grep -q 'bash scripts/loop-feedback.sh file \\' "$ROOT_DIR/.github/workflows/codex-branch-review.yml" || fail 'the review workflow must file rejections through loop-feedback'
for old in file-review-rejection.sh pr-feedback-detector.sh; do
  [ ! -e "$ROOT_DIR/scripts/$old" ] || fail "scripts/$old must be merged into loop-feedback.sh"
done

printf 'Loop feedback scan tests passed\n'
