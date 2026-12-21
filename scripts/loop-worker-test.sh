#!/usr/bin/env bash
set -euo pipefail
export JDSNACK_BUILD_TOOLS=native  # stay on fixture tools inside WSL

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jdsnack-loop-worker-test.XXXXXX")"
trap '[ -n "${KEEP:-}" ] || rm -rf "$TEST_ROOT"' EXIT

FAKE_GH="$ROOT_DIR/scripts/test-fixtures/fake-gh/gh"
export GH_BIN="$FAKE_GH" GITHUB_REPOSITORY=fixture/repo GH_TOKEN=fixture-token
export FAKE_GH_STATE="$TEST_ROOT/gh-state.json" FAKE_GH_LOG="$TEST_ROOT/gh.log"
export JDSNACK_LOOP_HOME="$TEST_ROOT/home"
export JDSNACK_LOOP_GUARD_DIR="$TEST_ROOT/shared-guards"
export JDSNACK_LOOP_EXECUTOR_SCRIPT="$TEST_ROOT/executor.sh"
export JDSNACK_LOOP_HEARTBEAT_SECONDS=1
export JDSNACK_LOOP_FEEDBACK_SECONDS=0  # loop-feedback scan has its own test
unset JDSNACK_LOOP_SLOTS

fail() { printf 'loop worker test failed: %s\n' "$1" >&2; cat "$FAKE_GH_STATE" >&2 || true; exit 1; }

# Worker clone: only backends.json and scripts are read from it.
REPO="$TEST_ROOT/repo"
mkdir -p "$REPO/scripts" "$REPO/.github"
cp "$ROOT_DIR/backends.json" "$REPO/"
cp "$ROOT_DIR/.github/pull_request_template.md" "$REPO/.github/"
cp "$ROOT_DIR/scripts/"{loop-common.sh,loop-worker.sh,autonomous-spec-loop.sh,publish-codex-branch.sh,pr-contract-test.sh,commit_title.py,stop-worktree-processes.ps1} "$REPO/scripts/"
git -C "$REPO" init -q -b main
git -C "$REPO" -c user.name=t -c user.email=t@example.com add -A
git -C "$REPO" -c user.name=t -c user.email=t@example.com commit -qm fixture

cat > "$JDSNACK_LOOP_EXECUTOR_SCRIPT" <<'SH'
#!/usr/bin/env bash
set -eu
decision_file=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --decision-file) decision_file="$2"; shift 2 ;;
    *) shift ;;
  esac
done
printf 'decision=%s\n' "$(jq -c . "$decision_file")"
printf 'issue_title=%s\n' "${JDSNACK_ISSUE_TITLE:-}"
# Like codex exec, wait for stdin EOF. An open stdin must not hang the run.
timeout 3 cat >/dev/null || { echo 'executor stdin was left open' >&2; exit 99; }
case "${EXECUTOR_MODE:-ok}" in
  ok)
    sleep "${EXECUTOR_SLEEP:-0}"
    if [ -n "${EXECUTOR_PR_BODY:-}" ]; then printf '%s\n' "$EXECUTOR_PR_BODY" > "$JDSNACK_PR_BODY_FILE"; fi
    echo 'codex usage: calls=56 input=6800000 cached=6664000 output=45000 total=6845000'
    echo 'codex limits: primary=42,300,1796832000 secondary=71,10080,1797120000'
    echo 'claude self-review: REQUEST_CHANGES 3/5'
    echo 'claude self-review: PASS 4/5'
    echo 'claude self-review result: PASS'
    echo 'codex push verified: abc123 -> origin/codex/current-T1'; exit 0 ;;
  fail) echo 'codex usage: unavailable (no session for this run)'; echo 'Retained failed Codex worktree: /work/clone (HEAD abc)' >&2; exit 42 ;;
  staged_diff)
    echo 'sample.txt:1: trailing whitespace.'
    echo '+You have hit your usage limit. '
    if [ -n "${JDSNACK_LOOP_FAILURE_FILE:-}" ]; then
      printf '%s\n' staged_diff_check_failed > "$JDSNACK_LOOP_FAILURE_FILE"
    fi
    echo 'Retained failed Codex worktree: /work/clone (HEAD abc)' >&2
    exit 2 ;;
  preflight_failed)
    printf '%s\n' local_preflight_failed > "$JDSNACK_LOOP_FAILURE_FILE"
    echo 'Invalid traceability row: - REQ-01 / AC-01 / TC-01: usage limit'
    exit 20 ;;
  preflight_passed)
    printf '%s\n' "$EXECUTOR_PR_BODY" > "$JDSNACK_PR_BODY_FILE.validated"
    printf 'feat(current): 게시 전에 확인한 제목\n' > "$JDSNACK_PR_BODY_FILE.title"
    echo 'codex push verified: abc123 -> origin/codex/current-T1'; exit 0 ;;
  quota) echo 'ERROR: You have hit your usage limit.' >&2; exit 1 ;;
  no_action) echo '{"status":"no_action","reason":"another_loop_is_running"}'; exit 0 ;;
  fallback)
    echo "implementation backend: claude-fallback (Codex stopped on its quota or sign-in, exit 1)"
    if [ -n "${EXECUTOR_PR_BODY:-}" ]; then printf '%s\n' "$EXECUTOR_PR_BODY" > "$JDSNACK_PR_BODY_FILE"; fi
    echo 'codex push verified: abc123 -> origin/codex/current-T1'; exit 0 ;;
  binary_log)
    # Windows tools print console code-page bytes that are not UTF-8.
    printf 'Docker \xb5\xa5\xc0\xcc\xc5\xcd \xff\x00 error\n'
    echo 'codex push verified: abc123 -> origin/codex/current-T1'; exit 0 ;;
  lock_check)
    if [ -d "$JDSNACK_LOOP_STATE_DIR/.autonomous-loop.lock" ]; then
      echo '{"status":"no_action","reason":"another_loop_is_running"}'; exit 0
    fi
    echo 'codex push verified: abc123 -> origin/codex/current-T1'; exit 0 ;;
  quota_in_code)
    echo 'private val quotaExceeded = "daily quota"'
    for line in $(seq 1 80); do echo "test output line $line"; done
    echo 'codex push failed: Codex did not create a new commit' >&2; exit 1 ;;
  parallel)
    number="${JDSNACK_WORKTREE_TMPDIR##*/item-}"
    mkdir -p "$JDSNACK_WORKTREE_TMPDIR/jdsnack-test.fixture" "$JDSNACK_LOOP_STATE_DIR/.autonomous-loop.lock"
    printf '%s\n' "$number" > "$JDSNACK_LOOP_STATE_DIR/.autonomous-loop.lock/item"
    printf '%s\n' "$JDSNACK_WORKTREE_TMPDIR" "$JDSNACK_LOOP_STATE_DIR" "$GRADLE_USER_HOME" "$PLAYWRIGHT_PORT" "$WSLENV" \
      >> "$BARRIER/$number.started"
    touch "$BARRIER/$number.ready"
    for (( tick=0; tick<600; tick++ )); do
      [ ! -f "$BARRIER/$number.release" ] || break
      sleep 0.1
    done
    [ -f "$BARRIER/$number.release" ] || { echo 'executor barrier timed out' >&2; exit 98; }
    rm -r "$JDSNACK_LOOP_STATE_DIR/.autonomous-loop.lock"
    if [ "$number" = "${QUOTA_ITEM:-}" ]; then
      echo 'ERROR: You have hit your usage limit.' >&2
      exit 1
    fi
    ;;
esac
SH
chmod +x "$JDSNACK_LOOP_EXECUTOR_SCRIPT"

marker() {
  printf '<!-- jdsnack-loop-item:%s -->' "$(printf '%s' "$1" | base64 | tr -d '\r\n')"
}
ticket_payload='{"version":1,"kind":"ticket","key":"ticket:current:T1","decision":{"status":"dispatch_codex","spec_slug":"current","ticket_id":"T1"}}'
issue_payload='{"version":1,"kind":"issue","key":"issue:20","decision":{"status":"dispatch_issue","issue_number":"20"}}'

ticket_issue() {
  # $1 number, $2 labels JSON, $3 author, $4 payload
  jq -cn --argjson n "$1" --argjson labels "$2" --arg author "${3:-github-actions[bot]}" \
    --arg body "item $(marker "${4:-$ticket_payload}")" \
    '{number:$n, title:"[Loop] current T1 구현", body:$body, labels:$labels, state:"open", author:$author}'
}

set_state() { printf '%s\n' "$1" > "$FAKE_GH_STATE"; }
labels_of() { jq -c --argjson n "$1" '.issues[] | select(.number == $n) | .labels' "$FAKE_GH_STATE"; }
status_of() { jq -r --argjson n "$1" '[.comments[] | select(.issue == $n and (.body | contains("jdsnack-loop-status")))] | last | .body' "$FAKE_GH_STATE"; }
# Like the scheduled task, keep the worker's stdin open for the whole run.
run_worker() { bash "$REPO/scripts/loop-worker.sh" --once --repo "$REPO" 2>>"$TEST_ROOT/worker.err" < <(sleep 60); }

branch_commits='"branch_commits":{"codex/current-T1":[{"parents":[{}],"commit":{"message":"feat(current): T1 구현\n\nbody"}},{"parents":[{},{}],"commit":{"message":"Merge main"}}]}'

# 1. Success: claim, heartbeat, done label, close, open the PR, wake the dispatcher.
set_state "{\"issues\":[$(ticket_issue 100 '["loop:queued"]')],$branch_commits}"
EXECUTOR_SLEEP=3 EXECUTOR_PR_BODY='## 배경 · 문제 (Why)
- 본문' run_worker
[ "$(labels_of 100)" = '["loop:done"]' ] || fail "success labels: $(labels_of 100)"
[ "$(jq -r '.issues[0].state' "$FAKE_GH_STATE")" = closed ] || fail 'ticket item must close on success'
status_of 100 | grep -q '완료' || fail 'final status must say done'
status_of 100 | grep -Fq -- '- Codex 사용량: 호출 56회, 토큰 6.8M (입력 6.8M 중 캐시 6.7M, 출력 0.04M)' || fail 'final status must report Codex token usage'
status_of 100 | grep -Fq -- '- Codex 한도: 5시간 42% 사용 (12-10 01:00 KST 초기화), 주간 71% 사용 (12-13 09:00 KST 초기화)' || fail 'final status must report Codex plan limits'
# AC-06 / TC-06: the same comment carries the weekly sample and exact reset epoch.
[ "$(status_of 100 | grep -Fxc '<!-- jdsnack-loop-codex-weekly:71,1797120000 -->')" = 1 ] \
  || fail 'final status must publish only the weekly limit marker'
status_of 100 | grep -Fq -- '- Claude 자체 리뷰: 통과 (REQUEST_CHANGES 3/5 → PASS 4/5)' || fail 'final status must report the Claude self-review'
status_of 100 | grep -q 'PR: https://github.com/fixture/repo/pull/900' || fail 'final status must link the opened PR'
[ "$(jq -r '.pulls[0].title' "$FAKE_GH_STATE")" = 'feat(current): T1 구현' ] || fail 'PR title must be the executor commit title'
[ "$(jq -r '.pulls[0].head + " " + .pulls[0].base' "$FAKE_GH_STATE")" = 'codex/current-T1 main' ] || fail 'PR head and base'
jq -r '.pulls[0].body' "$FAKE_GH_STATE" | grep -q '^## 배경 · 문제 (Why)' || fail 'PR body must come from Codex'
[ ! -e "$JDSNACK_LOOP_HOME/state/item-100-pr-body.md" ] || fail 'PR body file must be removed after use'
[ "$(jq '[.comments[] | select(.issue == 100)] | length' "$FAKE_GH_STATE")" = 1 ] || fail 'status must be one edited comment'
[ "$(grep -c 'issues/comments/' "$FAKE_GH_LOG")" -ge 2 ] || fail 'heartbeat must edit the status comment'
# AC-07 / TC-08: all phases report the allocated slot on the same comment.
grep -Fq '**자율 루프 워커** · 실행 시작 · 슬롯 1' "$FAKE_GH_LOG" || fail 'start must show slot 1'
grep -Fq '**자율 루프 워커** · 실행 중 · 슬롯 1' "$FAKE_GH_LOG" || fail 'progress must show slot 1'
status_of 100 | grep -Fq '완료 · 슬롯 1' || fail 'finish must show slot 1'
[ "$(jq -r '.dispatches[0]' "$FAKE_GH_STATE")" = autonomous-loop.yml ] || fail 'worker must wake the dispatcher'
grep -q '"spec_slug":"current"' "$JDSNACK_LOOP_HOME"/logs/item-100-*.log || fail 'executor must receive the decision'

# 1b. An open PR for the branch is reused; without a Codex body the template is used.
set_state "{\"issues\":[$(ticket_issue 120 '["loop:queued"]')],$branch_commits,\"pulls\":[{\"number\":7,\"head\":\"codex/current-T1\",\"state\":\"open\",\"html_url\":\"https://github.com/fixture/repo/pull/7\"}]}"
run_worker
[ "$(jq '.pulls | length' "$FAKE_GH_STATE")" = 1 ] || fail 'an open PR must not be duplicated'
status_of 120 | grep -q 'PR: https://github.com/fixture/repo/pull/7' || fail 'status must link the existing PR'

# 1c. A ticket that changes backend/** and frontend/** gets the scope exception lines.
set_state "{\"issues\":[$(ticket_issue 125 '["loop:queued"]')],$branch_commits,\"branch_files\":{\"codex/current-T1\":[\"backend/src/A.java\",\"frontend/src/B.tsx\"]}}"
EXECUTOR_PR_BODY='## 범위 판단
- 예외 적용 여부: 없음.' run_worker
jq -r '.pulls[0].body' "$FAKE_GH_STATE" | grep -Eq -- '^- 예외 적용 여부: 있음' || fail 'mixed ticket PR must declare the scope exception'
jq -r '.pulls[0].body' "$FAKE_GH_STATE" | grep -Eq -- '같은 PR에 포함한 이유: [^ ]' || fail 'mixed ticket PR must give the same-PR reason'
[ "$(jq -r '.pulls[0].body' "$FAKE_GH_STATE" | grep -c '예외 적용 여부:')" = 1 ] || fail 'scope exception line must be replaced, not duplicated'

set_state "{\"issues\":[$(ticket_issue 126 '["loop:queued"]')]}"
checked_title='feat(current): 게시 전에 확인한 제목'
checked_body=$'## 수행한 테스트\n\n- 게시 전 로컬 PR 계약 통과 (검사 2회, 수정 재시도 1회).'
EXECUTOR_MODE=preflight_passed EXECUTOR_PR_BODY="$checked_body" run_worker
[ "$(jq -r '.pulls[0].title' "$FAKE_GH_STATE")" = 'feat(current): 게시 전에 확인한 제목' ] || fail 'use the validated title'
[ "$(jq -r '.pulls[0].body' "$FAKE_GH_STATE")" = "$checked_body" ] || fail 'post the validated body unchanged'

# 1d. Reuse requires both fields to match the validated creation payload.
checked_pull="$(jq -c '.pulls[0]' "$FAKE_GH_STATE")"
set_state "{\"issues\":[$(ticket_issue 127 '["loop:queued"]')],\"pulls\":[$checked_pull]}"
EXECUTOR_MODE=preflight_passed EXECUTOR_PR_BODY="$checked_body" run_worker
[ "$(labels_of 127)" = '["loop:done"]' ] || fail 'matching validated PR must complete the item'
[ "$(jq -c '.pulls' "$FAKE_GH_STATE")" = "[$checked_pull]" ] || fail 'reuse the matching PR unchanged'
status_of 127 | grep -Fq 'PR: https://github.com/fixture/repo/pull/900' || fail 'link the matching PR'

for field in title body; do
  stale_pull="$(jq -c --arg field "$field" '.[$field] = "stale metadata"' <<< "$checked_pull")"
  set_state "{\"issues\":[$(ticket_issue 127 '["loop:queued"]')],\"pulls\":[$stale_pull]}"
  EXECUTOR_MODE=preflight_passed EXECUTOR_PR_BODY="$checked_body" run_worker
  [ "$(labels_of 127)" = '["loop:failed","needs-human"]' ] || fail "stale PR $field must fail the item"
  [ "$(jq -r '.issues[0].state' "$FAKE_GH_STATE")" = open ] || fail 'mismatched PR must keep the item open'
  [ "$(jq -c '.pulls' "$FAKE_GH_STATE")" = "[$stale_pull]" ] || fail 'preserve the existing PR on mismatch'
  status_of 127 | grep -Fq '기존 PR의 제목 또는 본문이 로컬 검증 결과와 다릅니다. https://github.com/fixture/repo/pull/900' \
    || fail 'status must report the mismatch and existing PR URL'
  [ "$(cat "$JDSNACK_LOOP_HOME/state/item-127-pr-body.md.title")" = "$checked_title" ] || fail 'preserve validated title on mismatch'
  [ "$(cat "$JDSNACK_LOOP_HOME/state/item-127-pr-body.md.validated")" = "$checked_body" ] || fail 'preserve validated body on mismatch'
done

# 2. Bug issue item: title is passed, the user issue stays open.
set_state "{\"issues\":[{\"number\":20,\"title\":\"[Bug] crash\",\"body\":\"steps\",\"labels\":[\"codex-auto\",\"loop:queued\"],\"state\":\"open\",\"author\":\"silverThunder09\"}],
 \"comments\":[{\"id\":1,\"issue\":20,\"body\":\"$(marker "$issue_payload")\",\"user\":{\"login\":\"github-actions[bot]\"}}]}"
run_worker
[ "$(labels_of 20)" = '["codex-auto","loop:done"]' ] || fail "bug labels: $(labels_of 20)"
[ "$(jq -r '.issues[0].state' "$FAKE_GH_STATE")" = open ] || fail 'bug issue must stay open for its PR'
grep -q 'issue_title=\[Bug\] crash' "$JDSNACK_LOOP_HOME"/logs/item-20-*.log || fail 'bug title must reach executor'

# 2b. Review rejection repair: the existing PR is linked, the rejection issue closes.
repair_payload='{"version":1,"kind":"repair","key":"repair:30","decision":{"status":"dispatch_repair","issue_number":"30","branch":"codex/current-T1"}}'
set_state "{\"issues\":[{\"number\":30,\"title\":\"리뷰 반려: codex/current-T1\",\"body\":\"fix it\",\"labels\":[\"loop:queued\"],\"state\":\"open\",\"author\":\"silverThunder09\"}],
 \"comments\":[{\"id\":1,\"issue\":30,\"body\":\"$(marker "$repair_payload")\",\"user\":{\"login\":\"github-actions[bot]\"}}],
 \"pulls\":[{\"number\":7,\"head\":\"codex/current-T1\",\"state\":\"open\",\"html_url\":\"https://github.com/fixture/repo/pull/7\"}]}"
run_worker
[ "$(labels_of 30)" = '["loop:done"]' ] || fail "repair labels: $(labels_of 30)"
[ "$(jq -r '.issues[0].state' "$FAKE_GH_STATE")" = closed ] || fail 'repair issue must close after the fix is pushed'
[ "$(jq '.pulls | length' "$FAKE_GH_STATE")" = 1 ] || fail 'repair must not open a second PR'
status_of 30 | grep -q 'PR: https://github.com/fixture/repo/pull/7' || fail 'repair status must link the PR'
grep -q 'issue_title=리뷰 반려: codex/current-T1' "$JDSNACK_LOOP_HOME"/logs/item-30-*.log || fail 'repair title must reach executor'
grep -q '"status":"dispatch_repair"' "$JDSNACK_LOOP_HOME"/logs/item-30-*.log || fail 'repair decision must reach executor'

# 2b-ci. issue-508 TC-01: a required CI failure rejection is repaired on the same
#        branch through the existing repair path and links the same PR.
ci_repair_payload='{"version":1,"kind":"repair","key":"repair:31","decision":{"status":"dispatch_repair","issue_number":"31","branch":"codex/current-T1"}}'
ci_rejection_body='<!-- jdsnack-ci-rejection pr=7 head=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa -->\n- 반려 사유: 필수 CI 실패'
set_state "{\"issues\":[{\"number\":31,\"title\":\"리뷰 반려: codex/current-T1\",\"body\":\"$ci_rejection_body\",\"labels\":[\"loop:queued\"],\"state\":\"open\",\"author\":\"silverThunder09\"}],
 \"comments\":[{\"id\":1,\"issue\":31,\"body\":\"$(marker "$ci_repair_payload")\",\"user\":{\"login\":\"github-actions[bot]\"}}],
 \"pulls\":[{\"number\":7,\"head\":\"codex/current-T1\",\"state\":\"open\",\"html_url\":\"https://github.com/fixture/repo/pull/7\"}]}"
run_worker
[ "$(labels_of 31)" = '["loop:done"]' ] || fail "CI repair labels: $(labels_of 31)"
[ "$(jq '.pulls | length' "$FAKE_GH_STATE")" = 1 ] || fail 'CI repair must not open a second PR'
status_of 31 | grep -q 'PR: https://github.com/fixture/repo/pull/7' || fail 'CI repair status must link the PR for the next CI rejection'
grep -q '"branch":"codex/current-T1"' "$JDSNACK_LOOP_HOME"/logs/item-31-*.log || fail 'CI repair must run on the PR branch'

# 2c. A log with non-UTF-8 bytes still finds the published branch.
set_state "{\"issues\":[$(ticket_issue 130 '["loop:queued"]')],$branch_commits}"
EXECUTOR_MODE=binary_log run_worker
[ "$(labels_of 130)" = '["loop:done"]' ] || fail "binary log labels: $(labels_of 130)"
status_of 130 | grep -q '브랜치: `codex/current-T1`' || fail 'binary log must still report the published branch'

# 2d. A Claude fallback run marks the PR body and labels the PR for the merge rule.
set_state "{\"issues\":[$(ticket_issue 140 '["loop:queued"]'),{\"number\":900,\"title\":\"pr\",\"body\":\"\",\"labels\":[],\"state\":\"open\"}],$branch_commits}"
EXECUTOR_MODE=fallback EXECUTOR_PR_BODY='## 배경 · 문제 (Why)
- 본문' run_worker
[ "$(labels_of 140)" = '["loop:done"]' ] || fail "fallback labels: $(labels_of 140)"
jq -r '.pulls[0].body' "$FAKE_GH_STATE" | grep -qx 'backend: claude-fallback' || fail 'fallback PR body must carry the backend marker'
[ "$(labels_of 900)" = '["claude-fallback"]' ] || fail "fallback PR label: $(labels_of 900)"
# While Claude carries on after a Codex quota stop, the running status says so.
running_fn="$(sed -n '/^running_backend_details() {/,/^}/p' "$ROOT_DIR/scripts/loop-worker.sh")"
[ -n "$running_fn" ] || fail 'running_backend_details is missing'
fallback_log="$(mktemp)"
printf '%s\n' 'ERROR: You have hit your usage limit. try again at Dec 12th, 2026 10:30 AM.' \
  'implementation backend: claude-fallback (Codex stopped on its quota or sign-in, exit 1)' > "$fallback_log"
bash -c "$running_fn"'
running_backend_details "$1"' _ "$fallback_log" | grep -Fxq -- '- 구현: Codex 한도 도달로 Claude 폴백 진행 중 (Claude는 끝날 때 결과를 남김), Codex try again at Dec 12th, 2026 10:30 AM' \
  || fail 'running status must show the Claude fallback'
printf 'codex only\n' > "$fallback_log"
[ -z "$(bash -c "$running_fn"'
running_backend_details "$1"' _ "$fallback_log")" ] || fail 'a Codex-only run must not show the fallback line'
rm -f "$fallback_log"
status_of 140 | grep -q 'Claude가 이어서 구현' || fail 'status must say Claude continued the work'

# 3. Failure: failed + needs-human, retained clone reported.
set_state "{\"issues\":[$(ticket_issue 101 '["loop:queued"]')]}"
EXECUTOR_MODE=fail run_worker
[ "$(labels_of 101)" = '["loop:failed","needs-human"]' ] || fail "failure labels: $(labels_of 101)"
status_of 101 | grep -q '/work/clone' || fail 'failure status must name the retained clone'
status_of 101 | grep -q '종료 코드 42' || fail 'failure status must give the exit code'
status_of 101 | grep -Fq -- '- Codex 사용량: 확인 못함 (no session for this run)' || fail 'failure status must say why usage is missing'

# 3b. The first visible line explains the Git check failure, even if the diff mentions a quota.
set_state "{\"issues\":[$(ticket_issue 111 '["loop:queued"]')]}"
EXECUTOR_MODE=staged_diff run_worker
[ "$(status_of 111 | sed -n '2p')" = '**자율 루프 워커** · 실패: 커밋 전 공백 검사 (종료 코드 2) · 슬롯 1' ] || fail 'status headline must give the Git check failure and slot'
[ "$(labels_of 111)" = '["loop:failed","needs-human"]' ] || fail 'Git check failure must not block the queue'
status_of 111 | grep -Fq 'sample.txt:1: trailing whitespace.' || fail 'failure status must include the Git diagnostic'

set_state "{\"issues\":[$(ticket_issue 116 '["loop:queued"]')]}"
EXECUTOR_MODE=preflight_failed run_worker
[ "$(labels_of 116)" = '["loop:failed","needs-human"]' ] || fail 'preflight failure must stop the item without blocking the queue'
status_of 116 | grep -Fq '게시 전 PR 계약 또는 문서 하네스 검사' || fail 'preflight failure must appear in the status headline'
status_of 116 | grep -Fq 'Invalid traceability row' || fail 'failure status must preserve the harness diagnostic'
[ "$(jq '.pulls | length' "$FAKE_GH_STATE")" -eq 0 ] || fail 'failed preflight must not create a PR'

# 3c. A ticket run that exits 0 without publishing is a failure, not done:
#     closing it would let the dispatcher queue the same ticket again.
set_state "{\"issues\":[$(ticket_issue 112 '["loop:queued"]')]}"
EXECUTOR_MODE=no_action run_worker
[ "$(labels_of 112)" = '["loop:failed","needs-human"]' ] || fail "no-publish labels: $(labels_of 112)"
[ "$(jq -r '.issues[0].state' "$FAKE_GH_STATE")" = open ] || fail 'no-publish item must stay open'
[ "$(status_of 112 | sed -n '2p')" = '**자율 루프 워커** · 실패: 브랜치를 게시하지 못함 (실행기 결과: another_loop_is_running) · 슬롯 1' ] || fail 'no-publish headline must give the reason and slot'

# 3d. An executor lock left by a killed run (PC shut down) does not block new runs.
mkdir -p "$JDSNACK_LOOP_HOME/state/executor/.autonomous-loop.lock"
set_state "{\"issues\":[$(ticket_issue 113 '["loop:queued"]')]}"
EXECUTOR_MODE=lock_check run_worker
[ "$(labels_of 113)" = '["loop:done"]' ] || fail "stale executor lock must be cleared: $(labels_of 113)"

# 4. Quota: blocked until the resume time the limit reply names, then the
# item is re-queued by itself. A hand-added loop:blocked keeps the queue stopped.
set_state "{\"issues\":[$(ticket_issue 102 '["loop:queued"]'),$(ticket_issue 103 '["loop:queued"]')]}"
EXECUTOR_MODE=quota run_worker
[ "$(labels_of 102)" = '["loop:blocked"]' ] || fail "quota labels: $(labels_of 102)"
[ -s "$JDSNACK_LOOP_HOME/state/blocked-102.resume" ] || fail 'limit block must record a resume time'
status_of 102 | grep -q 'KST에 남은 작업 사본으로 자동 재개합니다' || fail 'status must say when the item resumes'
run_worker
[ "$(labels_of 103)" = '["loop:queued"]' ] || fail 'blocked queue must not take new items'
printf '%s\n' "$(( $(date -u +%s) - 1 ))" > "$JDSNACK_LOOP_HOME/state/blocked-102.resume"
EXECUTOR_MODE=lock_check run_worker
[ "$(labels_of 102)" = '["loop:done"]' ] || fail "limit-blocked item must resume after its time: $(labels_of 102)"
[ ! -e "$JDSNACK_LOOP_HOME/state/blocked-102.resume" ] || fail 'resume file must be removed after resuming'
set_state "{\"issues\":[$(ticket_issue 114 '["loop:blocked"]'),$(ticket_issue 115 '["loop:queued"]')]}"
run_worker
[ "$(labels_of 115)" = '["loop:queued"]' ] || fail 'a hand-added loop:blocked must keep the queue stopped'
review_fn="$(sed -n '/^self_review_details() {/,/^}/p' "$ROOT_DIR/scripts/loop-worker.sh")"
printf 'claude self-review: REQUEST_CHANGES 3/5\nclaude self-review: fix round skipped; the PR review decides\nclaude self-review result: FAIL\n' > "$TEST_ROOT/review-skip.log"
[ "$(bash -c "$review_fn"'
self_review_details "$1"' _ "$TEST_ROOT/review-skip.log")" = '- Claude 자체 리뷰: 미통과 (REQUEST_CHANGES 3/5), 수정 없이 PR 리뷰에서 판정' ] \
  || fail 'a skipped self-review fix must be reported as such'
resume_fn="$(sed -n '/^limit_resume_epoch() {/,/^}/p' "$ROOT_DIR/scripts/loop-worker.sh")"
expected_resume="$(TZ=Asia/Seoul date -d '2099-12-12 10:30' +%s)"
[ "$(bash -c "$resume_fn"'
limit_resume_epoch "$1"' _ "ERROR: You've hit your usage limit. Upgrade to Pro, or try again at Dec 12th, 2099 10:30 AM.")" = "$expected_resume" ] \
  || fail 'Codex "try again at" time must become the resume time'
[ "$(bash -c "$resume_fn"'
limit_resume_epoch "$1"' _ 'Claude AI usage limit reached|4102444800')" = 4102444800 ] || fail 'Claude limit epoch must become the resume time'

# 4b. "quota" inside source code or diffs early in the log is not a quota error.
set_state "{\"issues\":[$(ticket_issue 110 '["loop:queued"]')]}"
EXECUTOR_MODE=quota_in_code run_worker
[ "$(labels_of 110)" = '["loop:failed","needs-human"]' ] || fail "quota word in code must not block: $(labels_of 110)"

# 5. A queued label without a dispatcher marker is refused.
set_state "{\"issues\":[$(ticket_issue 104 '["loop:queued"]' silverThunder09)]}"
run_worker
[ "$(labels_of 104)" = '["loop:failed"]' ] || fail "untrusted marker labels: $(labels_of 104)"

# 6. An interrupted item without work is re-queued, and fails after the attempt limit.
set_state "{\"issues\":[$(ticket_issue 105 '["loop:running"]')]}"
printf '{"attempts":1}\n' > "$JDSNACK_LOOP_HOME/state/item-105.json"
EXECUTOR_MODE=ok run_worker
[ "$(labels_of 105)" = '["loop:done"]' ] || fail "requeued item must run again: $(labels_of 105)"
set_state "{\"issues\":[$(ticket_issue 106 '["loop:running"]')]}"
printf '{"attempts":3}\n' > "$JDSNACK_LOOP_HOME/state/item-106.json"
run_worker
[ "$(labels_of 106)" = '["loop:failed","needs-human"]' ] || fail "attempt limit labels: $(labels_of 106)"

# 7. An interrupted item with committed work is published instead of re-run.
remote="$TEST_ROOT/origin.git"
git init -q --bare -b main "$remote"
seed="$TEST_ROOT/seed"
git init -q -b main "$seed"
git -C "$seed" -c user.name=t -c user.email=t@example.com commit -qm base --allow-empty
git -C "$seed" push -q "$remote" main
git -C "$REPO" remote add origin "$remote"
clone="$JDSNACK_LOOP_HOME/worktrees/item-107/jdsnack-ticket.abc"
git clone -q -b main "$remote" "$clone"
git -C "$clone" switch -qc codex/current-T1
git -C "$clone" -c user.name=t -c user.email=t@example.com commit -qm 'feat(current): 중단된 티켓 복구' --allow-empty
set_state "{\"issues\":[$(ticket_issue 107 '["loop:running"]')]}"
printf '{"attempts":1}\n' > "$JDSNACK_LOOP_HOME/state/item-107.json"
CODEX_PUSH_ATTEMPTS=1 run_worker
[ "$(labels_of 107)" = '["loop:done"]' ] || fail "recovered labels: $(labels_of 107)"
[ "$(git -C "$remote" rev-parse codex/current-T1)" = "$(git -C "$clone" rev-parse HEAD)" ] || fail 'recovered work must be published'
status_of 107 | grep -q '복구' || fail 'recovery must be reported'

# A resumed publish must also stop when the open PR differs from preflight.
resume_payload="${ticket_payload//current/pr-recovery}"
resume_clone="$JDSNACK_LOOP_HOME/worktrees/item-117/jdsnack-ticket.retained"
git clone -q -b main "$remote" "$resume_clone"
git -C "$resume_clone" switch -qc codex/pr-recovery-T1
resume_title='feat(pr-recovery): 중단된 티켓의 PR 확인'
git -C "$resume_clone" -c user.name=t -c user.email=t@example.com commit -qm "$resume_title" --allow-empty
resume_pull="$(jq -c --arg title "$resume_title" \
  '.head = "codex/pr-recovery-T1" | .title = $title | .body = "stale body"' <<< "$checked_pull")"
set_state "{\"issues\":[$(ticket_issue 117 '["loop:running"]' '' "$resume_payload")],\"pulls\":[$resume_pull]}"
printf '{"attempts":1}\n' > "$JDSNACK_LOOP_HOME/state/item-117.json"
CODEX_PUSH_ATTEMPTS=1 run_worker
[ "$(labels_of 117)" = '["loop:failed","needs-human"]' ] || fail 'stale PR body must fail recovery'
[ "$(git -C "$remote" rev-parse codex/pr-recovery-T1)" = "$(git -C "$resume_clone" rev-parse HEAD)" ] || fail 'recovery must reach PR verification after publish'
[ "$(jq -c '.pulls' "$FAKE_GH_STATE")" = "[$resume_pull]" ] || fail 'preserve the existing PR during recovery'
test -s "$JDSNACK_LOOP_HOME/state/item-117-pr-body.md.validated" || fail 'recovery must preserve the validated body'
status_of 117 | grep -Fq '기존 PR의 제목 또는 본문이 로컬 검증 결과와 다릅니다.' || fail 'recovery must report the mismatch'

# 7b. Reassignment under a different item number reuses the same ticket's
#     commits, revalidates the merged main, and never calls the executor.
retry_payload="${ticket_payload//current/retry}"
retry_clone="$JDSNACK_LOOP_HOME/worktrees/item-130/jdsnack-ticket.retained"
git clone -q -b main "$remote" "$retry_clone"
git -C "$retry_clone" switch -qc codex/retry-T1
mkdir -p "$retry_clone/backend"
cat > "$retry_clone/backend/gradlew" <<'SH'
#!/usr/bin/env bash
set -eu
test "$1" = test
test -f ../main.txt
test "${VALIDATION_MODE:-pass}" = pass
SH
git -C "$retry_clone" add backend/gradlew
git -C "$retry_clone" -c user.name=t -c user.email=t@example.com commit -qm 'feat(retry): 보존된 티켓 커밋'
retry_sha="$(git -C "$retry_clone" rev-parse HEAD)"
printf 'main update\n' > "$seed/main.txt"
git -C "$seed" add main.txt
git -C "$seed" -c user.name=t -c user.email=t@example.com commit -qm 'advance main'
git -C "$seed" push -q "$remote" main
set_state "{\"issues\":[$(ticket_issue 130 '["loop:failed","needs-human"]' '' "$retry_payload"),$(ticket_issue 131 '["loop:queued"]' '' "$retry_payload")]}"
VALIDATION_MODE=fail EXECUTOR_MODE=fail CODEX_PUSH_ATTEMPTS=1 run_worker
[ "$(labels_of 131)" = '["loop:failed","needs-human"]' ] || fail 'validation failure labels'
status_of 131 | sed -n '2p' | grep -Fq 'main 반영 후 테스트 실패' || fail 'validation failure must be visible in the first line'
status_of 131 | grep -Fq "$retry_clone" || fail 'failed validation must report the retained clone'
[ -d "$retry_clone" ] || fail 'failed validation must preserve the clone'
test -z "$(git -C "$seed" ls-remote "$remote" refs/heads/codex/retry-T1)"
jq '.issues[1].labels = ["loop:queued"]' "$FAKE_GH_STATE" > "$TEST_ROOT/requeued.json"
mv "$TEST_ROOT/requeued.json" "$FAKE_GH_STATE"
EXECUTOR_MODE=fail CODEX_PUSH_ATTEMPTS=1 run_worker
[ "$(labels_of 131)" = '["loop:done"]' ] || fail 'reassigned work with passing tests must publish without running the executor'
git -C "$remote" merge-base --is-ancestor "$retry_sha" codex/retry-T1
status_of 131 | grep -Fq '보존된 작업 사본의 커밋을 게시했습니다' || fail 'retained commit reuse must be reported'

# 7c. An interrupted run with a conflicting main update must preserve its
#     original commit and show the conflict in the status headline.
conflict_payload="${ticket_payload//current/conflict}"
conflict_clone="$JDSNACK_LOOP_HOME/worktrees/item-132/jdsnack-ticket.retained"
git clone -q -b main "$remote" "$conflict_clone"
git -C "$conflict_clone" switch -qc codex/conflict-T1
printf 'ticket edit\n' > "$conflict_clone/main.txt"
git -C "$conflict_clone" -c user.name=t -c user.email=t@example.com commit -qam 'conflicting ticket'
conflict_sha="$(git -C "$conflict_clone" rev-parse HEAD)"
printf 'conflicting main edit\n' > "$seed/main.txt"
git -C "$seed" -c user.name=t -c user.email=t@example.com commit -qam 'edit main again'
git -C "$seed" push -q "$remote" main
set_state "{\"issues\":[$(ticket_issue 132 '["loop:running"]' '' "$conflict_payload")]}"
EXECUTOR_MODE=fail CODEX_PUSH_ATTEMPTS=1 run_worker
[ "$(labels_of 132)" = '["loop:failed","needs-human"]' ] || fail 'merge conflict labels'
status_of 132 | sed -n '2p' | grep -Fq 'main 변경과 충돌' || fail 'merge conflict must be visible in the first line'
[ "$(git -C "$conflict_clone" rev-parse HEAD)" = "$conflict_sha" ] || fail 'merge conflict must preserve the ticket commit'
test -z "$(git -C "$conflict_clone" status --porcelain)"
test -z "$(git -C "$seed" ls-remote "$remote" refs/heads/codex/conflict-T1)"

# 8. Closing the launching console sends SIGHUP to the whole session;
#    the worker and the executor must keep running and finish the item.
set_state "{\"issues\":[$(ticket_issue 109 '["loop:queued"]')]}"
EXECUTOR_SLEEP=3 setsid bash "$REPO/scripts/loop-worker.sh" --once --repo "$REPO" 2>>"$TEST_ROOT/worker.err" < <(sleep 60) &
hup_pid=$!
sleep 1.5
kill -HUP -- "-$hup_pid" 2>/dev/null || kill -HUP "$hup_pid"
wait "$hup_pid" || true
[ "$(labels_of 109)" = '["loop:done"]' ] || fail "SIGHUP must not stop the worker: $(labels_of 109)"

# 9. --loop mode (what the scheduled task runs) starts from its private copy,
#    refreshes the clone from origin/main, and processes a queued item.
loop_remote="$TEST_ROOT/loop-origin.git"
git init -q --bare -b main "$loop_remote"
git -C "$REPO" remote set-url origin "$loop_remote"
git -C "$REPO" push -q origin main
# origin/main is ahead of the worker clone: a restart must run the newer script.
update_clone="$TEST_ROOT/loop-update"
git clone -q -b main "$loop_remote" "$update_clone"
sed -i 's/loop worker started for/loop worker (updated) started for/' "$update_clone/scripts/loop-worker.sh"
git -C "$update_clone" -c user.name=t -c user.email=t@example.com commit -qam 'update worker'
git -C "$update_clone" push -q origin main
set_state "{\"issues\":[$(ticket_issue 108 '["loop:queued"]')]}"
# Own process group: the loop runs each cycle as a child worker that holds the
# worker lock, so stopping only the loop would leave that child running into
# the next case (it then sees "another worker cycle is running" and skips).
JDSNACK_LOOP_POLL_SECONDS=1 setsid bash "$REPO/scripts/loop-worker.sh" --loop --repo "$REPO" 2>>"$TEST_ROOT/loop-mode.err" &
loop_pid=$!
for _ in $(seq 1 30); do
  [ "$(labels_of 108)" = '["loop:done"]' ] && break
  sleep 1
done
kill -- "-$loop_pid" 2>/dev/null || kill "$loop_pid" 2>/dev/null || true
wait "$loop_pid" 2>/dev/null || true
for _ in $(seq 1 20); do
  [ -d "$JDSNACK_LOOP_HOME/state/worker.lock" ] || break
  holder="$(cat "$JDSNACK_LOOP_HOME/state/worker.lock/pid" 2>/dev/null || true)"
  { [ -n "$holder" ] && kill -0 "$holder" 2>/dev/null; } || break
  sleep 0.5
done
# The killed cycle may leave its lock behind; a recycled pid could then make
# the next case think a worker is still running.
rm -rf "$JDSNACK_LOOP_HOME/state/worker.lock"
grep -q 'loop worker (updated) started' "$TEST_ROOT/loop-mode.err" || { cat "$TEST_ROOT/loop-mode.err" >&2; fail 'loop mode must start from the refreshed origin/main script'; }
[ "$(labels_of 108)" = '["loop:done"]' ] || { cat "$TEST_ROOT/loop-mode.err" >&2; fail "loop mode must process queued items: $(labels_of 108)"; }
# Retained copies in later cases must share the worker clone's origin.
git -C "$REPO" remote set-url origin "$remote"

# 10. AC-04 / TC-05: only completed copies are passed to process cleanup and removed.
closed_item="$(ticket_issue 120 '["loop:done"]' | jq -c '.state = "closed"')"
set_state "{\"issues\":[$closed_item,$(ticket_issue 121 '["loop:failed","needs-human"]'),$(ticket_issue 122 '["loop:done"]'),$(ticket_issue 1200 '["loop:running"]'),$(ticket_issue 123 '["loop:blocked"]')]}"
for item in 120 121 122 1200; do
  mkdir -p "$JDSNACK_LOOP_HOME/worktrees/item-$item/jdsnack-ticket.TEST/backend"
done
mkdir "$TEST_ROOT/windows-cleanup"
export CLEANUP_LOG="$TEST_ROOT/cleanup.log"
cat > "$TEST_ROOT/windows-cleanup/wslpath" <<'SH'
#!/usr/bin/env bash
test "$1" = -aw && printf '%s\n' "$2"
SH
cat > "$TEST_ROOT/windows-cleanup/powershell.exe" <<'SH'
#!/usr/bin/env bash
set -eu
test "$5" = -File && test -f "$6" && test "$7" = -Worktree && test -d "$8"
printf '%s\n' "$8" >> "$CLEANUP_LOG"
SH
chmod +x "$TEST_ROOT/windows-cleanup/"*
PATH="$TEST_ROOT/windows-cleanup:$PATH" run_worker
[ ! -e "$JDSNACK_LOOP_HOME/worktrees/item-120" ] || fail 'closed item copy must be removed'
[ ! -e "$JDSNACK_LOOP_HOME/worktrees/item-122" ] || fail 'done item copy must be removed'
[ -d "$JDSNACK_LOOP_HOME/worktrees/item-121/jdsnack-ticket.TEST" ] || fail 'failed item copy must be kept'
[ -d "$JDSNACK_LOOP_HOME/worktrees/item-1200/jdsnack-ticket.TEST" ] || fail 'similarly named running copy must be kept'
[ "$(labels_of 1200)" = '["loop:running"]' ] || fail 'running item must retain its label'
printf '%s\n' "$JDSNACK_LOOP_HOME/worktrees/item-"{120,122}/jdsnack-ticket.TEST > "$TEST_ROOT/expected-cleanup.log"
diff -u "$TEST_ROOT/expected-cleanup.log" "$CLEANUP_LOG" || fail 'only completed copies may release processes'

# AC-01 / TC-01: --once takes one of two items in both single-slot settings.
for slots in unset 1; do
  set_state "{\"issues\":[$(ticket_issue 160 '["loop:queued"]'),$(ticket_issue 161 '["loop:queued"]')],$branch_commits}"
  if [ "$slots" = unset ]; then
    run_worker
  else
    JDSNACK_LOOP_SLOTS="$slots" run_worker
  fi
  [ "$(labels_of 160)" = '["loop:done"]' ] || fail "first item must finish with slot setting $slots"
  [ "$(labels_of 161)" = '["loop:queued"]' ] || fail "second item must stay queued with slot setting $slots"
  status_of 160 | grep -Fq '완료 · 슬롯 1' || fail 'worker must show slot 1 for both settings'
done

# AC-02/03/05/06/07, TC-02/04/06/07/08. Hold executors at a barrier while
# another cycle observes the same queue, then recover a stale slot by itself.
spec_payload='{"version":1,"kind":"spec","key":"spec:parallel","decision":{"status":"promote_spec","candidate":{"slug":"parallel"}}}'
parallel_issue() { ticket_issue "$1" "$2" '' "${spec_payload//parallel/parallel-$1}"; }
export BARRIER="$TEST_ROOT/barrier"
mkdir "$BARRIER"
wait_for() {
  local tick
  for (( tick=0; tick<300; tick++ )); do
    if "$@"; then return 0; fi
    sleep 0.1
  done
  fail "timed out waiting for $*"
}
run_parallel() { JDSNACK_LOOP_SLOTS=2 EXECUTOR_MODE=parallel run_worker; }
set_fixture_label() {
  "$GH_BIN" api -X POST "repos/$GITHUB_REPOSITORY/issues/$1/labels" -f "labels[]=$2" >/dev/null
}
first_status_contains() {
  status_of "$1" | sed -n '2p' | grep -Fq -- "$2"
}
assert_slot_start() {
  local number="$1" slot="$2"
  local -a meta=()
  mapfile -t meta < "$BARRIER/$number.started"
  [ "${#meta[@]}" = 5 ] || fail "#$number must enter the executor exactly once"
  [ "${meta[0]}" = "$JDSNACK_LOOP_HOME/worktrees/item-$number" ] || fail 'copy must be isolated by issue'
  [ "${meta[1]}" = "$JDSNACK_LOOP_HOME/state/executor-$slot" ] || fail 'executor state must be isolated by slot'
  [ "${meta[2]}" = "$JDSNACK_LOOP_HOME/gradle/slot-$slot" ] || fail 'Gradle home must be isolated by slot'
  [ "${meta[3]}" = "$((4173 + slot))" ] || fail 'Playwright must use the slot port'
  [[ "${meta[4]}" == GRADLE_USER_HOME/pw:PLAYWRIGHT_PORT/w* ]] || fail 'slot tools must cross WSL interop'
  [ "$(cat "$JDSNACK_LOOP_HOME/state/worker-slot-$slot.lock/item")" = "$number" ] || fail 'slot lock must identify its owner item'
  [ -f "$JDSNACK_LOOP_HOME/logs"/item-"$number"-slot-"$slot"-*.log ] || fail 'execution log must identify issue and slot'
}

recovery_payload="${ticket_payload//current/slot-recovery}"
other_recovery_payload="${ticket_payload//current/other-slot-recovery}"
set_state "{\"issues\":[$(parallel_issue 201 '["loop:queued"]'),$(parallel_issue 202 '["loop:queued"]'),$(parallel_issue 203 '["loop:queued"]'),$(ticket_issue 204 '[]' '' "$recovery_payload"),$(ticket_issue 205 '[]' '' "$other_recovery_payload")]}"
run_parallel &
first_cycle=$!
wait_for test -f "$BARRIER/201.ready"
wait_for test -f "$BARRIER/202.ready"
free_slot="$(sed -n '4p' "$BARRIER/201.started")"
free_slot="$((free_slot - 4173))"
busy_slot="$((3 - free_slot))"
assert_slot_start 201 "$free_slot"
assert_slot_start 202 "$busy_slot"
run_parallel
[ "$(labels_of 203)" = '["loop:queued"]' ] && [ ! -e "$BARRIER/203.started" ] || fail 'occupied slots must not claim a third item'
# AC-535-02 / TC-535-02: the same WSL user with another installation has no free slot either.
touch "$BARRIER/203.release"
JDSNACK_LOOP_HOME="$TEST_ROOT/other-home" run_parallel
[ "$(labels_of 203)" = '["loop:queued"]' ] && [ ! -e "$BARRIER/203.started" ] || fail 'another installation must not claim a third item'
rm "$BARRIER/203.release"
for number in 201 202; do
  slot="$(sed -n '4p' "$BARRIER/$number.started")"
  slot="$((slot - 4173))"
  awk -v route="/issues/$number/comments -f body=" 'index($0, route) { getline; print }' "$FAKE_GH_LOG" |
    grep -Fq "실행 시작 · 슬롯 $slot" || fail 'start must identify the assigned slot'
  wait_for first_status_contains "$number" "실행 중 · 슬롯 $slot"
done

touch "$BARRIER/201.release"
# The slot removes its status directory before the kernel releases its guard.
wait_for flock -sn "$JDSNACK_LOOP_HOME/state/worker-slot-$free_slot.lock.guard" true
mkdir -p "$JDSNACK_LOOP_HOME/state/worker-slot-$free_slot.lock" \
  "$JDSNACK_LOOP_HOME/state/executor-$free_slot/.autonomous-loop.lock"
printf '204\n' > "$JDSNACK_LOOP_HOME/state/worker-slot-$free_slot.lock/item"
printf 'dead\n' > "$JDSNACK_LOOP_HOME/state/executor-$free_slot/.autonomous-loop.lock/item"
seed_retained_copy() {
  local clone="$JDSNACK_LOOP_HOME/worktrees/item-$1/jdsnack-ticket.retained"
  git clone -q -b main "$remote" "$clone"
  git -C "$clone" switch -qc "$2"
  mkdir -p "$clone/backend"
  printf 'retained work\n' > "$clone/backend/gradlew.bat"
  git -C "$clone" add backend/gradlew.bat
  git -C "$clone" -c user.name=t -c user.email=t@example.com commit -qm 'feat(worker): 슬롯 복구 작업'
}
seed_retained_copy 204 codex/slot-recovery-T1
set_fixture_label 204 loop:running
mkdir "$TEST_ROOT/slot-windows"
cat > "$TEST_ROOT/slot-windows/wslpath" <<'SH'
#!/usr/bin/env bash
case "$1" in -w|-aw) printf '%s\n' "$2" ;; *) exit 1 ;; esac
SH
cat > "$TEST_ROOT/slot-windows/powershell.exe" <<'SH'
#!/usr/bin/env bash
set -eu
if [[ "$*" == *gradlew.bat* ]]; then
  [[ "$*" =~ /item-([0-9]+)/ ]] || exit 97
  number="${BASH_REMATCH[1]}"
  # WSL reads this list to convert the Gradle path and pass the port to PowerShell.
  printf '%s\n' "$GRADLE_USER_HOME" "$PLAYWRIGHT_PORT" "$WSLENV" >> "$BARRIER/$number.started"
  touch "$BARRIER/$number.ready"
  for (( tick=0; tick<300; tick++ )); do
    [ ! -f "$BARRIER/$number.release" ] || exit 0
    sleep 0.1
  done
  exit 98
fi
SH
chmod +x "$TEST_ROOT/slot-windows/"*
PATH="$TEST_ROOT/slot-windows:$PATH" JDSNACK_BUILD_TOOLS=windows CODEX_PUSH_ATTEMPTS=1 run_parallel &
recovery_cycle=$!
wait_for test -f "$BARRIER/204.ready"
diff -u <(sed -n '3,5p' "$BARRIER/201.started") "$BARRIER/204.started" || fail 'Windows revalidation must receive the freed slot resources'
[ ! -e "$JDSNACK_LOOP_HOME/state/executor-$free_slot/.autonomous-loop.lock" ] || fail 'stale executor lock must be removed'
[ "$(cat "$JDSNACK_LOOP_HOME/state/executor-$busy_slot/.autonomous-loop.lock/item")" = 202 ] || fail 'busy executor lock must survive'
assert_slot_start 202 "$busy_slot"
run_parallel
[ "$(wc -l < "$BARRIER/204.started")" -eq 3 ] || fail 'overlapping cycles must not duplicate recovery'
touch "$BARRIER/204.release"
wait_for test -f "$BARRIER/203.ready"
assert_slot_start 203 "$free_slot"
git -C "$remote" show-ref --verify --quiet refs/heads/codex/slot-recovery-T1 || fail 'retained work must publish'
touch "$BARRIER/202.release"
wait "$first_cycle"
seed_retained_copy 205 codex/other-slot-recovery-T1
set_fixture_label 205 loop:running
touch "$BARRIER/205.release"
PATH="$TEST_ROOT/slot-windows:$PATH" JDSNACK_BUILD_TOOLS=windows CODEX_PUSH_ATTEMPTS=1 run_parallel
diff -u <(sed -n '3,5p' "$BARRIER/202.started") "$BARRIER/205.started" || fail 'other slot revalidation must receive its own resources'
git -C "$remote" show-ref --verify --quiet refs/heads/codex/other-slot-recovery-T1 || fail 'other retained work must publish'
touch "$BARRIER/203.release"
wait "$recovery_cycle"
for number in 201 202 203 204 205; do
  slot="$free_slot"
  case "$number" in 202|205) slot="$busy_slot" ;; esac
  [ "$(labels_of "$number")" = '["loop:done"]' ] || fail "#$number did not complete"
  first_status_contains "$number" "· 슬롯 $slot" || fail "completion must identify the slot for #$number"
  [ "$(jq --argjson n "$number" '[.comments[] | select(.issue == $n)] | length' "$FAKE_GH_STATE")" = 1 ] || fail 'one status comment per issue'
done

# A manual block stops both slots; a quota stop in one slot stops only new claims.
set_state "{\"issues\":[$(parallel_issue 210 '["loop:blocked"]'),$(parallel_issue 211 '["loop:queued"]'),$(parallel_issue 212 '["loop:queued"]'),$(parallel_issue 213 '[]')]}"
run_parallel
[ ! -e "$BARRIER/211.started" ] && [ ! -e "$BARRIER/212.started" ] || fail 'global block must stop both slots'
"$GH_BIN" api -X DELETE "repos/$GITHUB_REPOSITORY/issues/210/labels/loop:blocked" >/dev/null
QUOTA_ITEM=211 run_parallel &
quota_cycle=$!
wait_for test -f "$BARRIER/211.ready"
wait_for test -f "$BARRIER/212.ready"
touch "$BARRIER/211.release"
wait_for first_status_contains 211 '중단: Codex 한도 또는 로그인 문제'
set_fixture_label 213 loop:queued
run_parallel
[ "$(labels_of 213)" = '["loop:queued"]' ] && [ ! -e "$BARRIER/213.started" ] || fail 'runtime block must stop new assignments'
[ "$(labels_of 212)" = '["loop:running"]' ] || fail 'a block must not stop the other slot'
touch "$BARRIER/212.release"
wait "$quota_cycle"
[ "$(labels_of 212)" = '["loop:done"]' ] || fail 'the other slot must complete during the block'
"$GH_BIN" api -X DELETE "repos/$GITHUB_REPOSITORY/issues/211/labels/loop:blocked" >/dev/null
touch "$BARRIER/213.release"
run_parallel
[ "$(labels_of 213)" = '["loop:done"]' ] || fail 'removing the block must resume the queue'

# AC-535-03 / TC-535-03: give two slots the same queued snapshot before either
# claims it. The winning executor stays active until the competing slot exits.
export FAKE_GH_REAL="$FAKE_GH"
claim_gh="$TEST_ROOT/claim-gh"
cat > "$claim_gh" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
if [[ " $* " == *'labels=loop:queued&'* ]]; then
  snapshot="$("$FAKE_GH_REAL" "$@")"
  touch "$BARRIER/claim-$BASHPID.snapshot"
  for (( tick=0; tick<300; tick++ )); do
    snapshots=("$BARRIER"/claim-*.snapshot)
    if [ "${#snapshots[@]}" = 2 ]; then
      printf '%s\n' "$snapshot"
      exit 0
    fi
    sleep 0.1
  done
  exit 98
fi
exec "$FAKE_GH_REAL" "$@"
SH
chmod +x "$claim_gh"
set_state "{\"issues\":[$(parallel_issue 214 '["loop:queued"]')]}"
GH_BIN="$claim_gh" run_parallel &
claim_cycle=$!
wait_for test -f "$BARRIER/214.ready"
# The losing slot releases its slot guard while the winner still owns the item.
claim_slot="$(( $(sed -n '4p' "$BARRIER/214.started") - 4173 ))"
wait_for flock -xn "$JDSNACK_LOOP_GUARD_DIR/slot-$((3 - claim_slot)).guard" true
JDSNACK_LOOP_HOME="$TEST_ROOT/other-home" run_parallel
[ "$(labels_of 214)" = '["loop:running"]' ] || fail 'another installation must not recover an active claim'
touch "$BARRIER/214.release"
wait "$claim_cycle"
[ "$(wc -l < "$BARRIER/214.started")" -eq 5 ] || fail 'one queued snapshot must lead to exactly one executor call'
[ "$(labels_of 214)" = '["loop:done"]' ] || fail 'the winning worker must finish the contested item'

# AC-535-01 / TC-535-01: drain JDSnack workers across homes and leave other projects alone.
# Draining keeps the legacy poller paused until its already active cycle exits.
old_install="$TEST_ROOT/old install"
other_install="$TEST_ROOT/other install"
foreign_install="$TEST_ROOT/other project"
mkdir -p "$old_install" "$other_install" "$foreign_install"
write_drain_worker() {
  {
    printf '#!/usr/bin/env bash\n'
    sed -n '/^LOOP_HOME=.*JDSNACK_LOOP_HOME/p; /^REPO=.*JDSNACK_LOOP_REPO/p' "$ROOT_DIR/scripts/loop-worker.sh"
    cat
  } > "$1"
}
write_drain_worker "$old_install/loop-runner.sh" <<'SH'
bash "${0%/*}/loop-worker.sh" --once
touch "$BARRIER/poller-admitted-again"
sleep 30
SH
write_drain_worker "$old_install/loop-worker.sh" <<'SH'
touch "$BARRIER/drain-cycle.ready"
until [ -f "$BARRIER/drain-cycle.release" ]; do sleep 0.1; done
printf 'finished\n' > "${0%/*}/retained-copy"
SH
write_drain_worker "$other_install/loop-worker.sh" <<'SH'
touch "$BARRIER/drain-other.ready"
while :; do sleep 0.1; done
SH
cat > "$foreign_install/loop-worker.sh" <<'SH'
#!/usr/bin/env bash
touch "$BARRIER/drain-foreign-${0##*/}.$1.ready"
until [ -f "$BARRIER/drain-foreign.release" ]; do sleep 0.1; done
SH
cp "$foreign_install/loop-worker.sh" "$foreign_install/loop-runner.sh"
cp "$foreign_install/loop-worker.sh" "$foreign_install/loop-bootstrap.sh"
foreign_pids=()
for entry in 'loop-runner.sh --loop-internal' 'loop-bootstrap.sh --loop-bootstrap' 'loop-worker.sh --loop' 'loop-worker.sh --once'; do
  read -r script mode <<< "$entry"
  timeout 30 bash "$foreign_install/$script" "$mode" &
  foreign_pids+=("$!")
  wait_for test -f "$BARRIER/drain-foreign-$script.$mode.ready"
done
(cd "$old_install" && exec timeout 30 bash ./loop-runner.sh --loop-internal) &
old_poll=$!
timeout 30 bash "$other_install/loop-worker.sh" --repo "$REPO" --loop &
other_poll=$!
wait_for test -f "$BARRIER/drain-cycle.ready"
wait_for test -f "$BARRIER/drain-other.ready"
timeout 30 python3 "$ROOT_DIR/scripts/loop-worker-drain.py" --loop-home "$JDSNACK_LOOP_HOME" > "$TEST_ROOT/drain.log" &
drainer=$!
wait_for grep -Fq 'Waiting for existing worker cycles' "$TEST_ROOT/drain.log"
kill -0 "$drainer" || fail 'reinstall must wait for the active worker cycle'
touch "$BARRIER/drain-cycle.release"
wait "$drainer"
old_poll_exit=0
other_poll_exit=0
wait "$old_poll" || old_poll_exit=$?
wait "$other_poll" || other_poll_exit=$?
[ "$old_poll_exit" -eq 143 ] || fail 'legacy poller must stop after the cycle'
[ "$other_poll_exit" -eq 143 ] || fail 'other-home poller must stop'
[ "$(cat "$old_install/retained-copy")" = finished ] || fail 'active work must finish and its copy must remain'
[ ! -e "$BARRIER/poller-admitted-again" ] || fail 'the old poller must not start another cycle'
touch "$BARRIER/drain-foreign.release"
for pid in "${foreign_pids[@]}"; do
  wait "$pid" || fail 'other projects with identical script names and modes must keep running'
done

printf 'Loop worker tests passed\n'

