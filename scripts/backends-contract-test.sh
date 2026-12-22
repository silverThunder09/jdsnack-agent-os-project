#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKENDS_FILE="$ROOT_DIR/backends.json"

jq -e '
  .version == 1
  and (.workers | type == "object")
  and ([
   .workers.codex.implementation,
   .workers.codex["documentation-planning"],
   .workers.codex["test-authoring-and-analysis"],
    .workers.codex["review-fallback"],
    .workers.claude.review
  ] | all(.[]; (.provider | type == "string") and (.provider | length > 0) and (.model | type == "string") and (.model | length > 0) and (.reason | type == "string") and (.reason | length > 0)))
  and .workers.codex["review-fallback"].model == "gpt-6.2-sol"
  and .workers.codex["review-fallback"].effort == "high"
  and ([
    .workers.codex.implementation,
    .workers.codex["documentation-planning"],
    .workers.codex["test-authoring-and-analysis"]
  ] | all(.[]; .effort == "minimal" or .effort == "low" or .effort == "medium" or .effort == "high" or .effort == "xhigh" or .effort == "max"))
  and ([
    .workers.claude.review,
    .workers.claude["implementation-fallback"]
  ] | all(.[]; .effort == "low" or .effort == "medium" or .effort == "high" or .effort == "xhigh" or .effort == "max"))
' "$BACKENDS_FILE" >/dev/null

if rg -n -i '5\.6 luna|gpt-5\.6-luna|sonnet|opus' "$ROOT_DIR/AGENTS.md" "$ROOT_DIR/CLAUDE.md"; then
    printf 'FAIL: AGENTS.md and CLAUDE.md must reference backends.json instead of model names\n' >&2
    exit 1
fi

printf 'Worker backend contract passed\n'
