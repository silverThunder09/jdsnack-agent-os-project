#!/usr/bin/env bash
set -euo pipefail

# Files the "리뷰 반려: <branch>" issue after a review that did not pass, so the
# loop dispatcher queues a repair of the same branch on the owner-PC worker.
# After MAX_REPAIRS closed repair issues for the branch the new issue is filed
# with needs-human instead, and the loop leaves it to the developer.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/loop-common.sh
. "$ROOT_DIR/scripts/loop-common.sh"

MAX_REPAIRS="${JDSNACK_MAX_REVIEW_REPAIRS:-3}"
PR_NUMBER=""
REPORT=""
DECISION=""
SCORE=""
RUN_URL=""

usage() {
  cat <<'USAGE'
Usage: scripts/file-review-rejection.sh --pr N --report FILE --decision D --score S [--run-url URL]

Prints one JSON line: {"status":"created"|"updated"|"needs_human"|"skipped", ...}.
USAGE
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --pr) PR_NUMBER="$2"; shift 2 ;;
    --report) REPORT="$2"; shift 2 ;;
    --decision) DECISION="$2"; shift 2 ;;
    --score) SCORE="$2"; shift 2 ;;
    --run-url) RUN_URL="$2"; shift 2 ;;
    --help|-h) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done

[[ "$PR_NUMBER" =~ ^[1-9][0-9]*$ ]] || { usage >&2; exit 2; }
[ -f "$REPORT" ] || { echo "review report not found: $REPORT" >&2; exit 2; }
case "$MAX_REPAIRS" in ''|*[!0-9]*|0) echo 'JDSNACK_MAX_REVIEW_REPAIRS must be a positive integer' >&2; exit 2 ;; esac

branch="$(loop_gh api "repos/$(loop_repo)/pulls/$PR_NUMBER" --jq '.head.ref')"
if [[ ! "$branch" =~ ^codex/[A-Za-z0-9._/-]+$ ]]; then
  "$JQ_BIN" -cn --arg branch "$branch" '{status:"skipped", reason:"not_a_codex_branch", branch:$branch}'
  exit 0
fi
title="리뷰 반려: $branch"

matching="$(loop_gh api "repos/$(loop_repo)/issues?state=all&per_page=100" --paginate \
  --jq '.[] | select(.pull_request == null) | {number, title, state}' |
  "$JQ_BIN" -cs --arg title "$title" 'map(select(.title == $title)) | sort_by(.number)')"
open_issue="$("$JQ_BIN" -r 'map(select(.state == "open")) | last | .number // empty' <<< "$matching")"
closed_count="$("$JQ_BIN" -r 'map(select(.state == "closed")) | length' <<< "$matching")"
attempt=$((closed_count + 1))

body="$(cat <<BODY
PR #$PR_NUMBER(\`$branch\`)의 Codex 리뷰가 \`$DECISION\` $SCORE/5로 끝났습니다. 같은 브랜치에서 아래 지적을 고쳐 주세요.

- 자동 수정 시도: $attempt/$MAX_REPAIRS
- 리뷰 실행: ${RUN_URL:-없음}

## 리뷰 원문

$(cat "$REPORT")

## 지킬 것

- 지적된 문제만 고치고 이 브랜치 범위 밖 기능은 바꾸지 않습니다.
- assertion을 약화하거나 테스트를 삭제하지 않습니다.
BODY
)"

if [ -n "$open_issue" ]; then
  loop_gh api -X POST "repos/$(loop_repo)/issues/$open_issue/comments" -f body="$body" >/dev/null
  "$JQ_BIN" -cn --argjson issue "$open_issue" --arg branch "$branch" '{status:"updated", issue:$issue, branch:$branch}'
  exit 0
fi

if [ "$closed_count" -ge "$MAX_REPAIRS" ]; then
  body="$(printf '자동 수정을 %s번 시도했지만 리뷰를 통과하지 못해 개발자 확인이 필요합니다. 고칠 방향을 정한 뒤 `needs-human` 라벨을 지우면 루프가 다시 수정합니다.\n\n%s' "$MAX_REPAIRS" "$body")"
  created="$(loop_gh api -X POST "repos/$(loop_repo)/issues" -f title="$title" -f body="$body" \
    -f "labels[]=$LOOP_LABEL_NEEDS_HUMAN" --jq '.number')"
  "$JQ_BIN" -cn --argjson issue "$created" --arg branch "$branch" '{status:"needs_human", issue:$issue, branch:$branch}'
  exit 0
fi

created="$(loop_gh api -X POST "repos/$(loop_repo)/issues" -f title="$title" -f body="$body" --jq '.number')"
"$JQ_BIN" -cn --argjson issue "$created" --arg branch "$branch" --argjson attempt "$attempt" \
  '{status:"created", issue:$issue, branch:$branch, attempt:$attempt}'
