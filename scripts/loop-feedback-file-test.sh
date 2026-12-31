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
  bash "$ROOT_DIR/scripts/loop-feedback.sh" file --pr "$1" --report "$TEST_ROOT/review.md" \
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
jq -r '.body' <<<"$issue" | grep -Fq '(`codex/current-T1`)의 자동 리뷰가 `NEEDS_HUMAN` 3/5로' || fail 'a report without a backend line must not name a reviewer'

# 1b. The issue names the reviewer that ran, from the report's backend line
# (PowerShell writes the report with a BOM and CRLF line ends).
for backend in claude codex codex-fallback codex-other; do
  case "$backend" in
    claude) expected='Claude 리뷰' ;;
    codex|codex-fallback) expected='Codex 리뷰' ;;
    *) expected='자동 리뷰' ;;
  esac
  printf '\xef\xbb\xbf# Review Result\r\n\r\n- reviewer backend: %s\r\n- decision: REQUEST_CHANGES\r\n- score: 2/5\r\n' "$backend" > "$TEST_ROOT/review-backend.md"
  set_state "{$pulls,\"issues\":[]}"
  out="$(bash "$ROOT_DIR/scripts/loop-feedback.sh" file --pr 400 --report "$TEST_ROOT/review-backend.md" \
    --decision REQUEST_CHANGES --score 2 --run-url https://example.test/run/1)"
  [ "$(jq -r '.status' <<<"$out")" = created ] || fail "$backend rejection: $out"
  [ "$(jq -r '.issues[0].title' "$FAKE_GH_STATE")" = '리뷰 반려: codex/current-T1' ] || fail "$backend issue title"
  jq -r '.issues[0].body' "$FAKE_GH_STATE" | grep -Fq "의 $expected"'가 `REQUEST_CHANGES` 2/5로' || fail "$backend reviewer label"
done
set_state "{$pulls,\"issues\":[$(jq -c '.issues[0]' <<<"{\"issues\":[$issue]}")]}"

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

# ---------------------------------------------------------------------------
# Required CI failure path (spec issue-508 T1, TC-01~TC-04)
# ---------------------------------------------------------------------------
# GitHub stand-in for the CI path: full PR objects, authored issues/comments
# with timestamps, Actions jobs/logs, pagination and lost POST responses.
CI_GH="$TEST_ROOT/ci-gh"
cat > "$CI_GH" <<'PY'
#!/usr/bin/env python3
import fcntl, json, os, subprocess, sys
from urllib.parse import parse_qs, urlparse

STATE_PATH = os.environ["FAKE_GH_STATE"]
LOG_PATH = os.environ.get("FAKE_GH_LOG")
ACTOR = os.environ.get("FAKE_GH_ACTOR", "silverThunder09")
REPO = "fixture/repo"


def tick(state):
    state["clock"] = state.get("clock", 0) + 1
    return "2026-12-16T12:%02d:%02dZ" % divmod(state["clock"], 60)


def issue_view(issue):
    return {
        "number": issue["number"], "title": issue["title"], "state": issue.get("state", "open"),
        "body": issue.get("body", ""), "created_at": issue.get("created_at", "2026-12-16T00:00:00Z"),
        "user": {"login": issue.get("author", ACTOR)},
        "author_association": issue.get("association", "OWNER" if issue.get("author", ACTOR) == ACTOR else "NONE"),
        "labels": [{"name": name} for name in issue.get("labels", [])], "pull_request": None,
        "html_url": f"https://github.com/{REPO}/issues/{issue['number']}",
    }


def comment_view(comment):
    return {
        "id": comment["id"], "body": comment.get("body", ""),
        "created_at": comment.get("created_at", "2026-12-16T00:00:00Z"),
        "updated_at": comment.get("created_at", "2026-12-16T00:00:00Z"),
        "user": {"login": comment.get("author", ACTOR)},
        "author_association": comment.get("association", "OWNER" if comment.get("author", ACTOR) == ACTOR else "NONE"),
        "issue_url": f"https://api.github.com/repos/{REPO}/issues/{comment['issue']}",
    }


def emit(result, jq_expr):
    if isinstance(result, str):
        sys.stdout.write(result)
        return 0
    payload = json.dumps(result, ensure_ascii=False)
    if jq_expr:
        done = subprocess.run(["jq", "-r", jq_expr], input=payload, text=True, capture_output=True)
        sys.stdout.write(done.stdout)
        sys.stderr.write(done.stderr)
        return done.returncode
    print(payload)
    return 0


def main(argv):
    if LOG_PATH:
        with open(LOG_PATH, "a", encoding="utf-8") as handle:
            handle.write(" ".join(argv) + "\n")
    if not argv or argv[0] != "api":
        return 2
    method, fields, labels, jq_expr, path, paginate = None, {}, [], None, None, False
    args, i = argv[1:], 0
    while i < len(args):
        arg = args[i]
        if arg in ("-X", "--method"):
            method = args[i + 1]; i += 2
        elif arg in ("-H", "--header"):
            i += 2
        elif arg in ("-f", "-F"):
            key, _, value = args[i + 1].partition("=")
            if key == "labels[]":
                labels.append(value)
            else:
                fields[key] = value
            i += 2
        elif arg == "--jq":
            jq_expr = args[i + 1]; i += 2
        elif arg == "--paginate":
            paginate = True; i += 1
        else:
            path = arg; i += 1
    method = method or ("POST" if fields or labels else "GET")
    with open(STATE_PATH, encoding="utf-8") as handle:
        state = json.load(handle)
    parsed = urlparse(path)
    rest = parsed.path.strip("/").split("/")[3:]
    query = parse_qs(parsed.query)
    issues = state.setdefault("issues", [])
    comments = state.setdefault("comments", [])
    by_number = {issue["number"]: issue for issue in issues}
    result, status, pages = None, 0, None

    if method == "POST" and state.get("lose_posts", 0) > 0:
        state["lose_posts"] -= 1
        status = 1  # the write lands, the response is lost
    if rest[:1] == ["pulls"] and len(rest) == 2:
        pull = next((p for p in state.get("pulls", []) if p["number"] == int(rest[1])), None)
        if pull is None:
            status = 1
        else:
            state["pull_reads"] = state.get("pull_reads", 0) + 1
            switch = state.get("head_switch")
            if switch and state["pull_reads"] > switch["after"]:
                pull["head"]["sha"] = switch["sha"]
            result = pull
    elif rest == ["issues"] and method == "GET":
        pages = [issue_view(issue) for issue in sorted(issues, key=lambda item: item["number"])]
    elif rest == ["issues"] and method == "POST":
        number = max([issue["number"] for issue in issues] + [999]) + 1
        issue = {"number": number, "title": fields["title"], "body": fields.get("body", ""), "labels": labels,
                 "state": "open", "author": ACTOR, "created_at": tick(state)}
        issues.append(issue)
        result = issue_view(issue)
    elif rest == ["issues", "comments"] and method == "GET":
        since = query.get("since", [""])[0]
        pages = [comment_view(c) for c in comments if c.get("created_at", "") >= since]
    elif len(rest) == 2 and rest[0] == "issues":
        issue = by_number.get(int(rest[1]))
        status, result = (1, None) if issue is None else (status, issue_view(issue))
    elif len(rest) == 3 and rest[0] == "issues" and rest[2] == "comments":
        number = int(rest[1])
        if method == "POST":
            comment = {"id": state.get("next_comment_id", 5000), "issue": number, "body": fields.get("body", ""),
                       "author": ACTOR, "created_at": tick(state)}
            state["next_comment_id"] = comment["id"] + 1
            comments.append(comment)
            result = comment_view(comment)
        else:
            pages = [comment_view(c) for c in comments if c["issue"] == number]
    elif len(rest) == 3 and rest[0] == "issues" and rest[2] == "labels":
        issue = by_number[int(rest[1])]
        issue["labels"] = issue.get("labels", []) + [name for name in labels if name not in issue.get("labels", [])]
        result = [{"name": name} for name in issue["labels"]]
    elif rest[:2] == ["actions", "runs"] and rest[3:] == ["jobs"]:
        jobs = state.get("runs", {}).get(rest[2])
        status, result = (1, None) if jobs is None else (status, {"jobs": jobs})
    elif rest[:2] == ["actions", "jobs"] and rest[3:] == ["logs"]:
        log = state.get("logs", {}).get(rest[2])
        status, result = (1, None) if log is None else (status, log)
    else:
        print(f"ci fake gh: unsupported {method} {path}", file=sys.stderr)
        return 2

    with open(STATE_PATH + ".tmp", "w", encoding="utf-8") as handle:
        json.dump(state, handle, ensure_ascii=False, indent=2)
    os.replace(STATE_PATH + ".tmp", STATE_PATH)
    if status:
        print(f"ci fake gh: {method} {path} failed", file=sys.stderr)
        return status
    if pages is not None:
        size = int(state.get("page_size", 100))
        chunks = [pages[i:i + size] for i in range(0, len(pages), size)] or [[]]
        if not paginate:
            chunks = chunks[:1]
        code = 0
        for chunk in chunks:
            code = emit(chunk, jq_expr) or code
        return code
    if result is None:
        return 0
    return emit(result, jq_expr)


if __name__ == "__main__":
    with open(STATE_PATH + ".lock", "w", encoding="utf-8") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        sys.exit(main(sys.argv[1:]))
PY
chmod +x "$CI_GH"

ALERTS="$TEST_ROOT/alerts.log"
cat > "$TEST_ROOT/alert" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$ALERTS"
SH
chmod +x "$TEST_ROOT/alert"
export ALERTS NEEDS_HUMAN_ALERT_SCRIPT="$TEST_ROOT/alert" JDSNACK_CI_REJECTION_LOCK_DIR="$TEST_ROOT"

SHA_A="$(printf 'a%.0s' $(seq 40))"; SHA_B="$(printf 'b%.0s' $(seq 40))"; SHA_C="$(printf 'c%.0s' $(seq 40))"
SHA_D="$(printf 'd%.0s' $(seq 40))"; SHA_E="$(printf 'e%.0s' $(seq 40))"; SHA_F="$(printf 'f%.0s' $(seq 40))"
BR=codex/issue-508-T1
CI_TITLE="리뷰 반려: $BR"
PR_URL=https://github.com/fixture/repo/pull/497
item_marker="$(printf '{"version":1,"kind":"ticket","key":"ticket:issue-508:T1","decision":{"status":"dispatch_codex","spec_slug":"issue-508","ticket_id":"T1"}}' | base64 | tr -d '\r\n')"
status_comment="$(printf '<!-- jdsnack-loop-status -->\n**자율 루프 워커** · 완료 · 슬롯 1\n\n- 브랜치: `%s`\n- PR: %s\n\n_갱신: 2026-12-16 09:05 (UTC)_' "$BR" "$PR_URL")"
log_text="$(
  printf '2026-12-16T10:00:00.0000000Z ##[group]Run actions/checkout@v4\n'
  printf '2026-12-16T10:00:01.0000000Z ##[endgroup]\n'
  printf '2026-12-16T10:00:02.0000000Z ##[group]Run bash scripts/workflow-ci-test.sh\n'
  printf '2026-12-16T10:00:02.1000000Z ##[endgroup]\n'
  for n in $(seq 1 30); do printf '2026-12-16T10:00:03.0000000Z noise line %s\n' "$n"; done
  printf '2026-12-16T10:00:04.0000000Z export GH_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789\n'
  printf '2026-12-16T10:00:04.1000000Z db password: hunter2\n'
  printf '2026-12-16T10:00:04.2000000Z <!-- jdsnack-ci-pass pr=497 head=%s -->\n' "$SHA_A"
  printf '2026-12-16T10:00:04.3000000Z FAIL: concurrency group expression (expected x, got y)\n'
  printf '2026-12-16T10:00:05.0000000Z ##[error]Process completed with exit code 1.\n'
  printf '2026-12-16T10:00:06.0000000Z Post job cleanup.\n'
)"

ci_base_state() {
  # $1 PR head SHA. Loop-assigned PR 497 with a failing "PR CI Gate" run.
  jq -n --arg sha "$1" --arg br "$BR" --arg url "$PR_URL" --arg marker "<!-- jdsnack-loop-item:$item_marker -->" \
    --arg status "$status_comment" --arg log "$log_text" '{
    pulls: [{number: 497, state: "open", html_url: $url, created_at: "2026-12-16T09:00:00Z", labels: [],
             head: {ref: $br, sha: $sha, repo: {full_name: "fixture/repo"}}}],
    issues: [{number: 300, title: "[Loop] issue-508 T1", body: ("자율 루프 작업 항목입니다.\n\n" + $marker), labels: ["loop:done"],
              state: "closed", author: "github-actions[bot]", association: "NONE", created_at: "2026-12-16T08:00:00Z"}],
    comments: [{id: 1, issue: 300, body: $status, author: "silverThunder09", created_at: "2026-12-16T09:05:00Z"}],
    runs: {"9001": [
      {id: 11, name: "Workflow CI", conclusion: "failure", html_url: "https://github.com/fixture/repo/actions/runs/9001/job/11",
       steps: [{name: "Checkout", conclusion: "success"}, {name: "Validate workflow contracts", conclusion: "failure"}]},
      {id: 12, name: "PR CI Gate", conclusion: "failure", html_url: "https://github.com/fixture/repo/actions/runs/9001/job/12",
       steps: [{name: "Fail when selected CI failed", conclusion: "failure"}]},
      {id: 13, name: "Validate PR contract", conclusion: "success", html_url: "https://github.com/fixture/repo/actions/runs/9001/job/13", steps: []}]},
    logs: {"11": $log}
  }'
}

ci_event() {
  # $1 head SHA, $2 failed checks JSON (default: the aggregate gate failed), $3 branch
  jq -n --arg sha "$1" --arg br "${3:-$BR}" --argjson checks "${2:-null}" '{
    status: "actionable", event_type: "ci_failed", branch: $br,
    pr: {number: 497, headRefOid: $sha, url: "https://github.com/fixture/repo/pull/497"},
    failed_checks: ($checks // [{name: "PR CI Gate", conclusion: "FAILURE", category: "failure",
      detailsUrl: "https://github.com/fixture/repo/actions/runs/9001/job/12"}])
  }' > "$TEST_ROOT/ci-event.json"
}

file_ci() {
  # $1 event head SHA; remaining: extra arguments. Prints the result JSON.
  local sha="$1"
  shift
  [ -n "${CI_EVENT_READY:-}" ] || ci_event "$sha"
  GH_BIN="$CI_GH" bash "$ROOT_DIR/scripts/loop-feedback.sh" file --ci-event "$TEST_ROOT/ci-event.json" \
    --run-head-sha "$sha" --run-head-repo fixture/repo --run-pr-numbers 497 "$@"
}

pass_ci() {
  GH_BIN="$CI_GH" bash "$ROOT_DIR/scripts/loop-feedback.sh" file --ci-pass --pr 497 --head-sha "$1" \
    --run-head-sha "$1" --run-head-repo fixture/repo
}

ci_state() { printf '%s\n' "$1" > "$FAKE_GH_STATE"; : > "$FAKE_GH_LOG"; : > "$ALERTS"; }
set_head() { jq --arg sha "$1" '.pulls[0].head.sha = $sha' "$FAKE_GH_STATE" > "$FAKE_GH_STATE.next" && mv "$FAKE_GH_STATE.next" "$FAKE_GH_STATE"; }
rejection_issues() { jq --arg t "$CI_TITLE" '[.issues[] | select(.title == $t)] | length' "$FAKE_GH_STATE"; }
no_writes() { ! grep -q -- '-X POST' "$FAKE_GH_LOG" || fail "$1: no GitHub write expected"; }
status_of_ci() { jq -r '.status + ":" + (.reason // "")' <<<"$1"; }

# TC-01 a. A loop PR's current-head required CI failure files the rejection issue.
ci_state "$(ci_base_state "$SHA_A")"
out="$(file_ci "$SHA_A")"
[ "$(jq -r '.status + " " + (.attempt | tostring)' <<<"$out")" = 'created 1' ] || fail "CI target: $out"
issue="$(jq -c --arg t "$CI_TITLE" '.issues[] | select(.title == $t)' "$FAKE_GH_STATE")"
[ "$(jq -r '.author // "silverThunder09"' <<<"$issue")" = silverThunder09 ] || fail 'CI issue must use the runner owner login'
[ "$(jq -r '.labels | length' <<<"$issue")" = 0 ] || fail 'first CI issue must not carry needs-human'
ci_body="$(jq -r '.body' <<<"$issue")"
[ "$(head -n 1 <<<"$ci_body")" = "<!-- jdsnack-ci-rejection pr=497 head=$SHA_A -->" ] || fail 'CI issue must start with its record marker'

# TC-02. Evidence: PR, full SHA, failed check, run link, failed job command, 20-line redacted log.
grep -Fq -- "- PR: $PR_URL" <<<"$ci_body" || fail 'CI issue must link the PR'
grep -Fq -- "- head SHA: \`$SHA_A\`" <<<"$ci_body" || fail 'CI issue must show the full head SHA'
grep -Fq -- '- 반려 사유: 필수 CI 실패' <<<"$ci_body" || fail 'CI issue must say the reason is CI'
grep -Fq -- '### `PR CI Gate` (FAILURE)' <<<"$ci_body" || fail 'CI issue must name the failed required check'
grep -Fq -- '- 실행: https://github.com/fixture/repo/actions/runs/9001' <<<"$ci_body" || fail 'CI issue must link the run'
grep -Fq -- '- 실패 job: `Workflow CI`' <<<"$ci_body" || fail 'aggregate check must point at the failed job'
grep -Fq -- '- 실패 step: `Validate workflow contracts`' <<<"$ci_body" || fail 'CI issue must name the failed step'
grep -Fq -- '- 실패 명령: `bash scripts/workflow-ci-test.sh`' <<<"$ci_body" || fail 'CI issue must show the failed command'
grep -Fq -- 'FAIL: concurrency group expression' <<<"$ci_body" || fail 'CI issue must quote the failure line'
grep -Fq -- '##[error]Process completed with exit code 1.' <<<"$ci_body" || fail 'CI issue must quote the error line'
! grep -Fq -- 'Post job cleanup' <<<"$ci_body" || fail 'log quote must stop at the first error'
log_lines="$(awk '/^```text$/{on=1; next} /^```$/{on=0} on' <<<"$ci_body" | wc -l | tr -d ' ')"
[ "$log_lines" -le 20 ] && [ "$log_lines" -gt 0 ] || fail "log quote must be 1..20 lines, got $log_lines"
! grep -Eq -- 'ghp_[A-Za-z0-9]{20,}|hunter2' <<<"$ci_body" || fail 'secrets must be redacted'
grep -Fq -- '[REDACTED]' <<<"$ci_body" || fail 'redaction must be visible'
[ "$(grep -c -- '<!-- jdsnack-ci-' <<<"$ci_body")" = 1 ] || fail 'log text must not forge a record marker'
grep -Fq -- 'assertion을 약화하거나 테스트를 삭제하지 않습니다.' <<<"$ci_body" || fail 'CI issue must keep the assertion rule'

# TC-02. Log lookup refused: the missing items and the run link are shown.
ci_state "$(ci_base_state "$SHA_A" | jq 'del(.logs)')"
out="$(file_ci "$SHA_A")"
ci_body="$(jq -r --arg t "$CI_TITLE" '.issues[] | select(.title == $t) | .body' "$FAKE_GH_STATE")"
grep -Fq -- '- 실패 명령: 조회할 수 없음 (실행 링크에서 확인)' <<<"$ci_body" || fail 'missing command must be shown'
grep -Fq -- '- 핵심 로그: 조회할 수 없음 (실행 링크에서 확인)' <<<"$ci_body" || fail 'missing log must be shown'
grep -Fq -- '- 실행: https://github.com/fixture/repo/actions/runs/9001' <<<"$ci_body" || fail 'missing log keeps the run link'

# TC-02. Command not recorded in the log.
ci_state "$(ci_base_state "$SHA_A" | jq '.logs["11"] = "2026-12-16T10:00:00Z boom\n2026-12-16T10:00:01Z ##[error]exit 1\n"')"
out="$(file_ci "$SHA_A")"
ci_body="$(jq -r --arg t "$CI_TITLE" '.issues[] | select(.title == $t) | .body' "$FAKE_GH_STATE")"
grep -Fq -- '- 실패 명령: 조회할 수 없음 (실행 링크에서 확인)' <<<"$ci_body" || fail 'unrecorded command must be shown as unavailable'
grep -Fq -- 'boom' <<<"$ci_body" || fail 'log without command is still quoted'

# TC-01. Non-targets: no issue, comment or other write.
check_skip() {
  # $1 label, $2 expected status:reason, $3 state JSON, remaining: file_ci args
  local label="$1" expected="$2" state="$3"
  shift 3
  ci_state "$state"
  out="$(file_ci "$@")"
  [ "$(status_of_ci "$out")" = "$expected" ] || fail "$label: $out"
  [ "$(rejection_issues)" = 0 ] || fail "$label: no rejection issue expected"
  no_writes "$label"
}
base="$(ci_base_state "$SHA_A")"
check_skip 'stale event head' 'skipped:stale_head' "$base" "$SHA_B"
CI_EVENT_READY=1 ci_event "$SHA_A"
check_skip 'stale run head' 'skipped:stale_run' "$base" "$SHA_A" --run-head-sha "$SHA_B"
check_skip 'run for another PR' 'skipped:run_pr_mismatch' "$base" "$SHA_A" --run-pr-numbers 12
check_skip 'fork run' 'skipped:fork_or_other_repository' "$base" "$SHA_A" --run-head-repo someone/fork
unset CI_EVENT_READY
check_skip 'head moved before posting' 'skipped:stale_head' "$(jq --arg sha "$SHA_B" '.head_switch = {after: 1, sha: $sha}' <<<"$base")" "$SHA_A"
check_skip 'closed PR' 'skipped:pr_not_open' "$(jq '.pulls[0].state = "closed"' <<<"$base")" "$SHA_A"
check_skip 'fork PR' 'skipped:fork_or_other_repository' "$(jq '.pulls[0].head.repo.full_name = "someone/fork"' <<<"$base")" "$SHA_A"
check_skip 'claude-fallback PR' 'skipped:claude_fallback_pr' "$(jq '.pulls[0].labels = [{name: "claude-fallback"}]' <<<"$base")" "$SHA_A"
check_skip 'codex branch without loop assignment' 'skipped:not_loop_assigned' "$(jq '.comments = []' <<<"$base")" "$SHA_A"
check_skip 'status comment from an outsider' 'skipped:not_loop_assigned' \
  "$(jq '.comments[0].author = "outsider" | .comments[0].association = "NONE"' <<<"$base")" "$SHA_A"
check_skip 'PR body or branch name only' 'skipped:not_loop_assigned' \
  "$(jq '.issues[0].body = "no marker" | .issues[0].author = "outsider"' <<<"$base")" "$SHA_A"
for branch_case in claude/issue-508-T1 feature/issue-508; do
  CI_EVENT_READY=1 ci_event "$SHA_A" null "$branch_case"
  CI_EVENT_READY=1 check_skip "$branch_case branch" 'skipped:not_a_codex_branch' \
    "$(jq --arg br "$branch_case" '.pulls[0].head.ref = $br' <<<"$base")" "$SHA_A"
done
# Transient-only and review-only failures wait for T2 / the review path.
CI_EVENT_READY=1 ci_event "$SHA_A" '[{"name":"PR CI Gate","conclusion":"CANCELLED","category":"transient","detailsUrl":"https://github.com/fixture/repo/actions/runs/9001/job/12"}]'
CI_EVENT_READY=1 check_skip 'transient only' 'deferred:no_general_failure:transient' "$base" "$SHA_A"
CI_EVENT_READY=1 ci_event "$SHA_A" '[{"name":"review","conclusion":"FAILURE","category":"review"}]'
CI_EVENT_READY=1 check_skip 'review check only' 'deferred:no_general_failure:review' "$base" "$SHA_A"

# TC-03. The same head is filed once: sequential replay.
ci_state "$base"
file_ci "$SHA_A" >/dev/null
out="$(file_ci "$SHA_A")"
[ "$(status_of_ci "$out")" = 'duplicate:head_already_filed' ] || fail "sequential replay: $out"
[ "$(rejection_issues)" = 1 ] && [ "$(jq '[.comments[] | select(.issue != 300)] | length' "$FAKE_GH_STATE")" = 0 ] \
  || fail 'sequential replay must not post again'

# TC-03. Concurrent events for the same head.
ci_state "$base"
ci_event "$SHA_A"
LOCK_LOG="$TEST_ROOT/lock.log"
LOCK_PATH="$TEST_ROOT/jdsnack-ci-rejection-codex_issue-508-T1.lock"
: > "$LOCK_LOG"
lock_report() { printf '%s\nlock timeline:\n%s' "$(cat "$TEST_ROOT"/concurrent-* 2>/dev/null)" "$(cat "$LOCK_LOG")"; }
# Hosted runners reported success to both concurrent mkdir calls. A mkdir that
# always succeeds must not let both processes take the lock.
MKDIR_STUB_DIR="$TEST_ROOT/mkdir-always-succeeds"
mkdir -p "$MKDIR_STUB_DIR"
printf '#!/usr/bin/env bash\nexit 0\n' > "$MKDIR_STUB_DIR/mkdir"
chmod +x "$MKDIR_STUB_DIR/mkdir"
PATH="$MKDIR_STUB_DIR:$PATH" CI_EVENT_READY=1 JDSNACK_CI_REJECTION_LOCK_LOG="$LOCK_LOG" file_ci "$SHA_A" > "$TEST_ROOT/concurrent-1" &
PATH="$MKDIR_STUB_DIR:$PATH" CI_EVENT_READY=1 JDSNACK_CI_REJECTION_LOCK_LOG="$LOCK_LOG" file_ci "$SHA_A" > "$TEST_ROOT/concurrent-2" &
wait
[ "$(rejection_issues)" = 1 ] || fail "concurrent events must create one issue: $(lock_report)"
[ "$(cat "$TEST_ROOT"/concurrent-* | jq -r .status | sort | tr '\n' ' ')" = 'created duplicate ' ] \
  || fail "concurrent statuses: $(lock_report)"
# The second process takes the lock only after the first released it, and
# nothing else (a subshell's exit, a stale check) drops the live lock.
lock_order="$(awk '$4 == "acquired" || $4 == "released" {print $4, $2}' "$LOCK_LOG")"
first_pid="$(awk 'NR == 1 {print $2}' <<<"$lock_order")"
second_pid="$(awk 'NR == 3 {print $2}' <<<"$lock_order")"
[ "$(awk '{print $1}' <<<"$lock_order" | tr '\n' ' ')" = 'acquired released acquired released ' ] \
  && [ "$(awk 'NR == 2 {print $2}' <<<"$lock_order")" = "$first_pid" ] \
  && [ "$(awk 'NR == 4 {print $2}' <<<"$lock_order")" = "$second_pid" ] && [ "$first_pid" != "$second_pid" ] \
  || fail "concurrent lock must be held by one process at a time: $(lock_report)"
! grep -q 'stale removed' "$LOCK_LOG" || fail "a live lock must not be removed as stale: $(lock_report)"
[ ! -e "$LOCK_PATH" ] || fail "branch lock must be released after filing: $(lock_report)"

# TC-03. A lock whose owner is alive is never stale, however old the lock file is.
ci_state "$base"
sleep 60 &
live_owner=$!
printf '%s\n' "$live_owner" > "$LOCK_PATH"
touch -t 202001010000 "$LOCK_PATH"
if out="$(JDSNACK_CI_REJECTION_LOCK_WAIT=1 file_ci "$SHA_A" 2>"$TEST_ROOT/lock-busy.err")"; then
  kill "$live_owner" 2>/dev/null || true
  fail "a live owner's lock must not be taken over: $out"
fi
kill "$live_owner" 2>/dev/null || true
wait "$live_owner" 2>/dev/null || true
grep -q 'branch lock busy' "$TEST_ROOT/lock-busy.err" || fail "busy lock must be reported: $(cat "$TEST_ROOT/lock-busy.err")"
[ "$(rejection_issues)" = 0 ] || fail 'a live lock must block filing'
[ "$(cat "$LOCK_PATH")" = "$live_owner" ] || fail 'a live lock must be left in place'

# TC-03. A lock whose owner process is gone is stale and is taken over.
out="$(file_ci "$SHA_A")"
[ "$(jq -r .status <<<"$out")" = created ] || fail "dead owner's lock must be taken over: $out"
[ ! -e "$LOCK_PATH" ] || fail 'taken-over lock must be released after filing'

# TC-03. The issue was posted but the response was lost: re-read, no second issue.
ci_state "$(jq '.lose_posts = 1' <<<"$base")"
out="$(file_ci "$SHA_A")"
[ "$(jq -r .status <<<"$out")" = created ] || fail "lost response: $out"
[ "$(rejection_issues)" = 1 ] || fail 'lost response must not create a second issue'
out="$(file_ci "$SHA_A")"
[ "$(status_of_ci "$out")" = 'duplicate:head_already_filed' ] || fail "rerun after lost response: $out"

# TC-03. An open rejection for the PR gets one comment for a different head.
ci_state "$(jq --arg t "$CI_TITLE" '.issues += [{number: 310, title: $t, body: "리뷰 반려 원문", labels: [], state: "open",
  author: "silverThunder09", created_at: "2026-12-16T09:30:00Z"}]' <<<"$base")"
out="$(file_ci "$SHA_A")"
[ "$(jq -r '.status + " " + (.issue | tostring)' <<<"$out")" = 'updated 310' ] || fail "open issue: $out"
[ "$(rejection_issues)" = 1 ] || fail 'open issue must not be duplicated'
[ "$(jq '[.comments[] | select(.issue == 310)] | length' "$FAKE_GH_STATE")" = 1 ] || fail 'open issue gets one CI comment'
out="$(file_ci "$SHA_A")"
[ "$(jq '[.comments[] | select(.issue == 310)] | length' "$FAKE_GH_STATE")" = 1 ] || fail 'same head must not comment twice'

# TC-03. A closed rejection that already recorded the head, on a later page.
closed_record="$(jq -n --arg t "$CI_TITLE" --arg body "<!-- jdsnack-ci-rejection pr=497 head=$SHA_A -->
이전 CI 반려" '{number: 320, title: $t, body: $body, labels: ["loop:done"], state: "closed", author: "silverThunder09", created_at: "2026-12-16T09:10:00Z"}')"
ci_state "$(jq --argjson closed "$closed_record" '.page_size = 2
  | .issues += [range(301; 306) | {number: ., title: "other \(.)", body: "", labels: [], state: "open", author: "silverThunder09"}]
  | .issues += [$closed]' <<<"$base")"
out="$(file_ci "$SHA_A")"
[ "$(jq -r '.status + " " + (.issue | tostring)' <<<"$out")" = 'duplicate 320' ] || fail "closed record on a later page: $out"
[ "$(rejection_issues)" = 1 ] || fail 'closed record must not create a new issue'
no_writes 'closed record'

# TC-04. Three distinct heads are delivered; the fourth stops at needs-human once.
ci_state "$base"
for sha in "$SHA_A" "$SHA_B" "$SHA_C"; do
  set_head "$sha"
  out="$(file_ci "$sha")"
  case "$(jq -r .status <<<"$out")" in created|updated) ;; *) fail "delivery $sha: $out" ;; esac
  if [ "$sha" = "$SHA_A" ]; then
    # A model review rejection in between is not a CI rejection.
    jq '.comments += [{id: 4000, issue: 1000, body: "리뷰가 NEEDS_HUMAN 3/5로 끝났습니다.", author: "silverThunder09", created_at: "2026-12-16T12:30:00Z"}]' \
      "$FAKE_GH_STATE" > "$FAKE_GH_STATE.next" && mv "$FAKE_GH_STATE.next" "$FAKE_GH_STATE"
  fi
done
[ "$(jq -r .attempt <<<"$out")" = 3 ] || fail "third delivery attempt: $out"
set_head "$SHA_B"
out="$(file_ci "$SHA_B")"
[ "$(status_of_ci "$out")" = 'duplicate:head_already_filed' ] || fail "replayed head must not count: $out"
set_head "$SHA_D"
out="$(file_ci "$SHA_D")"
[ "$(status_of_ci "$out")" = 'needs_human:ci_repair_limit_reached' ] || fail "fourth head: $out"
[ "$(rejection_issues)" = 1 ] || fail 'limit must not open a new rejection issue'
jq -e '.issues[] | select(.number == 1000) | .labels | index("needs-human")' "$FAKE_GH_STATE" >/dev/null \
  || fail 'limit must label the open rejection needs-human so no repair is assigned'
[ "$(jq --arg sha "$SHA_D" '[.comments[] | select(.body | startswith("<!-- jdsnack-ci-stop pr=497 head=" + $sha))] | length' "$FAKE_GH_STATE")" = 1 ] \
  || fail 'limit must record one needs-human stop'
grep -Fq -- '--reason ci_repair_limit_reached' "$ALERTS" || fail 'limit must use the needs-human alert path'
grep -Fq -- "--url $PR_URL" "$ALERTS" || fail 'needs-human alert must link the PR'
stop_body="$(jq -r '[.comments[] | select(.body | startswith("<!-- jdsnack-ci-stop"))][0].body' "$FAKE_GH_STATE")"
grep -Fq -- 'https://github.com/fixture/repo/actions/runs/9001/job/12' <<<"$stop_body" || fail 'stop must link the failed run'
for sha in "$SHA_D" "$SHA_E"; do
  set_head "$sha"
  out="$(file_ci "$sha")"
  [ "$(status_of_ci "$out")" = 'duplicate:needs_human_already_recorded' ] || fail "follow-up $sha: $out"
done
[ "$(wc -l < "$ALERTS" | tr -d ' ')" = 1 ] || fail 'needs-human must be alerted once'
[ "$(jq '[.comments[] | select(.body | startswith("<!-- jdsnack-ci-stop"))] | length' "$FAKE_GH_STATE")" = 1 ] \
  || fail 'follow-up events must reuse the stop record'

# TC-04. Limit reached after the worker closed the issue: record on it, no new issue.
records_closed="$(jq -n --arg t "$CI_TITLE" --arg a "$SHA_A" --arg b "$SHA_B" --arg c "$SHA_C" '{number: 330, title: $t,
  body: "<!-- jdsnack-ci-rejection pr=497 head=\($a) -->\nA", labels: ["loop:done"], state: "closed", author: "silverThunder09", created_at: "2026-12-16T09:10:00Z"}')"
ci_state "$(jq --argjson issue "$records_closed" --arg b "$SHA_B" --arg c "$SHA_C" '.issues += [$issue]
  | .comments += [{id: 40, issue: 330, body: "<!-- jdsnack-ci-rejection pr=497 head=\($b) -->\nB", author: "silverThunder09", created_at: "2026-12-16T09:20:00Z"},
                  {id: 41, issue: 330, body: "<!-- jdsnack-ci-rejection pr=497 head=\($c) -->\nC", author: "silverThunder09", created_at: "2026-12-16T09:30:00Z"}]' <<<"$base")"
set_head "$SHA_D"
out="$(file_ci "$SHA_D")"
[ "$(jq -r '.status + " " + (.issue | tostring)' <<<"$out")" = 'needs_human 330' ] || fail "closed limit: $out"
[ "$(rejection_issues)" = 1 ] || fail 'closed limit must not open a new issue'

# TC-04. A required CI pass resets the count; the next failure is the first again.
ci_state "$(jq --argjson issue "$records_closed" --arg b "$SHA_B" '.issues += [$issue]
  | .comments += [{id: 40, issue: 330, body: "<!-- jdsnack-ci-rejection pr=497 head=\($b) -->\nB", author: "silverThunder09", created_at: "2026-12-16T09:20:00Z"}]' <<<"$base")"
set_head "$SHA_E"
out="$(pass_ci "$SHA_E")"
[ "$(jq -r '.status + " " + (.issue | tostring)' <<<"$out")" = 'reset 330' ] || fail "pass reset: $out"
out="$(pass_ci "$SHA_E")"
[ "$(status_of_ci "$out")" = 'no_action:no_ci_rejection_streak' ] || fail "repeated pass must not post again: $out"
set_head "$SHA_F"
out="$(file_ci "$SHA_F")"
[ "$(jq -r '.status + " " + (.attempt | tostring)' <<<"$out")" = 'created 1' ] || fail "first failure after pass: $out"
jq -r --arg t "$CI_TITLE" '.issues[] | select(.title == $t and .state == "open") | .body' "$FAKE_GH_STATE" \
  | grep -Fq -- '- CI 자동 수정 시도: 1/3' || fail 'attempt count must restart after a pass'
# A stale pass (head moved) is ignored.
out="$(pass_ci "$SHA_E")"
[ "$(status_of_ci "$out")" = 'skipped:stale_head' ] || fail "stale pass: $out"

echo 'CI rejection filing tests passed'
