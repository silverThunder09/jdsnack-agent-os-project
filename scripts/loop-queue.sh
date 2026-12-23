#!/usr/bin/env bash
set -euo pipefail

# loop-queue: the thin loop's work picker (thin loop step 7, ADR-050).
# loop-run.mjs calls it on the owner PC every JDSNACK_LOOP_QUEUE_SECONDS and
# right after an item ends. It decides the next work item from the current
# repository and issue state, records it as a `loop:queued` issue, and exits.
# It never invokes Codex; loop-run executes queued items.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/loop-common.sh
. "$ROOT_DIR/scripts/loop-common.sh"

REPO="$ROOT_DIR"
PYTHON_BIN="${PYTHON_BIN:-python3}"
ENGINE="$ROOT_DIR/scripts/autonomous_spec_loop.py"
EVENT="${GITHUB_EVENT_NAME:-manual}"
EVENT_KEY="${GITHUB_EVENT_NAME:-manual}:${GITHUB_RUN_ID:-local}"
STALE_MINUTES="${JDSNACK_LOOP_STALE_MINUTES:-30}"
SLOTS="$LOOP_SLOTS"
CODEX_WEEKLY_THRESHOLD="${JDSNACK_LOOP_CODEX_WEEKLY_THRESHOLD:-80}"
NOW_EPOCH="${JDSNACK_LOOP_NOW_EPOCH:-$(date -u +%s)}"
APPLY=false
orphaned_spec_branches='[]'
WORK_ITEM_LABELS=("$LOOP_LABEL_QUEUED" "$LOOP_LABEL_RUNNING" "$LOOP_LABEL_BLOCKED" "$LOOP_LABEL_DONE" "$LOOP_LABEL_FAILED")

usage() {
  cat <<'USAGE'
Usage: scripts/loop-queue.sh [--repo PATH] [--event NAME] [--event-key KEY] [--apply]

Without --apply the dispatcher prints the decision and changes nothing.
Exit codes: 0 decided (including no_action/idle), 20 needs_human.
USAGE
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo) REPO="$2"; shift 2 ;;
    --event) EVENT="$2"; shift 2 ;;
    --event-key) EVENT_KEY="$2"; shift 2 ;;
    --apply) APPLY=true; shift ;;
    --help|-h) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done

result() {
  if [ "$orphaned_spec_branches" = '[]' ]; then
    printf '%s\n' "$1"
  else
    loop_jq -c --argjson orphans "$orphaned_spec_branches" '. + {orphaned_spec_branches:$orphans}' <<<"$1"
  fi
}

summary() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    printf '%s\n' "$@" >> "$GITHUB_STEP_SUMMARY"
  fi
}

needs_human() {
  local reason="$1" kind="${2:-}" number="${3:-}"
  if [ -n "$number" ]; then
    result "$(loop_jq -cn --arg reason "$reason" --arg kind "$kind" --arg number "$number" \
      '{status:"needs_human", reason:$reason, kind:$kind, issue:$number}')"
    summary "### JDSnack loop dispatcher: needs human" "" "- Work item: #$number ($kind)" "- Reason: \`$reason\`"
    exit 20
  fi
  result "{\"status\":\"needs_human\",\"reason\":\"$reason\"}"
  summary "### JDSnack loop dispatcher: needs human" "" "- Reason: \`$reason\`"
  exit 20
}

command -v "$JQ_BIN" >/dev/null 2>&1 || needs_human jq_unavailable
command -v "$PYTHON_BIN" >/dev/null 2>&1 || needs_human python_unavailable
command -v "$GH_BIN" >/dev/null 2>&1 || needs_human gh_unavailable
TRUSTED="$(loop_trusted_json)" || needs_human trusted_authors_unavailable
case "$SLOTS" in 1|2) ;; *) needs_human invalid_loop_slots ;; esac
[[ "$CODEX_WEEKLY_THRESHOLD" =~ ^(0|[1-9][0-9]?|100)$ ]] || needs_human invalid_codex_weekly_threshold
REPO="$(cd "$REPO" && pwd)"

# Only filesystem arguments need Windows path translation. JSON, branch names
# and issue titles must reach native Python without MSYS argument rewriting.
if [[ "$OSTYPE" == msys* ]]; then
  ENGINE="$(cygpath -am "$ENGINE")"
  REPO="$(cygpath -am "$REPO")"
  export PYTHONUTF8=1
fi

# Each run decides from GitHub and the checked-out Spec files only. The engine
# state (ingested issues) lives in a scratch file that ends with the run, so the
# long-lived PC clone carries nothing from one run to the next (ADR-050).
ENGINE_STATE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/jdsnack-loop-queue.XXXXXX")"
trap 'rm -rf "$ENGINE_STATE_DIR"' EXIT
export JDSNACK_LOOP_ENGINE_STATE="$ENGINE_STATE_DIR/autonomous-loop-state.json"
if [[ "$OSTYPE" == msys* ]]; then
  JDSNACK_LOOP_ENGINE_STATE="$(cygpath -am "$JDSNACK_LOOP_ENGINE_STATE")"
fi

dispatcher_python() {
  MSYS2_ARG_CONV_EXCL='*' "$PYTHON_BIN" "$ENGINE" "$@"
}

iso_to_epoch() {
  date -u -d "$1" +%s 2>/dev/null || printf '0\n'
}

branch_exists() {
  # $1: exact branch name
  local found
  found="$(loop_gh api "repos/$(loop_repo)/git/matching-refs/heads/$1" --jq '.[].ref' 2>/dev/null)" || return 1
  grep -Fxq -- "refs/heads/$1" <<<"$found"
}

collect_orphaned_spec_branches() {
  local repo refs ref branch sha pulls history pull closed_epoch cleanup ref_path current_sha
  repo="$(loop_repo)"
  if ! refs="$(loop_gh api -H 'Cache-Control: no-cache' "repos/$repo/git/matching-refs/heads/automation/spec-" \
    --jq '.[] | select(.ref | startswith("refs/heads/automation/spec-")) | [.ref, .object.sha] | @tsv')"; then
    printf '%s\n' 'Spec branch cleanup: could not list promotion branches' >&2
    return 0
  fi
  while IFS=$'\t' read -r ref sha; do
    [ -n "$ref" ] || continue
    branch="${ref#refs/heads/}"
    if ! pulls="$(loop_gh api --method GET -H 'Cache-Control: no-cache' "repos/$repo/pulls" --paginate \
      -f state=all -f "head=${repo%%/*}:$branch" -f per_page=100)" ||
      ! history="$(loop_jq -cs --arg repo "$repo" --arg branch "$branch" --arg sha "$sha" '
        [ .[][] | select(.head.ref == $branch and ((.head.repo.full_name // "") | ascii_downcase) == ($repo | ascii_downcase)) ]
        | {open: any(.[]; .state == "open"),
           closed: (map(select(.state == "closed")) | max_by([.closed_at, .number])
             | {pull: .number, eligible_since: (if has("merged_at") and .merged_at == null and .head.sha == $sha
                   then (try (.closed_at | fromdateiso8601) catch null) else null end)})}' <<<"$pulls")"; then
      pull=null
      cleanup=lookup_failed
    else
      # A PR may have appeared after the global open PR lookup.
      [ "$(loop_jq -r '.open' <<<"$history")" = false ] || return 1
      pull="$(loop_jq -c '.closed.pull' <<<"$history")"
      closed_epoch="$(loop_jq -r '.closed.eligible_since // empty' <<<"$history")"
      cleanup=retained
      if [[ "$sha" =~ ^[0-9a-f]{40}$ && "$pull" =~ ^[1-9][0-9]*$ && "$closed_epoch" =~ ^[0-9]+$ ]] &&
        [ "$((NOW_EPOCH - closed_epoch))" -ge 86400 ]; then
        cleanup=eligible
        if [ "$APPLY" = true ]; then
          ref_path="$(loop_jq -nr --arg branch "$branch" '$branch | split("/") | map(@uri) | join("/")')"
          cleanup=delete_failed
          # Check again before deleting: a branch that advanced since closing
          # can contain work that was never part of the closed pull request.
          if current_sha="$(loop_gh api -H 'Cache-Control: no-cache' "repos/$repo/git/ref/heads/$ref_path" --jq '.object.sha')"; then
            if [ "$current_sha" != "$sha" ]; then
              cleanup=retained
            elif loop_gh api -X DELETE "repos/$repo/git/refs/heads/$ref_path" >/dev/null; then
              cleanup=deleted
            fi
          fi
        fi
      fi
    fi
    orphaned_spec_branches="$(loop_jq -c --arg branch "$branch" --argjson pull "$pull" --arg cleanup "$cleanup" \
      '. + [{branch:$branch, pull:$pull, cleanup:$cleanup}]' <<<"$orphaned_spec_branches")"
  done <<<"$refs"
}

# 1. Watch running items. A worker that stopped updating its status comment
#    (PC off, worker crashed) is reported once; the dispatcher does not reassign.
report_stale_running_items() {
  local number updated updated_epoch labels
  while IFS= read -r number; do
    [ -n "$number" ] || continue
    updated="$(loop_gh api "repos/$(loop_repo)/issues/$number/comments?per_page=100" \
      --jq "[.[] | select(.body | contains(\"<!-- $LOOP_STATUS_MARKER -->\"))] | last | .updated_at // empty" 2>/dev/null || true)"
    [ -n "$updated" ] || continue
    updated_epoch="$(iso_to_epoch "$updated")"
    if [ $((NOW_EPOCH - updated_epoch)) -gt $((STALE_MINUTES * 60)) ]; then
      labels="$(loop_issue_labels "$number" 2>/dev/null || true)"
      if ! grep -qx "$LOOP_LABEL_NEEDS_HUMAN" <<<"$labels"; then
        if [ "$APPLY" = true ]; then
          loop_add_label "$number" "$LOOP_LABEL_NEEDS_HUMAN"
          loop_gh api -X POST "repos/$(loop_repo)/issues/$number/comments" \
            -f body="자율 루프 워커의 진행 기록이 ${STALE_MINUTES}분 넘게 갱신되지 않았습니다. PC가 켜져 있고 워커 작업(JDSnack Loop Worker)이 실행 중인지 확인해 주세요." >/dev/null
        fi
        summary "- Stale running item: #$number (last update $updated)"
      fi
    fi
  done < <(loop_open_issue_numbers_with_label "$LOOP_LABEL_RUNNING")
}

no_action() {
  result "$1"
  summary "### JDSnack loop dispatcher" "" "- No action: \`$1\`"
}

apply_weekly_slot_limit() {
  [ "$SLOTS" -eq 2 ] || return 0
  local repo since comments weekly_used
  repo="$(loop_repo)"
  since="$(date -u -d "@$((NOW_EPOCH - 10080 * 60))" '+%Y-%m-%dT%H:%M:%SZ')"
  # The PC worker posts as the repository owner. Include completed items and
  # compare all pages because status comments are edited in place.
  if ! comments="$(loop_gh api -H 'Cache-Control: no-cache' \
    "repos/$repo/issues/comments?since=$since&per_page=100" --paginate)" ||
    ! weekly_used="$(loop_jq -sr --arg owner "${repo%%/*}" --arg status "<!-- $LOOP_STATUS_MARKER -->" \
      --arg marker "<!-- $LOOP_CODEX_WEEKLY_MARKER:" --argjson now "$NOW_EPOCH" \
      --argjson threshold "$CODEX_WEEKLY_THRESHOLD" '
      [ .[][] | select((.user.login // "" | ascii_downcase) == ($owner | ascii_downcase))
        | (.body // "" | split("\n\n<details>")[0] | split("\n")) as $lines
        | select($lines[0] == $status)
        | . as $comment
        | $lines[] | select(startswith($marker))
        | ltrimstr($marker) | capture("^(?<used>[0-9]+(\\.[0-9]+)?),(?<reset>[0-9]+) -->$")
        | (.used | tonumber) as $used
        | select($used <= 100 and (.reset | tonumber) > $now)
        | {used: $used, updated: ($comment.updated_at | fromdateiso8601?), id: $comment.id}
      ] | max_by([.updated, .id]) | select(.used > $threshold) | .used' <<<"$comments")"; then
    summary "- Codex 주간 사용률 조회 실패. 설정된 슬롯 $SLOTS 적용."
    return 0
  fi
  if [ -n "$weekly_used" ]; then
    SLOTS=1
    summary "- Codex 주간 사용률 $weekly_used% · 기준 $CODEX_WEEKLY_THRESHOLD% · 유효 슬롯 $SLOTS"
  fi
}

read_occupied_items() {
  local blocked queued running number payload snapshot
  if [ "$LOOP_SLOTS" -eq 2 ]; then
    snapshot="$(loop_gh api -H 'Cache-Control: no-cache' "repos/$(loop_repo)/issues?state=open&per_page=100" \
      --paginate --jq '.[] | select(.pull_request == null) | {number, labels: [.labels[].name]}')" \
      || needs_human work_item_list_failed
    blocked="$(loop_jq -r --arg label "$LOOP_LABEL_BLOCKED" 'select(.labels | index($label)) | .number' <<<"$snapshot")" \
      || needs_human work_item_list_failed
    queued="$(loop_jq -r --arg queued "$LOOP_LABEL_QUEUED" --arg running "$LOOP_LABEL_RUNNING" \
      'select(.labels | index($queued) or index($running)) | .number' <<<"$snapshot")" \
      || needs_human work_item_list_failed
    running=""
  else
    blocked="$(loop_open_issue_numbers_with_label "$LOOP_LABEL_BLOCKED")" || needs_human work_item_list_failed
    queued="$(loop_open_issue_numbers_with_label "$LOOP_LABEL_QUEUED")" || needs_human work_item_list_failed
    running="$(loop_open_issue_numbers_with_label "$LOOP_LABEL_RUNNING")" || needs_human work_item_list_failed
  fi
  if [ -n "$blocked" ]; then
    no_action "{\"status\":\"no_action\",\"reason\":\"work_item_blocked\",\"issue\":${blocked%%$'\n'*}}"
    return 1
  fi
  # Include the last confirmed active issue if a label-filtered list still lags.
  active_numbers="$(printf '%s\n' "$queued" "$running" "$confirmed_active" | sed '/^$/d' | sort -un)"
  active_count="$(printf '%s\n' "$active_numbers" | sed '/^$/d' | wc -l | tr -d ' ')"
  if [ "$active_count" -ge "$SLOTS" ]; then
    no_action "{\"status\":\"no_action\",\"reason\":\"work_item_active\",\"issue\":${active_numbers%%$'\n'*},\"occupied\":$active_count,\"slots\":$SLOTS}"
    return 1
  fi
  occupied='[]'
  if [ "$active_count" -gt 0 ]; then
    number="$active_numbers"
    payload="$(loop_item_payload "$number")" || payload='{}'
    occupied="$(loop_jq -c --argjson issue "$number" '
      if type == "object" and .version == 1 and (.decision | type == "object") then
        [{issue:$issue, kind:.kind, spec_slug:.decision.spec_slug,
          paths:(if .kind == "ticket" or .kind == "spec" then .decision.paths else [] end)}]
      else [{issue:$issue}] end' <<<"$payload")" || needs_human work_item_payload_invalid
  fi
}

list_work_items() {
  # The label-filtered lists can lag independently of this repository list.
  loop_gh api --method GET -H 'Cache-Control: no-cache' "repos/$(loop_repo)/issues" --paginate \
    -f state=all -f per_page=100 "$@" --jq '.[] | select(.pull_request == null)'
}

trusted_work_items() {
  # Work items from a trusted author: the former Actions dispatcher or the owner.
  list_work_items | loop_jq -c --argjson trusted "$TRUSTED" 'select(.user.login | ascii_downcase | IN($trusted[]))'
}

work_item_numbers() {
  local key="$1"
  trusted_work_items |
    loop_jq -r --arg key_line "- 키: \`$key\`" --arg done "$LOOP_LABEL_DONE" '
      select(.state == "open" or any(.labels[]; .name == $done))
      | select((.body // "" | split("\n") | index($key_line)) != null)
      | .number'
}

assignment_markers() {
  local number="$1" kind="$2" key="$3"
  loop_gh api --method GET -H 'Cache-Control: no-cache' "repos/$(loop_repo)/issues/$number/comments?per_page=100" \
    --paginate --jq '.[]' |
    loop_jq -r --argjson trusted "$TRUSTED" --arg marker "$LOOP_ITEM_MARKER" --arg kind "$kind" --arg key "$key" '
      select(.user.login | ascii_downcase | IN($trusted[]))
      | (.body // "" | split("\n")[]) as $line
      | $line | capture("^<!-- " + $marker + ":(?<encoded>[A-Za-z0-9+/=]+) -->$")
      | try (.encoded | @base64d | fromjson)
      | select(type == "object" and .version == 1 and .kind == $kind and .key == $key)
      | $line'
}

assignment_visible() {
  local kind="$1" number="$2" key="$3" marker="$4" visible markers body_marker="" list=list_work_items
  case "$kind" in
    ticket|spec)
      list=trusted_work_items
      body_marker="$marker" ;;
  esac
  visible="$("$list" |
    loop_jq -r --argjson number "$number" --arg marker "$body_marker" '
      select(.number == $number)
      | select(any(.labels[]; .name as $label | $ARGS.positional | index($label) != null))
      | select($marker == "" or ((.body // "" | split("\n") | index($marker)) != null))
      | [ .state, (.labels[].name) ] | join(" ")' --args "${WORK_ITEM_LABELS[@]}")" || return 1
  [ -n "$visible" ] || return 1
  case "$kind" in
    issue|repair)
      markers="$(assignment_markers "$number" "$kind" "$key")" && grep -Fxq -- "$marker" <<< "$markers" || return 1 ;;
  esac
  confirmed_active=""
  case " $visible " in
    ' open '*" $LOOP_LABEL_BLOCKED "*) confirmed_blocked="$number" ;;
    ' open '*" $LOOP_LABEL_QUEUED "*|' open '*" $LOOP_LABEL_RUNNING "*) confirmed_active="$number" ;;
  esac
}

wait_for_work_item() {
  local kind="$1" number="$2" key="$3" marker="$4" attempt
  for attempt in 1 2 3 4 5 6; do
    if assignment_visible "$kind" "$number" "$key" "$marker"; then
      return 0
    fi
    if [ "$attempt" -lt 6 ]; then
      sleep 5
    fi
  done
  needs_human work_item_visibility_unconfirmed "$kind" "$number"
}

enqueue() {
  # $1 issue number to label (empty: create a new item issue), $2 kind, $3 key,
  # $4 title for a new item, $5 decision JSON
  local target="$1" kind="$2" key="$3" title="$4" decision="$5" payload marker body markers="" requeue
  if [ -n "$target" ]; then
    markers="$(assignment_markers "$target" "$kind" "$key")" || needs_human work_item_assignment_lookup_failed "$kind" "$target"
  fi
  if [ -n "$markers" ]; then
    # A failed label write can leave only the comment. Read the issue directly
    # because the filtered queue list can also miss a successful write.
    requeue="$(loop_gh api -H 'Cache-Control: no-cache' "repos/$(loop_repo)/issues/$target" |
      loop_jq -r '.state == "open" and all(.labels[]; .name as $label | $ARGS.positional | index($label) == null)' \
        --args "${WORK_ITEM_LABELS[@]}" "$LOOP_LABEL_NEEDS_HUMAN")" || needs_human work_item_state_lookup_failed "$kind" "$target"
    if [ "$requeue" != true ]; then
      result "{\"status\":\"no_action\",\"reason\":\"work_item_already_assigned\",\"issue\":$target}"
      summary "### JDSnack loop dispatcher" "" "- Existing assignment: #$target ($kind)"
      return 0
    fi
    marker="${markers%%$'\n'*}"
  else
    payload="$(loop_jq -cn --arg kind "$kind" --arg key "$key" --arg event "$EVENT_KEY" \
      --argjson decision "$decision" '{version:1, kind:$kind, key:$key, event_key:$event, decision:$decision}')"
    marker="$(loop_encode_marker "$payload")"
    body="$(printf '자율 루프 작업 항목입니다. 개발자 PC의 loop-run이 가져가 실행합니다.\n\n- 종류: `%s`\n- 키: `%s`\n- 이벤트: `%s`\n\n%s' "$kind" "$key" "$EVENT_KEY" "$marker")"
  fi
  if [ "$APPLY" = true ]; then
    if [ -n "$target" ]; then
      if [ -z "$markers" ]; then
        loop_gh api -X POST "repos/$(loop_repo)/issues/$target/comments" -f body="$body" >/dev/null \
          || needs_human work_item_assignment_write_failed "$kind" "$target"
        loop_remove_label "$target" "$LOOP_LABEL_DONE"
      fi
      loop_add_label "$target" "$LOOP_LABEL_QUEUED" || needs_human work_item_queue_label_failed "$kind" "$target"
    else
      target="$(loop_gh api -X POST "repos/$(loop_repo)/issues" -f title="$title" -f body="$body" \
        -f "labels[]=$LOOP_LABEL_QUEUED" --jq '.number')" || needs_human work_item_creation_failed
      [[ "$target" =~ ^[0-9]+$ ]] || needs_human work_item_number_missing
    fi
    wait_for_work_item "$kind" "$target" "$key" "$marker"
    enqueued=true
  fi
  result "$(loop_jq -cn --arg key "$key" --arg kind "$kind" --arg target "$target" \
    '{status:"enqueued", kind:$kind, key:$key, issue:$target}')"
  summary "### JDSnack loop dispatcher" "" "- Enqueued \`$key\` ($kind)"
  if [ -n "$target" ]; then
    summary "- Work item issue: [#$target](${GITHUB_SERVER_URL:-https://github.com}/$(loop_repo)/issues/$target)"
  fi
}

dispatch_next() {
  local open_auto_issues open_repair_issues repair_issue repair_branch candidate candidate_branch
  local bug_issue bug_title decision number title signal signals=()
  open_auto_issues="$(loop_gh api "repos/$(loop_repo)/issues?state=open&labels=codex-auto&per_page=100&sort=created&direction=asc" \
    --jq '[.[] | select(.pull_request == null) | {number, title, body: (.body // ""), labels: [.labels[].name]}]')"

  # 2b. Review rejections first: a "리뷰 반려: codex/<branch>" issue from a trusted
  #     author sends the same branch back to Codex on the owner PC. The repair
  #     runs there, not in Actions, because Codex's build and git subprocesses
  #     cannot start under the self-hosted runner service.
  open_repair_issues="$(loop_gh api "repos/$(loop_repo)/issues?state=open&per_page=100&sort=created&direction=asc" \
    --jq '[.[] | select(.pull_request == null) | {number, title, author: .user.login, association: (.author_association // ""), labels: [.labels[].name]}]')"
  repair_issue=""
  repair_branch=""
  while IFS=$'\t' read -r candidate candidate_branch; do
    [ -n "$candidate" ] || continue
    grep -Fxq -- "$candidate" <<<"$active_numbers" && continue
    branch_exists "$candidate_branch" || continue
    repair_issue="$candidate"
    repair_branch="$candidate_branch"
    break
  done < <(printf '%s' "$open_repair_issues" | loop_jq -r \
    --argjson trusted "$TRUSTED" --arg done "$LOOP_LABEL_DONE" --arg failed "$LOOP_LABEL_FAILED" \
    --arg needs_human "$LOOP_LABEL_NEEDS_HUMAN" '
    .[] | select(.title | test("^리뷰 반려: codex/[A-Za-z0-9._/-]+$"))
        | select((.author | ascii_downcase | IN($trusted[])) or (.association | IN("OWNER", "MEMBER", "COLLABORATOR")))
        | select([.labels[] | select(. == $done or . == $failed or . == $needs_human)] | length == 0)
        | [.number, (.title | sub("^리뷰 반려: "; ""))] | @tsv')

  if [ -n "$repair_issue" ]; then
    decision="$(loop_jq -cn --arg issue "$repair_issue" --arg branch "$repair_branch" --arg event "$EVENT_KEY" \
      '{status:"dispatch_repair", reason:"review_rejected", event:"dispatcher", event_key:$event, issue_number:$issue, branch:$branch}')"
    if [ "$active_count" -gt 0 ]; then
      exclusive_work "$repair_issue"
      return
    fi
    enqueue "$repair_issue" repair "repair:$repair_issue" "" "$decision"
    return 0
  fi

  # 3. Trusted bug issues first, oldest first. Skip ones already finished,
  #    failed (waiting for the owner), or with a published branch.
  bug_issue=""
  while IFS= read -r candidate; do
    [ -n "$candidate" ] || continue
    grep -Fxq -- "$candidate" <<<"$active_numbers" && continue
    if branch_exists "codex/issue-$candidate"; then
      continue
    fi
    bug_issue="$candidate"
    break
  done < <(printf '%s' "$open_auto_issues" | loop_jq -r --arg done "$LOOP_LABEL_DONE" --arg failed "$LOOP_LABEL_FAILED" '
    .[] | select((.labels | index($done) | not) and (.labels | index($failed) | not))
        | select((.title + "\n" + .body) | test("\\[Bug\\]|type: ?bug"))
        | .number')

  if [ -n "$bug_issue" ]; then
    bug_title="$(printf '%s' "$open_auto_issues" | loop_jq -r --argjson n "$bug_issue" '.[] | select(.number == $n) | .title')"
    decision="$(loop_jq -cn --arg issue "$bug_issue" --arg title "$bug_title" --arg event "$EVENT_KEY" \
      '{status:"dispatch_issue", reason:"trusted_bug_issue", event:"dispatcher", event_key:$event, issue_number:$issue, issue_title:$title}')"
    if [ "$active_count" -gt 0 ]; then
      exclusive_work "$bug_issue"
      return
    fi
    enqueue "$bug_issue" issue "issue:$bug_issue" "" "$decision"
    return 0
  fi

  # 4. Feature work: ingest every open codex-auto Feature issue, then let the
  #    deterministic engine choose between the active Spec and the queue.
  while IFS=$'\t' read -r number title; do
    [ -n "$number" ] || continue
    dispatcher_python ingest-issue --repo "$REPO" --issue-number "$number" --issue-title "$title" >/dev/null
  done < <(printf '%s' "$open_auto_issues" | loop_jq -r '
    .[] | select((.title + "\n" + .body) | test("\\[Feat(ure)?\\]|type: ?feature"))
        | [.number, (.title | gsub("[\\t\\r\\n]"; " "))] | @tsv')

  while IFS= read -r signal; do
    [ -n "$signal" ] && signals+=(--signal "$signal")
  done < <(loop_gh api "repos/$(loop_repo)/issues?state=open&per_page=100" \
    --jq '[.[].labels[].name | select(startswith("product-signal:"))] | unique | .[]')

  dispatch_feature "${signals[@]}"
}

exclusive_work() {
  no_action "{\"status\":\"no_action\",\"reason\":\"work_item_paths_unknown\",\"issue\":$active_numbers,\"candidate_issue\":$1}"
}

merged_ticket_pull() {
  local branch="$1" repo owner pulls
  repo="$(loop_repo)"
  owner="${repo%%/*}"
  pulls="$(loop_gh api "repos/$repo/pulls?state=closed&base=main&head=$owner:$branch&per_page=100" --paginate)" || return 1
  loop_jq -cs --arg repo "$repo" --arg branch "$branch" '
    first(.[][] | select(.merged_at != null and .head.ref == $branch and .head.repo.full_name == $repo
      and .base.ref == "main" and .base.repo.full_name == $repo)
      | {pull: .number, merge_sha: .merge_commit_sha}) // empty' <<<"$pulls"
}

reconcile_merged_ticket() {
  local slug="$1" ticket="$2" merge="$3" pull branch key plan status reason unchecked existing_items labels open_pull
  pull="$(loop_jq -er '.pull | select(type == "number" and . > 0 and . == floor)' <<<"$merge")" ||
    needs_human ticket_merge_metadata_invalid
  loop_jq -e '.merge_sha | strings | test("^[0-9a-f]{40}$")' <<<"$merge" >/dev/null ||
    needs_human ticket_merge_metadata_invalid
  plan="$(dispatcher_python reconcile-ticket --repo "$REPO" --spec-slug "$slug" --ticket-id "$ticket" \
    --occupied "$occupied")" || needs_human ticket_plan_reconciliation_failed
  plan="$(loop_jq -c --argjson merge "$merge" '. + $merge' <<<"$plan")"
  status="$(loop_jq -r '.status' <<<"$plan")"
  case "$status" in
    needs_human)
      result "$plan"
      reason="$(loop_jq -r '.reason' <<<"$plan")"
      unchecked="$(loop_jq -r '(.unchecked // []) | join(", ")' <<<"$plan")"
      summary "### JDSnack loop dispatcher: needs human" "" "- Merged ticket: \`$slug $ticket\` (PR #$pull)" \
        "- Reason: \`$reason\`"
      if [ -n "$unchecked" ]; then summary "- Unchecked acceptance criteria: $unchecked"; fi
      summary "- Verify the remaining acceptance criteria and update the Spec before resuming."
      printf '%s\n' "::error title=JDSnack ticket completion needs verification::$slug $ticket (PR #$pull). See the dispatch summary."
      return 20
      ;;
    no_action)
      no_action "$plan"
      return 1
      ;;
    reconcile_ticket) ;;
    *) needs_human ticket_plan_reconciliation_failed ;;
  esac

  branch="codex/plan-sync-$pull"
  key="plan-sync:$slug:$ticket:$pull"
  open_pull="$(loop_gh api "repos/$(loop_repo)/pulls?state=open&base=main&head=${GITHUB_REPOSITORY%%/*}:$branch&per_page=1" \
    --jq '.[0].number // empty')" || needs_human ticket_plan_pull_lookup_failed
  if [ -n "$open_pull" ]; then
    no_action "$(loop_jq -cn --argjson pull "$open_pull" '{status:"no_action", reason:"ticket_plan_pull_in_progress", pull:$pull}')"
    return 1
  fi
  existing_items="$(work_item_numbers "$key")" || needs_human ticket_work_item_lookup_failed
  if [ -n "$existing_items" ]; then
    existing_items="${existing_items%%$'\n'*}"
    labels="$(loop_issue_labels "$existing_items")" || needs_human ticket_work_item_lookup_failed
    if grep -Fxq "$LOOP_LABEL_DONE" <<<"$labels"; then
      needs_human ticket_plan_pull_missing ticket "$existing_items"
    fi
    no_action "{\"status\":\"no_action\",\"reason\":\"ticket_work_item_already_exists\",\"issue\":$existing_items}"
    return 1
  fi
  if branch_exists "$branch"; then
    needs_human ticket_plan_pull_missing
  fi
  enqueue "" ticket "$key" "[Loop] $slug $ticket 완료 기록 갱신" "$plan"
}

dispatch_feature() {
  local decision status reason slug ticket merged_pull existing_items candidate_id key promotion_items promotion_pulls
  local reconciliation
  local excluded=()
  while :; do
    if ! decision="$(dispatcher_python decide --repo "$REPO" --event "$EVENT" --event-key "$EVENT_KEY" --slots "$SLOTS" --occupied "$occupied" --check-ticket-merges "${excluded[@]}" "$@")"; then
      printf '%s\n' "$decision"
      needs_human loop_decision_failed
    fi
    decision="$(printf '%s' "$decision" | loop_jq -c .)"
    status="$(printf '%s' "$decision" | loop_jq -r '.status // "needs_human"')"
    case "$status" in
      no_action|idle)
        no_action "$decision"
        return 0
        ;;
      needs_human)
        result "$decision"
        reason="$(printf '%s' "$decision" | loop_jq -r '.reason // "unknown"')"
        if [ "$reason" = "no_candidate_start_condition_satisfied" ]; then
          printf '%s\n' '::notice title=JDSnack product decision required::No candidate start condition is satisfied. Work is stopped until an approved product signal arrives.'
          summary "### JDSnack loop dispatcher: product decision required" "" "- Reason: \`$reason\`"
          return 0
        fi
        summary "### JDSnack loop dispatcher: needs human" "" "- Reason: \`$reason\`"
        return 20
        ;;
      dispatch_codex|check_ticket_merge)
        slug="$(printf '%s' "$decision" | loop_jq -r '.spec_slug')"
        ticket="$(printf '%s' "$decision" | loop_jq -r '.ticket_id')"
        [[ "$slug" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ && "$ticket" =~ ^T[0-9]+$ ]] || needs_human ticket_branch_invalid
        merged_pull="$(merged_ticket_pull "codex/${slug}-${ticket}")" || needs_human ticket_merge_lookup_failed
        if [ -n "$merged_pull" ]; then
          reconciliation=0
          reconcile_merged_ticket "$slug" "$ticket" "$merged_pull" || reconciliation=$?
          case "$reconciliation" in
            0) return 0 ;;
            1) [ "$SLOTS" -eq 2 ] || return 0 ;;
            *) return "$reconciliation" ;;
          esac
          excluded+=(--exclude-spec "$slug")
          continue
        fi
        if [ "$status" = check_ticket_merge ]; then
          excluded+=(--merge-checked "$slug")
          continue
        fi
        if branch_exists "codex/${slug}-${ticket}"; then
          no_action "{\"status\":\"no_action\",\"reason\":\"ticket_branch_already_published\",\"branch\":\"codex/${slug}-${ticket}\"}"
          [ "$SLOTS" -eq 2 ] || return 0
          excluded+=(--exclude-spec "$slug")
          continue
        fi
        # Keep open items and completed items for the same key deduplicated.
        existing_items="$(work_item_numbers "ticket:${slug}:${ticket}")" || needs_human ticket_work_item_lookup_failed
        if [ -n "$existing_items" ]; then
          no_action "{\"status\":\"no_action\",\"reason\":\"ticket_work_item_already_exists\",\"issue\":${existing_items%%$'\n'*}}"
          [ "$SLOTS" -eq 2 ] || return 0
          excluded+=(--exclude-spec "$slug")
          continue
        fi
        enqueue "" ticket "ticket:${slug}:${ticket}" "[Loop] ${slug} ${ticket} 구현" "$decision"
        ;;
      promote_spec)
        slug="$(printf '%s' "$decision" | loop_jq -r '.candidate.slug')"
        candidate_id="$(printf '%s' "$decision" | loop_jq -r '.candidate.id')"
        key="spec:$candidate_id"
        existing_items="$(work_item_numbers "$key")" || needs_human spec_work_item_lookup_failed
        if [ -n "$existing_items" ]; then
          result "{\"status\":\"no_action\",\"reason\":\"spec_work_item_already_exists\",\"issue\":${existing_items%%$'\n'*}}"
          return 0
        fi
        promotion_items="$(trusted_work_items |
          loop_jq -r 'select(.state == "open" and ((.body // "" | split("\n") | index("- 종류: `spec`")) != null)) | .number')" \
          || needs_human spec_work_item_lookup_failed
        promotion_pulls="$(loop_gh api -H 'Cache-Control: no-cache' "repos/$(loop_repo)/pulls?state=open&per_page=100" --paginate \
          --jq '.[] | select((.head | if type == "object" then .ref else . end) | strings | startswith("automation/spec-")) | .number')" \
          || needs_human spec_promotion_pull_lookup_failed
        if [ -n "$promotion_items$promotion_pulls" ] || ! collect_orphaned_spec_branches; then
          no_action '{"status":"no_action","reason":"spec_promotion_in_progress"}'
          return 0
        fi
        enqueue "" spec "$key" "[Loop] ${slug} Spec 승격" "$decision"
        ;;
      *)
        result "$decision"
        needs_human "unexpected_decision_status"
        ;;
    esac
    return 0
  done
}

report_stale_running_items
confirmed_active=""
confirmed_blocked=""
for ((assignment = 0; assignment < SLOTS; assignment++)); do
  enqueued=false
  orphaned_spec_branches='[]'
  apply_weekly_slot_limit
  read_occupied_items || break
  [ "$assignment" -lt "$SLOTS" ] || break
  dispatch_next
  if [ -n "$confirmed_blocked" ]; then
    no_action "{\"status\":\"no_action\",\"reason\":\"work_item_blocked\",\"issue\":$confirmed_blocked}"
    break
  fi
  [ "$enqueued" = true ] || break
done
