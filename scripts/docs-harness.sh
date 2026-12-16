#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

specs="$(awk '/^active_specs:/ { active=1; next } /^[^[:space:]]/ { active=0 } active && /^[[:space:]]+- / { sub(/^[[:space:]]*- /, ""); print }' .agent-os/standards/index.yml)"
active_count="$(printf '%s\n' "$specs" | sed '/^$/d' | wc -l | tr -d ' ')"
test "$active_count" -le 2 || { echo "At most two active specs are allowed; found $active_count"; exit 1; }
test -f .agent-os/product/spec-backlog.md

for spec in $specs; do
  for file in requirements.md acceptance-criteria.md test-scenarios.md traceability.md api-spec.md ui-spec.md plan.md; do
    test -f "$spec/$file" || { echo "Missing active spec document: $spec/$file"; exit 1; }
  done
  for check in 'REQ:requirements.md' 'AC:acceptance-criteria.md' 'TC:test-scenarios.md'; do
    grep -Eq "${check%%:*}-[0-9]{2}" "$spec/${check#*:}" || {
      echo "Missing ${check%%:*} IDs: $spec/${check#*:}"
      exit 1
    }
  done
  grep -Eq 'REQ-[0-9]{2}.*AC-[0-9]{2}.*TC-[0-9]{2}' "$spec/traceability.md" || {
    echo "Missing traceability mapping: $spec/traceability.md"
    exit 1
  }
  temp_dir="$(mktemp -d)"
  trap 'rm -rf "$temp_dir"' EXIT
  grep -oE 'REQ-[0-9]{2}' "$spec/requirements.md" | sort -u > "$temp_dir/reqs"
  grep -oE 'AC-[0-9]{2}' "$spec/acceptance-criteria.md" | sort -u > "$temp_dir/acs"
  grep -oE 'TC-[0-9]{2}' "$spec/test-scenarios.md" | sort -u > "$temp_dir/tcs"
  grep -oE 'REQ-[0-9]{2}' "$spec/traceability.md" | sort -u > "$temp_dir/mapped-reqs"
  grep -oE 'AC-[0-9]{2}' "$spec/traceability.md" | sort -u > "$temp_dir/mapped-acs"
  grep -oE 'TC-[0-9]{2}' "$spec/traceability.md" | sort -u > "$temp_dir/mapped-tcs"
  diff -u "$temp_dir/reqs" "$temp_dir/mapped-reqs"
  diff -u "$temp_dir/acs" "$temp_dir/mapped-acs"
  diff -u "$temp_dir/tcs" "$temp_dir/mapped-tcs"
  awk -F'|' '/REQ-[0-9]{2}/ {
    req = $2; ac = $3; tc = $4; doc = $5
    gsub(/[`[:space:]]/, "", req); gsub(/[`[:space:]]/, "", ac)
    gsub(/[`[:space:]]/, "", tc); gsub(/[`[:space:]]/, "", doc)
    if ($0 !~ /^[[:blank:]]*[|]/ || req !~ /REQ-[0-9]{2}/ || ac !~ /AC-[0-9]{2}/ || tc !~ /TC-[0-9]{2}/ || doc !~ /[.]md$/) {
      print "Invalid traceability row: " $0
      exit 1
    }
  }' "$spec/traceability.md"
  rm -rf "$temp_dir"
  trap - EXIT
done

if [ "${1:-}" = --specs-only ]; then
  echo "Active spec documents passed"
  exit 0
fi

while IFS= read -r path; do
  test -e "$path" || { echo "Missing indexed document: $path"; exit 1; }
done < <(grep -E '^[[:space:]]+- ' .agent-os/standards/index.yml | sed 's/^[[:space:]]*- //')

python3 scripts/check-ai-readiness.py
./scripts/pr-feedback-detector-test.sh
./scripts/notify-needs-human-test.sh
./scripts/backends-contract-test.sh
./scripts/pr-contract-test-test.sh
./scripts/publish-codex-branch-test.sh
./scripts/create-codex-worktree-test.sh
./scripts/sync-main-checkout-test.sh
python3 scripts/autonomous_spec_loop.py validate

legacy_pattern='gemini-api-key|API Key 설정|API Key 입력|GeminiService|AI_SERVICE_ERROR|INVALID_API_KEY|tests\.md|testing\.md|jdsnack-agent-os-main\.zip'
if grep -R --exclude-dir=node_modules --exclude-dir=build --exclude-dir=.gradle -n -E "$legacy_pattern" AGENTS.md README.md .agent-os docs backend frontend; then
  echo "Legacy MVP reference found. Keep phase 1 no-key docs clean."
  exit 1
fi

loop_output="$(mktemp)"
trap 'rm -f "$loop_output"' EXIT
if ./scripts/autonomous-spec-loop-test.sh >"$loop_output" 2>&1; then
  cat "$loop_output"
else
  cat "$loop_output" >&2
  # #418: the WSL profile fixture leaked the real Windows cmd.exe. Only this
  # fixture diagnostic after the other checks passed is an environment warning.
  if [ "${1:-}" = --worker ] && command -v wslpath >/dev/null && command -v powershell.exe >/dev/null &&
    [ "$(tail -n 1 "$loop_output")" = 'windows_profile_dir must fail without cmd.exe or a profile path' ]; then
    echo 'docs harness: Windows profile fixture failure (#418)' >&2
    exit 75
  fi
  exit 1
fi

echo "Docs harness passed"
