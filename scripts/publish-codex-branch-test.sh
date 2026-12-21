#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PUBLISH=("$ROOT_DIR/scripts/publish-codex-branch.sh")
if [ "${JDSNACK_TEST_NODE_EXECUTOR:-0}" = 1 ]; then
  PUBLISH=(node "$ROOT_DIR/scripts/loop-execute.mjs" --publish)
fi
TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jdsnack-publish.XXXXXX")"

cleanup() {
    rm -rf "$TEST_ROOT"
}
trap cleanup EXIT HUP INT TERM

assert_eq() {
    local expected="$1"
    local actual="$2"
    local label="$3"
    if [ "$expected" != "$actual" ]; then
        printf 'FAIL: %s (expected %s, got %s)\n' "$label" "$expected" "$actual" >&2
        exit 1
    fi
}

git init --bare -q "$TEST_ROOT/remote.git"
git init -q "$TEST_ROOT/work"
git -C "$TEST_ROOT/work" config user.name test
git -C "$TEST_ROOT/work" config user.email test@example.com
printf 'initial\n' > "$TEST_ROOT/work/state.txt"
git -C "$TEST_ROOT/work" add state.txt
git -C "$TEST_ROOT/work" commit -qm initial
git -C "$TEST_ROOT/work" branch -M codex/example
git -C "$TEST_ROOT/work" remote add origin "$TEST_ROOT/remote.git"
git -C "$TEST_ROOT/work" push -q -u origin codex/example
git -C "$TEST_ROOT/work" push -q origin HEAD:refs/heads/main
base_sha="$(git -C "$TEST_ROOT/work" rev-parse HEAD)"

set +e
no_commit_output="$(CODEX_PUSH_ATTEMPTS=1 "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/example --base-sha "$base_sha" 2>&1)"
no_commit_code=$?
set -e
assert_eq 20 "$no_commit_code" "no commit exit code"
case "$no_commit_output" in
    *"did not create a new commit"*) ;;
    *)
        printf 'FAIL: no commit output (%s)\n' "$no_commit_output" >&2
        exit 1
        ;;
esac

printf 'published change\n' >> "$TEST_ROOT/work/state.txt"
git -C "$TEST_ROOT/work" add state.txt
git -C "$TEST_ROOT/work" commit -qm published
mkdir -p "$TEST_ROOT/hooks"
cat > "$TEST_ROOT/hooks/pre-push" <<'EOF'
#!/bin/sh
while read -r local_ref local_sha remote_ref remote_sha; do
    case "$local_ref" in
        refs/heads/*) ;;
        *) echo "ERROR: branch push requires a local branch ref: $local_ref" >&2; exit 1 ;;
    esac
done
EOF
chmod +x "$TEST_ROOT/hooks/pre-push"
git -C "$TEST_ROOT/work" config core.hooksPath "$TEST_ROOT/hooks"
output="$(CODEX_PUSH_ATTEMPTS=1 CODEX_PUSH_RETRY_DELAY_SECONDS=0 "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/example --base-sha "$base_sha")"
assert_eq 0 "$?" "publish exit code"
case "$output" in
    *"codex push verified"*) ;;
    *)
        printf 'FAIL: publish output (%s)\n' "$output" >&2
        exit 1
        ;;
esac

remote_sha="$(git -C "$TEST_ROOT/work" ls-remote origin refs/heads/codex/example | awk 'NR == 1 { print $1 }')"
local_sha="$(git -C "$TEST_ROOT/work" rev-parse HEAD)"
assert_eq "$local_sha" "$remote_sha" "remote SHA"

git -C "$TEST_ROOT/work" switch -q -c codex/auth
auth_base_sha="$(git -C "$TEST_ROOT/work" rev-parse HEAD)"
printf 'authenticated publish\n' >> "$TEST_ROOT/work/state.txt"
git -C "$TEST_ROOT/work" add state.txt
git -C "$TEST_ROOT/work" commit -qm 'authenticated publish'
git -C "$TEST_ROOT/work" config --local 'http.https://github.com/.extraheader' 'AUTHORIZATION: basic checkout-fixture'
mkdir -p "$TEST_ROOT/bin"
real_git="$(command -v git)"
cat > "$TEST_ROOT/bin/git" <<'EOF'
#!/bin/sh
case "$3" in
    fetch|push|ls-remote)
        printf '%s prompt=%s\n' "$3" "${GIT_TERMINAL_PROMPT-}" >> "$GIT_AUTH_LOG"
        "$GIT_REAL_BIN" "$1" "$2" config --get-all 'http.https://github.com/.extraheader' >> "$GIT_AUTH_LOG"
        ;;
esac
exec "$GIT_REAL_BIN" "$@"
EOF
chmod +x "$TEST_ROOT/bin/git"
auth_log="$TEST_ROOT/git-auth.log"
auth_output="$(PATH="$TEST_ROOT/bin:$PATH" GIT_AUTH_LOG="$auth_log" GIT_REAL_BIN="$real_git" GH_TOKEN=fixture-token CODEX_PUSH_ATTEMPTS=1 CODEX_PUSH_RETRY_DELAY_SECONDS=0 "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/auth --base-sha "$auth_base_sha")"
case "$auth_output" in
    *"codex push verified"*) ;;
    *)
        printf 'FAIL: authenticated publish output (%s)\n' "$auth_output" >&2
        exit 1
        ;;
esac

expected_auth_log="$TEST_ROOT/expected-git-auth.log"
for operation in fetch push ls-remote; do
    printf '%s\n' "$operation prompt=0" 'AUTHORIZATION: basic checkout-fixture' '' 'AUTHORIZATION: basic eC1hY2Nlc3MtdG9rZW46Zml4dHVyZS10b2tlbg=='
done > "$expected_auth_log"
diff -u "$expected_auth_log" "$auth_log"

# The first push creates the ref, but verification loses its connection and the
# next create-only attempt rejects the now-existing ref.
git -C "$TEST_ROOT/work" switch -q -c codex/retry
retry_base_sha="$(git -C "$TEST_ROOT/work" rev-parse HEAD)"
git -C "$TEST_ROOT/work" commit --allow-empty -qm 'publish with retry'
retry_head="$(git -C "$TEST_ROOT/work" rev-parse HEAD)"
mkdir -p "$TEST_ROOT/retry-bin"
cat > "$TEST_ROOT/retry-bin/git" <<'EOF'
#!/bin/sh
case "$3" in
    push|ls-remote)
        printf '%s\n' "$3" >> "$GIT_RETRY_LOG"
        case "$3:$(grep -cx "$3" "$GIT_RETRY_LOG")" in
            ls-remote:1) echo 'fixture: connection lost during verification' >&2; exit 128 ;;
            push:2) echo 'fixture: remote ref already exists' >&2; exit 1 ;;
        esac
        ;;
esac
exec "$GIT_REAL_BIN" "$@"
EOF
chmod +x "$TEST_ROOT/retry-bin/git"
retry_output="$(PATH="$TEST_ROOT/retry-bin:$PATH" GIT_RETRY_LOG="$TEST_ROOT/git-retry.log" \
    GIT_REAL_BIN="$real_git" GH_TOKEN= CODEX_PUSH_ATTEMPTS=2 CODEX_PUSH_RETRY_DELAY_SECONDS=0 \
    "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/retry --base-sha "$retry_base_sha" --create-only)"
assert_eq "codex push verified: $retry_head -> origin/codex/retry" "$retry_output" "create-only retry verification"
assert_eq "$(printf '%s\n' push ls-remote push ls-remote)" "$(cat "$TEST_ROOT/git-retry.log")" "create-only retry operations"

set +e
mismatched_output="$(CODEX_PUSH_ATTEMPTS=1 "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/other 2>&1)"
mismatched_code=$?
set -e
assert_eq 20 "$mismatched_code" "mismatched branch exit code"
case "$mismatched_output" in
    *"worktree branch does not match publish branch"*) ;;
    *) printf 'FAIL: mismatched branch output (%s)\n' "$mismatched_output" >&2; exit 1 ;;
esac
test -z "$(git -C "$TEST_ROOT/work" ls-remote origin refs/heads/codex/other)"

git -C "$TEST_ROOT/work" switch -q -c main
printf 'remote main advanced\n' >> "$TEST_ROOT/work/state.txt"
git -C "$TEST_ROOT/work" add state.txt
git -C "$TEST_ROOT/work" commit -qm 'advance remote main'
git -C "$TEST_ROOT/work" push -q origin main
git -C "$TEST_ROOT/work" switch -q codex/example
printf 'stale feature change\n' >> "$TEST_ROOT/work/state.txt"
git -C "$TEST_ROOT/work" add state.txt
git -C "$TEST_ROOT/work" commit -qm 'stale feature change'

set +e
stale_output="$(CODEX_PUSH_ATTEMPTS=1 "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/example --base-sha "$local_sha" 2>&1)"
stale_code=$?
set -e
assert_eq 20 "$stale_code" "stale base exit code"
case "$stale_output" in
    *"origin/main advanced; rebase the branch before publishing"*) ;;
    *)
        printf 'FAIL: stale base output (%s)\n' "$stale_output" >&2
        exit 1
        ;;
esac

# The loop opts in to merging a main update that does not overlap its work.
git -C "$TEST_ROOT/work" switch -q -c codex/sync-main "$base_sha"
mkdir -p "$TEST_ROOT/work/backend"
cat > "$TEST_ROOT/work/backend/gradlew" <<'EOF'
#!/usr/bin/env bash
set -eu
test "$1" = test
grep -q 'remote main advanced' ../state.txt
test -z "${GH_TOKEN:-}${GITHUB_TOKEN:-}${JDSNACK_LOOP_FAILURE_FILE:-}"
printf '%s\n' validated >> "$VALIDATION_LOG"
test "${FAIL_VALIDATION:-0}" -eq 0
EOF
git -C "$TEST_ROOT/work" add backend/gradlew
git -C "$TEST_ROOT/work" commit -qm 'disjoint ticket change'
ticket_sha="$(git -C "$TEST_ROOT/work" rev-parse HEAD)"
main_sha="$(git -C "$TEST_ROOT/work" rev-parse origin/main)"
export VALIDATION_LOG="$TEST_ROOT/validation.log"
# Native build tools unless a case asks for Windows: the loop worker runs
# these tests inside WSL, where the real powershell.exe is on PATH.
export JDSNACK_BUILD_TOOLS=native
sync_output="$(GH_TOKEN=fixture-token GITHUB_TOKEN=fixture-token CODEX_PUSH_ATTEMPTS=1 \
    "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/sync-main --base-sha "$base_sha" --create-only --sync-main 2>&1)" || {
    printf 'FAIL: clean main update (%s)\n' "$sync_output" >&2
    exit 1
}
assert_eq validated "$(cat "$VALIDATION_LOG")" 'validation ran once against the integrated tree'
synced_sha="$(git -C "$TEST_ROOT/work" rev-parse HEAD)"
git -C "$TEST_ROOT/work" merge-base --is-ancestor "$ticket_sha" "$synced_sha"
git -C "$TEST_ROOT/work" merge-base --is-ancestor "$main_sha" "$synced_sha"
assert_eq "$synced_sha" "$(git -C "$TEST_ROOT/remote.git" rev-parse codex/sync-main)" 'integrated HEAD published'

# A failed validation keeps the integrated commit, and a retry must test it
# again even though origin/main is already an ancestor of that commit.
git -C "$TEST_ROOT/work" switch -q -c codex/revalidate "$ticket_sha"
failure_file="$TEST_ROOT/publish-failure"
validation_code=0
FAIL_VALIDATION=1 JDSNACK_LOOP_FAILURE_FILE="$failure_file" CODEX_PUSH_ATTEMPTS=1 \
    "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/revalidate --create-only --sync-main || validation_code=$?
assert_eq 20 "$validation_code" 'validation failure exit code'
assert_eq main_validation_failed "$(cat "$failure_file")" 'structured validation failure'
retained_sha="$(git -C "$TEST_ROOT/work" rev-parse HEAD)"
git -C "$TEST_ROOT/work" merge-base --is-ancestor "$ticket_sha" "$retained_sha"
git -C "$TEST_ROOT/work" merge-base --is-ancestor "$main_sha" "$retained_sha"
test -z "$(git -C "$TEST_ROOT/work" ls-remote origin refs/heads/codex/revalidate)"
expected_validation_count=4
if [ "${JDSNACK_TEST_NODE_EXECUTOR:-0}" = 1 ]; then
  validation_code=0
  FAIL_VALIDATION=1 CODEX_PUSH_ATTEMPTS=1 \
      "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/revalidate --create-only --sync-main --preflight-attempt 2 || validation_code=$?
  assert_eq 20 "$validation_code" 'preflight repair revalidates current main'
  test -z "$(git -C "$TEST_ROOT/work" ls-remote origin refs/heads/codex/revalidate)"
  expected_validation_count=5
fi
validation_code=0
FAIL_VALIDATION=1 CODEX_PUSH_ATTEMPTS=1 \
    "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/revalidate --create-only --resume || validation_code=$?
assert_eq 20 "$validation_code" 'resume still blocks a failing test'
test -z "$(git -C "$TEST_ROOT/work" ls-remote origin refs/heads/codex/revalidate)"
CODEX_PUSH_ATTEMPTS=1 "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/revalidate --create-only --resume
assert_eq "$retained_sha" "$(git -C "$TEST_ROOT/remote.git" rev-parse codex/revalidate)" 'resume publishes the retained SHA'
assert_eq "$expected_validation_count" "$(wc -l < "$VALIDATION_LOG" | tr -d ' ')" 'tests ran on each publish attempt'

# Advance main again after a successful push to model a lost acknowledgement.
git -C "$TEST_ROOT/work" switch -q main
printf 'newer main edit\n' > "$TEST_ROOT/work/state.txt"
git -C "$TEST_ROOT/work" commit -qam 'edit the shared file'
git -C "$TEST_ROOT/work" push -q origin main
git -C "$TEST_ROOT/work" switch -q codex/revalidate
CODEX_PUSH_ATTEMPTS=1 "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/revalidate --create-only --resume
assert_eq "$retained_sha" "$(git -C "$TEST_ROOT/work" rev-parse HEAD)" 'lost acknowledgement does not merge again'

# A genuine conflict aborts the merge and preserves a clean, retryable clone.
git -C "$TEST_ROOT/work" switch -q -c codex/conflict "$main_sha"
printf 'conflicting ticket edit\n' > "$TEST_ROOT/work/state.txt"
git -C "$TEST_ROOT/work" commit -qam 'edit the same file'
conflict_sha="$(git -C "$TEST_ROOT/work" rev-parse HEAD)"
conflict_code=0
JDSNACK_LOOP_FAILURE_FILE="$failure_file" CODEX_PUSH_ATTEMPTS=1 \
    "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/conflict --create-only --sync-main || conflict_code=$?
assert_eq 20 "$conflict_code" 'merge conflict exit code'
assert_eq main_merge_conflict "$(cat "$failure_file")" 'structured merge conflict'
assert_eq "$conflict_sha" "$(git -C "$TEST_ROOT/work" rev-parse HEAD)" 'conflicting commit preserved'
test -z "$(git -C "$TEST_ROOT/work" status --porcelain)"
test -z "$(git -C "$TEST_ROOT/work" ls-remote origin refs/heads/codex/conflict)"

# On the WSL loop worker, Java and Node live on Windows: validation must run
# the build through Windows PowerShell instead of WSL bash.
mkdir -p "$TEST_ROOT/win-bin"
cat > "$TEST_ROOT/win-bin/wslpath" <<'EOF'
#!/usr/bin/env bash
case "$1" in
    -w) printf 'C:%s\n' "${2##*/work}" | tr '/' '\\' ;;
    -aw) printf '%s\n' "$2" ;;
    *) exit 1 ;;
esac
EOF
cat > "$TEST_ROOT/win-bin/powershell.exe" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$WINDOWS_BUILD_LOG"
exit "${FAKE_WINDOWS_BUILD_EXIT:-0}"
EOF
chmod +x "$TEST_ROOT/win-bin/wslpath" "$TEST_ROOT/win-bin/powershell.exe"
export WINDOWS_BUILD_LOG="$TEST_ROOT/windows-build.log"
validation_runs_before="$(wc -l < "$VALIDATION_LOG" | tr -d ' ')"
git -C "$TEST_ROOT/work" switch -q -c codex/windows-fail "$ticket_sha"
windows_code=0
PATH="$TEST_ROOT/win-bin:$PATH" JDSNACK_BUILD_TOOLS=windows FAKE_WINDOWS_BUILD_EXIT=1 JDSNACK_LOOP_FAILURE_FILE="$failure_file" CODEX_PUSH_ATTEMPTS=1 \
    "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/windows-fail --create-only --sync-main || windows_code=$?
assert_eq 20 "$windows_code" 'failing Windows build blocks publish'
assert_eq main_validation_failed "$(cat "$failure_file")" 'structured Windows validation failure'
test -z "$(git -C "$TEST_ROOT/work" ls-remote origin refs/heads/codex/windows-fail)"
git -C "$TEST_ROOT/work" switch -q -c codex/windows "$ticket_sha"
PATH="$TEST_ROOT/win-bin:$PATH" JDSNACK_BUILD_TOOLS=windows CODEX_PUSH_ATTEMPTS=1 \
    "${PUBLISH[@]}" --worktree "$TEST_ROOT/work" --branch codex/windows --create-only --sync-main
assert_eq "$(git -C "$TEST_ROOT/work" rev-parse HEAD)" "$(git -C "$TEST_ROOT/remote.git" rev-parse codex/windows)" 'Windows-validated HEAD published'
expected_backend_command="-NoProfile -NonInteractive -Command Set-Location -LiteralPath 'C:\backend' -ErrorAction Stop; & .\gradlew.bat --no-daemon test; exit \$LASTEXITCODE"
assert_eq 2 "$(grep -cxF -- "$expected_backend_command" "$WINDOWS_BUILD_LOG")" 'backend tests ran through Windows PowerShell'
assert_eq "$validation_runs_before" "$(wc -l < "$VALIDATION_LOG" | tr -d ' ')" 'WSL bash gradlew not used on Windows'
grep -q '^-NoProfile -NonInteractive -ExecutionPolicy Bypass -File .*/stop-worktree-processes.ps1 -Worktree C:$' "$WINDOWS_BUILD_LOG" \
    || { cat "$WINDOWS_BUILD_LOG" >&2; echo 'leftover work copy processes must be stopped before Windows validation' >&2; exit 1; }

git -C "$TEST_ROOT/work" switch -q main
docs_work="$TEST_ROOT/work"
spec="$docs_work/.agent-os/specs/harness"
mkdir -p "$spec" "$docs_work/"{scripts,.agent-os/standards,.agent-os/product,docs,backend,frontend}
touch "$docs_work/"{README.md,AGENTS.md,.agent-os/product/spec-backlog.md}
printf 'active_specs:\n  - .agent-os/specs/harness\n' > "$docs_work/.agent-os/standards/index.yml"
printf 'REQ-01\n' > "$spec/requirements.md"
printf 'AC-01\n' > "$spec/acceptance-criteria.md"
printf 'TC-01\n' > "$spec/test-scenarios.md"
touch "$spec/"{api-spec.md,ui-spec.md,plan.md}
printf '| REQ-01 | AC-01 | TC-01 | api-spec.md | T1 |\n\n- REQ-01 / AC-01 / TC-01 검증 완료\n' > "$spec/traceability.md"
cp "$ROOT_DIR/scripts/docs-harness.sh" "$docs_work/scripts/"
touch "$docs_work/scripts/"{check-ai-readiness.py,autonomous_spec_loop.py}
for test_script in loop-feedback-detect notify-needs-human backends-contract pr-contract-test publish-codex-branch create-codex-worktree sync-main-checkout; do
    printf '#!/usr/bin/env bash\nexit 0\n' > "$docs_work/scripts/$test_script-test.sh"
    chmod +x "$docs_work/scripts/$test_script-test.sh"
done
cat > "$docs_work/scripts/autonomous-spec-loop-test.sh" <<'EOF'
#!/usr/bin/env bash
if [ "${HARNESS_FIXTURE_FAILURE:-}" = windows ]; then
    echo 'windows_profile_dir must fail without cmd.exe or a profile path' >&2
    exit 1
fi
echo 'unexpected harness regression' >&2
exit 75
EOF
chmod +x "$docs_work/scripts/autonomous-spec-loop-test.sh"
git -C "$docs_work" add scripts README.md AGENTS.md .agent-os/standards/index.yml
git -C "$docs_work" commit -qm 'test(loop): 문서 하네스 대역 준비'
git -C "$docs_work" push -q origin main
git -C "$docs_work" switch -qc codex/docs-preflight
git -C "$docs_work" add -A
git -C "$docs_work" commit -qm 'fix(loop): 게시 전 문서 검증 대역 추가'
body="$TEST_ROOT/preflight-body.md"
cp "$ROOT_DIR/.github/pull_request_template.md" "$body"
publish_docs() {
    JDSNACK_LOOP_FAILURE_FILE="$failure_file" CODEX_PUSH_ATTEMPTS=1 \
        "${PUBLISH[@]}" --worktree "$docs_work" --branch codex/docs-preflight --create-only --sync-main --pr-body-file "$body"
}
docs_code=0
docs_output="$(publish_docs 2>&1)" || docs_code=$?
assert_eq 21 "$docs_code" 'invalid traceability blocks publication on current main'
assert_eq local_preflight_failed "$(cat "$failure_file")" 'structured preflight failure'
grep -Fq 'Invalid traceability row' <<< "$docs_output"
test -z "$(git -C "$docs_work" ls-remote origin refs/heads/codex/docs-preflight)"

sed -i '/^- REQ-/d' "$spec/traceability.md"
git -C "$docs_work" commit -qam 'docs(loop): 추적성 표 밖 요구사항 번호 제거'
docs_code=0
docs_output="$(PATH="$TEST_ROOT/win-bin:$PATH" publish_docs 2>&1)" || docs_code=$?
assert_eq 21 "$docs_code" 'generic harness regression blocks publication on WSL'
grep -Fq 'unexpected harness regression' <<< "$docs_output"
test -z "$(git -C "$docs_work" ls-remote origin refs/heads/codex/docs-preflight)"

ci_docs_code=0
(cd "$docs_work" && HARNESS_FIXTURE_FAILURE=windows PATH="$TEST_ROOT/win-bin:$PATH" bash scripts/docs-harness.sh) \
    > "$TEST_ROOT/ci-docs-output" 2>&1 || ci_docs_code=$?
assert_eq 1 "$ci_docs_code" 'CI docs harness still fails for the known Windows diagnostic'
docs_code=0
docs_output="$(HARNESS_FIXTURE_FAILURE=windows PATH="$TEST_ROOT/win-bin:$PATH" publish_docs 2>&1)" || docs_code=$?
assert_eq 0 "$docs_code" 'known Windows profile failure warns and publishes'
grep -Fq 'warning: docs harness hit the Windows profile fixture issue (#418)' <<< "$docs_output"
grep -Fq '문서 하네스의 Windows 전용 오류는 경고 처리' "$body"
assert_eq "$(git -C "$docs_work" rev-parse HEAD)" "$(git -C "$TEST_ROOT/remote.git" rev-parse codex/docs-preflight)" 'warning still publishes the validated head'

printf 'Codex branch publish tests passed\n'
