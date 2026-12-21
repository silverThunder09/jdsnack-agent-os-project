#!/usr/bin/env bash
# Shared helpers for loop-queue and loop-feedback (both run on the owner PC).
# Work items are GitHub issues. Their state lives in labels; the decision to
# execute lives in a base64 marker written only by a trusted author.

LOOP_LABEL_QUEUED="loop:queued"
LOOP_LABEL_RUNNING="loop:running"
LOOP_LABEL_DONE="loop:done"
LOOP_LABEL_FAILED="loop:failed"
LOOP_LABEL_BLOCKED="loop:blocked"
LOOP_LABEL_NEEDS_HUMAN="needs-human"
LOOP_LABEL_CLAUDE_FALLBACK="claude-fallback"
LOOP_ITEM_MARKER="jdsnack-loop-item"
LOOP_STATUS_MARKER="jdsnack-loop-status"
LOOP_CODEX_WEEKLY_MARKER="jdsnack-loop-codex-weekly"
LOOP_TRUSTED_AUTHOR="${JDSNACK_LOOP_TRUSTED_AUTHOR:-github-actions[bot]}"
LOOP_SLOTS="${JDSNACK_LOOP_SLOTS:-1}"

GH_BIN="${GH_BIN:-gh}"
JQ_BIN="${JQ_BIN:-jq}"

loop_gh() {
  # gh.exe called from WSL can emit CRLF line endings.
  # Git Bash must also preserve API endpoints, JSON and issue bodies verbatim.
  MSYS2_ARG_CONV_EXCL='*' "$GH_BIN" "$@" | tr -d '\r'
  return "${PIPESTATUS[0]}"
}

loop_jq() {
  # Native jq.exe otherwise emits CRLF, breaking exact shell comparisons and
  # trusted marker matching. Preserve jq filters and JSON arguments as data.
  case "$OSTYPE" in
    msys*) MSYS2_ARG_CONV_EXCL='*' "$JQ_BIN" -b "$@" ;;
    *) "$JQ_BIN" "$@" ;;
  esac
}

loop_repo() {
  printf '%s\n' "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"
}

loop_trusted_json() {
  # Markers count only from these authors: the former Actions dispatcher
  # (github-actions[bot]) and the repository owner, whose sign-in loop-queue
  # uses on the PC (ADR-050). Lower case; compare with ascii_downcase.
  local repo
  repo="$(loop_repo)"
  loop_jq -cn --arg bot "$LOOP_TRUSTED_AUTHOR" --arg owner "${repo%%/*}" '[$bot, $owner] | map(ascii_downcase) | unique'
}

loop_open_issue_numbers_with_label() {
  local label="$1"
  loop_gh api -H 'Cache-Control: no-cache' "repos/$(loop_repo)/issues?state=open&labels=${label}&per_page=100&sort=created&direction=asc" --paginate \
    --jq '.[] | select(.pull_request == null) | .number'
}

loop_add_label() {
  loop_gh api -X POST "repos/$(loop_repo)/issues/$1/labels" -f "labels[]=$2" >/dev/null
}

loop_remove_label() {
  loop_gh api -X DELETE "repos/$(loop_repo)/issues/$1/labels/$2" >/dev/null 2>&1 || true
}

loop_issue_labels() {
  loop_gh api "repos/$(loop_repo)/issues/$1" --jq '.labels[].name'
}

loop_encode_marker() {
  # $1: compact JSON. Base64 keeps untrusted titles from closing the HTML comment.
  printf '<!-- %s:%s -->' "$LOOP_ITEM_MARKER" "$(printf '%s' "$1" | base64 | tr -d '\r\n')"
}

loop_item_payload() {
  # Prints the newest trusted marker payload for an issue (body or comments).
  local number="$1" trusted texts encoded
  trusted="$(loop_trusted_json)" || return 1
  texts="$(
    {
      loop_gh api "repos/$(loop_repo)/issues/$number" |
        loop_jq -r --argjson trusted "$trusted" 'select(.user.login | ascii_downcase | IN($trusted[])) | .body // empty'
      loop_gh api "repos/$(loop_repo)/issues/$number/comments?per_page=100" |
        loop_jq -r --argjson trusted "$trusted" '.[] | select(.user.login | ascii_downcase | IN($trusted[])) | .body // empty'
    } 2>/dev/null
  )" || true
  encoded="$(printf '%s\n' "$texts" | grep -o "<!-- $LOOP_ITEM_MARKER:[A-Za-z0-9+/=]* -->" | tail -n 1 |
    sed -e "s/^<!-- $LOOP_ITEM_MARKER://" -e 's/ -->$//')" || true
  [ -n "$encoded" ] || return 1
  printf '%s' "$encoded" | base64 -d 2>/dev/null | loop_jq -ce . 2>/dev/null
}
