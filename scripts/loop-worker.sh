#!/usr/bin/env bash
set -euo pipefail
# The worker must outlive the console that launched it. Closing that window
# (Windows Terminal can show the scheduled task's hidden console as a tab)
# sends SIGHUP to the whole WSL session. Ignored signals are inherited, so
# the executor and Codex keep running too.
trap '' HUP

# Loop worker. Runs on the owner's PC (Windows Task Scheduler -> WSL) under
# the owner's own GitHub and Codex sign-ins. Each slot takes a `loop:queued` work
# item, runs it through autonomous-spec-loop.sh without a time limit,
# and reports start, progress, and result in one issue comment.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/loop-common.sh
. "$SCRIPT_DIR/loop-common.sh"

LOOP_HOME="${JDSNACK_LOOP_HOME:-$HOME/.jdsnack-loop}"
REPO="${JDSNACK_LOOP_REPO:-$LOOP_HOME/repo}"
POLL_SECONDS="${JDSNACK_LOOP_POLL_SECONDS:-60}"
HEARTBEAT_SECONDS="${JDSNACK_LOOP_HEARTBEAT_SECONDS:-300}"
MAX_ATTEMPTS="${JDSNACK_LOOP_MAX_ATTEMPTS:-3}"
EXECUTOR_SCRIPT="${JDSNACK_LOOP_EXECUTOR_SCRIPT:-}"
DISPATCH_WORKFLOW="${JDSNACK_LOOP_DISPATCH_WORKFLOW:-autonomous-loop.yml}"
SLOTS="${JDSNACK_LOOP_SLOTS:-1}"
# Seconds between loop-feedback scans of open loop PRs (0 turns them off).
FEEDBACK_SECONDS="${JDSNACK_LOOP_FEEDBACK_SECONDS:-300}"
MODE=once

usage() {
  cat <<'USAGE'
Usage: scripts/loop-worker.sh [--once | --loop] [--repo PATH]

  --once   process at most one queued item per available slot, then exit (default)
  --loop   keep polling; refreshes the worker clone to origin/main each cycle

Environment: GITHUB_REPOSITORY, GH_BIN, CODEX_BIN, JDSNACK_LOOP_HOME, JDSNACK_LOOP_SLOTS (1 or 2),
JDSNACK_LOOP_POLL_SECONDS, JDSNACK_LOOP_HEARTBEAT_SECONDS, JDSNACK_LOOP_MAX_ATTEMPTS,
JDSNACK_LOOP_FEEDBACK_SECONDS.
USAGE
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --once) MODE=once; shift ;;
    --loop) MODE=loop; shift ;;
    --loop-internal) MODE=loop-internal; shift ;;
    --loop-bootstrap) MODE=loop-bootstrap; shift ;;
    --repo) REPO="$2"; shift 2 ;;
    --help|-h) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done

case "$SLOTS" in
  1|2) ;;
  *) printf 'JDSNACK_LOOP_SLOTS must be 1 or 2\n' >&2; exit 2 ;;
esac
case "$FEEDBACK_SECONDS" in
  ''|*[!0-9]*) printf 'JDSNACK_LOOP_FEEDBACK_SECONDS must be a non-negative integer\n' >&2; exit 2 ;;
esac

STATE_DIR="$LOOP_HOME/state"
LOG_DIR="$LOOP_HOME/logs"
WORKTREE_ROOT="$LOOP_HOME/worktrees"
mkdir -p "$STATE_DIR" "$LOG_DIR" "$WORKTREE_ROOT"

log() {
  printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2
}

ensure_token() {
  if [ -z "${GH_TOKEN:-}" ]; then
    GH_TOKEN="$(loop_gh auth token 2>/dev/null || true)"
    [ -n "$GH_TOKEN" ] || { log "gh is not signed in; run 'gh auth login' on this PC"; return 1; }
    export GH_TOKEN
  fi
}

git_with_github_auth() {
  local basic_credential
  basic_credential="$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\r\n')"
  GIT_TERMINAL_PROMPT=0 \
  GIT_CONFIG_COUNT=2 \
  GIT_CONFIG_KEY_0='http.https://github.com/.extraheader' \
  GIT_CONFIG_VALUE_0='' \
  GIT_CONFIG_KEY_1='http.https://github.com/.extraheader' \
  GIT_CONFIG_VALUE_1="AUTHORIZATION: basic $basic_credential" \
  git "$@"
}

# ---------------------------------------------------------------- loop mode
if [ "$MODE" = loop ]; then
  # Bash reads scripts lazily; refreshing the clone would rewrite this file
  # while it runs. Bootstrap from a private copy, refresh the clone, then run
  # the polling loop from a copy of the refreshed script. A restart therefore
  # always picks up the latest main without manual git commands.
  # The copies source loop-common.sh from their own directory, so copy it too.
  cp "$0" "$STATE_DIR/loop-bootstrap.sh"
  cp "$SCRIPT_DIR/loop-common.sh" "$STATE_DIR/loop-common.sh"
  exec bash "$STATE_DIR/loop-bootstrap.sh" --loop-bootstrap --repo "$REPO"
fi

if [ "$MODE" = loop-bootstrap ]; then
  if ensure_token &&
    git_with_github_auth -C "$REPO" fetch -q origin main &&
    git -C "$REPO" checkout -q --detach -f refs/remotes/origin/main; then
    log "worker clone refreshed to $(git -C "$REPO" rev-parse --short HEAD)"
  else
    log "could not refresh worker clone at startup; using $(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || echo unknown)"
  fi
  cp "$REPO/scripts/loop-worker.sh" "$STATE_DIR/loop-runner.sh"
  cp "$REPO/scripts/loop-common.sh" "$STATE_DIR/loop-common.sh"
  exec bash "$STATE_DIR/loop-runner.sh" --loop-internal --repo "$REPO"
fi

if [ "$MODE" = loop-internal ]; then
  log "loop worker started for $(loop_repo); clone $REPO; poll ${POLL_SECONDS}s"
  while true; do
    if ensure_token &&
      git_with_github_auth -C "$REPO" fetch -q origin main &&
      git -C "$REPO" checkout -q --detach -f refs/remotes/origin/main; then
      bash "$REPO/scripts/loop-worker.sh" --once --repo "$REPO" || log "worker cycle exited with $?"
    else
      log "could not refresh worker clone; retrying next cycle"
    fi
    unset GH_TOKEN
    sleep "$POLL_SECONDS"
  done
fi

# ---------------------------------------------------------------- once mode
EXECUTOR_SCRIPT="${EXECUTOR_SCRIPT:-$REPO/scripts/autonomous-spec-loop.sh}"
command -v flock >/dev/null || { log "flock is required (install util-linux in WSL)"; exit 2; }
# The scheduled task and manual cycles share the WSL user's Linux filesystem,
# even when LoopHome changes Windows drives. Keep data and logs in LoopHome.
GUARD_DIR="${JDSNACK_LOOP_GUARD_DIR:-$HOME/.local/state/jdsnack-loop/guards}"
(umask 077; mkdir -p "$GUARD_DIR")

try_lock() {
  local status=0
  flock -n -E 75 "$@" || status=$?
  case "$status" in
    0|75) return "$status" ;;
    *) log "could not acquire worker file lock (flock exit $status)"; exit "$status" ;;
  esac
}

item_state_file() { printf '%s/item-%s.json\n' "$STATE_DIR" "$1"; }

item_state_get() {
  local file
  file="$(item_state_file "$1")"
  [ -f "$file" ] && "$JQ_BIN" -r "$2 // empty" "$file" 2>/dev/null || true
}

item_state_set() {
  # $1 issue, $2 jq filter with $v, $3 value
  local file tmp
  file="$(item_state_file "$1")"
  [ -f "$file" ] || printf '{}\n' > "$file"
  tmp="$file.tmp"
  "$JQ_BIN" --arg v "$3" "$2" "$file" > "$tmp" && mv "$tmp" "$file"
}

status_body() {
  # $1 issue, $2 headline, $3 details (markdown)
  printf '<!-- %s -->\n**자율 루프 워커** · %s · 슬롯 %s\n\n%s\n\n_갱신: %s (UTC)_' \
    "$LOOP_STATUS_MARKER" "$2" "$WORKER_SLOT" "$3" "$(date -u '+%Y-%m-%d %H:%M')"
}

update_status() {
  # One comment per item, edited in place, so progress does not spam notifications.
  local number="$1" headline="$2" details="$3" comment_id body
  body="$(status_body "$number" "$headline" "$details")"
  comment_id="$(item_state_get "$number" '.comment_id')"
  if [ -n "$comment_id" ] &&
    loop_gh api -X PATCH "repos/$(loop_repo)/issues/comments/$comment_id" -f body="$body" >/dev/null 2>&1; then
    return 0
  fi
  comment_id="$(loop_gh api -X POST "repos/$(loop_repo)/issues/$number/comments" -f body="$body" --jq '.id')"
  item_state_set "$number" '.comment_id = $v' "$comment_id"
}

set_labels() {
  # $1 issue, $2 label to add, remaining: labels to remove
  local number="$1" add="$2" label
  shift 2
  for label in "$@"; do
    loop_remove_label "$number" "$label"
  done
  loop_add_label "$number" "$add"
}

wake_dispatcher() {
  loop_gh api -X POST "repos/$(loop_repo)/actions/workflows/$DISPATCH_WORKFLOW/dispatches" -f ref=main >/dev/null 2>&1 ||
    log "could not wake the dispatcher; it runs again on the next GitHub event"
}

newest_clone() {
  # Prints the newest recoverable clone for an item, if any.
  local dir
  dir="$(ls -1dt "$WORKTREE_ROOT/item-$1"/jdsnack-* 2>/dev/null | head -n 1 || true)"
  [ -n "$dir" ] && printf '%s\n' "$dir"
}

item_branch() {
  "$JQ_BIN" -r '.decision |
    if .status == "dispatch_codex" then "codex/\(.spec_slug)-\(.ticket_id)"
    elif .status == "reconcile_ticket" then "codex/plan-sync-\(.pull)"
    elif .status == "dispatch_issue" then "codex/issue-\(.issue_number)"
    elif .status == "dispatch_repair" then .branch
    else "automation/spec-\(.candidate.slug)-<시각>" end' <<< "$1"
}

retained_clone_in() {
  local dir="$1" kind="$2" branch="$3" origin="$4" push_origin="$5" clone changes ahead newest=""
  for clone in "$dir"/jdsnack-"$kind".*; do
    [ -d "$clone/.git" ] || continue
    [ "$(git -C "$clone" symbolic-ref --quiet --short HEAD 2>/dev/null)" = "$branch" ] || continue
    [ "$(git -C "$clone" remote get-url origin 2>/dev/null)" = "$origin" ] || continue
    [ "$(git -C "$clone" remote get-url --push origin 2>/dev/null)" = "$push_origin" ] || continue
    changes="$(git -C "$clone" status --porcelain --untracked-files=normal 2>/dev/null)" || continue
    [ -z "$changes" ] || continue
    git -C "$clone" rev-parse --verify -q MERGE_HEAD >/dev/null && continue
    ahead="$(git -C "$clone" rev-list --count refs/remotes/origin/main..HEAD 2>/dev/null)" || continue
    [ "$ahead" -gt 0 ] || continue
    if [ -z "$newest" ] || [ "$clone" -nt "$newest" ]; then
      newest="$clone"
    fi
  done
  [ -n "$newest" ] && printf '%s\n' "$newest"
}

find_retained_clone() {
  local number="$1" kind="$2" key="$3" branch="$4" origin push_origin dir previous clone payload newest=""
  case "$kind:$branch" in ticket:codex/*|issue:codex/issue-*) ;; *) return 1 ;; esac
  origin="$(git -C "$REPO" remote get-url origin 2>/dev/null)" || return 1
  push_origin="$(git -C "$REPO" remote get-url --push origin 2>/dev/null)" || return 1
  if clone="$(retained_clone_in "$WORKTREE_ROOT/item-$number" "$kind" "$branch" "$origin" "$push_origin")"; then
    printf '%s\n' "$clone"
    return 0
  fi
  [ "$kind" = ticket ] || return 1
  for dir in "$WORKTREE_ROOT"/item-*; do
    previous="${dir##*/item-}"
    case "$previous" in ''|*[!0-9]*|"$number") continue ;; esac
    clone="$(retained_clone_in "$dir" "$kind" "$branch" "$origin" "$push_origin")" || continue
    payload="$(loop_item_payload "$previous")" || continue
    "$JQ_BIN" -e --arg key "$key" '.kind == "ticket" and .key == $key' <<< "$payload" >/dev/null || continue
    [ "$(item_branch "$payload")" = "$branch" ] || continue
    if [ -z "$newest" ] || [ "$clone" -nt "$newest" ]; then
      newest="$clone"
    fi
  done
  [ -n "$newest" ] && printf '%s\n' "$newest"
}

reserve_retained_clone() {
  local number="$1" kind="$2" key="$3" branch="$4" dir previous origin push_origin
  # Re-check acceptance evidence on current main instead of resuming an old patch.
  [[ "$branch" =~ ^codex/plan-sync-[0-9]+$ ]] && return 0
  retained_clone="$(find_retained_clone "$number" "$kind" "$key" "$branch" || true)"
  [ -n "$retained_clone" ] || return 0
  dir="${retained_clone%/*}"
  previous="${dir##*/item-}"
  [ "$previous" != "$number" ] || return 0
  # Keep an earlier item's copy safe from cleanup and from a second publisher.
  exec 7>"$GUARD_DIR/item-$previous.guard"
  if try_lock 7; then
    origin="$(git -C "$REPO" remote get-url origin)"
    push_origin="$(git -C "$REPO" remote get-url --push origin)"
    retained_clone="$(retained_clone_in "$dir" "$kind" "$branch" "$origin" "$push_origin" || true)"
    [ -z "$retained_clone" ] || return 0
  fi
  retained_clone=""
  exec 7>&-
}

publish_retained_clone() {
  local clone="$1" kind="$2" number="$3" exit_code=0
  local -a resume_options=(--resume-worktree "$clone")
  [ "$kind" != issue ] || resume_options+=(--resume-issue "$number")
  printf 'Retrying publish from retained Codex worktree: %s\n' "$clone"
  run_with_ownership bash "$REPO/scripts/autonomous-spec-loop.sh" --repo "$REPO" "${resume_options[@]}" || exit_code=$?
  if [ "$exit_code" -ne 0 ]; then
    printf 'Retained failed Codex worktree: %s (HEAD %s)\n' "$clone" "$(git -C "$clone" rev-parse HEAD)" >&2
  fi
  return "$exit_code"
}

# Keep ownership if the slot shell stops while its child is still running.
# Close the descriptors for the build tools so their daemons cannot hold a slot.
run_with_ownership() (
  local status=0
  "$@" 4>&- 6>&- 7>&- 8>&- 9>&- || status=$?
  return "$status"
)

release_clone_processes() {
  # Windows build tools that Codex started (Gradle daemon, Vite, Node) keep
  # files in the clone open after Codex exits, so the clone cannot be deleted.
  # Stop only processes whose command line names this clone.
  local clone="$1" windows_path cleanup_script
  command -v powershell.exe >/dev/null 2>&1 || return 0
  command -v wslpath >/dev/null 2>&1 || return 0
  windows_path="$(wslpath -aw "$clone" 2>/dev/null)" || return 0
  cleanup_script="$(wslpath -aw "$SCRIPT_DIR/stop-worktree-processes.ps1" 2>/dev/null)" || return 0
  powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$cleanup_script" -Worktree "$windows_path" \
    </dev/null >/dev/null 2>&1 || true
}

cleanup_item_clones() {
  # Remove work copies of items that are finished: the [Loop] issue is closed
  # (done items are closed by the worker) or labeled loop:done. Failed and
  # blocked items keep their copies for recovery until the issue is closed.
  local dir number
  for dir in "$WORKTREE_ROOT"/item-*; do
    [ -d "$dir" ] && [ ! -L "$dir" ] || continue
    number="${dir##*/item-}"
    case "$number" in ''|*[!0-9]*) continue ;; esac
    cleanup_item_clone "$dir" "$number" 8>"$GUARD_DIR/item-$number.guard"
  done
}

cleanup_item_clone() (
  local dir="$1" number="$2" state labels clone
  try_lock 8 || exit 0
  state="$(loop_gh api "repos/$(loop_repo)/issues/$number" --jq '.state' 2>/dev/null || true)"
  labels="$(loop_issue_labels "$number" 2>/dev/null || true)"
  if [ "$state" != closed ] && ! printf '%s\n' "$labels" | grep -qx "$LOOP_LABEL_DONE"; then
    exit 0
  fi
  for clone in "$dir"/jdsnack-*; do
    if [ -d "$clone" ] && [ ! -L "$clone" ]; then
      release_clone_processes "$clone"
    fi
  done
  if rm -rf -- "$dir" 2>/dev/null; then
    log "removed work copies of finished item #$number"
  else
    log "could not remove work copies of #$number yet; retrying next cycle"
  fi
)

progress_details() {
  local number="$1" started="$2" clone commits files elapsed
  elapsed=$(( ($(date -u +%s) - started) / 60 ))
  clone="$(newest_clone "$number" || true)"
  commits=0
  files=0
  if [ -n "$clone" ] && [ -d "$clone/.git" ]; then
    commits="$(git -C "$clone" rev-list --count refs/remotes/origin/main..HEAD 2>/dev/null || printf 0)"
    files="$(git -C "$clone" status --porcelain 2>/dev/null | wc -l | tr -d ' ')"
  fi
  printf -- '- 경과: %s분\n- 새 커밋: %s개\n- 커밋 안 된 변경 파일: %s개' "$elapsed" "$commits" "$files"
}

# Says which backend is implementing right now. After Codex stops on its quota
# Claude keeps working without writing to the log until it ends, so without
# this line a fallback run looks stuck to the developer.
running_backend_details() {
  local line reason
  line="$(grep -a '^implementation backend: claude-fallback' "$1" 2>/dev/null | tail -n 1)" || line=""
  [ -n "$line" ] || return 0
  reason="$(grep -a -o 'try again at [^.]*' "$1" 2>/dev/null | tail -n 1)" || reason=""
  printf -- '- 구현: Codex 한도 도달로 Claude 폴백 진행 중 (Claude는 끝날 때 결과를 남김)%s\n' \
    "${reason:+, Codex ${reason}}"
}

classify_failure() {
  # Codex quota and sign-in failures block the queue until the owner clears them.
  # Only the end of the log counts: earlier lines hold source code and diffs
  # that may mention words like "quota".
  if tail -n 60 "$1" | grep -Eiq 'usage limit|rate limit|limit reached|hit your limit|insufficient_quota|429 Too Many Requests|401 Unauthorized|not logged in|please log in|login required|refresh token'; then
    printf 'blocked\n'
  else
    printf 'failed\n'
  fi
}

# When a model limit stopped the item, the queue resumes by itself at the time
# the limit reply names ("try again at Dec 12th, 2026 10:30 AM", Claude's
# "|<epoch>"), or after JDSNACK_LOOP_LIMIT_RETRY_MINUTES (60) when none can be
# read. A loop:blocked label the developer adds by hand has no resume file and
# keeps the queue stopped until they remove it.
blocked_resume_file() { printf '%s/blocked-%s.resume\n' "$STATE_DIR" "$1"; }

limit_resume_epoch() {
  local log_tail="$1" when epoch now
  now="$(date -u +%s)"
  when="$(printf '%s\n' "$log_tail" | grep -aoE 'try again at [^.]*[0-9](AM|PM|am|pm)?' | tail -n 1 | sed 's/^try again at //; s/\([0-9]\)\(st\|nd\|rd\|th\)/\1/g')" || when=""
  if [ -n "$when" ] && epoch="$(TZ="${JDSNACK_LOOP_LIMIT_TZ:-Asia/Seoul}" date -d "$when" +%s 2>/dev/null)" && [ "$epoch" -gt "$now" ]; then
    printf '%s\n' "$epoch"; return 0
  fi
  epoch="$(printf '%s\n' "$log_tail" | grep -aoE 'limit reached\|[0-9]{10}' | tail -n 1 | sed 's/.*|//')" || epoch=""
  if [ -n "$epoch" ] && [ "$epoch" -gt "$now" ]; then
    printf '%s\n' "$epoch"; return 0
  fi
  printf '%s\n' $(( now + ${JDSNACK_LOOP_LIMIT_RETRY_MINUTES:-60} * 60 ))
}

# Requeues limit-blocked items whose resume time has passed. Prints nothing;
# returns 0 when the queue may run.
resume_limit_blocked_items() {
  local number file
  for file in "$STATE_DIR"/blocked-*.resume; do
    [ -f "$file" ] || continue
    number="${file##*/blocked-}"; number="${number%.resume}"
    resume_limit_blocked_item "$number" "$file" 8>"$GUARD_DIR/item-$number.guard"
  done
}

resume_limit_blocked_item() (
  local number="$1" file="$2" until labels previous_slot
  try_lock 8 || exit 0
  labels="$(loop_issue_labels "$number")"
  if ! grep -qx "$LOOP_LABEL_BLOCKED" <<< "$labels"; then
    rm -f "$file"
    exit 0
  fi
  until="$(cat "$file")"
  [ "$(date -u +%s)" -ge "${until:-0}" ] || exit 0
  log "limit wait for #$number is over; re-queueing it"
  previous_slot="$(item_state_get "$number" '.slot')"
  WORKER_SLOT="${previous_slot:-$WORKER_SLOT}" update_status "$number" "한도 대기가 끝나 다시 대기열에 넣었습니다" "- 남은 작업 사본으로 이어서 진행합니다." || true
  loop_add_label "$number" "$LOOP_LABEL_QUEUED"
  loop_remove_label "$number" "$LOOP_LABEL_BLOCKED"
  rm -f "$file"
)

# Serialize the short admission and quota transitions across all slots/cycles.
# Never hold this lock while the executor or retained-copy validation is running.
with_queue_lock() (
  flock -x 5 || exit 1
  "$@"
) 5>"$GUARD_DIR/queue.guard"

queue_is_open() {
  local blocked file number labels
  blocked="$(loop_open_issue_numbers_with_label "$LOOP_LABEL_BLOCKED")" || return 1
  if [ -n "$blocked" ]; then
    log "queue is blocked by #${blocked%%$'\n'*}; remove the loop:blocked label to resume"
    return 1
  fi
  # Check locally recorded quota stops by issue as well, in case label search lags.
  for file in "$STATE_DIR"/blocked-*.resume; do
    [ -f "$file" ] || continue
    number="${file##*/blocked-}"; number="${number%.resume}"
    labels="$(loop_issue_labels "$number")" || return 1
    if grep -qx "$LOOP_LABEL_BLOCKED" <<< "$labels"; then
      return 1
    fi
  done
  return 0
}

block_item() {
  local number="$1" resume_at="$2" file
  file="$(blocked_resume_file "$number")"
  printf '%s\n' "$resume_at" > "$file"
  # Publish the block before clearing running so the dispatcher also sees it.
  loop_add_label "$number" "$LOOP_LABEL_BLOCKED"
  loop_remove_label "$number" "$LOOP_LABEL_RUNNING"
  loop_remove_label "$number" "$LOOP_LABEL_QUEUED"
}

# Formats the executor's last "codex usage:" line for the status comment (#350).
codex_usage_details() {
  local line
  line="$(grep -a '^codex usage: ' "$1" 2>/dev/null | tail -n 1 | sed 's/^codex usage: //')" || line=""
  [ -n "$line" ] || return 0
  case "$line" in
    calls=*)
      printf '%s\n' "$line" | awk '{
        for (i = 1; i <= NF; i++) { split($i, kv, "="); v[kv[1]] = kv[2] }
        printf "- Codex 사용량: 호출 %s회, 토큰 %.1fM (입력 %.1fM 중 캐시 %.1fM, 출력 %.2fM)\n",
          v["calls"], v["total"] / 1e6, v["input"] / 1e6, v["cached"] / 1e6, v["output"] / 1e6
      }'
      ;;
    *) printf -- '- Codex 사용량: 확인 못함 %s\n' "${line#unavailable }" ;;
  esac
}

# Formats the Codex plan limits the executor saw last, so the developer can see
# how much of the 5-hour and weekly windows the loop left for their own work.
codex_limit_details() {
  local line part used window reset label when out="" weekly=""
  line="$(grep -a '^codex limits: ' "$1" 2>/dev/null | tail -n 1 | sed 's/^codex limits: //')" || line=""
  [ -n "$line" ] || return 0
  for part in $line; do
    IFS=, read -r used window reset <<< "${part#*=}"
    [ -n "$used" ] || continue
    case "$window" in
      300) label="5시간" ;;
      10080)
        label="주간"
        if [[ "$used" =~ ^(100|[0-9]{1,2})(\.[0-9]+)?$ && "$reset" =~ ^[1-9][0-9]*$ ]]; then
          weekly="<!-- $LOOP_CODEX_WEEKLY_MARKER:$used,$reset -->"
        fi
        ;;
      ''|0) label="${part%%=*}" ;;
      *) label="${window}분" ;;
    esac
    when=""
    if [ -n "$reset" ] && [ "$reset" != 0 ]; then
      when="$(TZ=Asia/Seoul date -d "@$reset" '+%m-%d %H:%M' 2>/dev/null)" || when=""
    fi
    out="${out:+$out, }$label ${used}% 사용${when:+ (${when} KST 초기화)}"
  done
  [ -n "$out" ] && printf -- '- Codex 한도: %s\n' "$out"
  [ -n "$weekly" ] && printf '%s\n' "$weekly"
  return 0
}

# Formats the executor's Claude self-review result for the status comment.
self_review_details() {
  local result scores
  result="$(grep -a '^claude self-review result: ' "$1" 2>/dev/null | tail -n 1 | sed 's/^claude self-review result: //')" || result=""
  [ -n "$result" ] || return 0
  scores="$(grep -aoE '^claude self-review: (PASS|COMMENT|REQUEST_CHANGES) [0-5]/5' "$1" 2>/dev/null |
    sed 's/^claude self-review: //' | paste -sd ',' - | sed 's/,/ → /g')" || scores=""
  case "$result" in
    PASS) printf -- '- Claude 자체 리뷰: 통과 (%s)\n' "$scores" ;;
    FAIL)
      if grep -aq '^claude self-review: fix round skipped' "$1" 2>/dev/null; then
        printf -- '- Claude 자체 리뷰: 미통과 (%s), 수정 없이 PR 리뷰에서 판정\n' "$scores"
      else
        printf -- '- Claude 자체 리뷰: 수정 1회 후에도 미통과 (%s), PR 리뷰에서 다시 판정\n' "$scores"
      fi
      ;;
    *) printf -- '- Claude 자체 리뷰: 건너뜀 (Claude CLI 없음 또는 결과 형식 오류)\n' ;;
  esac
}

finish_item() {
  # $1 issue, $2 outcome (done|failed|blocked), $3 headline, $4 details, $5 item kind
  local number="$1" outcome="$2" headline="$3" details="$4" kind="$5"
  update_status "$number" "$headline" "$details"
  case "$outcome" in
    done)
      set_labels "$number" "$LOOP_LABEL_DONE" "$LOOP_LABEL_RUNNING" "$LOOP_LABEL_QUEUED"
      if [ "$kind" != issue ]; then
        loop_gh api -X PATCH "repos/$(loop_repo)/issues/$number" -f state=closed -f state_reason=completed >/dev/null
      fi
      rm -f "$(item_state_file "$number")"
      ;;
    failed)
      set_labels "$number" "$LOOP_LABEL_FAILED" "$LOOP_LABEL_RUNNING" "$LOOP_LABEL_QUEUED"
      loop_add_label "$number" "$LOOP_LABEL_NEEDS_HUMAN"
      ;;
  esac
  wake_dispatcher
}

# Open the pull request for a published ticket or bug branch so CI, the
# Codex review and auto-merge start without a manual step. Prints the PR URL.
# A ticket that changes backend/** and frontend/** together fails the PR contract
# unless the body declares the scope exception. One ticket is one feature, so the
# worker fills those two lines when Codex left them out (PR 442, 452, 456).
add_scope_exception() {
  local branch="$1" body="$2" files
  files="$(loop_gh api "repos/$(loop_repo)/compare/main...${branch}" --jq '.files[].filename')" || return 1
  if ! grep -q '^backend/' <<< "$files" || ! grep -q '^frontend/' <<< "$files" \
      || grep -Eq -- '예외 적용 여부:[[:space:]]*있음' <<< "$body"; then
    printf '%s\n' "$body"
    return 0
  fi
  if grep -Eq -- '예외 적용 여부:' <<< "$body"; then
    body="$(sed -E 's/(예외 적용 여부:).*/\1 있음 (같은 티켓의 backend·frontend 변경을 한 계약으로 검증)/' <<< "$body")"
  else
    body="$(printf '%s\n\n- 예외 적용 여부: 있음 (같은 티켓의 backend·frontend 변경을 한 계약으로 검증)' "$body")"
  fi
  if ! grep -Eq -- '같은 PR에 포함한 이유:[[:space:]]*[^[:space:]]' <<< "$body"; then
    body="$(printf '%s\n- 같은 PR에 포함한 이유: 한 티켓의 화면과 API가 같은 계약을 함께 구현합니다.' "$body")"
  fi
  printf '%s\n' "$body"
}

has_validated_pr_metadata() {
  [ -e "$1.validated" ] || [ -e "$1.title" ]
}

open_pull_request() {
  local number="$1" kind="$2" branch="$3" body_file="$4" owner existing existing_url title body
  owner="${GITHUB_REPOSITORY%%/*}"
  existing="$(loop_gh api "repos/$(loop_repo)/pulls?state=open&head=${owner}:${branch}&per_page=1" --jq '.[0] // empty')" || return 1
  if has_validated_pr_metadata "$body_file"; then
    if [ ! -s "$body_file.validated" ] || [ ! -s "$body_file.title" ]; then
      printf '%s\n' '검증된 PR 제목·본문 파일이 누락되었거나 비어 있습니다.' >&2
      return 1
    fi
    title="$(cat "$body_file.title")" && body="$(cat "$body_file.validated")" || return 1
    if [ -n "$existing" ]; then
      existing_url="$("$JQ_BIN" -er '.html_url | strings | select(length > 0)' <<< "$existing")" || return 1
      if ! "$JQ_BIN" -e --arg title "$title" --arg body "$body" \
        '.title == $title and .body == $body' <<< "$existing" >/dev/null; then
        printf '기존 PR의 제목 또는 본문이 로컬 검증 결과와 다릅니다. %s\n' "$existing_url" >&2
        return 1
      fi
      printf '%s\n' "$existing_url"
      return 0
    fi
    loop_gh api -X POST "repos/$(loop_repo)/pulls" -f title="$title" -f head="$branch" -f base=main \
      -f body="$body" --jq '.html_url'
    return
  fi
  if [ -n "$existing" ]; then
    "$JQ_BIN" -er '.html_url | strings | select(length > 0)' <<< "$existing"
    return
  fi
  # The executor's own commit carries the contract-checked title; skip merges of main.
  title="$(loop_gh api "repos/$(loop_repo)/compare/main...${branch}" \
    --jq '[.commits[] | select((.parents | length) == 1)][0].commit.message // empty' | head -n 1)" || return 1
  [ -n "$title" ] || return 1
  if [ -s "$body_file" ]; then
    body="$(cat "$body_file")"
  else
    body="$(printf '> Codex가 PR 본문을 남기지 않았습니다. 리뷰 전에 아래 템플릿을 채워 주세요.\n\n%s' \
      "$(cat "$REPO/.github/pull_request_template.md" 2>/dev/null || true)")"
  fi
  body="$(add_scope_exception "$branch" "$body")" || return 1
  if [ -s "$body_file.marker" ]; then
    body="$(printf '%s\n\n%s' "$body" "$(cat "$body_file.marker")")"
  fi
  if [ "$kind" = issue ] && ! printf '%s' "$body" | grep -q "Closes #${number}"; then
    body="$(printf '%s\n\nCloses #%s' "$body" "$number")"
  fi
  loop_gh api -X POST "repos/$(loop_repo)/pulls" -f title="$title" -f head="$branch" -f base=main \
    -f body="$body" --jq '.html_url'
}

finish_failed_item() {
  local number="$1" kind="$2" key="$3" exit_code="$4" log_file="$5" elapsed="$6"
  local failure_reason outcome=failed headline retained tail_text no_action_reason resume_note resume_at
  failure_reason="$(cat "$LOCK/executor-failure" 2>/dev/null || true)"
  case "$failure_reason" in
    staged_diff_check_failed) headline="실패: 커밋 전 공백 검사 (종료 코드 $exit_code)" ;;
    main_merge_conflict) headline="main 변경과 충돌 (종료 코드 $exit_code)" ;;
    main_validation_failed) headline="main 반영 후 테스트 실패 (종료 코드 $exit_code)" ;;
    local_preflight_failed) headline="실패: 게시 전 PR 계약 또는 문서 하네스 검사 (종료 코드 $exit_code)" ;;
    validated_pr_failed) headline="실패: 검증된 제목·본문으로 PR 확인 또는 생성 (종료 코드 $exit_code)" ;;
    local_preflight_repair_limit)
      outcome=blocked
      headline="중단: 게시 전 수정 중 Codex 한도 또는 로그인 문제"
      ;;
    no_branch_published)
      no_action_reason="$(grep -ao '"status":"no_action","reason":"[^"]*"' "$log_file" | tail -n 1 | sed 's/.*"reason":"//; s/"$//' || true)"
      headline="실패: 브랜치를 게시하지 못함 (실행기 결과: ${no_action_reason:-알 수 없음})" ;;
    *)
      outcome="$(classify_failure "$log_file")"
      headline="실패 (종료 코드 $exit_code)"
      [ "$outcome" = blocked ] && headline="중단: Codex 한도 또는 로그인 문제"
      ;;
  esac
  retained="$(sed -n 's/^Retained failed Codex worktree: //p' "$log_file" | tail -n 1)"
  tail_text="$(tail -n 40 "$log_file" | sed -e 's/```/` ` `/g')"
  resume_note=""
  if [ "$outcome" = blocked ]; then
    resume_at="$(limit_resume_epoch "$(tail -n 60 "$log_file")")"
    with_queue_lock block_item "$number" "$resume_at"
    resume_note="- 모델을 사용할 수 없어 멈췄습니다. $(TZ=Asia/Seoul date -d "@$resume_at" '+%m-%d %H:%M') KST에 남은 작업 사본으로 자동 재개합니다. 바로 재개하려면 \`loop:blocked\` 라벨을 지우세요."
  fi
  finish_item "$number" "$outcome" "$headline" "- 소요: ${elapsed}분
- 작업: \`$key\`
$(codex_usage_details "$log_file")
$(codex_limit_details "$log_file")
- 남은 작업 사본: \`${retained:-없음}\`
- 전체 로그(PC): \`$log_file\`
${resume_note}

<details><summary>로그 마지막 40줄</summary>

\`\`\`
$tail_text
\`\`\`
</details>" "$kind"
}

# Resume an item whose worker stopped mid-run (PC off, crash, reboot).
recover_running_item() {
  local number="$1" payload kind key branch clone retained_clone attempts publish_log exit_code=0 started body_file pr_url
  payload="$(loop_item_payload "$number" || true)"
  kind="$(printf '%s' "$payload" | "$JQ_BIN" -r '.kind // empty' 2>/dev/null || true)"
  key="$("$JQ_BIN" -r '.key // empty' <<< "$payload")"
  branch="$(item_branch "$payload")"
  attempts="$(item_state_get "$number" '.attempts')"
  attempts="${attempts:-1}"
  reserve_retained_clone "$number" "$kind" "$key" "$branch"
  if [ -n "$retained_clone" ]; then
    clone="$retained_clone"
    started="$(date -u +%s)"
    publish_log="$(item_log "$number" recover)"
    rm -f "$LOCK/executor-failure"
    body_file="$STATE_DIR/item-$number-pr-body.md"
    rm -f "$body_file.validated" "$body_file.title"
    JDSNACK_PR_BODY_FILE="$body_file" JDSNACK_LOOP_FAILURE_FILE="$LOCK/executor-failure" \
      publish_retained_clone "$clone" "$kind" "$number" >"$publish_log" 2>&1 || exit_code=$?
    if [ "$exit_code" -eq 0 ]; then
      pr_url="$(open_pull_request "$number" "$kind" "$branch" "$body_file" 2>>"$publish_log")" || pr_url=""
      if [ -z "$pr_url" ] && has_validated_pr_metadata "$body_file"; then
        printf '%s\n' validated_pr_failed > "$LOCK/executor-failure"
        exit_code=1
      fi
    fi
    if [ "$exit_code" -eq 0 ]; then
      rm -f "$body_file" "$body_file.validated" "$body_file.title"
      finish_item "$number" done "완료 (중단된 실행에서 복구)" \
        "- 브랜치: \`$branch\`
- 중단 전에 만든 커밋을 게시했습니다.
- PR: ${pr_url:-https://github.com/$(loop_repo)/compare/main...$branch}" "$kind"
    else
      finish_failed_item "$number" "$kind" "$key" "$exit_code" "$publish_log" "$(( ($(date -u +%s) - started) / 60 ))"
    fi
    exec 7>&-
    return 0
  fi
  clone="$(newest_clone "$number" || true)"
  if [ "$attempts" -ge "$MAX_ATTEMPTS" ]; then
    finish_item "$number" failed "실패: 재시도 한도 초과" \
      "- 실행이 ${attempts}번 중단되어 더 이상 자동 재시도하지 않습니다.
- 남은 작업 사본: \`${clone:-없음}\`
- 다시 시도하려면 \`loop:failed\` 라벨을 지우고 \`loop:queued\`를 붙여 주세요." "$kind"
    return 0
  fi
  log "re-queueing interrupted item #$number (attempt $attempts of $MAX_ATTEMPTS)"
  update_status "$number" "중단된 실행을 다시 대기열에 넣었습니다" "- 지금까지 시도: ${attempts}번"
  loop_add_label "$number" "$LOOP_LABEL_QUEUED"
  loop_remove_label "$number" "$LOOP_LABEL_RUNNING"
}

item_log() {
  local prefix="$LOG_DIR/item-$1"
  [ "$SLOTS" = 1 ] || prefix="$prefix-slot-$WORKER_SLOT"
  [ -z "${2:-}" ] || prefix="$prefix-$2"
  mktemp "$prefix-$(date -u +%Y%m%dT%H%M%SZ).XXXXXX.log"
}

claim_item() {
  local number="$1" labels
  # The caller holds the shared item guard through execution. Re-read the
  # labels here because several slots may have listed this queued item.
  queue_is_open || return 1
  labels="$(loop_issue_labels "$number")" || return 1
  grep -qx "$LOOP_LABEL_QUEUED" <<< "$labels" || return 1
  if grep -qx "$LOOP_LABEL_RUNNING" <<< "$labels"; then
    return 1
  fi
  if [ -z "$2" ]; then
    log "item #$number has no trusted work marker"
    update_status "$number" "실패: 작업 정보 없음" "- 디스패처가 남긴 작업 정보를 찾지 못했습니다. \`loop:queued\` 라벨은 디스패처만 붙여야 합니다." || return 1
    set_labels "$number" "$LOOP_LABEL_FAILED" "$LOOP_LABEL_QUEUED"
    return 1
  fi
  # Adding first keeps the item discoverable if the worker stops mid-transition.
  loop_add_label "$number" "$LOOP_LABEL_RUNNING" || return 1
  loop_remove_label "$number" "$LOOP_LABEL_QUEUED"
  loop_issue_labels "$number" | grep -x "$LOOP_LABEL_RUNNING" >/dev/null
}

stop_heartbeat() {
  if [ -n "$HEARTBEAT_PID" ]; then
    kill "$HEARTBEAT_PID" 2>/dev/null || true
    wait "$HEARTBEAT_PID" 2>/dev/null || true
    HEARTBEAT_PID=""
  fi
}

run_item() {
  local number="$1" payload="$2" kind key attempts started log_file decision_file branch_hint implementation_model
  local retained_clone issue_title issue_body owner_pid exit_code failure_file pr_body_file elapsed published details usage pr_url
  kind="$("$JQ_BIN" -r '.kind' <<< "$payload")"
  key="$("$JQ_BIN" -r '.key' <<< "$payload")"

  attempts="$(item_state_get "$number" '.attempts')"
  attempts=$(( ${attempts:-0} + 1 ))
  item_state_set "$number" '.attempts = ($v | tonumber)' "$attempts"
  item_state_set "$number" '.slot = ($v | tonumber)' "$WORKER_SLOT"

  started="$(date -u +%s)"
  log_file="$(item_log "$number")"
  decision_file="$STATE_DIR/item-$number-decision.json"
  printf '%s' "$payload" | "$JQ_BIN" '.decision' > "$decision_file"
  branch_hint="$(item_branch "$payload")"
  implementation_model="$("$JQ_BIN" -r 'if "'"$kind"'" == "spec" then .workers.codex["documentation-planning"].model else .workers.codex.implementation.model end // "unknown"' "$REPO/backends.json" 2>/dev/null || printf unknown)"
  reserve_retained_clone "$number" "$kind" "$key" "$branch_hint"

  update_status "$number" "실행 시작" "- 작업: \`$key\` (시도 ${attempts}번째)
- 브랜치: \`$branch_hint\`
- 모델: \`$implementation_model\`
- 기준: \`$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || printf unknown)\`
- 로그(PC): \`$log_file\`"

  issue_title=""
  issue_body=""
  if { [ "$kind" = issue ] || [ "$kind" = repair ]; } && [ -z "$retained_clone" ]; then
    issue_title="$(loop_gh api "repos/$(loop_repo)/issues/$number" --jq '.title')"
    issue_body="$(loop_gh api "repos/$(loop_repo)/issues/$number" --jq '.body // ""')"
  fi

  owner_pid="$BASHPID"
  (
    while sleep "$HEARTBEAT_SECONDS" && kill -0 "$owner_pid" 2>/dev/null; do
      update_status "$number" "실행 중" "$(progress_details "$number" "$started")
$(running_backend_details "$log_file")
- 작업: \`$key\`
- 브랜치: \`$branch_hint\`" || true
    done
  ) 4>&- 6>&- 7>&- 8>&- 9>&- &
  HEARTBEAT_PID=$!

  exit_code=0
  # Keep the executor's failure reason separate from model output and diff lines.
  failure_file="$LOCK/executor-failure"
  rm -f "$failure_file"
  pr_body_file="$STATE_DIR/item-$number-pr-body.md"
  rm -f "$pr_body_file.validated" "$pr_body_file.title"
  if [ -n "$retained_clone" ]; then
    JDSNACK_PR_BODY_FILE="$pr_body_file" JDSNACK_LOOP_FAILURE_FILE="$failure_file" \
      publish_retained_clone "$retained_clone" "$kind" "$number" \
      </dev/null >"$log_file" 2>&1 || exit_code=$?
  else
    JDSNACK_ISSUE_TITLE="$issue_title" JDSNACK_ISSUE_BODY="$issue_body" \
    JDSNACK_LOOP_FAILURE_FILE="$failure_file" \
    JDSNACK_PR_BODY_FILE="$pr_body_file" \
    JDSNACK_WORKTREE_TMPDIR="$WORKTREE_ROOT/item-$number" \
    GITHUB_REPOSITORY="$(loop_repo)" \
      run_with_ownership bash "$EXECUTOR_SCRIPT" --repo "$REPO" --decision-file "$decision_file" \
        --event-key "item:$number:$attempts" --apply </dev/null >"$log_file" 2>&1 || exit_code=$?
  fi
  stop_heartbeat

  elapsed=$(( ($(date -u +%s) - started) / 60 ))
  published="$(grep -ao 'codex push verified: [0-9a-f]* -> origin/[^ ]*' "$log_file" | tail -n 1 | sed 's#.*origin/##' || true)"
  if [ "$exit_code" -eq 0 ] && [[ "$branch_hint" =~ ^codex/plan-sync-[0-9]+$ ]] &&
    grep -Fq '"status":"no_action","reason":"ticket_plan_already_advanced"' "$log_file"; then
    finish_item "$number" done "완료: 계획서 반영 확인" "- 작업: \`$key\`" "$kind"
    return 0
  fi
  if [ "$exit_code" -eq 0 ] && [ -z "$published" ] && { [ "$kind" = ticket ] || [ "$kind" = issue ] || [ "$kind" = repair ]; }; then
    # A ticket or bug run that ends without publishing a branch did not finish
    # the work (for example the executor answered no_action). Marking it done
    # would close the item and let the dispatcher queue the same work again.
    printf '%s\n' no_branch_published > "$failure_file"
    finish_failed_item "$number" "$kind" "$key" "$exit_code" "$log_file" "$elapsed"
    return 0
  fi
  if [ "$exit_code" -eq 0 ]; then
    details="- 소요: ${elapsed}분
- 작업: \`$key\`"
    for usage in "$(codex_usage_details "$log_file")" "$(codex_limit_details "$log_file")" "$(self_review_details "$log_file")"; do
      if [ -n "$usage" ]; then
        details="$details
$usage"
      fi
    done
    if [ -n "$published" ]; then
      details="$details
- 브랜치: \`$published\`"
      pr_url=""
      if [ "$kind" = ticket ] || [ "$kind" = issue ] || [ "$kind" = repair ]; then
        if grep -aq '^implementation backend: claude-fallback' "$log_file"; then
          # The PR body carries the backend marker the merge rule reads (automation-flow step 3/8).
          if [ -s "$pr_body_file" ]; then
            printf '\n\nbackend: claude-fallback\n' >> "$pr_body_file"
          else
            printf 'backend: claude-fallback\n' > "$pr_body_file.marker"
          fi
        fi
        pr_url="$(open_pull_request "$number" "$kind" "$published" "$pr_body_file" 2>>"$log_file")" || pr_url=""
        rm -f "$pr_body_file.marker"
        if [ -z "$pr_url" ] && has_validated_pr_metadata "$pr_body_file"; then
          printf '%s\n' validated_pr_failed > "$failure_file"
          finish_failed_item "$number" "$kind" "$key" 1 "$log_file" "$elapsed"
          return 0
        fi
        if [ -z "$pr_url" ] && [[ "$published" =~ ^codex/plan-sync-[0-9]+$ ]]; then
          finish_item "$number" failed "실패: 계획서 갱신 PR 생성" \
            "- PR 만들기: https://github.com/$(loop_repo)/compare/main...$published" "$kind"
          return 0
        fi
        if [ -n "$pr_url" ] && grep -aq '^implementation backend: claude-fallback' "$log_file"; then
          loop_gh api -X POST "repos/$(loop_repo)/issues/${pr_url##*/}/labels" -f "labels[]=$LOOP_LABEL_CLAUDE_FALLBACK" \
            >/dev/null 2>>"$log_file" || true
          details="$details
- 구현: Codex 한도·로그인 문제로 Claude가 이어서 구현 (\`$LOOP_LABEL_CLAUDE_FALLBACK\` 라벨, 위험도 High-risk면 개발자가 직접 머지)"
        fi
      fi
      if [ -n "$pr_url" ]; then
        details="$details
- PR: $pr_url"
      else
        details="$details
- PR 만들기: https://github.com/$(loop_repo)/compare/main...$published"
      fi
      rm -f "$pr_body_file" "$pr_body_file.validated" "$pr_body_file.title"
    fi
    if [ -n "$retained_clone" ]; then
      details="$details
- 보존된 작업 사본의 커밋을 게시했습니다."
    fi
    finish_item "$number" done "완료" "$details" "$kind"
    return 0
  fi

  finish_failed_item "$number" "$kind" "$key" "$exit_code" "$log_file" "$elapsed"
}

configure_slot_tools() {
  local entry
  local -a entries
  GRADLE_USER_HOME="$(cd "$LOOP_HOME" && pwd)/gradle/slot-$WORKER_SLOT"
  PLAYWRIGHT_PORT="$((4173 + WORKER_SLOT))"
  mkdir -p "$GRADLE_USER_HOME"
  # WSL translates only the Gradle path when launching Windows Codex or PowerShell.
  IFS=: read -r -a entries <<< "${WSLENV:-}"
  WSLENV="GRADLE_USER_HOME/pw:PLAYWRIGHT_PORT/w"
  for entry in "${entries[@]}"; do
    case "${entry%%/*}" in ""|GRADLE_USER_HOME|PLAYWRIGHT_PORT) continue ;; esac
    WSLENV="$WSLENV:$entry"
  done
  export GRADLE_USER_HOME PLAYWRIGHT_PORT WSLENV
}

run_slot() (
  local number candidates payload labels
  WORKER_SLOT="$1"
  LOCK="$STATE_DIR/worker.lock"
  JDSNACK_LOOP_STATE_DIR="$STATE_DIR/executor"
  if [ "$SLOTS" = 2 ]; then
    LOCK="$STATE_DIR/worker-slot-$WORKER_SLOT.lock"
    JDSNACK_LOOP_STATE_DIR="$STATE_DIR/executor-$WORKER_SLOT"
  fi
  export JDSNACK_LOOP_STATE_DIR

  # The guard inode remains in place. Its lock is released by the kernel when
  # the slot and its execution exit, so only the new owner can clear residue.
  exec 4>"$GUARD_DIR/slot-$WORKER_SLOT.guard"
  try_lock 4 || return 0
  exec 9>"$LOCK.guard"
  try_lock 9 || return 0
  rm -rf -- "$LOCK" "$JDSNACK_LOOP_STATE_DIR/.autonomous-loop.lock"
  mkdir "$LOCK"
  HEARTBEAT_PID=""
  trap 'stop_heartbeat; rm -rf -- "$LOCK"' EXIT
  printf '%s\n' "$BASHPID" > "$LOCK/pid"
  if [ "$SLOTS" = 2 ]; then
    configure_slot_tools
  fi
  queue_is_open || return 0

  candidates="$(loop_open_issue_numbers_with_label "$LOOP_LABEL_RUNNING")"
  while IFS= read -r number; do
    [[ "$number" =~ ^[0-9]+$ ]] || continue
    exec 8>"$GUARD_DIR/item-$number.guard"
    if try_lock 8 && labels="$(loop_issue_labels "$number")" &&
      grep -qx "$LOOP_LABEL_RUNNING" <<< "$labels" && with_queue_lock queue_is_open; then
      printf '%s\n' "$number" > "$LOCK/item"
      recover_running_item "$number"
      rm -f "$LOCK/item"
    fi
    exec 8>&-
  done <<< "$candidates"

  candidates="$(loop_open_issue_numbers_with_label "$LOOP_LABEL_QUEUED")"
  while IFS= read -r number; do
    [[ "$number" =~ ^[0-9]+$ ]] || continue
    exec 8>"$GUARD_DIR/item-$number.guard"
    if try_lock 8; then
      payload="$(loop_item_payload "$number" || true)"
      if with_queue_lock claim_item "$number" "$payload"; then
        printf '%s\n' "$number" > "$LOCK/item"
        run_item "$number" "$payload"
        return 0
      fi
      [ -n "$payload" ] || return 0
    fi
    exec 8>&-
  done <<< "$candidates"
)

# Review rejections and required CI failures of open loop PRs become repair
# issues through loop-feedback (ADR-047). It replaced the workflow that ran per
# CI completion, so it runs here between items, at most every FEEDBACK_SECONDS.
run_feedback_scan() {
  local stamp="$STATE_DIR/feedback-scan.last" now last=0 line
  [ "$FEEDBACK_SECONDS" -gt 0 ] || return 0
  now="$(date +%s)"
  [ -f "$stamp" ] && last="$(cat "$stamp" 2>/dev/null || printf 0)"
  [[ "$last" =~ ^[0-9]+$ ]] || last=0
  [ $((now - last)) -ge "$FEEDBACK_SECONDS" ] || return 0
  printf '%s\n' "$now" > "$stamp"
  bash "$REPO/scripts/loop-feedback.sh" scan --state "$STATE_DIR/feedback-seen" 2>&1 |
    while IFS= read -r line; do log "feedback: $line"; done || log "feedback scan exited with $?"
}

# A single-slot cycle excludes parallel cycles while two-slot cycles may
# overlap. Both modes use the same item guards for recovery and cleanup.
exec 6>"$GUARD_DIR/worker-mode.guard"
if [ "$SLOTS" = 1 ]; then
  try_lock -x 6 || exit 0
else
  try_lock -s 6 || exit 0
fi
ensure_token
run_feedback_scan
cleanup_item_clones
WORKER_SLOT=1
with_queue_lock resume_limit_blocked_items

if [ "$SLOTS" = 1 ]; then
  run_slot 1
else
  run_slot 1 &
  first_slot_pid=$!
  run_slot 2 &
  second_slot_pid=$!
  exit_code=0
  wait "$first_slot_pid" || exit_code=$?
  wait "$second_slot_pid" || exit_code=$?
  exit "$exit_code"
fi
