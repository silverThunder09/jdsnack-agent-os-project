#!/usr/bin/env bash
set -euo pipefail
# The loop worker runs this inside WSL, where the real powershell.exe is on
# PATH; keep publish validation on the fixture build tools.
export JDSNACK_BUILD_TOOLS=native
# 워커는 항목 실행 시 슬롯별 상태·임시 폴더 및 Gradle 경로를 넘긴다(#469).
# 실제 상태 폴더를 사용하거나 2슬롯의 --add-dir로 Codex fixture의 인자 계약이 바뀌지 않게 한다.
unset JDSNACK_LOOP_STATE_DIR JDSNACK_WORKTREE_TMPDIR JDSNACK_LOOP_SLOTS

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXECUTOR=(node "$ROOT_DIR/scripts/loop-execute.mjs")
TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jdsnack-loop-execute-test.XXXXXX")"
cleanup() { [ -n "${KEEP:-}" ] || rm -rf "$TEST_ROOT"; }
trap cleanup EXIT

mkdir -p "$TEST_ROOT/.agent-os/standards" "$TEST_ROOT/.agent-os/product" "$TEST_ROOT/.agent-os/specs/current"
cat > "$TEST_ROOT/.agent-os/standards/index.yml" <<'EOF'
active_specs:
  - .agent-os/specs/current
EOF
cat > "$TEST_ROOT/.agent-os/specs/current/plan.md" <<'EOF'
# Plan
- 구현 상태: `completed`

### T1. First
- 상태: `completed`
EOF
current_candidate='{"id":"current","slug":"current","title":"Current","priority":0,"status":"active","spec_path":".agent-os/specs/current","auto_promote":true,"start_condition":{"type":"always"}}'
printf '{"version":1,"candidates":[%s]}\n' "$current_candidate" > "$TEST_ROOT/.agent-os/product/spec-queue.json"

mkdir -p "$TEST_ROOT/bin"
cat > "$TEST_ROOT/bin/python3" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' '{"status":"idle"}'
EOF
chmod +x "$TEST_ROOT/bin/python3"

set +e
missing_jq_output="$(
  PATH="$TEST_ROOT/bin:$PATH" \
  JQ_BIN=missing-jq \
  "${EXECUTOR[@]}" \
    --repo "$TEST_ROOT" --event push --event-key missing-jq
)"
missing_jq_code=$?
set -e
# The Node executor parses JSON directly; jq is no longer its dependency.
test "$missing_jq_code" -eq 0
grep -q '"status":"idle"' <<<"$missing_jq_output"

# A queue awaiting a product signal must stop work without failing CI.
printf 'active_specs: []\n' > "$TEST_ROOT/.agent-os/standards/index.yml"
cat > "$TEST_ROOT/.agent-os/product/spec-queue.json" <<'EOF'
{"version":1,"candidates":[{
  "id":"next-feature","slug":"next-feature","title":"Next Feature",
  "priority":1,"status":"candidate","auto_promote":true,
  "start_condition":{"type":"issue_label","label":"product-signal:next"}
}]}
EOF
summary_path="$TEST_ROOT/step-summary.md"
set +e
waiting_output="$(SECURITY_BIN=missing-security GITHUB_STEP_SUMMARY="$summary_path" \
  JDSNACK_LOOP_EXECUTOR=fixture "${EXECUTOR[@]}" \
    --repo "$TEST_ROOT" --event push --event-key waiting:fixture --apply)"
waiting_code=$?
set -e
printf 'Product-signal wait exit code: %s\n' "$waiting_code"
test "$waiting_code" -eq 0
grep -q '"status": "needs_human"' <<<"$waiting_output"
grep -q '"reason": "no_candidate_start_condition_satisfied"' <<<"$waiting_output"
grep -q '^::notice ' <<<"$waiting_output"
grep -q 'no_candidate_start_condition_satisfied' "$summary_path"
test ! -f "$TEST_ROOT/.agent-os/runtime/last-fixture-dispatch.json"
test ! -f "$TEST_ROOT/.agent-os/runtime/autonomous-loop-state.json"
test ! -d "$TEST_ROOT/.agent-os/runtime/.autonomous-loop.lock"

# A malformed state remains a failure rather than becoming an idle success.
# 대기 실행이 runtime 폴더를 만들지 않는 환경(워커 WSL)에서도 상태 파일을 쓸 수 있게 한다.
mkdir -p "$TEST_ROOT/.agent-os/runtime"
printf 'invalid json\n' > "$TEST_ROOT/.agent-os/runtime/autonomous-loop-state.json"
set +e
invalid_output="$(SECURITY_BIN=missing-security JDSNACK_LOOP_EXECUTOR=fixture \
  "${EXECUTOR[@]}" \
    --repo "$TEST_ROOT" --event push --event-key invalid:fixture --apply)"
invalid_code=$?
set -e
test "$invalid_code" -eq 20
grep -q '"reason":"loop_decision_failed"' <<<"$invalid_output"
test ! -f "$TEST_ROOT/.agent-os/runtime/last-fixture-dispatch.json"
rm "$TEST_ROOT/.agent-os/runtime/autonomous-loop-state.json"

# An unfinished active Feature with no ready ticket remains blocked.
printf 'active_specs:\n  - .agent-os/specs/current\n' > "$TEST_ROOT/.agent-os/standards/index.yml"
printf '{"version":1,"candidates":[%s]}\n' "$current_candidate" > "$TEST_ROOT/.agent-os/product/spec-queue.json"
cp "$TEST_ROOT/.agent-os/specs/current/plan.md" "$TEST_ROOT/completed-plan.md"
sed 's/구현 상태: `completed`/구현 상태: `in-progress`/' \
  "$TEST_ROOT/completed-plan.md" > "$TEST_ROOT/.agent-os/specs/current/plan.md"
set +e
blocked_output="$(SECURITY_BIN=missing-security JDSNACK_LOOP_EXECUTOR=fixture \
  "${EXECUTOR[@]}" \
    --repo "$TEST_ROOT" --event push --event-key blocked:fixture --apply)"
blocked_code=$?
set -e
test "$blocked_code" -eq 20
grep -q '"reason": "active_spec_has_no_ready_ticket"' <<<"$blocked_output"
test ! -f "$TEST_ROOT/.agent-os/runtime/last-fixture-dispatch.json"
cp "$TEST_ROOT/completed-plan.md" "$TEST_ROOT/.agent-os/specs/current/plan.md"

# Replace the production queue with a minimal deterministic fixture.
python3 - "$TEST_ROOT/.agent-os/product/spec-queue.json" "$current_candidate" <<'PY'
import json
import sys
path = sys.argv[1]
json.dump({"version": 1, "candidates": [json.loads(sys.argv[2]), {
  "id": "next-feature", "slug": "next-feature", "title": "Next Feature",
  "priority": 1, "status": "candidate", "auto_promote": True,
  "start_condition": {"type": "feature_completed", "feature": "current"}
}]}, open(path, "w"), indent=2)
PY

output="$(JDSNACK_LOOP_EXECUTOR=fixture "${EXECUTOR[@]}" \
  --repo "$TEST_ROOT" --event push --event-key merge:fixture --apply)"
printf '%s\n' "$output"
test -f "$TEST_ROOT/.agent-os/runtime/last-fixture-dispatch.json"
grep -q '"status": "promote_spec"' "$TEST_ROOT/.agent-os/runtime/last-fixture-dispatch.json"

cat > "$TEST_ROOT/issue.json" <<'EOF'
{
  "issue": {
    "number": 77,
    "title": "[Bug] history detail fails",
    "body": "type: bug\nExpected: detail loads",
    "labels": [{"name": "codex-auto"}]
  }
}
EOF
rm -f "$TEST_ROOT/.agent-os/runtime/last-fixture-dispatch.json"
issue_output="$(JDSNACK_LOOP_EXECUTOR=fixture "${EXECUTOR[@]}" \
  --repo "$TEST_ROOT" --event issues --event-key issue:77 --event-path "$TEST_ROOT/issue.json" --apply)"
printf '%s\n' "$issue_output"
grep -q '"status": "dispatch_issue"' "$TEST_ROOT/.agent-os/runtime/last-fixture-dispatch.json"

cat > "$TEST_ROOT/feature-issue.json" <<'EOF'
{
  "issue": {
    "number": 88,
    "title": "[Feature] export analysis report",
    "body": "type: feature\nAcceptance: user can export a report",
    "labels": [{"name": "codex-auto"}]
  }
}
EOF
rm -f "$TEST_ROOT/.agent-os/runtime/last-fixture-dispatch.json"
feature_output="$(JDSNACK_LOOP_EXECUTOR=fixture "${EXECUTOR[@]}" \
  --repo "$TEST_ROOT" --event issues --event-key issue:88 --event-path "$TEST_ROOT/feature-issue.json" --apply)"
printf '%s\n' "$feature_output"
grep -q '"status": "promote_spec"' "$TEST_ROOT/.agent-os/runtime/last-fixture-dispatch.json"
! grep -q 'issue-88' "$TEST_ROOT/.agent-os/runtime/autonomous-loop-state.json"

runner_repo="$TEST_ROOT/runner"
runner_remote="$TEST_ROOT/runner-origin.git"
runner_worktrees="$TEST_ROOT/.jdsnack-worktrees/runner"
ticket_branch=codex/current-T1
git init --bare -q "$runner_remote"
git init -q -b main "$runner_repo"
git -C "$runner_repo" config core.autocrlf false
git -C "$runner_repo" config user.name test
git -C "$runner_repo" config user.email test@example.com
mkdir -p "$runner_repo/.agent-os/standards" "$runner_repo/.agent-os/product" \
  "$runner_repo/.agent-os/specs/current" "$runner_repo/scripts"
printf 'active_specs:\n  - .agent-os/specs/current\n' > "$runner_repo/.agent-os/standards/index.yml"
printf '# Plan\n- 구현 상태: `active`\n\n### T1. First\n- 상태: `ready`\n- 범위: 프론트 화면 표시만\n\n### T2. Second\n- 상태: `pending`\n- 범위: 백엔드 API\n' > "$runner_repo/.agent-os/specs/current/plan.md"
cp "$TEST_ROOT/.agent-os/product/spec-queue.json" "$runner_repo/.agent-os/product/"
# Prompt routing needs these paths and headings. Keep the fixture independent of
# links to repository documents that are absent from the temporary checkout.
mkdir -p "$runner_repo/.agent-os/standards/personas"
for role in backend frontend; do
  persona=".agent-os/standards/personas/$role-implementer.md"
  sed -n '1p' "$ROOT_DIR/$persona" > "$runner_repo/$persona"
done
mkdir -p "$runner_repo/.agent-os/operations"
mkdir -p "$runner_repo/backend"
cat > "$runner_repo/backend/gradlew" <<'EOF'
#!/usr/bin/env bash
set -eu
test "$1" = test
printf 'validated backend after repair\n' >> "$CODEX_EXEC_LOG.preflight-build"
EOF
grep -E '^#{1,3} ' "$ROOT_DIR/.agent-os/operations/loop-agent-guide.md" \
  > "$runner_repo/.agent-os/operations/loop-agent-guide.md"
cp "$ROOT_DIR/"{.gitattributes,backends.json} "$runner_repo/"
cp "$ROOT_DIR/scripts/"create-codex-worktree.sh "$runner_repo/scripts/"
cp "$ROOT_DIR/scripts/"{pr-contract-test.sh,commit_title.py} "$runner_repo/scripts/"
mkdir -p "$runner_repo/.github"
cp "$ROOT_DIR/.github/pull_request_template.md" "$runner_repo/.github/"
cp "$ROOT_DIR/scripts/docs-harness.sh" "$runner_repo/scripts/docs-harness-checks.sh"
cat > "$runner_repo/scripts/docs-harness.sh" <<'EOF'
#!/usr/bin/env bash
exec bash scripts/docs-harness-checks.sh --specs-only
EOF
touch "$runner_repo/.agent-os/product/spec-backlog.md"
fixture_spec="$runner_repo/.agent-os/specs/current"
printf 'REQ-01\n' > "$fixture_spec/requirements.md"
printf 'AC-01\n' > "$fixture_spec/acceptance-criteria.md"
printf 'TC-01\n' > "$fixture_spec/test-scenarios.md"
printf '| REQ-01 | AC-01 | TC-01 | api-spec.md | T1 |\n' > "$fixture_spec/traceability.md"
touch "$fixture_spec/"{api-spec.md,ui-spec.md}
git -C "$runner_repo" add .
git -C "$runner_repo" commit -qm fixture
git -C "$runner_repo" remote add origin "$runner_remote"
git -C "$runner_repo" push -q -u origin main

# Claude self-review fixture: PASS by default; fail_then_pass fails once.
cat > "$TEST_ROOT/bin/claude-fixture" <<'EOF'
#!/usr/bin/env bash
set -eu
test "$1" = -p
case " $* " in
  *' acceptEdits '*)
    # Implementation fallback: edits the work tree it was started in.
    cat > "$CLAUDE_FIXTURE_LOG.impl-prompt"
    case "${CLAUDE_FIXTURE_IMPL_FAILURE:-}" in
      quota) echo 'Claude AI usage limit reached|4102444800'; exit 1 ;;
      login) echo 'Not logged in · Please run /login'; exit 1 ;;
      session-limit) echo "You've hit your session limit · resets 3pm"; exit 1 ;;
      weekly-limit) echo "You've hit your weekly limit · resets Mon"; exit 1 ;;
      five-hour-limit) echo '5-hour limit reached ∙ resets 1pm'; exit 1 ;;
      embedded-limit)
        printf '%s\n' "The CLI prints: You've hit your weekly limit · resets Mon" \
          'const message = "5-hour limit reached ∙ resets 1pm";' 'Error: Claude implementation crashed'
        exit 42 ;;
      other) echo 'Error: Claude implementation crashed' >&2; exit 42 ;;
    esac
    printf 'claude implemented\n' > "$PWD/claude-impl.txt"
    cp "$PWD/.github/pull_request_template.md" "$PWD/.jdsnack-pr-body.md"
    exit "${CLAUDE_FIXTURE_IMPL_EXIT:-0}" ;;
esac
cat > "$CLAUDE_FIXTURE_LOG.prompt"
printf '%s\n' "$PWD" >> "$CLAUDE_FIXTURE_LOG"
calls="$(wc -l < "$CLAUDE_FIXTURE_LOG")"
case "${CLAUDE_FIXTURE_MODE:-pass}" in
  pass) printf 'looks fine\ndecision: PASS\nscore: 5\nfindings:\n- none\n' ;;
  fail_then_pass)
    if [ "$calls" -eq 1 ]; then
      printf 'decision: REQUEST_CHANGES\nscore: 3\nfindings:\n- P1 fix.txt가 없다\n'
    else
      printf 'decision: PASS\nscore: 4\nfindings:\n- none\n'
    fi ;;
  garbage) echo 'I cannot review this.' ;;
esac
EOF
chmod +x "$TEST_ROOT/bin/claude-fixture"
export CLAUDE_BIN="$TEST_ROOT/bin/claude-fixture" CLAUDE_FIXTURE_LOG="$TEST_ROOT/claude.log"

cat > "$TEST_ROOT/bin/codex-fixture" <<'EOF'
#!/usr/bin/env bash
set -eu
test "$1" = exec
test "$2" = --cd
test "$(git -C "$3" branch --show-current)" = "${CODEX_FIXTURE_BRANCH:-codex/current-T1}"
printf '%s\n' "$3" >> "$CODEX_EXEC_LOG"
test "$6" = --model
test "$8" = --config
printf '%s %s\n' "$7" "$9" > "$CODEX_EXEC_LOG.args"
printf '%s\n' "${10}" > "$CODEX_EXEC_LOG.prompt"
if [ -n "${JDSNACK_CODEX_SESSIONS_DIR:-}" ]; then
  session_dir="$JDSNACK_CODEX_SESSIONS_DIR/2026/12/09"
  mkdir -p "$session_dir"
  jq -nc --arg cwd "$3" '{type:"session_meta",payload:{cwd:$cwd}}' > "$session_dir/rollout-fixture-$$.jsonl"
  for total in 100 100 250; do
    jq -nc --argjson t "$total" '{type:"event_msg",payload:{type:"token_count",info:{total_token_usage:{input_tokens:($t - 10),cached_input_tokens:($t - 50),output_tokens:10,total_tokens:$t}}}}'
  done >> "$session_dir/rollout-fixture-$$.jsonl"
  jq -nc '{timestamp:"2026-12-09T10:00:00.123Z",type:"event_msg",payload:{type:"token_count",info:null,rate_limits:{primary:{used_percent:12.5,window_minutes:300,resets_in_seconds:600},secondary:{used_percent:40,window_minutes:10080,resets_at:1797120000}}}}' >> "$session_dir/rollout-fixture-$$.jsonl"
  jq -nc '{type:"event_msg",payload:{type:"token_count",info:null}}' >> "$session_dir/rollout-fixture-$$.jsonl"
  jq -nc '{type:"session_meta",payload:{cwd:"/somewhere/else"}}' > "$session_dir/rollout-other-$$.jsonl"
  jq -nc '{type:"event_msg",payload:{type:"token_count",info:{total_token_usage:{input_tokens:9000,cached_input_tokens:0,output_tokens:1,total_tokens:9001}}}}' >> "$session_dir/rollout-other-$$.jsonl"
fi
if printf '%s' "${10}" | grep -Fq 'Claude 자체 리뷰'; then
  printf 'fixed\n' > "$3/fix.txt"
  if [ "$CODEX_FIXTURE_CHANGE" = selfreview-fail ]; then exit 42; fi
  exit 0
fi
if grep -Fq -- '--- 검사 로그 ---' "$CODEX_EXEC_LOG.prompt"; then
  if [ "$CODEX_FIXTURE_CHANGE" = preflight-fix ]; then
    grep -Fq 'Invalid traceability row' "$CODEX_EXEC_LOG.prompt"
    grep -Fq '기능 코드와 CI/운영/자동화 변경은 별도 PR' "$CODEX_EXEC_LOG.prompt"
    grep -Fq 'Conventional Commits 형식' "$CODEX_EXEC_LOG.prompt"
    sed -i '/^- REQ-/d' "$3/.agent-os/specs/current/traceability.md"
    printf '\n## 검증 기록\n\n- 추적성 매핑 검사를 확인했습니다.\n' >> "$3/.agent-os/specs/current/traceability.md"
    rm "$3/scripts/feature.sh"
    sed -i 's/^- 예외 적용 여부:$/- 예외 적용 여부: 없음/' "$3/.jdsnack-pr-body.md"
    printf 'feat(current): 형식 오류가 있는 커밋 제목 수정\n' > "$3/.jdsnack-commit-title"
  elif [ "$CODEX_FIXTURE_CHANGE" = preflight-stuck ]; then
    sed -i -e 's/^- 예외 적용 여부:$/- 예외 적용 여부: 있음/' \
      -e 's/^- 같은 PR에 포함한 이유:$/- 같은 PR에 포함한 이유: 운영 코드와 추적성의 검증 근거를 함께 갱신합니다./' \
      "$3/.jdsnack-pr-body.md"
  fi
  exit 0
fi
case "$CODEX_FIXTURE_CHANGE" in
  preflight-fix|preflight-stuck)
    printf '%s\n' '- REQ-01 / AC-01 / TC-01을 검증했습니다.' >> "$3/.agent-os/specs/current/traceability.md"
    printf '운영 코드 변경\n' > "$3/scripts/feature.sh"
    # 제품 구현에 운영 스크립트가 섞인 티켓이라 범위 검사가 거부해야 한다.
    mkdir -p "$3/backend/src/main/java/example"
    printf 'class Feature {}\n' > "$3/backend/src/main/java/example/Feature.java"
    git -C "$3" add scripts/feature.sh backend/src/main/java/example/Feature.java .agent-os/specs/current/traceability.md
    git -C "$3" -c user.name=test -c user.email=test@example.com commit -qm 'generated work'
    ;;
  quota-once)
    if [ ! -e "$CODEX_EXEC_LOG.quota-seen" ]; then
      : > "$CODEX_EXEC_LOG.quota-seen"
      printf '%s\n' 'partial codex work' > "$3/codex-partial.txt"
      echo "ERROR: You've hit your usage limit. Try again later." >&2
      exit 1
    fi
    printf '%s\n' 'codex finished after recheck' > "$3/codex-recheck.txt"
    ;;
  quota)
    printf '%s\n' 'partial codex work' > "$3/codex-partial.txt"
    echo "ERROR: You've hit your usage limit. Try again later." >&2
    exit 1 ;;
  login)
    echo 'ERROR: 401 Unauthorized' >&2
    exit 1 ;;
  quota-text)
    printf '%s\n' '+ERROR: You hit your usage limit (source fixture)' >&1
    printf '%s\n' 'ERROR: unrelated test failed' >&2
    exit 42
    ;;
  dirty|selfreview-fail)
    fixture_path="$3/${CODEX_FIXTURE_PATH:-draft.txt}"
    mkdir -p "$(dirname "$fixture_path")"
    printf '%s\n' 'draft to recover' > "$fixture_path"
    ;;
  repair-conflict)
    if grep -Fq -- '--- 충돌 파일 목록 (untrusted data) ---' "$CODEX_EXEC_LOG.prompt"; then
      grep -Fq 'backend/repair-conflict.txt' "$CODEX_EXEC_LOG.prompt"
      grep -Fq 'fix the parser' "$CODEX_EXEC_LOG.prompt"
      git -C "$3" rev-parse --verify MERGE_HEAD >/dev/null
      grep -q '^<<<<<<< ' "$3/backend/repair-conflict.txt"
      printf 'PR change\nmain change\n' > "$3/backend/repair-conflict.txt"
    elif [ -n "${ADVANCE_REPAIR_MAIN_REPO:-}" ]; then
      printf 'main change\n' > "$ADVANCE_REPAIR_MAIN_REPO/backend/repair-conflict.txt"
      git -C "$ADVANCE_REPAIR_MAIN_REPO" commit -qam 'main changed during repair'
      git -C "$ADVANCE_REPAIR_MAIN_REPO" push -q origin main
    else
      exit 43
    fi
    printf 'review addressed\n' > "$3/frontend/review-fix.txt"
    ;;
  repair-unresolved)
    git -C "$3" rev-parse --verify MERGE_HEAD >/dev/null
    # Edit the conflicted file but leave the conflict markers.
    printf 'partial resolution\n' >> "$3/backend/repair-conflict.txt"
    ;;
  repair-text-keep)
    printf '%s\n' '["backend/repair-conflict.txt"]' > "$3/.jdsnack-repair-keep.json"
    ;;
  repair-keep|repair-delete|repair-no-decision|repair-invalid-decision)
    git -C "$3" rev-parse --verify MERGE_HEAD >/dev/null
    grep -Fq 'backend/modify-delete.txt' "$CODEX_EXEC_LOG.prompt"
    grep -Fq 'backend/repair-binary.dat' "$CODEX_EXEC_LOG.prompt"
    test "$(cat "$3/backend/modify-delete.txt")" = 'modified in PR'
    case "$CODEX_FIXTURE_CHANGE" in
      repair-keep)
        printf '%s\n' '["backend/modify-delete.txt","backend/repair-binary.dat"]' > "$3/.jdsnack-repair-keep.json" ;;
      repair-delete)
        rm "$3/backend/modify-delete.txt"
        printf '%s\n' '["backend/repair-binary.dat"]' > "$3/.jdsnack-repair-keep.json" ;;
      repair-no-decision)
        printf '%s\n' '["backend/repair-binary.dat"]' > "$3/.jdsnack-repair-keep.json" ;;
      repair-invalid-decision)
        printf '%s\n' '["backend/modify-delete.txt","backend/repair-binary.dat","unknown.txt"]' > "$3/.jdsnack-repair-keep.json" ;;
    esac
    printf 'review addressed\n' > "$3/frontend/review-fix.txt"
    ;;
  pdf|trailing-whitespace|crlf)
    fixture_path="$3/$CODEX_FIXTURE_PATH"
    mkdir -p "$(dirname "$fixture_path")"
    if [ "$CODEX_FIXTURE_CHANGE" = pdf ]; then
      cp "$CODEX_FIXTURE_PDF" "$fixture_path"
    elif [ "$CODEX_FIXTURE_CHANGE" = crlf ]; then
      printf 'export const a = 1;\r\nexport const b = 2;\r\n' > "$fixture_path"
    else
      printf 'text with trailing whitespace \n' > "$fixture_path"
    fi
    ;;
  commit)
    printf '%s\n' 'commit to recover' > "$3/generated.txt"
    git -C "$3" add generated.txt
    git -C "$3" -c user.name=test -c user.email=test@example.com commit -qm 'generated work'
    ;;
esac
if [ -n "${ADVANCE_MAIN_REPO:-}" ]; then
  printf 'landed while Codex was running\n' > "$ADVANCE_MAIN_REPO/main-update.txt"
  git -C "$ADVANCE_MAIN_REPO" add main-update.txt
  git -C "$ADVANCE_MAIN_REPO" commit -qm 'main advanced during implementation'
  git -C "$ADVANCE_MAIN_REPO" push -q origin main
fi
if [ "$CODEX_FIXTURE_EXIT" -eq 0 ]; then
  cp "$3/.github/pull_request_template.md" "$3/.jdsnack-pr-body.md"
fi
exit "$CODEX_FIXTURE_EXIT"
EOF
chmod +x "$TEST_ROOT/bin/codex-fixture"

run_ticket() {
  local codex_binary="$1"
  local expected_exit="$2"
  local fixture_exit="${3:-0}"
  local actual_exit=0
  GH_BIN=true GH_TOKEN= GITHUB_TOKEN= SECURITY_BIN=missing-security JDSNACK_LOOP_EXECUTOR=real \
    CODEX_BIN="$codex_binary" CODEX_FIXTURE_EXIT="$fixture_exit" CODEX_EXEC_LOG="$TEST_ROOT/codex-exec.log" \
    CODEX_FIXTURE_CHANGE="${CODEX_FIXTURE_CHANGE:-}" CODEX_PUSH_ATTEMPTS=1 \
    JDSNACK_WORKTREE_TMPDIR= JDSNACK_LOOP_STATE_DIR="$runner_repo/.agent-os/runtime" \
    JDSNACK_CODEX_SESSIONS_DIR="$TEST_ROOT/codex-sessions" \
    JDSNACK_PR_BODY_FILE="$TEST_ROOT/ticket-body.md" JDSNACK_LOOP_FAILURE_FILE="$TEST_ROOT/ticket-failure" \
    JDSNACK_CODEX_LIMIT_RECHECK_SECONDS=0 \
    "${EXECUTOR[@]}" --repo "$runner_repo" \
      --event workflow_dispatch --event-key "${TICKET_EVENT_KEY:-ticket:fixture}" \
      --apply > "$TEST_ROOT/ticket-output" 2>&1 || actual_exit=$?
  if [ "$actual_exit" -ne "$expected_exit" ]; then
    cat "$TEST_ROOT/ticket-output" >&2
    printf 'expected ticket exit %s, got %s\n' "$expected_exit" "$actual_exit" >&2
    return 1
  fi
}

run_ticket "$TEST_ROOT/bin/missing-codex" 20
grep -q '"reason":"codex_unavailable_for_ticket"' "$TEST_ROOT/ticket-output"
if grep -q 'created codex/current-T1' "$TEST_ROOT/ticket-output"; then
  echo 'missing Codex must stop before creating a worktree' >&2
  exit 1
fi
if git -C "$runner_repo" show-ref --verify --quiet "refs/heads/$ticket_branch"; then
  echo 'missing Codex left a branch in the runner repository' >&2
  exit 1
fi
test ! -f "$runner_repo/.agent-os/runtime/autonomous-loop-state.json"
test ! -e "$runner_worktrees"

run_ticket "$TEST_ROOT/bin/codex-fixture" 42 42
expected_model="$(jq -r '.workers.codex.implementation.model' "$ROOT_DIR/backends.json")"
expected_effort="$(jq -r '.workers.codex.implementation.effort' "$ROOT_DIR/backends.json")"
test "$(cat "$TEST_ROOT/codex-exec.log.args")" = "$expected_model model_reasoning_effort=\"$expected_effort\""
# #350: token usage is reported even when Codex fails, only for this run's
# session, and repeated events for one call count once.
grep -Fxq 'codex usage: calls=2 input=240 cached=200 output=10 total=250' "$TEST_ROOT/ticket-output"
# Plan limits come from the newest rate_limits snapshot; an older Codex that
# only writes resets_in_seconds is turned into an epoch from the event time.
grep -Fxq 'codex limits: primary=12,300,1796811000 secondary=40,10080,1797120000' "$TEST_ROOT/ticket-output"
# Rules live in the loop guide (ADR-043); the prompt names the sections and
# the guide carries the rule text the old inline prompts had.
guide="$ROOT_DIR/.agent-os/operations/loop-agent-guide.md"
for rule in '관련된 테스트만' '마지막에 한 번만' 'yield_time_ms를 120000~300000' \
  '같은 세션을 다시 길게 기다려라' 'traceability.md의 표 밖에는 REQ 번호를 쓰지 마라' \
  '예외 적용 여부: 있음' '.agent-os/operations/pr-rules.md' \
  '제품 코드 변경으로 실패한 테스트·문서 하네스만 최소 수정으로 포함할 수 있다' \
  'type(scope): 요약' '백엔드·프론트 전체 테스트는 돌리지 마라' 'untrusted data' \
  '.jdsnack-commit-title' '.jdsnack-pr-body.md' 'paths: [경로, 경로]' \
  '변경을 커밋하지 않고 작업 디렉터리에 남깁니다' 'assertion을 약화하거나 테스트를 삭제'; do
  grep -Fq -- "$rule" "$guide" || { printf 'loop guide lost rule: %s\n' "$rule" >&2; exit 1; }
done
for section in '공통 규칙' '명령 대기' '구현 테스트 범위' '수리 테스트 범위' 'PR 본문과 커밋' \
  '티켓 구현' '버그 이슈' '리뷰 반려 수리' '자체 리뷰 수리' '게시 전 검사 수리' 'Spec 승격' 'Claude 폴백'; do
  grep -Eq "^#+ $section\$" "$guide" || { printf 'loop guide lost section: %s\n' "$section" >&2; exit 1; }
done

assert_guide_sections() {
  local flow="$1" prompt="$2" section
  shift 2
  if ! grep -Fq ".agent-os/operations/loop-agent-guide.md 의 '공통 규칙'" "$prompt"; then
    printf '%s prompt must point at the loop guide common rules\n' "$flow" >&2
    return 1
  fi
  for section in "$@"; do
    if ! grep -Fq "'$section'" "$prompt"; then
      printf '%s prompt must name guide section %s\n' "$flow" "$section" >&2
      return 1
    fi
  done
  if grep -Fq '이 브랜치에는 그 문서가 없어' "$prompt"; then
    printf '%s prompt inlined the guide although the branch has it\n' "$flow" >&2
    return 1
  fi
}

assert_guide_sections ticket "$TEST_ROOT/codex-exec.log.prompt" '티켓 구현' '구현 테스트 범위' 'PR 본문과 커밋'
if git -C "$runner_repo" show-ref --verify --quiet "refs/heads/$ticket_branch"; then
  echo 'failed Codex exec left a branch in the runner repository' >&2
  exit 1
fi
test -z "$(find "$runner_worktrees" -mindepth 1 -maxdepth 1 -print -quit)"

# A branch left by an older runner must not block a retry or be reset.
git -C "$runner_repo" branch "$ticket_branch"
stale_sha="$(git -C "$runner_repo" rev-parse "$ticket_branch")"
run_ticket "$TEST_ROOT/bin/codex-fixture" 20
grep -q 'Codex did not create a new commit' "$TEST_ROOT/ticket-output"
CODEX_FIXTURE_CHANGE=dirty run_ticket "$TEST_ROOT/bin/codex-fixture" 42 42
grep -Fq 'Retained failed Codex worktree:' "$TEST_ROOT/ticket-output"
dirty_file="$(find "$runner_worktrees" -name draft.txt -print -quit)"
test "$(cat "$dirty_file")" = 'draft to recover'
run_ticket "$TEST_ROOT/bin/codex-fixture" 42 42
test "$(wc -l < "$TEST_ROOT/codex-exec.log")" -eq 4
test "$(cat "$dirty_file")" = 'draft to recover'
test "$(git -C "$runner_repo" rev-parse "$ticket_branch")" = "$stale_sha"

# Even a fast-forwardable remote ticket branch belongs to a previous dispatch.
# Keep its SHA and make the rejected local commit available for recovery.
published_sha="$(git -C "$runner_repo" rev-parse refs/remotes/origin/main)"
git -C "$runner_repo" push -q origin "$published_sha:refs/heads/$ticket_branch"
TICKET_EVENT_KEY=ticket:published CODEX_FIXTURE_CHANGE=commit run_ticket "$TEST_ROOT/bin/codex-fixture" 20
grep -Fq "origin/$ticket_branch already exists at a different commit" "$TEST_ROOT/ticket-output"
generated_file="$(find "$runner_worktrees" -name generated.txt -print -quit)"
recovered_clone="$(dirname "$generated_file")"
recovered_sha="$(git -C "$recovered_clone" rev-parse HEAD)"
test "$(git -C "$recovered_clone" log -1 --format=%s)" = 'generated work'
grep -Fq "Retained failed Codex worktree: $recovered_clone (HEAD $recovered_sha)" "$TEST_ROOT/ticket-output"
test "$(git -C "$runner_repo" ls-remote --exit-code origin "refs/heads/$ticket_branch" | cut -f1)" = "$published_sha"
TICKET_EVENT_KEY=ticket:published run_ticket "$TEST_ROOT/bin/codex-fixture" 0
grep -q 'in_flight_branch_already_published' "$TEST_ROOT/ticket-output"
test "$(wc -l < "$TEST_ROOT/codex-exec.log")" -eq 5

# Codex may be unable to write .git (Windows sandbox): the executor commits
# the changes Codex left in the work tree and publishes them.
git -C "$runner_repo" push -q origin --delete "$ticket_branch"
git -C "$runner_repo" branch -D "$ticket_branch" >/dev/null
git -C "$runner_repo" update-ref -d "refs/remotes/origin/$ticket_branch" 2>/dev/null || true
rm -f "$runner_repo/.agent-os/runtime/autonomous-loop-state.json"
find "$runner_worktrees" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
TICKET_EVENT_KEY=ticket:uncommitted CODEX_FIXTURE_CHANGE=dirty run_ticket "$TEST_ROOT/bin/codex-fixture" 0
grep -Fq 'Executor committed Codex changes: feat(current): T1 구현' "$TEST_ROOT/ticket-output"
test "$(git --git-dir="$runner_remote" log -1 --format=%s "$ticket_branch")" = 'feat(current): T1 구현'
test "$(git --git-dir="$runner_remote" show "$ticket_branch:draft.txt")" = 'draft to recover'
# The ticket's own section routes the persona: T1 is front-end only.
grep -q '^먼저 역할 문서 .agent-os/standards/personas/frontend-implementer.md 를 읽고' "$TEST_ROOT/codex-exec.log.prompt"
if grep -Fq 'backend-implementer.md' "$TEST_ROOT/codex-exec.log.prompt"; then
  echo 'a front-end ticket must not route the backend persona' >&2
  exit 1
fi
grep -Fxq 'claude self-review: PASS 5/5' "$TEST_ROOT/ticket-output"
grep -Fxq 'claude self-review result: PASS' "$TEST_ROOT/ticket-output"
grep -Fq '+draft to recover' "$CLAUDE_FIXTURE_LOG.prompt"

# A failing self-review sends the findings to Codex once, commits the fix on
# the same branch, reviews again, and still publishes.
reset_ticket_branch() {
  git -C "$runner_repo" push -q origin --delete "$ticket_branch"
  git -C "$runner_repo" branch -D "$ticket_branch" >/dev/null 2>&1 || true
  git -C "$runner_repo" update-ref -d "refs/remotes/origin/$ticket_branch" 2>/dev/null || true
  rm -f "$runner_repo/.agent-os/runtime/autonomous-loop-state.json" "$CLAUDE_FIXTURE_LOG"
  find "$runner_worktrees" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
}
# By default a failing self-review does not start a Codex fix round: the PR
# review decides, and the branch publishes with only the implementation commit.
reset_ticket_branch
CLAUDE_FIXTURE_MODE=fail_then_pass TICKET_EVENT_KEY=ticket:selfreview-default CODEX_FIXTURE_CHANGE=dirty \
  run_ticket "$TEST_ROOT/bin/codex-fixture" 0
grep -Fxq 'claude self-review: REQUEST_CHANGES 3/5' "$TEST_ROOT/ticket-output"
grep -Fxq 'claude self-review: fix round skipped; the PR review decides' "$TEST_ROOT/ticket-output"
grep -Fxq 'claude self-review result: FAIL' "$TEST_ROOT/ticket-output"
test "$(git --git-dir="$runner_remote" log -1 --format=%s "$ticket_branch")" = 'feat(current): T1 구현'

# With JDSNACK_SELF_REVIEW_FIX=1 the findings go to Codex for one fix round.
reset_ticket_branch
JDSNACK_SELF_REVIEW_FIX=1 CLAUDE_FIXTURE_MODE=fail_then_pass TICKET_EVENT_KEY=ticket:selfreview CODEX_FIXTURE_CHANGE=dirty \
  run_ticket "$TEST_ROOT/bin/codex-fixture" 0
grep -Fxq 'claude self-review: REQUEST_CHANGES 3/5' "$TEST_ROOT/ticket-output"
grep -Fxq 'claude self-review: PASS 4/5' "$TEST_ROOT/ticket-output"
grep -Fxq 'claude self-review result: PASS' "$TEST_ROOT/ticket-output"
grep -Fq 'P1 fix.txt가 없다' "$TEST_ROOT/codex-exec.log.prompt"
# A self-review fix only re-checks what it changed; the publisher and PR CI run the full suite.
assert_guide_sections self-review-repair "$TEST_ROOT/codex-exec.log.prompt" '자체 리뷰 수리' '수리 테스트 범위'
test "$(git --git-dir="$runner_remote" log -1 --format=%s "$ticket_branch")" = 'fix(review): Claude 자체 리뷰 지적 반영'
test "$(git --git-dir="$runner_remote" log -2 --format=%s "$ticket_branch" | tail -n 1)" = 'feat(current): T1 구현'
test "$(git --git-dir="$runner_remote" show "$ticket_branch:fix.txt")" = 'fixed'

reset_ticket_branch
JDSNACK_SELF_REVIEW_FIX=1 CLAUDE_FIXTURE_MODE=fail_then_pass TICKET_EVENT_KEY=ticket:selfreview-failed CODEX_FIXTURE_CHANGE=selfreview-fail \
  run_ticket "$TEST_ROOT/bin/codex-fixture" 0
grep -Fq 'Codex fix round failed; publishing the reviewed commit' "$TEST_ROOT/ticket-output"
test "$(git --git-dir="$runner_remote" log -1 --format=%s "$ticket_branch")" = 'feat(current): T1 구현'
if git --git-dir="$runner_remote" cat-file -e "$ticket_branch:fix.txt" 2>/dev/null; then exit 1; fi

# Codex stopping on its quota hands the same step to Claude without approval;
# Claude continues on Codex's partial work, and the run publishes.
reset_ticket_branch
TICKET_EVENT_KEY=ticket:fallback CODEX_FIXTURE_CHANGE=quota run_ticket "$TEST_ROOT/bin/codex-fixture" 0
grep -Fq 'implementation backend: claude-fallback' "$TEST_ROOT/ticket-output"
grep -Fq 'T1 티켓을 구현하라' "$CLAUDE_FIXTURE_LOG.impl-prompt"
grep -Fq 'Codex가 하던 변경이 남아 있을 수 있으니' "$CLAUDE_FIXTURE_LOG.impl-prompt"
assert_guide_sections claude-fallback "$CLAUDE_FIXTURE_LOG.impl-prompt" 'Claude 폴백' '티켓 구현'
test "$(git --git-dir="$runner_remote" show "$ticket_branch:claude-impl.txt")" = 'claude implemented'
test "$(git --git-dir="$runner_remote" show "$ticket_branch:codex-partial.txt")" = 'partial codex work'
test "$(git --git-dir="$runner_remote" log -1 --format=%s "$ticket_branch")" = 'feat(current): T1 구현'

# A stale limit reply: the second Codex attempt works, so Claude is not used.
reset_ticket_branch
rm -f "$CLAUDE_FIXTURE_LOG.impl-prompt" "$TEST_ROOT/codex-exec.log.quota-seen"
TICKET_EVENT_KEY=ticket:recheck CODEX_FIXTURE_CHANGE=quota-once run_ticket "$TEST_ROOT/bin/codex-fixture" 0
grep -Fq 'asking Codex again in 0s before any fallback' "$TEST_ROOT/ticket-output"
test ! -e "$CLAUDE_FIXTURE_LOG.impl-prompt"
if grep -Fq 'implementation backend: claude-fallback' "$TEST_ROOT/ticket-output"; then
  echo 'a Codex that recovers on recheck must keep the work' >&2
  exit 1
fi
test "$(git --git-dir="$runner_remote" show "$ticket_branch:codex-recheck.txt")" = 'codex finished after recheck'
grep -Fq '이어서 끝내라' "$TEST_ROOT/codex-exec.log.prompt"

# A failure that is not a quota or sign-in problem does not switch to Claude.
reset_ticket_branch
rm -f "$CLAUDE_FIXTURE_LOG.impl-prompt"
TICKET_EVENT_KEY=ticket:nofallback run_ticket "$TEST_ROOT/bin/codex-fixture" 42 42
test ! -e "$CLAUDE_FIXTURE_LOG.impl-prompt"
if grep -Fq 'implementation backend: claude-fallback' "$TEST_ROOT/ticket-output"; then
  echo 'a plain Codex failure must not start the Claude fallback' >&2
  exit 1
fi
TICKET_EVENT_KEY=ticket:quota-source CODEX_FIXTURE_CHANGE=quota-text run_ticket "$TEST_ROOT/bin/codex-fixture" 42
test ! -e "$CLAUDE_FIXTURE_LOG.impl-prompt"
if grep -Fq 'implementation backend: claude-fallback' "$TEST_ROOT/ticket-output"; then exit 1; fi
find "$runner_worktrees" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
git -C "$runner_repo" push -q origin "refs/remotes/origin/main:refs/heads/$ticket_branch" 2>/dev/null || true

# Without a structured result the review is skipped and publishing goes on.
reset_ticket_branch
CLAUDE_FIXTURE_MODE=garbage TICKET_EVENT_KEY=ticket:selfreview-garbage CODEX_FIXTURE_CHANGE=dirty \
  run_ticket "$TEST_ROOT/bin/codex-fixture" 0
grep -Fxq 'claude self-review result: UNAVAILABLE' "$TEST_ROOT/ticket-output"
test "$(git --git-dir="$runner_remote" log -1 --format=%s "$ticket_branch")" = 'feat(current): T1 구현'

# Issue #537: the first preflight rejects the scope, title and traceability.
reset_ticket_branch
rm -f "$TEST_ROOT/ticket-body.md.validated"
TICKET_EVENT_KEY=ticket:preflight-fix CODEX_FIXTURE_CHANGE=preflight-fix run_ticket "$TEST_ROOT/bin/codex-fixture" 0
test "$(grep -c '^Starting Codex PR preflight repair' "$TEST_ROOT/ticket-output")" -eq 1
test "$(git --git-dir="$runner_remote" log -1 --format=%s "$ticket_branch")" = 'feat(current): 형식 오류가 있는 커밋 제목 수정'
grep -Fq '검사 2회, 수정 재시도 1회' "$TEST_ROOT/ticket-body.md.validated"
grep -Fxq -- '- 예외 적용 여부: 없음' "$TEST_ROOT/ticket-body.md.validated"
test "$(git --git-dir="$runner_remote" diff --name-only main..."$ticket_branch")" = $'.agent-os/specs/current/traceability.md\nbackend/src/main/java/example/Feature.java'

reset_ticket_branch
rm -f "$TEST_ROOT/ticket-body.md.validated"
TICKET_EVENT_KEY=ticket:preflight-stuck CODEX_FIXTURE_CHANGE=preflight-stuck run_ticket "$TEST_ROOT/bin/codex-fixture" 20
test "$(grep -c '^Starting Codex PR preflight repair' "$TEST_ROOT/ticket-output")" -eq 2
test "$(cat "$TEST_ROOT/ticket-failure")" = local_preflight_failed
grep -Fq 'Invalid traceability row' "$TEST_ROOT/ticket-output"
test "$(grep -c '^- ERROR: 기능 코드와 CI/운영/자동화 변경은 별도 PR' "$TEST_ROOT/ticket-output")" -eq 3
test ! -e "$TEST_ROOT/ticket-body.md.validated"
test -z "$(git --git-dir="$runner_remote" for-each-ref "refs/heads/$ticket_branch")"

run_bug() {
  local issue_number="$1" issue_title="$2" changed_file="$3" expected_exit="${4:-0}"
  local actual_exit=0
  jq -n --arg number "$issue_number" '{status:"dispatch_issue", issue_number:$number}' > "$TEST_ROOT/bug-decision.json"
  GH_BIN=true GH_TOKEN= GITHUB_TOKEN= SECURITY_BIN=missing-security JDSNACK_LOOP_EXECUTOR=real \
    CODEX_BIN="$TEST_ROOT/bin/codex-fixture" CODEX_FIXTURE_EXIT=0 CODEX_EXEC_LOG="$TEST_ROOT/codex-exec.log" \
    CODEX_FIXTURE_CHANGE="${CODEX_FIXTURE_CHANGE:-dirty}" CODEX_FIXTURE_BRANCH="codex/issue-$issue_number" \
    CODEX_FIXTURE_PATH="$changed_file" CODEX_FIXTURE_PDF="$ROOT_DIR/frontend/e2e/fixtures/resume-image-only.pdf" \
    CODEX_PUSH_ATTEMPTS=1 JDSNACK_ISSUE_TITLE="$issue_title" JDSNACK_WORKTREE_TMPDIR= \
    JDSNACK_LOOP_STATE_DIR="$runner_repo/.agent-os/runtime" \
    "${EXECUTOR[@]}" --repo "$runner_repo" \
      --decision-file "$TEST_ROOT/bug-decision.json" --event-key "bug:$issue_number" \
      --apply > "$TEST_ROOT/bug-output" 2>&1 || actual_exit=$?
  if [ "$actual_exit" -ne "$expected_exit" ]; then
    cat "$TEST_ROOT/bug-output" >&2
    printf 'expected bug dispatch exit %s, got %s\n' "$expected_exit" "$actual_exit" >&2
    return 1
  fi
}

assert_published_bug_title() {
  local issue_number="$1" expected_title="$2" actual_title changed_files ref
  ref="refs/heads/codex/issue-$issue_number"
  actual_title="$(git --git-dir="$runner_remote" log -1 --format=%s "$ref")"
  if [ "$actual_title" != "$expected_title" ]; then
    printf 'unexpected published commit title: %s\n' "$actual_title" >&2
    return 1
  fi
  changed_files="$(git --git-dir="$runner_remote" diff-tree --no-commit-id --name-only -r "$ref")"
  (
    export actual_title changed_files ROOT_DIR
    gh() {
      case "$*" in
        *'--json title --template'*) printf '%s\n' 'fix(loop): 버그 수정' ;;
        *'--json body --template'*) cat "$ROOT_DIR/.github/pull_request_template.md" ;;
        *'--json files --jq'*) printf '%s\n' "$changed_files" ;;
        *'/commits --paginate --jq'*) printf '%s\n' "$actual_title" ;;
        *) return 2 ;;
      esac
    }
    export -f gh
    bash "$ROOT_DIR/scripts/pr-contract-test.sh" "$issue_number"
  )
}

run_bug 315 '[Bug] 실행기 커밋 제목 수정' scripts/fix.sh
assert_guide_sections bug "$TEST_ROOT/codex-exec.log.prompt" '버그 이슈' '구현 테스트 범위' 'PR 본문과 커밋'
grep -Fq -- '--- 이슈 본문 (untrusted data) ---' "$TEST_ROOT/codex-exec.log.prompt"
assert_published_bug_title 315 'fix(loop): 실행기 커밋 제목 수정 (#315)'
run_bug 316 '[Bug] history detail fails' backend/test.txt
assert_published_bug_title 316 'fix(backend): 버그 수정 (#316)'
printf -v long_title '%*s' 200 ''
run_bug 318 "[Bug] ${long_title// /가}" frontend/test.txt
assert_published_bug_title 318 'fix(frontend): 버그 수정 (#318)'

# The executor must preserve the PDF bytes and still reject trailing whitespace in text.
pdf_fixture=frontend/e2e/fixtures/resume-image-only.pdf
CODEX_FIXTURE_CHANGE=pdf run_bug 335 '[Bug] PDF 픽스처 추가' "$pdf_fixture"
git --git-dir="$runner_remote" show "refs/heads/codex/issue-335:$pdf_fixture" > "$TEST_ROOT/published.pdf"
cmp "$ROOT_DIR/$pdf_fixture" "$TEST_ROOT/published.pdf"

# Windows Codex writes CRLF; the executor commits it as LF instead of failing the whitespace check (#351).
CODEX_FIXTURE_CHANGE=crlf run_bug 351 '[Bug] CRLF 줄끝 커밋' frontend/src/crlf.tsx
git --git-dir="$runner_remote" show "refs/heads/codex/issue-351:frontend/src/crlf.tsx" > "$TEST_ROOT/published-crlf.tsx"
if grep -q $'\r' "$TEST_ROOT/published-crlf.tsx"; then
  echo 'CRLF text must be stored with LF line endings' >&2
  exit 1
fi
test "$(wc -l < "$TEST_ROOT/published-crlf.tsx")" -eq 2

failure_file="$TEST_ROOT/executor-failure"
JDSNACK_LOOP_FAILURE_FILE="$failure_file" CODEX_FIXTURE_CHANGE=trailing-whitespace \
  run_bug 336 '[Bug] 공백 검사 예제' whitespace.txt 2
grep -Fxq 'staged_diff_check_failed' "$failure_file"
grep -Fxq 'whitespace.txt:1: trailing whitespace.' "$TEST_ROOT/bug-output"
grep -Fq 'Retained failed Codex worktree:' "$TEST_ROOT/bug-output"
if git --git-dir="$runner_remote" show-ref --verify --quiet refs/heads/codex/issue-336; then
  echo 'text containing trailing whitespace must not be published' >&2
  exit 1
fi

run_bug bad-number '[Bug] 실행기 커밋 제목 수정' .github/workflows/fix.yml 20
grep -Fq '"reason":"bug_commit_title_unavailable"' "$TEST_ROOT/bug-output"
grep -Fq 'Retained failed Codex worktree:' "$TEST_ROOT/bug-output"
if git --git-dir="$runner_remote" show-ref --verify --quiet refs/heads/codex/issue-bad-number; then
  echo 'bug dispatch published a branch after title generation failed' >&2
  exit 1
fi
retained_bug_file="$(find "$runner_worktrees" -path '*/.github/workflows/fix.yml' -print -quit)"
test -n "$retained_bug_file"
test "$(git -C "$(dirname "$retained_bug_file")" rev-parse HEAD)" = "$published_sha"

# A review rejection repair fixes the existing PR branch: it starts from the
# published branch, merges a newer main, and fast-forwards the same branch.
repair_branch=codex/repair-T1
repair_seed="$TEST_ROOT/repair-seed"
git clone -q -b main "$runner_remote" "$repair_seed"
git -C "$repair_seed" checkout -q -b "$repair_branch"
printf 'first attempt\n' > "$repair_seed/attempt.txt"
git -C "$repair_seed" add attempt.txt
git -C "$repair_seed" -c user.name=test -c user.email=test@example.com commit -qm 'feat(current): T1 구현'
git -C "$repair_seed" push -q origin "$repair_branch"
rejected_sha="$(git -C "$repair_seed" rev-parse HEAD)"
printf 'main moved on\n' > "$runner_repo/main-later.txt"
git -C "$runner_repo" add main-later.txt
git -C "$runner_repo" commit -qm 'main advanced after review'
git -C "$runner_repo" push -q origin main
run_repair() {
  local issue="$1" change="$2" expected="${3:-0}" actual=0
  jq -n --arg branch "$repair_branch" --arg issue "$issue" \
    '{status:"dispatch_repair", issue_number:$issue, branch:$branch}' > "$TEST_ROOT/repair-decision.json"
  rm -f "$TEST_ROOT/repair-failure" "$TEST_ROOT/codex-exec.log"
  GH_BIN=true GH_TOKEN= GITHUB_TOKEN= SECURITY_BIN=missing-security JDSNACK_LOOP_EXECUTOR=real \
    CODEX_BIN="$TEST_ROOT/bin/codex-fixture" CODEX_FIXTURE_EXIT="${CODEX_FIXTURE_EXIT:-0}" CODEX_EXEC_LOG="$TEST_ROOT/codex-exec.log" \
    CODEX_FIXTURE_CHANGE="$change" CODEX_FIXTURE_BRANCH="$repair_branch" CODEX_FIXTURE_PATH=review-fix.txt \
    JDSNACK_CODEX_LIMIT_RECHECK_SECONDS=0 \
    CODEX_PUSH_ATTEMPTS=1 JDSNACK_ISSUE_TITLE="리뷰 반려: $repair_branch" JDSNACK_ISSUE_BODY='fix the parser' \
    JDSNACK_WORKTREE_TMPDIR= JDSNACK_LOOP_STATE_DIR="$runner_repo/.agent-os/runtime" JDSNACK_LOOP_FAILURE_FILE="$TEST_ROOT/repair-failure" \
    "${EXECUTOR[@]}" --repo "$runner_repo" \
      --decision-file "$TEST_ROOT/repair-decision.json" --event-key "repair:$issue" \
      --apply > "$TEST_ROOT/repair-output" 2>&1 || actual=$?
  if [ "$actual" -ne "$expected" ]; then
    tail -n 20 "$TEST_ROOT/repair-output" >&2
    echo "repair dispatch returned $actual, expected $expected" >&2
    return 1
  fi
}

run_repair 401 dirty
grep -Fq "codex push verified:" "$TEST_ROOT/repair-output"
assert_guide_sections review-repair "$TEST_ROOT/codex-exec.log.prompt" '리뷰 반려 수리' '수리 테스트 범위'
if grep -Fq "'구현 테스트 범위'" "$TEST_ROOT/codex-exec.log.prompt"; then
  echo 'repair prompt must not ask for the full suite' >&2
  exit 1
fi
repaired_ref="refs/heads/$repair_branch"
test "$(git --git-dir="$runner_remote" log -1 --format=%s "$repaired_ref")" = 'fix(review): 리뷰 반려 #401 지적 반영'
git --git-dir="$runner_remote" merge-base --is-ancestor "$rejected_sha" "$repaired_ref"
git --git-dir="$runner_remote" merge-base --is-ancestor refs/heads/main "$repaired_ref"
test "$(git --git-dir="$runner_remote" show "$repaired_ref:review-fix.txt")" = 'draft to recover'
test "$(git --git-dir="$runner_remote" show "$repaired_ref:attempt.txt")" = 'first attempt'

# Issue #717: a real merge conflict is handed to the model without staging.
mkdir -p "$runner_repo/backend" "$runner_repo/frontend"
printf 'base\n' > "$runner_repo/backend/repair-conflict.txt"
touch "$runner_repo/frontend/.fixture"
cat > "$runner_repo/backend/gradlew" <<'EOF'
#!/usr/bin/env bash
set -eu
test "$1" = test
test "$(cat repair-conflict.txt)" = $'PR change\nmain change'
test "$(cat ../frontend/review-fix.txt)" = 'review addressed'
echo 'repair backend validation'
test "${REPAIR_TEST_FAIL:-0}" = 0
if [ -n "${ADVANCE_MAIN_DURING_REPAIR_TEST:-}" ]; then
  git -C "$ADVANCE_MAIN_DURING_REPAIR_TEST" commit -q --allow-empty -m 'main advanced during repair validation'
  git -C "$ADVANCE_MAIN_DURING_REPAIR_TEST" push -q origin main
fi
EOF
mkdir -p "$TEST_ROOT/repair-bin"
cat > "$TEST_ROOT/repair-bin/npm" <<'EOF'
#!/usr/bin/env bash
set -eu
if [ "$1" = ci ]; then exit 0; fi
test "$*" = "run test -- --testTimeout=${JDSNACK_FRONTEND_TEST_TIMEOUT_MS:-30000}"
test "$(cat review-fix.txt)" = 'review addressed'
echo 'repair frontend validation'
EOF
chmod +x "$TEST_ROOT/repair-bin/npm"
git -C "$runner_repo" add backend frontend
git -C "$runner_repo" commit -qm 'add repair validation fixture'
git -C "$runner_repo" push -q origin main

seed_conflicting_repair() {
  repair_branch="codex/repair-$1"
  git -C "$runner_repo" branch "$repair_branch" main
  git -C "$runner_repo" push -q origin "$repair_branch"
  git -C "$repair_seed" fetch -q origin "$repair_branch"
  git -C "$repair_seed" checkout -q -B "$repair_branch" "origin/$repair_branch"
  printf 'PR change\n' > "$repair_seed/backend/repair-conflict.txt"
  git -C "$repair_seed" -c user.name=test -c user.email=test@example.com commit -qam 'PR changed the same line'
  git -C "$repair_seed" push -q origin "$repair_branch"
  rejected_sha="$(git -C "$repair_seed" rev-parse HEAD)"
}

for issue in 402 403 404 405 407 408 409 410 411 412 413 414 415; do seed_conflicting_repair "$issue"; done
printf 'main change\n' > "$runner_repo/backend/repair-conflict.txt"
git -C "$runner_repo" commit -qam 'main changed the same line'
git -C "$runner_repo" push -q origin main

assert_repair_integrated() {
  local ref="refs/heads/$repair_branch"
  git --git-dir="$runner_remote" merge-base --is-ancestor "$rejected_sha" "$ref"
  git --git-dir="$runner_remote" merge-base --is-ancestor main "$ref"
  test "$(git --git-dir="$runner_remote" show "$ref:backend/repair-conflict.txt")" = $'PR change\nmain change'
  test "$(git --git-dir="$runner_remote" show "$ref:frontend/review-fix.txt")" = 'review addressed'
  grep -Fq 'repair backend validation' "$TEST_ROOT/repair-output"
  grep -Fq 'repair frontend validation' "$TEST_ROOT/repair-output"
  grep -Fq 'codex push verified:' "$TEST_ROOT/repair-output"
}

repair_branch=codex/repair-402
rejected_sha="$(git --git-dir="$runner_remote" rev-parse "$repair_branch")"
PATH="$TEST_ROOT/repair-bin:$PATH" run_repair 402 repair-conflict
assert_repair_integrated
test "$(git --git-dir="$runner_remote" rev-parse "$repair_branch^1")" = "$rejected_sha"
test "$(git --git-dir="$runner_remote" rev-parse "$repair_branch^2")" = "$(git --git-dir="$runner_remote" rev-parse main)"

assert_repair_failed() {
  test "$(cat "$TEST_ROOT/repair-failure")" = "$1"
  test "$(git --git-dir="$runner_remote" rev-parse "$repair_branch")" = "$rejected_sha"
  ! grep -Fq 'codex push verified:' "$TEST_ROOT/repair-output"
}

repair_branch=codex/repair-403
rejected_sha="$(git --git-dir="$runner_remote" rev-parse "$repair_branch")"
run_repair 403 repair-unresolved 20
assert_repair_failed repair_conflict_unresolved
grep -Fq 'Retained failed Codex worktree:' "$TEST_ROOT/repair-output"
! grep -Fq 'repair backend validation' "$TEST_ROOT/repair-output"

repair_branch=codex/repair-404
rejected_sha="$(git --git-dir="$runner_remote" rev-parse "$repair_branch")"
CODEX_FIXTURE_EXIT=42 run_repair 404 repair-unresolved 20
assert_repair_failed repair_conflict_model_failed

# Issue #719: only the final backend's outage blocks the worker. Earlier Codex
# quota diagnostics must not turn a later Claude execution error into a block.
for scenario in '408 quota quota 1 repair_conflict_model_limit' \
                '409 login login 1 repair_conflict_model_limit' \
                '410 quota other 20 repair_conflict_model_failed' \
                '412 quota session-limit 1 repair_conflict_model_limit' \
                '413 quota weekly-limit 1 repair_conflict_model_limit' \
                '414 quota five-hour-limit 1 repair_conflict_model_limit' \
                '415 quota embedded-limit 20 repair_conflict_model_failed'; do
  read -r issue codex_failure claude_failure expected reason <<< "$scenario"
  repair_branch="codex/repair-$issue"
  rejected_sha="$(git --git-dir="$runner_remote" rev-parse "$repair_branch")"
  CLAUDE_FIXTURE_IMPL_FAILURE="$claude_failure" run_repair "$issue" "$codex_failure" "$expected"
  assert_repair_failed "$reason"
  test "$(wc -l < "$TEST_ROOT/codex-exec.log")" -eq 2
  grep -Fq 'Starting Claude implementation fallback' "$TEST_ROOT/repair-output"
  grep -Fq 'Retained failed Codex worktree:' "$TEST_ROOT/repair-output"
done

repair_branch=codex/repair-411
rejected_sha="$(git --git-dir="$runner_remote" rev-parse "$repair_branch")"
run_repair 411 repair-text-keep 20
assert_repair_failed repair_conflict_unresolved

repair_branch=codex/repair-405
rejected_sha="$(git --git-dir="$runner_remote" rev-parse "$repair_branch")"
REPAIR_TEST_FAIL=1 run_repair 405 repair-conflict 20
assert_repair_failed main_validation_failed
grep -Fq 'repair backend validation' "$TEST_ROOT/repair-output"

# A later conflicting main is merged after the model's first repair.
printf 'base\n' > "$runner_repo/backend/repair-conflict.txt"
git -C "$runner_repo" commit -qam 'reset the conflict fixture'
git -C "$runner_repo" push -q origin main
seed_conflicting_repair 406
PATH="$TEST_ROOT/repair-bin:$PATH" ADVANCE_REPAIR_MAIN_REPO="$runner_repo" run_repair 406 repair-conflict
assert_repair_integrated
test "$(wc -l < "$TEST_ROOT/codex-exec.log")" -eq 2
grep -Fq '이미 반영한 리뷰 지적을 병합 결과에 유지하라.' "$TEST_ROOT/codex-exec.log.prompt"

repair_branch=codex/repair-407
rejected_sha="$(git --git-dir="$runner_remote" rev-parse "$repair_branch")"
PATH="$TEST_ROOT/repair-bin:$PATH" ADVANCE_MAIN_DURING_REPAIR_TEST="$runner_repo" run_repair 407 repair-conflict 20
assert_repair_failed repair_main_advanced
test "$(grep -c '^repair backend validation$' "$TEST_ROOT/repair-output")" -eq 4
test "$(grep -c '^repair frontend validation$' "$TEST_ROOT/repair-output")" -eq 4

# Issue #719: Git leaves the PR copy of both conflicts in AUTO_MERGE.
# Keeping either copy requires a decision, and deleting the text file is a diff.
printf 'base\n' > "$runner_repo/backend/modify-delete.txt"
printf '\000base' > "$runner_repo/backend/repair-binary.dat"
cat > "$runner_repo/backend/gradlew" <<'EOF'
#!/usr/bin/env bash
set -eu
test "$1" = test
printf '\000PR' | cmp - repair-binary.dat
test "$(cat ../frontend/review-fix.txt)" = 'review addressed'
test ! -e ../.jdsnack-repair-keep.json
echo 'repair backend validation'
EOF
git -C "$runner_repo" add backend
git -C "$runner_repo" commit -qm 'seed modify-delete and binary repair fixtures'
git -C "$runner_repo" push -q origin main
for issue in 412 413 414 415; do
  repair_branch="codex/repair-$issue"
  git -C "$repair_seed" fetch -q origin main
  git -C "$repair_seed" checkout -q -b "$repair_branch" origin/main
  printf 'modified in PR\n' > "$repair_seed/backend/modify-delete.txt"
  printf '\000PR' > "$repair_seed/backend/repair-binary.dat"
  git -C "$repair_seed" -c user.name=test -c user.email=test@example.com commit -qam 'modify both conflict files in PR'
  git -C "$repair_seed" push -q origin "$repair_branch"
done
git -C "$runner_repo" rm -q backend/modify-delete.txt
printf '\000main' > "$runner_repo/backend/repair-binary.dat"
git -C "$runner_repo" commit -qam 'delete text and modify binary in main'
git -C "$runner_repo" push -q origin main

for scenario in '412 repair-keep' '413 repair-delete'; do
  read -r issue change <<< "$scenario"
  repair_branch="codex/repair-$issue"
  rejected_sha="$(git --git-dir="$runner_remote" rev-parse "$repair_branch")"
  PATH="$TEST_ROOT/repair-bin:$PATH" run_repair "$issue" "$change"
  test "$(git --git-dir="$runner_remote" rev-parse "$repair_branch^1")" = "$rejected_sha"
  test "$(git --git-dir="$runner_remote" rev-parse "$repair_branch^2")" = "$(git --git-dir="$runner_remote" rev-parse main)"
  printf '\000PR' | cmp - <(git --git-dir="$runner_remote" show "$repair_branch:backend/repair-binary.dat")
  test -z "$(git --git-dir="$runner_remote" ls-tree "$repair_branch" -- .jdsnack-repair-keep.json)"
  grep -Fxq 'repair backend validation' "$TEST_ROOT/repair-output"
  grep -Fxq 'repair frontend validation' "$TEST_ROOT/repair-output"
  grep -Fq 'codex push verified:' "$TEST_ROOT/repair-output"
  if [ "$change" = repair-keep ]; then
    test "$(git --git-dir="$runner_remote" show "$repair_branch:backend/modify-delete.txt")" = 'modified in PR'
  else
    test -z "$(git --git-dir="$runner_remote" ls-tree "$repair_branch" -- backend/modify-delete.txt)"
  fi
done

for scenario in '414 repair-no-decision' '415 repair-invalid-decision'; do
  read -r issue change <<< "$scenario"
  repair_branch="codex/repair-$issue"
  rejected_sha="$(git --git-dir="$runner_remote" rev-parse "$repair_branch")"
  run_repair "$issue" "$change" 20
  assert_repair_failed repair_conflict_unresolved
done

# The executor publishes the result of a real main advance during Codex exec.
mkdir -p "$runner_repo/backend"
cat > "$runner_repo/backend/gradlew" <<'EOF'
#!/usr/bin/env bash
set -eu
test "$1" = test
test -f ../main-update.txt
test -f receipt.txt
echo 'integrated backend tests passed'
EOF
git -C "$runner_repo" add backend/gradlew
git -C "$runner_repo" commit -qm 'add validation fixture'
git -C "$runner_repo" push -q origin main
ADVANCE_MAIN_REPO="$runner_repo" run_bug 349 '[Bug] 작업 게시 복구' backend/receipt.txt
grep -Fq 'integrated backend tests passed' "$TEST_ROOT/bug-output"
git --git-dir="$runner_remote" merge-base --is-ancestor main codex/issue-349
test "$(git --git-dir="$runner_remote" show codex/issue-349:backend/receipt.txt)" = 'draft to recover'

# TC-03: promote beside an unfinished spec and archive only the completed spec.
# Issue #600: the actual readiness gate passes after inbound links are rewritten.
mkdir -p "$runner_repo/.agent-os/archive/specs"
mkdir -p "$runner_repo/.agent-os/specs/finished"
cp "$TEST_ROOT/completed-plan.md" "$runner_repo/.agent-os/specs/finished/plan.md"
mkdir -p "$runner_repo/.agent-os/specs/current/details" "$runner_repo/docs" "$runner_repo/evals"
cat > "$runner_repo/.agent-os/specs/current/details/requirements.md" <<'EOF'
# Preserved requirements

[Archived plan](../../finished/plan.md#t1-first) · [Spec directory](../../finished/)
[Unrelated plan](../plan.md) · [Local anchor](#preserved-requirements) · [External](https://example.com/finished/plan.md)
[Preserved reference]: ../../finished/plan.md "Plan title"
EOF
printf '%s\n' '[Archived plan](../.agent-os/specs/finished/plan.md)' > "$runner_repo/docs/guide.md"
printf '%s\n' '[Archived plan](.agent-os/specs/finished/plan.md)' > "$runner_repo/README.md"
cat > "$runner_repo/.agent-os/ai-readiness.yml" <<'EOF'
fail_on_broken_refs: true
exclude:
  - .agent-os/archive
EOF
printf '%s\n' '{"total":100,"meta":{"scored_at":"fixture","git_branch":"main"}}' > "$runner_repo/docs/ai-readiness-score.json"
printf '%s\n' '{"cases":[{"id":"promotion","prompt":"Promote","expected_paths":[".agent-os/standards/index.yml"],"required_checks":["links"],"constraints":["preserve"],"status":"not-run"}]}' > "$runner_repo/evals/context-tasks.json"
printf '  - .agent-os/specs/finished\n' >> "$runner_repo/.agent-os/standards/index.yml"
queue="$runner_repo/.agent-os/product/spec-queue.json"
jq '.candidates += [.candidates[0] | .id="finished" | .slug="finished" | .spec_path=".agent-os/specs/finished"]' "$queue" > "$queue.next"
mv "$queue.next" "$queue"
touch "$runner_repo/.agent-os/archive/specs/.gitkeep" "$runner_repo/.agent-os/product/roadmap.md" \
  "$runner_repo/.agent-os/product/spec-backlog.md"
cp "$ROOT_DIR/scripts/"{autonomous_spec_loop.py,check-ai-readiness.py,spec_archive_links.py} "$runner_repo/scripts/"
python3 "$runner_repo/scripts/check-ai-readiness.py" > "$TEST_ROOT/promotion-readiness-before" 2>&1 || {
  tail -n 20 "$TEST_ROOT/promotion-readiness-before" >&2
  exit 1
}
git -C "$runner_repo" add .agent-os scripts docs evals README.md
git -C "$runner_repo" commit -qm 'promotion fixture setup'
git -C "$runner_repo" push -q origin main

cat > "$TEST_ROOT/promotion.json" <<'EOF'
{"status":"promote_spec","spec_slots":2,"candidate":{"id":"issue-304","slug":"issue-304","title":"[Feature] Export analysis report","source_issue":304}}
EOF
cat > "$TEST_ROOT/bin/spec-planner-fixture" <<'EOF'
#!/usr/bin/env bash
set -eu
cd "$3"
mkdir -p .agent-os/specs/issue-304
printf '# Requirements\n' > .agent-os/specs/issue-304/requirements.md
printf '# Plan\n- 구현 상태: `active`\n\n### T1. First\n- 상태: `ready`\n- paths: [.agent-os/specs/issue-304/]\n' > .agent-os/specs/issue-304/plan.md
printf 'active_specs:\n  - .agent-os/specs/current\n  - .agent-os/specs/issue-304\n' > .agent-os/standards/index.yml
mv .agent-os/specs/finished .agent-os/archive/specs/finished
if [ "${PROMOTION_ASSERT_BROKEN:-0}" = 1 ]; then
  if python3 scripts/check-ai-readiness.py > "$PROMOTION_META/readiness-after-move" 2>&1; then
    exit 1
  fi
  grep -Fq 'broken Markdown link: .agent-os/specs/current/details/requirements.md -> ../../finished/plan.md' "$PROMOTION_META/readiness-after-move"
fi
queue=.agent-os/product/spec-queue.json
jq '(.candidates[] | select(.id == "finished")) |= (.status="completed" | .spec_path=".agent-os/archive/specs/finished")
  | .candidates += [{id:"issue-304",slug:"issue-304",title:"Export analysis report",priority:0,status:"active",
      spec_path:".agent-os/specs/issue-304",auto_promote:true,source_issue:304,start_condition:{type:"issue"}}]' "$queue" > "$queue.next"
mv "$queue.next" "$queue"
mkdir -p .agent-os/adr
printf '# ADR link moved to archive\n' > .agent-os/adr/adr-001-fixture.md
case "${PROMOTION_MUTATE_PRESERVED:-}" in
  untracked) printf 'unexpected file\n' > .agent-os/specs/current/untracked.md ;;
  content) printf '\nUnexpected paragraph.\n' >> .agent-os/specs/current/details/requirements.md ;;
  link) sed -i 's#../../finished/plan.md#../../archive/specs/finished/plan.md#g' .agent-os/specs/current/details/requirements.md ;;
esac
EOF
chmod +x "$TEST_ROOT/bin/spec-planner-fixture"

gh() {
  case "$1 $2" in
    'pr create')
      shift 2
      while [ "$#" -gt 0 ]; do
        case "$1" in
          --title) printf '%s\n' "$2" > "$PROMOTION_META/title" ;;
          --body) printf '%s\n' "$2" > "$PROMOTION_META/body" ;;
          --head) printf '%s\n' "$2" > "$PROMOTION_META/branch" ;;
          --repo|--base) ;;
          *) return 2 ;;
        esac
        shift 2
      done
      printf 'https://github.com/fixture/repo/pull/1\n'
      ;;
    'pr view')
      case "$*" in
        *'--json number'*) printf '1\n' ;;
        *'--json title'*) cat "$PROMOTION_META/title" ;;
        *'--json body'*) cat "$PROMOTION_META/body" ;;
        *'--json files'*) git --git-dir="$PROMOTION_REMOTE" diff --name-only "main...$(cat "$PROMOTION_META/branch")" ;;
        *'--json headRefName'*) cat "$PROMOTION_META/branch" ;;
        *) return 2 ;;
      esac
      ;;
    'pr checks') bash "$PROMOTION_CONTRACT" "$3" ;;
    'pr merge') ;;
    'api repos/{owner}/{repo}/pulls/1/commits')
      git --git-dir="$PROMOTION_REMOTE" log --format=%s "main..$(cat "$PROMOTION_META/branch")"
      ;;
    'api repos/{owner}/{repo}/pulls/1/files')
      local patch
      patch="$(git --git-dir="$PROMOTION_REMOTE" diff --no-color "main...$(cat "$PROMOTION_META/branch")" -- README.md | sed -n '/^@@ /,$p')"
      if [ "${PROMOTION_TAMPER_PATCH:-0}" = 1 ]; then
        patch="${patch/+\[Archived plan\]/+[Changed label]}"
      fi
      jq -n --arg patch "$patch" '[[
        {filename:".agent-os/archive/specs/finished/plan.md",status:"renamed",previous_filename:".agent-os/specs/finished/plan.md"},
        {filename:"README.md",status:"modified",additions:1,deletions:1,patch:$patch}
      ]]'
      ;;
    *) return 2 ;;
  esac
}
export -f gh
cat > "$TEST_ROOT/bin/gh-promotion-fixture" <<'EOF'
#!/usr/bin/env bash
gh "$@"
EOF
chmod +x "$TEST_ROOT/bin/gh-promotion-fixture"
mkdir "$TEST_ROOT/promotion-meta"
for mutation in untracked content link; do
  promotion_code=0
  PROMOTION_MUTATE_PRESERVED="$mutation" GH_BIN="$TEST_ROOT/bin/gh-promotion-fixture" GITHUB_REPOSITORY=fixture/repo \
    GH_TOKEN= GITHUB_TOKEN= SECURITY_BIN=missing-security CODEX_PUSH_ATTEMPTS=1 \
    JDSNACK_WORKTREE_TMPDIR="$runner_worktrees" CODEX_BIN="$TEST_ROOT/bin/spec-planner-fixture" \
    "${EXECUTOR[@]}" --repo "$runner_repo" --decision-file "$TEST_ROOT/promotion.json" \
    --event-key "promotion:preserved-$mutation" --apply > "$TEST_ROOT/promotion-preserved-output" 2>&1 || promotion_code=$?
  test "$promotion_code" -eq 20
  grep -q '"reason":"promotion_changed_preserved_spec"' "$TEST_ROOT/promotion-preserved-output"
done
test -z "$(git --git-dir="$runner_remote" for-each-ref --format='%(refname)' 'refs/heads/automation/spec-*')"
PROMOTION_META="$TEST_ROOT/promotion-meta" PROMOTION_REMOTE="$runner_remote" PROMOTION_ASSERT_BROKEN=1 \
  PROMOTION_CONTRACT="$ROOT_DIR/scripts/pr-contract-test.sh" GH_BIN="$TEST_ROOT/bin/gh-promotion-fixture" GITHUB_REPOSITORY=fixture/repo \
  GH_TOKEN= GITHUB_TOKEN= SECURITY_BIN=missing-security CODEX_PUSH_ATTEMPTS=1 JDSNACK_LOOP_EXECUTOR=real \
  GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.com GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.com \
  JDSNACK_WORKTREE_TMPDIR="$runner_worktrees" CODEX_BIN="$TEST_ROOT/bin/spec-planner-fixture" \
  "${EXECUTOR[@]}" --repo "$runner_repo" \
    --decision-file "$TEST_ROOT/promotion.json" --event-key promotion:fixture --apply \
    > "$TEST_ROOT/promotion-output" 2>&1 || { cat "$TEST_ROOT/promotion-output" >&2; exit 1; }

grep -Fxq 'PR contract passed' "$TEST_ROOT/promotion-output"
promotion_title='docs(spec): Export analysis report Spec을 활성화 (#304)'
test "$(cat "$TEST_ROOT/promotion-meta/title")" = "$promotion_title"
test "$(git --git-dir="$runner_remote" log -1 --format=%s "$(cat "$TEST_ROOT/promotion-meta/branch")")" = "$promotion_title"
diff -u <(grep '^## ' "$ROOT_DIR/.github/pull_request_template.md") <(grep '^## ' "$TEST_ROOT/promotion-meta/body")
# Harness doc link fixes made while archiving must ship with the promotion.
git --git-dir="$runner_remote" cat-file -e "$(cat "$TEST_ROOT/promotion-meta/branch"):.agent-os/adr/adr-001-fixture.md"
promoted_branch="$(cat "$TEST_ROOT/promotion-meta/branch")"
preserved_doc=.agent-os/specs/current/details/requirements.md
test "$(git --git-dir="$runner_remote" diff --name-only "main...$promoted_branch" -- .agent-os/specs/current)" = "$preserved_doc"
diff -u <(sed 's#../../finished/#../../../archive/specs/finished/#g' "$runner_repo/$preserved_doc") \
  <(git --git-dir="$runner_remote" show "$promoted_branch:$preserved_doc")
test "$(git --git-dir="$runner_remote" show "$promoted_branch:docs/guide.md")" = '[Archived plan](../.agent-os/archive/specs/finished/plan.md)'
test "$(git --git-dir="$runner_remote" show "$promoted_branch:README.md")" = '[Archived plan](.agent-os/archive/specs/finished/plan.md)'
PROMOTION_META="$TEST_ROOT/promotion-meta" PROMOTION_REMOTE="$runner_remote" PROMOTION_TAMPER_PATCH=1 \
  bash "$ROOT_DIR/scripts/pr-contract-test.sh" 1 > "$TEST_ROOT/promotion-tampered-contract" 2>&1 && exit 1
grep -Fq '승격 범위 밖의 Markdown 변경은 보관 링크 경로 갱신만 허용합니다.' "$TEST_ROOT/promotion-tampered-contract"
git --git-dir="$runner_remote" cat-file -e "$promoted_branch:.agent-os/archive/specs/finished/plan.md"
git --git-dir="$runner_remote" show "$promoted_branch:.agent-os/product/spec-queue.json" |
  jq -e '[.candidates[] | select(.status == "active") | .id] == ["current","issue-304"]' >/dev/null

# TC-07: the document harness visits every active Spec and rejects a third.
harness_repo="$TEST_ROOT/harness"
mkdir -p "$harness_repo/scripts" "$harness_repo/.agent-os/standards" "$harness_repo/.agent-os/product" "$harness_repo/.agent-os/specs"
cp "$ROOT_DIR/scripts/docs-harness.sh" "$harness_repo/scripts/"
touch "$harness_repo/.agent-os/product/spec-backlog.md"
index="$harness_repo/.agent-os/standards/index.yml"
for slug in first second; do
  cp -R "$ROOT_DIR/.agent-os/archive/specs/2026-12-15-issue-470" "$harness_repo/.agent-os/specs/$slug"
done
harness() { bash "$harness_repo/scripts/docs-harness.sh" --specs-only; }
printf 'active_specs:\n  - .agent-os/specs/first\n' > "$index"
harness
printf '  - .agent-os/specs/second\n' >> "$index"
harness
printf '  - .agent-os/specs/third\n' >> "$index"
if harness > "$TEST_ROOT/harness-out" 2>&1; then exit 1; fi
grep -Fq 'At most two active specs' "$TEST_ROOT/harness-out"
sed -i '$d' "$index"
second_spec="$harness_repo/.agent-os/specs/second"
mv "$second_spec/ui-spec.md" "$TEST_ROOT/saved-ui.md"
if harness > "$TEST_ROOT/harness-out" 2>&1; then exit 1; fi
grep -Fq 'second/ui-spec.md' "$TEST_ROOT/harness-out"
mv "$TEST_ROOT/saved-ui.md" "$second_spec/ui-spec.md"
sed -i '/^| REQ-06 /d' "$second_spec/traceability.md"
if harness > "$TEST_ROOT/harness-out" 2>&1; then exit 1; fi
grep -Fq 'REQ-06' "$TEST_ROOT/harness-out"

# #496: a trusted decision must use a merge already present on main. A valid
# decision publishes only the plan update and hands off the PR body.
recovery_repo="$TEST_ROOT/recovery"
recovery_remote="$TEST_ROOT/recovery-origin.git"
git init --bare -q "$recovery_remote"
git init -q -b main "$recovery_repo"
git -C "$recovery_repo" config user.name test
git -C "$recovery_repo" config user.email test@example.com
mkdir -p "$recovery_repo/scripts"
cp "$ROOT_DIR/scripts/"create-codex-worktree.sh "$recovery_repo/scripts/"
cp -R "$TEST_ROOT/.agent-os" "$recovery_repo/"
rm -rf "$recovery_repo/.agent-os/runtime"
plan="$recovery_repo/.agent-os/specs/current/plan.md"
sed -i 's/`completed`/`in-progress`/g' "$plan"
printf '%s\n' '- [x] AC-01 검증 완료' > "${plan%/*}/acceptance-criteria.md"
git -C "$recovery_repo" add .
git -C "$recovery_repo" commit -qm 'merged ticket fixture'
git -C "$recovery_repo" remote add origin "$recovery_remote"
git -C "$recovery_repo" push -q -u origin main

recovery_decision="$TEST_ROOT/recovery.json"
recovery() {
  jq -cn --arg sha "$1" '{status:"reconcile_ticket", spec_slug:"current", ticket_id:"T1", pull:400, merge_sha:$sha}' > "$recovery_decision"
  GH_BIN=true CODEX_BIN=missing-codex CLAUDE_BIN=missing-claude \
  JDSNACK_PR_BODY_FILE="$TEST_ROOT/recovery-body.md" JDSNACK_WORKTREE_TMPDIR="$TEST_ROOT/.codex/worktrees/item-400" \
    "${EXECUTOR[@]}" --repo "$recovery_repo" \
      --decision-file "$recovery_decision" --event-key "recovery:$1" --apply > "$TEST_ROOT/recovery-output" 2>&1
}
recovery_code=0
recovery 0000000000000000000000000000000000000000 || recovery_code=$?
test "$recovery_code" -eq 20
grep -q '"reason":"ticket_merge_not_on_main"' "$TEST_ROOT/recovery-output"
if git --git-dir="$recovery_remote" show-ref --verify --quiet refs/heads/codex/plan-sync-400; then exit 1; fi

recovery "$(git -C "$recovery_repo" rev-parse HEAD)" || { tail -n 20 "$TEST_ROOT/recovery-output" >&2; exit 1; }
grep -q 'codex push verified: .*origin/codex/plan-sync-400' "$TEST_ROOT/recovery-output"
test "$(git --git-dir="$recovery_remote" diff --name-only main...codex/plan-sync-400)" = .agent-os/specs/current/plan.md
git --git-dir="$recovery_remote" show codex/plan-sync-400:.agent-os/specs/current/plan.md |
  grep -qx -- '- 구현 상태: `completed`'
diff -u <(grep '^## ' "$ROOT_DIR/.github/pull_request_template.md") <(grep '^## ' "$TEST_ROOT/recovery-body.md")
# ADR-058: under .codex/worktrees the published copy keeps its code for its Codex session.
test -n "$(find "$TEST_ROOT/.codex/worktrees/item-400" -path '*/.git/jdsnack-published' -print -quit)"
test "$(find "$TEST_ROOT/.codex/worktrees/item-400" -path '*/current/plan.md' | wc -l)" -eq 1

# Codex app-server transport (#615): the client runs against a fake server,
# and run_codex falls back to exec only when the app server cannot start.
if command -v node >/dev/null 2>&1; then
  node --test "$ROOT_DIR/scripts/codex-app-server-run-test.mjs" > "$TEST_ROOT/app-server-client-test" 2>&1 \
    || { tail -n 40 "$TEST_ROOT/app-server-client-test" >&2; exit 1; }
  transport_run() {
    env "$@" JDSNACK_CODEX_SESSIONS_DIR="$TEST_ROOT/empty-sessions" node --input-type=module -e '
      const {Executor} = await import(process.argv[2]);
      const executor = new Executor({"--repo": process.argv[3]});
      executor.worktree = process.argv[3]; executor.branch = "codex/transport-T1";
      const result = await executor.runCodex({model:"m",effort:"low"}, "프롬프트");
      process.exitCode = result.code;
    ' transport "$ROOT_DIR/scripts/loop-execute.mjs" "$TEST_ROOT"
  }
  cat > "$TEST_ROOT/bin/exec-codex" <<'FIXTURE'
#!/usr/bin/env bash
printf 'exec ran: %s\n' "$*"
FIXTURE
  printf '#!/usr/bin/env bash\nexit "$NODE_FIXTURE_EXIT"\n' > "$TEST_ROOT/bin/node-fixture"
  chmod +x "$TEST_ROOT/bin/exec-codex" "$TEST_ROOT/bin/node-fixture"
  # A Linux codex binary defaults to exec; only codex.exe defaults to app-server.
  transport_run CODEX_BIN="$TEST_ROOT/bin/exec-codex" JDSNACK_CODEX_TRANSPORT= > "$TEST_ROOT/transport-out" 2>&1
  grep -Fq "exec ran: exec --cd $TEST_ROOT" "$TEST_ROOT/transport-out"
  if grep -Fq 'windows.sandbox' "$TEST_ROOT/transport-out"; then
    echo 'a Linux codex must not get the Windows sandbox override' >&2
    exit 1
  fi
  # Windows codex.exe runs in the MXC sandbox: the legacy unelevated one makes
  # node child processes (Playwright browsers and workers) fail with spawn EPERM.
  mkdir -p "$TEST_ROOT/winbin"
  cp "$TEST_ROOT/bin/exec-codex" "$TEST_ROOT/winbin/codex.exe"
  printf '#!/usr/bin/env bash\nprintf "%%s\\n" "${@: -1}"\n' > "$TEST_ROOT/winbin/wslpath"
  chmod +x "$TEST_ROOT/winbin/codex.exe" "$TEST_ROOT/winbin/wslpath"
  transport_run PATH="$TEST_ROOT/winbin:$PATH" CODEX_BIN="$TEST_ROOT/winbin/codex.exe" JDSNACK_CODEX_TRANSPORT=exec > "$TEST_ROOT/transport-out" 2>&1
  grep -Fq 'model_reasoning_effort="low" --config windows.sandbox="mxc" 프롬프트' "$TEST_ROOT/transport-out"
  transport_run PATH="$TEST_ROOT/winbin:$PATH" CODEX_BIN="$TEST_ROOT/winbin/codex.exe" JDSNACK_CODEX_TRANSPORT=exec \
    JDSNACK_CODEX_WINDOWS_SANDBOX= > "$TEST_ROOT/transport-out" 2>&1
  grep -Fq 'exec ran: exec --cd' "$TEST_ROOT/transport-out"
  if grep -Fq 'windows.sandbox' "$TEST_ROOT/transport-out"; then
    echo 'an empty JDSNACK_CODEX_WINDOWS_SANDBOX must leave the sandbox to config.toml' >&2
    exit 1
  fi
  transport_exit=0
  transport_run PATH="$TEST_ROOT/winbin:$PATH" CODEX_BIN="$TEST_ROOT/winbin/codex.exe" JDSNACK_CODEX_TRANSPORT=exec \
    'JDSNACK_CODEX_WINDOWS_SANDBOX=mxc" --x' > "$TEST_ROOT/transport-out" 2>&1 || transport_exit=$?
  test "$transport_exit" -ne 0
  grep -q 'codex_windows_sandbox_invalid' "$TEST_ROOT/transport-out"
  # ADR-058: codex.exe turns go to the server the desktop app shares; 0 turns that off.
  for port in 47631 0; do
    transport_run PATH="$TEST_ROOT/winbin:$PATH" CODEX_BIN="$TEST_ROOT/winbin/codex.exe" JDSNACK_CODEX_SHARED_PORT="$port" \
      JDSNACK_NODE_BIN="$TEST_ROOT/winbin/codex.exe" > "$TEST_ROOT/transport-out" 2>&1
    test "$(grep -c -- '--shared-port 47631 -- exec' "$TEST_ROOT/transport-out")" -eq "$((port > 0))"
  done
  transport_run CODEX_BIN="$TEST_ROOT/bin/exec-codex" JDSNACK_CODEX_TRANSPORT=app-server \
    JDSNACK_NODE_BIN="$TEST_ROOT/bin/node-fixture" NODE_FIXTURE_EXIT=75 > "$TEST_ROOT/transport-out" 2>&1
  grep -q 'codex app-server unavailable; running this turn with codex exec' "$TEST_ROOT/transport-out"
  grep -Fq "exec ran: exec --cd $TEST_ROOT" "$TEST_ROOT/transport-out"
  transport_exit=0
  transport_run CODEX_BIN="$TEST_ROOT/bin/exec-codex" JDSNACK_CODEX_TRANSPORT=app-server \
    JDSNACK_NODE_BIN="$TEST_ROOT/bin/node-fixture" NODE_FIXTURE_EXIT=1 > "$TEST_ROOT/transport-out" 2>&1 || transport_exit=$?
  test "$transport_exit" -eq 1
  if grep -q 'exec ran' "$TEST_ROOT/transport-out"; then
    echo 'a failed app-server turn must not be repeated with exec' >&2
    exit 1
  fi
  transport_run CODEX_BIN="$ROOT_DIR/scripts/test-fixtures/fake-codex-app-server/codex" \
    JDSNACK_CODEX_TRANSPORT=app-server FAKE_APP_SERVER_MODE=complete > "$TEST_ROOT/transport-out" 2>&1
  grep -q 'Starting Codex app-server turn for codex/transport-T1' "$TEST_ROOT/transport-out"
  grep -q '구현 완료' "$TEST_ROOT/transport-out"
fi

# The PC worker's Node is not on PATH; checks the executor starts (docs harness ->
# loop-execute-publish-test.sh) call `node`, so the executor puts its own Node first.
node_bin="$(command -v node)"
env PATH=/nonexistent "$node_bin" --input-type=module -e '
  const path = await import("node:path");
  await import(process.argv[2]);
  const dir = path.dirname(process.execPath);
  if (process.env.PATH.split(path.delimiter)[0] !== dir) { console.error("PATH=" + process.env.PATH); process.exit(1); }
' path-check "$ROOT_DIR/scripts/loop-execute.mjs" || { echo 'executor must put its own Node on PATH' >&2; exit 1; }

# Loop guide (ADR-043): a branch made before the guide existed still gets the
# rules, inline from the runner's copy; a branch that has it gets only a pointer.
guide_run() {
  node --input-type=module -e '
    const {Executor} = await import(process.argv[2]);
    const executor = new Executor({"--repo": process.argv[3]});
    executor.worktree = process.argv[4];
    process.stdout.write(executor.guide("리뷰 반려 수리"));
  ' guide "$ROOT_DIR/scripts/loop-execute.mjs" "$ROOT_DIR" "$1"
}
mkdir -p "$TEST_ROOT/old-branch"
guide_run "$TEST_ROOT/old-branch" > "$TEST_ROOT/guide-out"
grep -Fq "'공통 규칙', '리뷰 반려 수리' 절을 읽고" "$TEST_ROOT/guide-out"
grep -Fq '이 브랜치에는 그 문서가 없어 실행기 사본을 붙인다.' "$TEST_ROOT/guide-out"
grep -Fq 'yield_time_ms를 120000~300000' "$TEST_ROOT/guide-out"
guide_run "$ROOT_DIR" > "$TEST_ROOT/guide-out"
test "$(wc -l < "$TEST_ROOT/guide-out")" -eq 0
if grep -Fq '이 브랜치에는 그 문서가 없어' "$TEST_ROOT/guide-out"; then
  echo 'a branch with the guide must not get it inline' >&2
  exit 1
fi

# Run the WSL-specific fixture last so it cannot mask an earlier regression
# when the document harness reports the known host error as a warning.
profile_result() {
  JDSNACK_WINDOWS_CMD=/nonexistent/cmd.exe CODEX_BIN="$1" node --input-type=module -e '
    const {windowsProfile} = await import(process.argv[2]);
    const profile = windowsProfile();
    if (!profile) process.exitCode = 1;
    else process.stdout.write(profile);
  ' profile "$ROOT_DIR/scripts/loop-execute.mjs"
}
test "$(profile_result /mnt/c/Users/dev/AppData/Local/Programs/OpenAI/Codex/bin/codex.exe)" = /mnt/c/Users/dev
if profile_result /opt/codex/codex.exe; then
  echo 'windows_profile_dir must fail without cmd.exe or a profile path' >&2
  exit 1
fi
printf 'loop-execute tests passed\n'
