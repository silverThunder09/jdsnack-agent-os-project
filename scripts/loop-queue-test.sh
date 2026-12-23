#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jdsnack-loop-queue-test.XXXXXX")"
trap 'rm -rf "$TEST_ROOT"' EXIT

FAKE_GH="$ROOT_DIR/scripts/test-fixtures/fake-gh/gh"
export GH_BIN="$FAKE_GH" GITHUB_REPOSITORY=fixture/repo
export FAKE_GH_STATE="$TEST_ROOT/gh-state.json" FAKE_GH_LOG="$TEST_ROOT/gh.log"
export FAKE_GH_ACTOR='github-actions[bot]'
unset JDSNACK_LOOP_SLOTS JDSNACK_LOOP_CODEX_WEEKLY_THRESHOLD
export JDSNACK_LOOP_NOW_EPOCH="$(date -u -d '2026-12-03T12:00:00Z' +%s)"
export GITHUB_STEP_SUMMARY="$TEST_ROOT/summary" TEST_ROOT

fail() { printf 'loop-queue test failed: %s\n' "$1" >&2; exit 1; }

# Reuse the same queue fixtures with Windows native jq/Python under Git Bash.
if [[ "$OSTYPE" == msys* ]]; then
  export PYTHON_BIN="${PYTHON_BIN:-python}"
  export PYTHONUTF8=1
  export FAKE_GH_SCRIPT="$(cygpath -am "$FAKE_GH")"
  export FAKE_GH_STATE="$(cygpath -am "$FAKE_GH_STATE")"
  export FAKE_GH_LOG="$(cygpath -am "$FAKE_GH_LOG")"
  export GH_BIN="$TEST_ROOT/fake-gh.sh"
  cat > "$GH_BIN" <<'SH'
#!/usr/bin/env bash
exec "$PYTHON_BIN" "$FAKE_GH_SCRIPT" "$@"
SH
  chmod +x "$GH_BIN"
  jq() { MSYS2_ARG_CONV_EXCL='*' command jq -b "$@"; }
  # Native jq cannot interpret MSYS paths with argument conversion disabled.
  TEST_ROOT="$(cygpath -am "$TEST_ROOT")"
  export GITHUB_STEP_SUMMARY="$TEST_ROOT/summary"
  export GH_BIN="$TEST_ROOT/fake-gh.sh"
fi

make_repo() {
  rm -rf "$TEST_ROOT/repo"
  mkdir -p "$TEST_ROOT/repo/.agent-os/standards" "$TEST_ROOT/repo/.agent-os/product" "$TEST_ROOT/repo/.agent-os/specs/current"
  if [ "$1" = active ]; then
    printf 'active_specs:\n  - .agent-os/specs/current\n' > "$TEST_ROOT/repo/.agent-os/standards/index.yml"
    printf '{"version":1,"candidates":[{"id":"current","slug":"current","title":"Current","priority":0,"status":"active","spec_path":".agent-os/specs/current","auto_promote":true,"start_condition":{"type":"always"}}]}\n' > "$TEST_ROOT/repo/.agent-os/product/spec-queue.json"
  else
    printf 'active_specs: []\n' > "$TEST_ROOT/repo/.agent-os/standards/index.yml"
    printf '{"version":1,"candidates":[]}\n' > "$TEST_ROOT/repo/.agent-os/product/spec-queue.json"
  fi
  printf '# Plan\n- 구현 상태: `active`\n\n### T1. First\n- 상태: `ready`\n' > "$TEST_ROOT/repo/.agent-os/specs/current/plan.md"
}

set_state() {
  printf '%s\n' "$1" > "$FAKE_GH_STATE"
  : > "$FAKE_GH_LOG"
  : > "$GITHUB_STEP_SUMMARY"
  : > "$TEST_ROOT/waits"
}

sleep() { printf '%s\n' "$1" >> "$TEST_ROOT/waits"; }
export -f sleep

dispatch() {
  local code=0
  local event="${DISPATCH_EVENT:-push}"
  bash "$ROOT_DIR/scripts/loop-queue.sh" --repo "$TEST_ROOT/repo" --event "$event" --event-key "$event:1" "$@" \
    > "$TEST_ROOT/out" 2> "$TEST_ROOT/err" || code=$?
  printf '%s\n' "$code"
}

decode_marker() {
  grep -o '<!-- jdsnack-loop-item:[A-Za-z0-9+/=]* -->' | sed -e 's/^<!-- jdsnack-loop-item://' -e 's/ -->$//' | base64 -d
}

# 1. An active item stops new dispatch.
make_repo active
set_state '{"issues":[{"number":10,"title":"[Loop] x","body":"","labels":["loop:queued"],"state":"open","author":"github-actions[bot]"}]}'
[ "$(dispatch --apply)" = 0 ] || fail 'active item exit code'
grep -q '"reason":"work_item_active"' "$TEST_ROOT/out" || fail 'active item must stop dispatch'
[ "$(jq '.issues | length' "$FAKE_GH_STATE")" = 1 ] || fail 'active item must not create issues'

# TC-01: Windows jq output must compare exactly even for non-ASCII marker data.
(
  . "$ROOT_DIR/scripts/loop-common.sh"
  [[ "$(loop_jq -nr --arg value '큐 등록: /codex' '$value')" == '큐 등록: /codex' ]] || fail 'jq output must preserve UTF-8 and LF'
  payload='{"title":"큐 등록: /codex","paths":["scripts/loop-queue.sh"]}'
  marker="$(loop_encode_marker "$payload")"
  [[ "$(printf '%s' "$marker" | decode_marker)" == "$payload" ]] || fail 'trusted marker base64 round trip'
)

# Missing tools fail before any API call or queue mutation.
set_state '{"issues":[]}'
for missing in JQ_BIN PYTHON_BIN GH_BIN; do
  code=0
  env "$missing=missing-dispatcher-fixture-tool" bash "$ROOT_DIR/scripts/loop-queue.sh" --apply > "$TEST_ROOT/out" 2> "$TEST_ROOT/err" || code=$?
  [ "$code" = 20 ] || fail "missing $missing exit code"
  jq -e --arg reason "$(printf '%s' "${missing%_BIN}" | tr '[:upper:]' '[:lower:]')_unavailable" \
    '.status == "needs_human" and .reason == $reason' "$TEST_ROOT/out" >/dev/null || fail "missing $missing reason"
  [ ! -s "$FAKE_GH_LOG" ] || fail 'missing tool must not call GitHub'
done

# The author gate is checked at the workflow boundary in workflow-ci-test.sh.
# Every admitted event uses the same queue and marker contract.
for event in workflow_dispatch issues issue_comment; do
  set_state '{"issues":[{"number":20,"title":"[Bug] crash","labels":["codex-auto"],"author":"silverThunder09"}]}'
  [ "$(DISPATCH_EVENT="$event" dispatch --apply)" = 0 ] || fail "$event queue exit code"
  marker="$(jq -r '.comments[0].body' "$FAKE_GH_STATE" | decode_marker)"
  jq -e --arg key "$event:1" '.event_key == $key and .kind == "issue"' <<<"$marker" >/dev/null || fail "$event trusted marker"
  grep -Fq 'https://github.com/fixture/repo/issues/20' "$GITHUB_STEP_SUMMARY" || fail "$event issue link"
done

# 2. A trusted bug issue is queued first, on the issue itself.
set_state '{"issues":[
  {"number":20,"title":"[Bug] crash","body":"steps","labels":["codex-auto","bug"],"state":"open","author":"silverThunder09"},
  {"number":21,"title":"[Bug] done already","body":"","labels":["codex-auto","loop:done"],"state":"open","author":"silverThunder09"}
]}'
[ "$(dispatch)" = 0 ] || fail 'dry-run exit code'
grep -q '"status":"enqueued"' "$TEST_ROOT/out" || fail 'dry-run must report the decision'
[ "$(jq '.comments // [] | length' "$FAKE_GH_STATE")" = 0 ] || fail 'dry-run must not write'
[ "$(dispatch --apply)" = 0 ] || fail 'bug enqueue exit code'
jq -e '.issues[] | select(.number == 20) | .labels | index("loop:queued")' "$FAKE_GH_STATE" >/dev/null || fail 'bug issue must be labeled loop:queued'
marker="$(jq -r '.comments[0].body' "$FAKE_GH_STATE" | decode_marker)"
[ "$(jq -r '.kind' <<<"$marker")" = issue ] || fail 'bug marker kind'
[ "$(jq -r '.decision.status' <<<"$marker")" = dispatch_issue ] || fail 'bug marker decision'
[ "$(jq -r '.decision.issue_number' <<<"$marker")" = 20 ] || fail 'bug marker issue number'

# 2b. A trusted review rejection issue for an existing branch is queued before bugs.
set_state '{"branches":["codex/current-T1"],"issues":[
  {"number":20,"title":"[Bug] crash","body":"","labels":["codex-auto"],"state":"open","author":"silverThunder09"},
  {"number":24,"title":"리뷰 반려: codex/gone-T9","body":"","labels":[],"state":"open","author":"silverThunder09"},
  {"number":25,"title":"리뷰 반려: codex/current-T1","body":"","labels":[],"state":"open","author":"outsider"},
  {"number":26,"title":"리뷰 반려: codex/current-T1","body":"","labels":["needs-human"],"state":"open","author":"silverThunder09"},
  {"number":27,"title":"리뷰 반려: codex/current-T1","body":"fix","labels":[],"state":"open","author":"silverThunder09"}
]}'
[ "$(dispatch --apply)" = 0 ] || fail 'repair enqueue exit code'
jq -e '.issues[] | select(.number == 27) | .labels | index("loop:queued")' "$FAKE_GH_STATE" >/dev/null || fail 'repair issue must be queued'
[ "$(jq '[.issues[] | select(.labels | index("loop:queued"))] | length' "$FAKE_GH_STATE")" = 1 ] || fail 'only the trusted repair issue is queued'
marker="$(jq -r '.comments[0].body' "$FAKE_GH_STATE" | decode_marker)"
[ "$(jq -r '.kind + " " + .key' <<<"$marker")" = 'repair repair:27' ] || fail 'repair marker kind and key'
[ "$(jq -r '.decision.status + " " + .decision.branch' <<<"$marker")" = 'dispatch_repair codex/current-T1' ] || fail 'repair marker decision'

# 2c. issue-508 TC-01: a required CI failure rejection filed by the runner owner
#     uses the same title and is assigned as a repair of the PR branch.
ci_body="$(printf '<!-- jdsnack-ci-rejection pr=497 head=%s -->\\nPR #497의 현재 head에서 필수 CI가 실패했습니다.\\n\\n- 반려 사유: 필수 CI 실패' "$(printf 'a%.0s' $(seq 40))")"
set_state '{"branches":["codex/current-T1"],"issues":[
  {"number":28,"title":"리뷰 반려: codex/current-T1","body":"'"$ci_body"'","labels":[],"state":"open","author":"silverThunder09"}
]}'
[ "$(dispatch --apply)" = 0 ] || fail 'CI rejection repair exit code'
jq -e '.issues[] | select(.number == 28) | .labels | index("loop:queued")' "$FAKE_GH_STATE" >/dev/null || fail 'CI rejection issue must be queued'
marker="$(jq -r '.comments[0].body' "$FAKE_GH_STATE" | decode_marker)"
[ "$(jq -r '.kind + " " + .decision.status + " " + .decision.branch' <<<"$marker")" = 'repair dispatch_repair codex/current-T1' ] \
  || fail 'CI rejection must dispatch a repair of the same branch'
# A needs-human CI stop is skipped like issue #26 in case 2b.

# #496: The merged ticket is never reimplemented. The same recovery decision
# applies whether GitHub deleted the ticket branch or kept it.
merged_ticket='{"number":400,"state":"closed","merged_at":"2026-12-09T07:49:00Z",
  "merge_commit_sha":"0123456789abcdef0123456789abcdef01234567",
  "head":{"ref":"codex/current-T1","repo":{"full_name":"fixture/repo"}},
  "base":{"ref":"main","repo":{"full_name":"fixture/repo"}}}'
for ticket_status in ready in-progress; do
  for branches in '[]' '["codex/current-T1","codex/plan-sync-4000"]'; do
    make_repo active
    spec="$TEST_ROOT/repo/.agent-os/specs/current"
    sed -i "s/ready/$ticket_status/" "$spec/plan.md"
    printf '%s\n' '- [x] AC-01 최종 검증' > "$spec/acceptance-criteria.md"
    set_state "$(jq -cn --argjson pull "$merged_ticket" --argjson branches "$branches" \
      '{issues:[], pulls:[$pull], branches:$branches}')"
    [ "$(dispatch --apply)" = 0 ] || fail "merged $ticket_status ticket exit code with branches $branches"
    marker="$(jq -r '.issues[0].body' "$FAKE_GH_STATE" | decode_marker)"
    jq -e '.kind == "ticket" and .key == "plan-sync:current:T1:400"
      and .decision.status == "reconcile_ticket" and .decision.pull == 400
      and .decision.paths == [".agent-os/specs/current/plan.md"]' <<<"$marker" >/dev/null || fail 'reconciliation decision'
    [ "$(dispatch --apply)" = 0 ] || fail 'replaying the merged ticket dispatch'
    [ "$(jq '.issues | length' "$FAKE_GH_STATE")" = 1 ] || fail 'duplicated the reconciliation item'

    # Simulate the worker's deterministic update being merged, then wake the
    # dispatcher with a candidate whose start condition needs this Feature.
    python3 "$ROOT_DIR/scripts/autonomous_spec_loop.py" reconcile-ticket --repo "$TEST_ROOT/repo" \
      --spec-slug current --ticket-id T1 --apply | jq -e '.status == "reconcile_ticket"' >/dev/null ||
      fail 'worker plan update'
    queue="$TEST_ROOT/repo/.agent-os/product/spec-queue.json"
    jq '.candidates += [{id:"next", slug:"next", title:"Next", priority:1, status:"candidate", auto_promote:true,
      start_condition:{type:"feature_completed", feature:"current"}}]' "$queue" > "$queue.tmp"
    mv "$queue.tmp" "$queue"
    set_state '{"issues":[]}'
    [ "$(dispatch --apply)" = 0 ] || fail 'promotion after recovery exit code'
    grep -Fq '"key":"spec:next"' "$TEST_ROOT/out" || fail 'completion did not unlock promotion'
  done
done

make_repo active
spec="$TEST_ROOT/repo/.agent-os/specs/current"
sed -i 's/ready/in-progress/' "$spec/plan.md"
printf '%s\n' '- [ ] AC-06 브라우저 검증' > "$spec/acceptance-criteria.md"
set_state "{\"issues\":[],\"branches\":[\"codex/current-T1\"],\"pulls\":[$merged_ticket]}"
[ "$(dispatch --apply)" = 20 ] || fail 'unverified browser criterion must require human action'
jq -e 'select(.status=="needs_human") | .reason == "ticket_acceptance_incomplete"
  and .unchecked == ["AC-06"] and .pull == 400' < <(grep '^{' "$TEST_ROOT/out") >/dev/null || fail 'missing unmet criterion'
grep -Fq 'PR #400' "$GITHUB_STEP_SUMMARY" || fail 'needs-human must cite the merged ticket'
grep -Fq -- '- Merged ticket: `current T1` (PR #400)' "$GITHUB_STEP_SUMMARY" || fail 'needs-human summary must quote the ticket literally'
grep -Fq -- '- Reason: `ticket_acceptance_incomplete`' "$GITHUB_STEP_SUMMARY" || fail 'needs-human summary must quote the reason literally'
! grep -q 'command not found' "$TEST_ROOT/err" || fail 'summary text must not run as a command'
[ "$(jq '.issues | length' "$FAKE_GH_STATE")" = 0 ] || fail 'unverified ticket was queued'

make_repo active
set_state "$(jq -cn --argjson pull "$merged_ticket" '{issues:[],pulls:[
  ($pull | .head.repo.full_name = "fork/repo"), ($pull | .base.ref = "develop")]}')"
[ "$(dispatch --apply)" = 0 ] || fail 'unrelated merges exit code'
grep -Fq '"key":"ticket:current:T1"' "$TEST_ROOT/out" || fail 'unrelated merges blocked normal dispatch'

make_repo active
set_state '{"issues":[],"pulls":[{"number":398,"head":"codex/current-T1","state":"closed","merged_at":null}]}'
[ "$(dispatch --apply)" = 0 ] || fail 'closed unmerged ticket exit code'
[ "$(jq '.issues | length' "$FAKE_GH_STATE")" = 1 ] || fail 'a closed but unmerged ticket PR must not block the ticket'

# 3. A bug with a published branch is skipped; the active Spec ticket is queued as a new item issue.
set_state '{"branches":["codex/issue-20"],"issues":[
  {"number":20,"title":"[Bug] crash","body":"","labels":["codex-auto"],"state":"open","author":"silverThunder09"}
]}'
[ "$(dispatch --apply)" = 0 ] || fail 'ticket enqueue exit code'
item="$(jq -c '.issues[] | select(.number != 20)' "$FAKE_GH_STATE")"
[ -n "$item" ] || fail 'ticket item issue must be created'
[ "$(jq -r '.title' <<<"$item")" = '[Loop] current T1 구현' ] || fail 'ticket item title'
jq -e '.labels | index("loop:queued")' <<<"$item" >/dev/null || fail 'ticket item label'
marker="$(jq -r '.body' <<<"$item" | decode_marker)"
[ "$(jq -r '.key' <<<"$marker")" = 'ticket:current:T1' ] || fail 'ticket marker key'
[ "$(jq -r '.decision.status' <<<"$marker")" = dispatch_codex ] || fail 'ticket marker decision'

# 4. A published ticket branch is not dispatched twice.
set_state '{"branches":["codex/current-T1"],"issues":[]}'
[ "$(dispatch --apply)" = 0 ] || fail 'published branch exit code'
grep -q 'ticket_branch_already_published' "$TEST_ROOT/out" || fail 'published ticket must not be queued'
[ "$(jq '.issues | length' "$FAKE_GH_STATE")" = 0 ] || fail 'published ticket created an item'

# 4b. An open failed item for the same ticket waits for the owner instead of
#     creating a new item on every dispatch (#353, #355-#357).
failed_body="$(printf -- '- 키: `ticket:current:T1`')"
set_state "$(jq -n --arg body "$failed_body" '{"issues":[
  {"number":50,"title":"[Loop] current T1 구현","body":$body,"labels":["loop:failed","needs-human"],"state":"open","author":"github-actions[bot]"}]}')"
[ "$(dispatch --apply)" = 0 ] || fail 'open failed ticket exit code'
grep -Fq '"reason":"ticket_work_item_already_exists"' "$TEST_ROOT/out" || fail 'open failed ticket item must block a duplicate'
[ "$(jq '.issues | length' "$FAKE_GH_STATE")" = 1 ] || fail 'open failed ticket created a duplicate item'

# A finished item still protects the key while its branch or merge is invisible.
open_failed_ticket="$(cat "$FAKE_GH_STATE")"
set_state "$(jq '.issues[0] |= (.state = "closed" | .labels = ["loop:done"])' <<< "$open_failed_ticket")"
[ "$(dispatch --apply)" = 0 ] || fail 'completed ticket exit code'
grep -Fq '"reason":"ticket_work_item_already_exists"' "$TEST_ROOT/out" || fail 'completed ticket must remain deduplicated'

# A closed failed item lets the ticket be dispatched again.
set_state "$(jq '.issues[0].state = "closed"' <<< "$open_failed_ticket")"
[ "$(dispatch --apply)" = 0 ] || fail 'closed failed ticket exit code'
grep -Fq '"status":"enqueued"' "$TEST_ROOT/out" || fail 'closed failed ticket must allow a new item'

# 5. A codex-auto Feature issue is promoted when no Spec is active, even on an unrelated event.
make_repo none
set_state '{"issues":[
  {"number":30,"title":"[Feature] export","body":"type: feature","labels":["codex-auto"],"state":"open","author":"silverThunder09"}
]}'
[ "$(dispatch --apply)" = 0 ] || fail 'feature enqueue exit code'
item="$(jq -c '.issues[] | select(.number != 30)' "$FAKE_GH_STATE")"
marker="$(jq -r '.body' <<<"$item" | decode_marker)"
[ "$(jq -r '.decision.status' <<<"$marker")" = promote_spec ] || fail 'feature marker decision'
[ "$(jq -r '.decision.candidate.id' <<<"$marker")" = issue-30 ] || fail 'feature candidate id'

# 5b. Separate label events see the same candidate before its new label is visible.
make_repo none
set_state '{"issues":[
  {"number":304,"title":"[Feature] export","labels":["codex-auto"],"state":"open","author":"silverThunder09"},
  {"number":305,"title":"[Feature] search","labels":["codex-auto"],"state":"open","author":"silverThunder09"},
  {"number":306,"title":"[Feature] filters","labels":["codex-auto"],"state":"open","author":"silverThunder09"}
]}'
[ "$(dispatch --event issues --event-key issues:304 --apply)" = 0 ] || fail 'first promotion exit code'
grep -Fq '"key":"spec:issue-304"' "$TEST_ROOT/out" || fail 'first promotion must enqueue the oldest candidate'
[ "$(FAKE_GH_HIDE_QUEUED_ISSUE=1000 dispatch --event issues --event-key issues:305 --apply)" = 0 ] \
  || fail 'next label event exit code'
[ "$(jq '[.issues[] | select(.author == "github-actions[bot]")] | length' "$FAKE_GH_STATE")" = 1 ] \
  || fail 'an unseen queued label must not create a duplicate promotion item'
grep -Fq '"reason":"spec_work_item_already_exists"' "$TEST_ROOT/out" || fail 'duplicate promotion must return no_action'

# A dispatcher checked out before the promotion merged can still see its completed item.
set_state "$(jq '(.issues[] | select(.number == 1000)) |= (.state = "closed" | .labels = ["loop:done"])' "$FAKE_GH_STATE")"
[ "$(dispatch --apply)" = 0 ] || fail 'completed promotion exit code'
grep -Fq '"reason":"spec_work_item_already_exists"' "$TEST_ROOT/out" || fail 'completed promotion must remain deduplicated'

# An owner can close a failed item to allow a fresh dispatch.
set_state "$(jq '(.issues[] | select(.number == 1000)).labels = ["loop:failed"]' "$FAKE_GH_STATE")"
[ "$(dispatch --apply)" = 0 ] || fail 'new promotion after closed failure exit code'
grep -Fq '"status":"enqueued"' "$TEST_ROOT/out" || fail 'closed failure must allow a new promotion'

# A closed PR can leave a branch with the very same slug as the next promotion.
orphan_fixture='{
  "issues":[{"number":304,"title":"[Feature] export","labels":["codex-auto"]}],
  "branches":["automation/spec-issue-304-20261201000000","automation/spec-no-pr-20261201000000",
    "automation/spec-recent-20261202000000","automation/spec-merged-20261201000000",
    "automation/spec-updated-20261201000000","codex/current-T1"],
  "branch_shas":{"automation/spec-updated-20261201000000":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},
  "pulls":[
    {"number":313,"head":"automation/spec-issue-304-20261201000000","state":"closed","closed_at":"2026-12-02T12:00:00Z","merged_at":null},
    {"number":314,"head":"automation/spec-recent-20261202000000","state":"closed","closed_at":"2026-12-02T12:00:01Z","merged_at":null},
    {"number":315,"head":"automation/spec-merged-20261201000000","state":"closed","closed_at":"2026-12-01T12:00:00Z","merged_at":"2026-12-01T12:00:00Z"},
    {"number":316,"head":"automation/spec-updated-20261201000000","state":"closed","closed_at":"2026-12-01T12:00:00Z","merged_at":null},
    {"number":317,"head":"codex/current-T1","state":"closed","closed_at":"2026-12-01T12:00:00Z","merged_at":null},
    {"number":318,"head":{"ref":"automation/spec-no-pr-20261201000000","repo":{"full_name":"fork/repo"}},"state":"closed","closed_at":"2026-12-01T12:00:00Z","merged_at":null}
  ]}'
set_state "$orphan_fixture"
[ "$(dispatch)" = 0 ] || fail 'orphaned promotion dry-run exit code'
jq -e '.key == "spec:issue-304" and any(.orphaned_spec_branches[]; .pull == 313 and .cleanup == "eligible")' \
  "$TEST_ROOT/out" >/dev/null || fail 'dry run must report the eligible same-slug branch and plan the promotion'
jq -e --argjson initial "$orphan_fixture" '.branches == $initial.branches and .issues == $initial.issues' \
  "$FAKE_GH_STATE" >/dev/null || fail 'dry run must preserve branches and issues'

[ "$(dispatch --apply)" = 0 ] || fail 'orphaned promotion apply exit code'
jq -e '.key == "spec:issue-304" and .status == "enqueued"
  and any(.orphaned_spec_branches[]; .branch == "automation/spec-issue-304-20261201000000" and .pull == 313 and .cleanup == "deleted")
  and any(.orphaned_spec_branches[]; .branch == "automation/spec-no-pr-20261201000000" and .pull == null and .cleanup == "retained")
  and ([.orphaned_spec_branches[] | select(.cleanup == "deleted") | .pull] == [313])' \
  "$TEST_ROOT/out" >/dev/null || fail 'promotion result must report the orphan branches and their cleanup outcomes'
jq -e --argjson initial "$orphan_fixture" '.branches == ($initial.branches - ["automation/spec-issue-304-20261201000000"])
  and any(.issues[]; .number != 304 and (.labels | index("loop:queued")))' "$FAKE_GH_STATE" >/dev/null \
  || fail 'apply must delete only the eligible Spec branch and enqueue the same slug'

set_state "$(jq '.ref_delete_failure = true' <<<"$orphan_fixture")"
[ "$(dispatch --apply)" = 0 ] || fail 'cleanup failure must not stop promotion'
jq -e '.key == "spec:issue-304" and any(.orphaned_spec_branches[]; .pull == 313 and .cleanup == "delete_failed")' \
  "$TEST_ROOT/out" >/dev/null || fail 'cleanup failure must be recorded with the promotion'

set_state "$(jq '.ref_lookup_shas = {"automation/spec-issue-304-20261201000000":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}' <<<"$orphan_fixture")"
[ "$(dispatch --apply)" = 0 ] || fail 'branch update after inspection must not stop promotion'
jq -e '.key == "spec:issue-304" and any(.orphaned_spec_branches[]; .pull == 313 and .cleanup == "retained")' \
  "$TEST_ROOT/out" >/dev/null || fail 'branch update after inspection must keep the branch'
if grep -Fq 'DELETE repos/fixture/repo/git/refs/' "$FAKE_GH_LOG"; then fail 'updated branch was submitted for deletion'; fi

assert_orphan_branches_preserved() {
  jq -e --argjson initial "$orphan_fixture" '.branches == $initial.branches' "$FAKE_GH_STATE" >/dev/null \
    || fail 'cleanup must preserve every branch'
  if grep -Fq 'DELETE repos/fixture/repo/git/refs/' "$FAKE_GH_LOG"; then
    fail 'cleanup must not attempt a branch deletion'
  fi
}

orphan_branch='automation/spec-issue-304-20261201000000'
set_state "$(jq --arg branch "$orphan_branch" '.pull_lookup_failures = [$branch]' <<<"$orphan_fixture")"
[ "$(dispatch --apply)" = 0 ] || fail 'branch PR lookup failure must not stop promotion'
jq -e --arg branch "$orphan_branch" '.status == "enqueued" and .key == "spec:issue-304"
  and any(.orphaned_spec_branches[]; .branch == $branch and .pull == null and .cleanup == "lookup_failed")' \
  "$TEST_ROOT/out" >/dev/null || fail 'promotion must report the failed branch PR lookup'
assert_orphan_branches_preserved

set_state "$(jq '.promotion_branch_list_failure = true' <<<"$orphan_fixture")"
[ "$(dispatch --apply)" = 0 ] || fail 'branch list failure must not stop promotion'
jq -e '.status == "enqueued" and .key == "spec:issue-304" and (has("orphaned_spec_branches") | not)' \
  "$TEST_ROOT/out" >/dev/null || fail 'promotion must continue without branch cleanup results when listing fails'
grep -Fxq 'Spec branch cleanup: could not list promotion branches' "$TEST_ROOT/err" \
  || fail 'branch list failure must be reported'
assert_orphan_branches_preserved

set_state "$(jq --arg branch "$orphan_branch" \
  '.pulls_after_global_open_lookup = [{number:319, head:$branch, state:"open"}]' <<<"$orphan_fixture")"
[ "$(dispatch --apply)" = 0 ] || fail 'promotion PR discovered during cleanup exit code'
jq -e '.status == "no_action" and .reason == "spec_promotion_in_progress"' \
  "$TEST_ROOT/out" >/dev/null || fail 'promotion must stop when branch lookup finds a newly opened PR'
jq -e --argjson initial "$orphan_fixture" '.issues == $initial.issues and any(.pulls[]; .number == 319 and .state == "open")' \
  "$FAKE_GH_STATE" >/dev/null || fail 'the newly opened PR must reserve the promotion slot without enqueueing an issue'
assert_orphan_branches_preserved

# 6. A running item whose status comment is stale gets one needs-human label.
make_repo active
set_state '{"issues":[{"number":40,"title":"[Loop] x","body":"","labels":["loop:running"],"state":"open","author":"github-actions[bot]"}],
 "comments":[{"id":1,"issue":40,"body":"<!-- jdsnack-loop-status -->\nrunning","user":{"login":"silverThunder09"},"updated_at":"2026-12-03T11:00:00Z"}]}'
[ "$(dispatch --apply)" = 0 ] || fail 'stale exit code'
jq -e '.issues[0].labels | index("needs-human")' "$FAKE_GH_STATE" >/dev/null || fail 'stale item must get needs-human'
dispatch --apply >/dev/null
[ "$(jq '[.comments[] | select(.issue == 40)] | length' "$FAKE_GH_STATE")" = 2 ] || fail 'stale warning must be posted once'

# 7. A fresh running item is left alone.
set_state '{"issues":[{"number":41,"title":"[Loop] x","body":"","labels":["loop:running"],"state":"open","author":"github-actions[bot]"}],
 "comments":[{"id":1,"issue":41,"body":"<!-- jdsnack-loop-status -->\nrunning","user":{"login":"silverThunder09"},"updated_at":"2026-12-03T11:50:00Z"}]}'
[ "$(dispatch --apply)" = 0 ] || fail 'fresh exit code'
jq -e '.issues[0].labels | index("needs-human") | not' "$FAKE_GH_STATE" >/dev/null || fail 'fresh item must not get needs-human'

# AC-05 / TC-05: all four mutations wait for the list, accept a fast claim,
# and leave one assignment even if replay cannot see the filtered queue label.
for kind in ticket spec issue repair; do
  make_repo active
  number=1000
  fixture='{"issues":[]}'
  case "$kind" in
    spec)
      make_repo none
      fixture='{"issues":[{"number":30,"title":"[Feature] export","labels":["codex-auto"]}]}' ;;
    issue)
      number=20
      fixture='{"issues":[{"number":20,"title":"[Bug] crash","labels":["codex-auto"]}]}' ;;
    repair)
      number=27
      fixture='{"branches":["codex/current-T1"],"issues":[{"number":27,"title":"리뷰 반려: codex/current-T1","labels":[],"author":"silverThunder09"}]}' ;;
  esac
  for mode in delayed claimed timeout; do
    reads=1
    comment_reads=0
    claim=0
    case "$mode" in
      claimed) claim="$number" ;;
      timeout) reads=6 ;;
    esac
    case "$kind:$mode" in
      issue:delayed|repair:delayed) comment_reads=1 ;;
    esac
    set_state "$(jq --argjson n "$number" --argjson reads "$reads" --argjson comments "$comment_reads" --argjson claim "$claim" \
      '.assignment_visibility = {issue:$n, issue_reads:$reads, comment_reads:$comments, claim_issue:$claim}' <<< "$fixture")"
    code="$(dispatch --apply)"
    if [ "$mode" = timeout ]; then
      [ "$code" = 20 ] || fail "$kind must stop after a visibility timeout"
      jq -se --arg kind "$kind" --arg issue "$number" \
        'length == 1 and .[0] == {status:"needs_human", reason:"work_item_visibility_unconfirmed", kind:$kind, issue:$issue}' \
        "$TEST_ROOT/out" >/dev/null || fail "$kind timeout result must identify the assignment"
      grep -Fq "#$number ($kind)" "$GITHUB_STEP_SUMMARY" || fail "$kind timeout summary must identify the assignment"
      grep -Fq 'work_item_visibility_unconfirmed' "$GITHUB_STEP_SUMMARY" || fail "$kind timeout summary must give a reason"
      [ "$(wc -l < "$TEST_ROOT/waits")" -eq 5 ] || fail "$kind must stop after six reads"
    else
      [ "$code" = 0 ] || fail "$kind $mode exit code"
      jq -e --arg issue "$number" --arg kind "$kind" \
        '.status == "enqueued" and .kind == $kind and .issue == $issue' "$TEST_ROOT/out" >/dev/null || fail "$kind $mode result"
      [ "$(wc -l < "$TEST_ROOT/waits")" -eq "$((reads + comment_reads))" ] || fail "$kind $mode must wait for both lists"
      if [ "$mode" = claimed ]; then
        jq -e --argjson n "$number" '.issues[] | select(.number == $n) | .labels | index("loop:running")' \
          "$FAKE_GH_STATE" >/dev/null || fail "$kind must verify a claimed assignment"
      fi
    fi

    if [ "$mode" = timeout ]; then
      [ "$(FAKE_GH_HIDE_QUEUED_ISSUE="$number" dispatch --apply --event-key 'push:2')" = 0 ] || fail "$kind replay exit code"
      jq -e '.status == "no_action"' "$TEST_ROOT/out" >/dev/null || fail "$kind replay must not dispatch again"
      case "$kind" in
        ticket|spec)
          [ "$(jq '[.issues[] | select(.author == "github-actions[bot]")] | length' "$FAKE_GH_STATE")" = 1 ] \
            || fail "$kind replay must not create a second issue" ;;
        issue|repair)
          [ "$(jq --argjson n "$number" '[.comments[] | select(.issue == $n)] | length' "$FAKE_GH_STATE")" = 1 ] \
            || fail "$kind replay must not write a second assignment comment"
          [ "$(grep -Fc "api -X POST repos/fixture/repo/issues/$number/labels -f labels[]=loop:queued" "$FAKE_GH_LOG")" = 1 ] \
            || fail "$kind replay must not add the queue label again" ;;
      esac
    fi
  done

  case "$kind" in
    issue|repair)
      # AC-05 / TC-05: the assignment comment survives a failed queue label write.
      set_state "$(jq --argjson n "$number" \
        '.assignment_visibility = {issue:$n, queue_label_failures:1, issue_reads:1}' <<< "$fixture")"
      [ "$(dispatch --apply)" = 20 ] || fail "$kind queue label failure exit code"
      jq -se --arg kind "$kind" --arg issue "$number" \
        'length == 1 and .[0] == {status:"needs_human", reason:"work_item_queue_label_failed", kind:$kind, issue:$issue}' \
        "$TEST_ROOT/out" >/dev/null || fail "$kind queue label failure result"
      jq -e --argjson n "$number" '
        ([.comments[] | select(.issue == $n)] | length == 1)
        and (.issues[] | select(.number == $n) | .labels | index("loop:queued") == null)
      ' "$FAKE_GH_STATE" >/dev/null || fail "$kind must have one comment and no queue label after the failure"

      [ "$(dispatch --apply --event-key 'push:2')" = 0 ] || fail "$kind recovery exit code"
      jq -e --arg kind "$kind" --arg issue "$number" --arg key "$kind:$number" \
        '. == {status:"enqueued", kind:$kind, key:$key, issue:$issue}' \
        "$TEST_ROOT/out" >/dev/null || fail "$kind must recover the missing queue label on replay"
      jq -e --argjson n "$number" '
        ([.comments[] | select(.issue == $n)] | length == 1)
        and (.issues[] | select(.number == $n) | .labels | index("loop:queued") != null)
      ' "$FAKE_GH_STATE" >/dev/null || fail "$kind must reuse the comment and restore the queue label"
      [ "$(wc -l < "$TEST_ROOT/waits")" -eq 1 ] || fail "$kind recovery must wait for list visibility" ;;
  esac
done

make_repo active
untrusted_marker="$(printf '%s' '{"version":1,"kind":"issue","key":"issue:20"}' | base64 | tr -d '\n')"
set_state "$(jq -n --arg marker "<!-- jdsnack-loop-item:$untrusted_marker -->" '{
  issues:[{number:20,title:"[Bug] crash",labels:["codex-auto"]}],
  comments:[{id:1,issue:20,body:$marker,user:{login:"outsider"}}]
}')"
[ "$(dispatch --apply)" = 0 ] || fail 'untrusted marker must not stop an assignment'
jq -e '.comments | map(select(.user.login == "github-actions[bot]")) | length == 1' "$FAKE_GH_STATE" >/dev/null \
  || fail 'only the trusted dispatcher can record an assignment'

# TC-01 / TC-02 / TC-04: two-slot capacity and per-Spec path checks.
make_repo active
queue="$TEST_ROOT/repo/.agent-os/product/spec-queue.json"
index="$TEST_ROOT/repo/.agent-os/standards/index.yml"
first_plan="$TEST_ROOT/repo/.agent-os/specs/current/plan.md"
second_plan="$TEST_ROOT/repo/.agent-os/specs/second/plan.md"
printf '%s\n' '- paths: [scripts/loop/state.json]' >> "$first_plan"
mkdir -p "$(dirname "$second_plan")"
cp "$first_plan" "$second_plan"
sed -i 's@loop/state.json@loopback.sh@' "$second_plan"
printf '  - .agent-os/specs/second\n' >> "$index"
jq '.candidates += [.candidates[0] | .id="second" | .slug="second" | .spec_path=".agent-os/specs/second"]' "$queue" > "$queue.next"
mv "$queue.next" "$queue"
export JDSNACK_LOOP_SLOTS=2

set_state '{}'
[ "$(dispatch --apply)" = 0 ] || fail 'empty two-slot dispatch'
jq -es 'map(select(.status == "enqueued") | .key) == ["ticket:current:T1","ticket:second:T1"]' "$TEST_ROOT/out" >/dev/null \
  || fail 'each Spec must contribute only one ticket after list confirmation'
[ "$(dispatch --apply)" = 0 ] || fail 'full two-slot dispatch'
jq -e '.reason == "work_item_active" and .occupied == 2' "$TEST_ROOT/out" >/dev/null || fail 'full capacity must stop dispatch'

set_state '{}'
[ "$(JDSNACK_LOOP_SLOTS=1 dispatch --apply)" = 0 ] || fail 'explicit one-slot dispatch'
jq -es 'map(select(.status == "enqueued") | .key) == ["ticket:current:T1"]' "$TEST_ROOT/out" >/dev/null \
  || fail 'explicit one slot must enqueue one ticket'
jq '.issues[0].labels += ["loop:running"]' "$FAKE_GH_STATE" > "$TEST_ROOT/state.next"
cp "$TEST_ROOT/state.next" "$TEST_ROOT/one-active"

jq '.issues += [{number:20,title:"Blocked",labels:["loop:blocked"]}]' "$TEST_ROOT/one-active" > "$FAKE_GH_STATE"
[ "$(dispatch --apply)" = 0 ] || fail 'blocked dispatch'
jq -e '.reason == "work_item_blocked" and .issue == 20' "$TEST_ROOT/out" >/dev/null || fail 'blocked work must stop both slots'
[ "$(JDSNACK_LOOP_SLOTS=3 dispatch --apply)" = 20 ] || fail 'invalid slot setting'
jq -e '.reason == "invalid_loop_slots"' "$TEST_ROOT/out" >/dev/null || fail 'invalid slot setting reason'

cp "$TEST_ROOT/one-active" "$FAKE_GH_STATE"
sed -i 's@loopback.sh@loop/@' "$second_plan"
[ "$(dispatch --apply)" = 0 ] || fail 'overlapping path dispatch'
jq -e '.reason == "work_item_paths_overlap" and .issue == 1000 and .path == "scripts/loop/"' "$TEST_ROOT/out" >/dev/null \
  || fail 'path collision must identify the active issue and path'
grep -Fq 'work_item_paths_overlap' "$GITHUB_STEP_SUMMARY" || fail 'path collision must be visible in Actions summary'
sed -i 's@loop/@loopback.sh@' "$second_plan"
[ "$(dispatch --apply)" = 0 ] || fail 'second slot dispatch'
jq -es 'map(select(.status == "enqueued") | .key) == ["ticket:second:T1"]' "$TEST_ROOT/out" >/dev/null \
  || fail 'dual labels on one issue must consume a single slot'

# AC-06 / TC-06: use the latest valid weekly marker from the repository owner.
weekly_comment() {
  jq -cn --arg author "$1" --arg updated "$2" --argjson id "$3" --arg detail "$4" \
    '{id:$id, issue:90, user:{login:$author}, updated_at:$updated,
      body:("<!-- jdsnack-loop-status -->\n**자율 루프 워커** · 완료\n\n" + $detail)}'
}

with_weekly_comments() {
  local fixture="$1"; shift
  jq -c --slurpfile comments <(printf '%s\n' "$@") \
    '.comments = $comments | .issues += [{number:90,title:"[Loop] finished",state:"closed",labels:["loop:done"]}]' \
    "$fixture"
}

recent='2026-12-03T11:30:00Z'
later='2026-12-03T11:45:00Z'
reset=$((JDSNACK_LOOP_NOW_EPOCH + 3600))
high="$(weekly_comment fixture "$recent" 10 "<!-- jdsnack-loop-codex-weekly:81,$reset -->")"
for used in 79 80; do
  lower="$(weekly_comment Fixture "$later" 9 "<!-- jdsnack-loop-codex-weekly:$used,$reset -->")"
  set_state "$(with_weekly_comments "$TEST_ROOT/one-active" "$lower" "$high")"
  [ "$(dispatch --apply)" = 0 ] || fail "$used% weekly dispatch"
  jq -es 'map(select(.status == "enqueued") | .key) == ["ticket:second:T1"]' "$TEST_ROOT/out" >/dev/null \
    || fail "the latest valid $used% sample must keep both slots"
done

set_state "$(with_weekly_comments "$TEST_ROOT/one-active" "$high")"
[ "$(dispatch --apply)" = 0 ] || fail '81% weekly dispatch'
jq -e '.reason == "work_item_active" and .occupied == 1 and .slots == 1' "$TEST_ROOT/out" >/dev/null \
  || fail '81% must restrict capacity to one'
grep -Fq 'Codex 주간 사용률 81% · 기준 80% · 유효 슬롯 1' "$GITHUB_STEP_SUMMARY" \
  || fail 'summary must explain the weekly limit'
grep -Eq 'issues/comments\?since=.*--paginate' "$FAKE_GH_LOG" || fail 'weekly comments lookup must paginate'

set_state "$(with_weekly_comments "$TEST_ROOT/one-active" "$high")"
[ "$(JDSNACK_LOOP_CODEX_WEEKLY_THRESHOLD=81 dispatch --apply)" = 0 ] || fail 'changed weekly threshold dispatch'
jq -es 'map(select(.status == "enqueued") | .key) == ["ticket:second:T1"]' "$TEST_ROOT/out" >/dev/null \
  || fail 'a custom threshold must allow equality'
jq '.issues[0].labels = ["loop:running"]' "$FAKE_GH_STATE" > "$TEST_ROOT/full"
set_state "$(cat "$TEST_ROOT/full")"
[ "$(JDSNACK_LOOP_CODEX_WEEKLY_THRESHOLD=79 dispatch --apply)" = 0 ] || fail 'throttle with two occupied slots'
jq -e '.reason == "work_item_active" and .occupied == 2 and .slots == 1' "$TEST_ROOT/out" >/dev/null \
  || fail 'weekly limit must report existing work past capacity'
jq -e --slurpfile original "$TEST_ROOT/full" '. == $original[0]' "$FAKE_GH_STATE" >/dev/null \
  || fail 'weekly limit must preserve the two existing assignments'

short="$(weekly_comment fixture "$later" 11 '- Codex 한도: 5시간 99% 사용')"
expired="$(weekly_comment fixture "$later" 12 "<!-- jdsnack-loop-codex-weekly:99,$JDSNACK_LOOP_NOW_EPOCH -->")"
untrusted="$(weekly_comment outsider "$later" 13 "<!-- jdsnack-loop-codex-weekly:99,$reset -->")"
invalid="$(weekly_comment fixture "$later" 14 "<!-- jdsnack-loop-codex-weekly:101,$reset -->")"
logged="$(weekly_comment fixture "$later" 15 $'실패 기록\n\n<details>\n'"<!-- jdsnack-loop-codex-weekly:99,$reset -->")"
set_state "$(with_weekly_comments "$TEST_ROOT/one-active" "$short" "$expired" "$untrusted" "$invalid" "$logged")"
[ "$(dispatch --apply)" = 0 ] || fail 'dispatch with no valid weekly data'
jq -es 'map(select(.status == "enqueued") | .key) == ["ticket:second:T1"]' "$TEST_ROOT/out" >/dev/null \
  || fail 'short-window, expired, untrusted and invalid samples must leave capacity at two'

set_state "$(jq '.repository_comment_lookup_failure = true' "$TEST_ROOT/one-active")"
[ "$(dispatch --apply)" = 0 ] || fail 'dispatch when weekly data lookup fails'
jq -es 'map(select(.status == "enqueued") | .key) == ["ticket:second:T1"]' "$TEST_ROOT/out" >/dev/null \
  || fail 'lookup failure must use the configured capacity'
grep -Fq 'Codex 주간 사용률 조회 실패' "$GITHUB_STEP_SUMMARY" || fail 'weekly lookup failure must be visible'
[ "$(JDSNACK_LOOP_CODEX_WEEKLY_THRESHOLD=101 dispatch --apply)" = 20 ] || fail 'invalid weekly threshold'
jq -e '.reason == "invalid_codex_weekly_threshold"' "$TEST_ROOT/out" >/dev/null || fail 'invalid weekly threshold reason'

for kind in issue repair; do
  if [ "$kind" = issue ]; then
    candidate='{"number":20,"title":"[Bug] crash","labels":["codex-auto"]}'
  else
    candidate='{"number":20,"title":"리뷰 반려: codex/example","labels":[]}'
  fi
  jq --argjson candidate "$candidate" '.branches=["codex/example"] | .issues += [$candidate]' "$TEST_ROOT/one-active" > "$FAKE_GH_STATE"
  [ "$(dispatch --apply)" = 0 ] || fail "$kind candidate with active ticket"
  jq -e '.reason == "work_item_paths_unknown" and .candidate_issue == 20' "$TEST_ROOT/out" >/dev/null \
    || fail "$kind must wait for existing work to finish"

  set_state "$(jq -n --argjson candidate "$candidate" '{branches:["codex/example"],issues:[$candidate]}')"
  [ "$(dispatch --apply)" = 0 ] || fail "$kind must still dispatch alone"
  jq -es --arg kind "$kind" 'map(select(.status == "enqueued") | .kind) == [$kind] and last.reason == "work_item_paths_unknown"' \
    "$TEST_ROOT/out" >/dev/null || fail "existing $kind must exclude Feature candidates"
done

# TC-03: active promotion work and unpublished-to-main PRs reserve the sole promotion slot.
make_repo active
printf '%s\n' '- paths: [scripts/loop/state.json]' >> "$first_plan"
set_state '{"issues":[{"number":21,"title":"[Feature] next","labels":["codex-auto"]}]}'
[ "$(dispatch --apply)" = 0 ] || fail 'promotion beside active ticket'
jq -es 'map(select(.status == "enqueued") | .kind) == ["ticket","spec"]' "$TEST_ROOT/out" >/dev/null \
  || fail 'promotion should use the second slot if its scope is disjoint'
jq 'del(.issues[] | select(.number == 1000)) | .issues[0].title="[Feature] other" | .issues[0].number=22' "$FAKE_GH_STATE" > "$TEST_ROOT/state.next"
mv "$TEST_ROOT/state.next" "$FAKE_GH_STATE"
# A waiting ticket with a path conflict leaves room only for another promotion, which is reserved.
sed -i 's@scripts/loop/state.json@.agent-os/product/spec-queue.json@' "$first_plan"
[ "$(dispatch --apply)" = 0 ] || fail 'open promotion reservation'
jq -e '.reason == "spec_promotion_in_progress"' "$TEST_ROOT/out" >/dev/null || fail 'open promotion must prevent another promotion'

make_repo none
for base in main next; do
  set_state "$(jq -cn --arg base "$base" '{issues:[{number:22,title:"[Feature] other",labels:["codex-auto"]}],
    pulls:[{number:11,head:"automation/spec-issue-21-20261215000000",state:"open",base:$base}]}')"
  [ "$(dispatch --apply)" = 0 ] || fail "pending promotion PR reservation ($base)"
  jq -e '.reason == "spec_promotion_in_progress"' "$TEST_ROOT/out" >/dev/null || fail "open promotion PR must reserve the slot without an open work item ($base)"
done

# ADR-050: on the owner PC loop-queue writes items as the repository owner.
#   The owner's items count like the former Actions dispatcher's; others do not.
make_repo active
failed_body="$(printf -- '- 키: `ticket:current:T1`')"
for author in fixture FIXTURE; do
  set_state "$(jq -n --arg body "$failed_body" --arg author "$author" '{"issues":[
    {"number":50,"title":"[Loop] current T1 구현","body":$body,"labels":["loop:failed","needs-human"],"state":"open","author":$author}]}')"
  [ "$(dispatch --apply)" = 0 ] || fail "owner item exit code ($author)"
  grep -Fq '"reason":"ticket_work_item_already_exists"' "$TEST_ROOT/out" || fail "owner item must deduplicate the key ($author)"
done
set_state "$(jq -n --arg body "$failed_body" '{"issues":[
  {"number":50,"title":"[Loop] current T1 구현","body":$body,"labels":["loop:failed","needs-human"],"state":"open","author":"outsider"}]}')"
[ "$(dispatch --apply)" = 0 ] || fail 'outsider item exit code'
grep -Fq '"status":"enqueued"' "$TEST_ROOT/out" || fail 'an outsider item must not reserve the key'

FAKE_GH_ACTOR=fixture
set_state '{"issues":[]}'
[ "$(dispatch --apply)" = 0 ] || fail 'owner queue exit code'
grep -Fq '"status":"enqueued"' "$TEST_ROOT/out" || fail 'owner queue must enqueue'
[ "$(jq '[.issues[] | select(.author == "fixture")] | length' "$FAKE_GH_STATE")" = 1 ] || fail 'owner queue must write one item'
[ "$(dispatch --apply)" = 0 ] || fail 'owner queue rerun exit code'
grep -Fq '"status":"no_action"' "$TEST_ROOT/out" || fail 'owner item must be seen as active work'
[ "$(jq '.issues | length' "$FAKE_GH_STATE")" = 1 ] || fail 'owner item must not be queued twice'
FAKE_GH_ACTOR='github-actions[bot]'

# The long-lived PC clone keeps no engine state from a queue run: an ingested
# Feature issue must not stay a candidate after it is closed.
make_repo none
set_state '{"issues":[{"number":21,"title":"[Feature] next","labels":["codex-auto"]}]}'
[ "$(dispatch --apply)" = 0 ] || fail 'feature ingest exit code'
[ ! -e "$TEST_ROOT/repo/.agent-os/runtime/autonomous-loop-state.json" ] || fail 'queue must not write engine state into the clone'
set_state '{"issues":[]}'
[ "$(dispatch --apply)" = 0 ] || fail 'closed feature exit code'
if grep -Fq '"status":"enqueued"' "$TEST_ROOT/out"; then fail 'a closed Feature issue must not be queued from old state'; fi

printf 'loop-queue tests passed\n'
