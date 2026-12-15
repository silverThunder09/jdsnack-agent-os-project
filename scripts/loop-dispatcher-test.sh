#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jdsnack-loop-dispatcher-test.XXXXXX")"
trap 'rm -rf "$TEST_ROOT"' EXIT

FAKE_GH="$ROOT_DIR/scripts/test-fixtures/fake-gh/gh"
export GH_BIN="$FAKE_GH" GITHUB_REPOSITORY=fixture/repo
export FAKE_GH_STATE="$TEST_ROOT/gh-state.json" FAKE_GH_LOG="$TEST_ROOT/gh.log"
export FAKE_GH_ACTOR='github-actions[bot]'
export JDSNACK_LOOP_NOW_EPOCH="$(date -u -d '2026-12-03T12:00:00Z' +%s)"
export GITHUB_STEP_SUMMARY="$TEST_ROOT/summary" TEST_ROOT

fail() { printf 'loop dispatcher test failed: %s\n' "$1" >&2; exit 1; }

make_repo() {
  rm -rf "$TEST_ROOT/repo"
  mkdir -p "$TEST_ROOT/repo/.agent-os/standards" "$TEST_ROOT/repo/.agent-os/product" "$TEST_ROOT/repo/.agent-os/specs/current"
  if [ "$1" = active ]; then
    printf 'active_specs:\n  - .agent-os/specs/current\n' > "$TEST_ROOT/repo/.agent-os/standards/index.yml"
  else
    printf 'active_specs: []\n' > "$TEST_ROOT/repo/.agent-os/standards/index.yml"
  fi
  printf '# Plan\n- 구현 상태: `active`\n\n### T1. First\n- 상태: `ready`\n' > "$TEST_ROOT/repo/.agent-os/specs/current/plan.md"
  printf '{"version":1,"candidates":[]}\n' > "$TEST_ROOT/repo/.agent-os/product/spec-queue.json"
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
  bash "$ROOT_DIR/scripts/loop-dispatcher.sh" --repo "$TEST_ROOT/repo" --event push --event-key "push:1" "$@" \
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

# 2c. A ticket already merged (branch deleted, plan.md not updated) is not queued again.
set_state '{"issues":[],"pulls":[{"number":400,"head":"codex/current-T1","state":"closed","merged_at":"2026-12-09T07:49:00Z"}]}'
[ "$(dispatch --apply)" = 0 ] || fail 'merged ticket exit code'
grep -q '"reason":"ticket_already_merged"' "$TEST_ROOT/out" || fail 'merged ticket must not be queued'
[ "$(jq '.issues | length' "$FAKE_GH_STATE")" = 0 ] || fail 'merged ticket created an item'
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

printf 'Loop dispatcher tests passed\n'
