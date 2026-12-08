#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

command -v jq >/dev/null 2>&1 || fail 'jq가 필요합니다.'
python_bin="$(command -v python || command -v python3 || true)"
[ -n "$python_bin" ] || fail 'reviewer 렌더링 테스트에 사용할 Python을 찾지 못했습니다.'
"$python_bin" --version >/dev/null 2>&1 || fail 'reviewer 렌더링 테스트에 사용할 Python을 실행할 수 없습니다.'
if command -v pwsh >/dev/null 2>&1; then
  pwsh_bin="$(command -v pwsh)"
elif command -v powershell.exe >/dev/null 2>&1; then
  pwsh_bin="$(command -v powershell.exe)"
else
  fail 'PowerShell이 필요합니다.'
fi

base_ref="${JDSNACK_REVIEW_BASE_REF:-origin/main}"
base_sha="$(git rev-parse --verify "$base_ref^{commit}")"
head_sha="$(git rev-parse HEAD)"
real_git_bin="$(command -v git)"
fake_root="$(mktemp -d)"
fixture_root="$(mktemp -d)"
test_worktree="$fixture_root/test-worktree"
git clone --quiet --no-checkout "$ROOT_DIR" "$test_worktree"
git -C "$test_worktree" checkout -B codex/pre-push-test "$head_sha" >/dev/null
# The real hook requires an explicitly configured executable Git Bash. Configure
# the disposable clone so run_review exercises the hook entry point, not just
# the review script behind it; piped pre-push ref updates must reach that script.
git_bash_path="$(command -v bash)"
[ -n "$git_bash_path" ] || fail 'hook entrypoint 검증에 사용할 Bash를 찾지 못했습니다.'
git -C "$test_worktree" config --local jdsnack.hookBash "$git_bash_path"
# git clone intentionally excludes uncommitted source edits, so include the
# current hook implementation, auth ACL verifier, and reviewer settings in the disposable fixture.
cp "$ROOT_DIR/.githooks/pre-push" "$test_worktree/.githooks/pre-push"
cp "$ROOT_DIR/scripts/pre-push-ai-review.sh" "$test_worktree/scripts/pre-push-ai-review.sh"
cp "$ROOT_DIR/scripts/verify-codex-auth-permissions.ps1" "$test_worktree/scripts/verify-codex-auth-permissions.ps1"
cp "$ROOT_DIR/scripts/trusted-hooks/verify-trusted-hook-bundle-acl.ps1" "$test_worktree/scripts/verify-trusted-hook-bundle-acl.ps1"
cp "$ROOT_DIR/scripts/codex-auth-permissions.ps1" "$test_worktree/scripts/codex-auth-permissions.ps1"
cp "$ROOT_DIR/scripts/review-path-safety.ps1" "$test_worktree/scripts/review-path-safety.ps1"
cp "$ROOT_DIR/backends.json" "$test_worktree/backends.json"
git -C "$test_worktree" add .githooks/pre-push scripts/pre-push-ai-review.sh scripts/verify-codex-auth-permissions.ps1 \
  scripts/verify-trusted-hook-bundle-acl.ps1 scripts/codex-auth-permissions.ps1 scripts/review-path-safety.ps1 backends.json
if ! git -C "$test_worktree" diff --cached --quiet; then
  git -C "$test_worktree" -c user.name=review-test -c user.email=review-test@example.com \
    commit --quiet -m 'test: isolate current pre-push hook fixture'
fi
head_sha="$(git -C "$test_worktree" rev-parse HEAD)"
git -C "$test_worktree" update-ref refs/remotes/origin/main "$base_sha"
fixture_head_sha="$(git -C "$test_worktree" rev-parse HEAD)"
[ "$fixture_head_sha" = "$head_sha" ] || fail '격리 fixture가 현재 HEAD에서 생성되지 않았습니다.'
head_tree="$(git -C "$test_worktree" rev-parse "$head_sha^{tree}")"
non_ff_remote_sha="$(git -C "$test_worktree" -c user.name=review-test -c user.email=review-test@example.com commit-tree "$head_tree" -p "$base_sha" -m 'non-fast-forward pre-push fixture')"
if git -C "$test_worktree" merge-base --is-ancestor "$non_ff_remote_sha" "$head_sha"; then
  fail '격리 fixture의 non-fast-forward remote tip이 push head의 조상이 아닙니다.'
fi
workspace_arg="$test_worktree"
if command -v cygpath >/dev/null 2>&1; then
  workspace_arg="$(cygpath -w "$test_worktree")"
fi
if ! risk_json="$($pwsh_bin -NoProfile -File "$workspace_arg/scripts/review-risk.ps1" -Workspace "$workspace_arg" -BaseSha "$base_sha" -HeadSha "$head_sha")"; then
  fail '위험도 계산기가 fixture의 base/head를 처리하지 못했습니다.'
fi
expected_risk="$(jq -r '.riskBand' <<< "$risk_json")"
expected_score="$(jq -r '.riskScore' <<< "$risk_json")"
expected_labels="$(jq -r '.reviewLabels | join(", ")' <<< "$risk_json")"
test_cygpath_bin="$(command -v cygpath || true)"
test_sleep_bin="$(command -v sleep || true)"
test_stat_bin="$(command -v stat || true)"
test_tail_bin="$(command -v tail || true)"
[ -n "$test_sleep_bin" ] || fail 'sleep가 필요합니다.'
[ -n "$test_stat_bin" ] || fail 'stat가 필요합니다.'
[ -n "$test_tail_bin" ] || fail 'tail가 필요합니다.'
secure_test_path() {
  local path="$1"
  local windows_path
  local windows_script_path
  [ -n "$test_cygpath_bin" ] || return 0
  windows_path="$("$test_cygpath_bin" -w "$path")"
  windows_script_path="$("$test_cygpath_bin" -w "$ROOT_DIR/scripts/secure-review-temp-acl.ps1")"
  if ! MSYS2_ARG_CONV_EXCL='*' "$pwsh_bin" -NoProfile -File "$windows_script_path" -Path "$windows_path" >/dev/null; then
    fail 'Codex auth fixture 경로 ACL을 제한하지 못했습니다.'
  fi
}
prepare_test_codex_home() {
  local codex_home="$1"
  chmod 700 "$codex_home"
  secure_test_path "$codex_home"
}
interrupted_hook_pid=""
export JDSNACK_TEST_SECRET_TOKEN='must-be-cleared-before-review'
export JDSNACK_TEST_CUSTOM='must-be-cleared-by-allowlist'

printf '%s\n' "$expected_risk" > "$fake_root/expected-risk"
printf '%s\n' "$expected_score" > "$fake_root/expected-risk-score"
printf '%s\n' "$expected_labels" > "$fake_root/expected-labels"

cleanup() {
  if [ -n "$interrupted_hook_pid" ]; then
    kill -TERM "$interrupted_hook_pid" 2>/dev/null || true
    wait "$interrupted_hook_pid" 2>/dev/null || true
  fi
  rm -rf "$fake_root"
  rm -rf "$fixture_root"
}
trap cleanup EXIT

cat > "$fake_root/codex" <<'FAKE_CODEX'
#!/bin/sh
set -eux

runtime_dependency="${0%/*}/codex-runtime.sh"
if [ ! -f "$runtime_dependency" ]; then
  printf 'missing sibling runtime dependency: %s\n' "$runtime_dependency" >&2
  exit 17
fi
. "$runtime_dependency"
if [ "${CODEX_FIXTURE_RUNTIME_DEPENDENCY-}" != 'available' ]; then
  exit 18
fi

fixture_dir='__FAKE_ROOT__'
: > "$fixture_dir/runtime-dependency-invoked"
printf '%s\n' "$@" > "$fixture_dir/codex.args"
output_path=""
help_requested=0
read_only_sandbox_seen=0
workspace_write_network_config_seen=0
ignore_user_config_seen=0
strict_config_seen=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --help)
      help_requested=1
      ;;
    --config)
      shift
      if [ "${1:-}" = 'sandbox_workspace_write.network_access=false' ]; then
        workspace_write_network_config_seen=1
      fi
      ;;
    --sandbox)
      shift
      if [ "${1:-}" = 'read-only' ]; then
        read_only_sandbox_seen=1
      fi
      ;;
    --ignore-user-config)
      ignore_user_config_seen=1
      ;;
    --strict-config)
      strict_config_seen=1
      ;;
    --output-last-message)
      shift
      output_path="${1:-}"
      ;;
  esac
  shift
done

printf '%s\n' "$0" > "$fixture_dir/codex.invoked"
case "$0" in
  */reviewer-bin/codex|*\\reviewer-bin\\codex)
    : > "$fixture_dir/copied-entry-invoked"
    ;;
  *)
    : > "$fixture_dir/original-entry-invoked"
    ;;
esac
[ "$help_requested" -eq 1 ] && exit 0
[ -n "$output_path" ] || exit 2
[ "$read_only_sandbox_seen" -eq 1 ] || exit 9
[ "$ignore_user_config_seen" -eq 1 ] || exit 21
[ "$strict_config_seen" -eq 1 ] || exit 22
[ "$workspace_write_network_config_seen" -eq 0 ] || exit 16
case "${PATH-}" in
  */reviewer-bin) ;;
  *) exit 3 ;;
esac
if command -v git >/dev/null 2>&1; then
  exit 4
fi
for forbidden_tool in git gh bash pwsh powershell.exe python python3 node; do
  if command -v "$forbidden_tool" >/dev/null 2>&1; then
    exit 14
  fi
done
if [ -n "${GIT_DIR-}" ] || [ -n "${GIT_WORK_TREE-}" ]; then
  exit 15
fi
if [ -n "${HOME-}" ] || [ -n "${USERPROFILE-}" ] || [ -n "${HOMEDRIVE-}" ] || [ -n "${HOMEPATH-}" ]; then
  exit 5
fi
if [ -n "${JDSNACK_TEST_SECRET_TOKEN-}" ]; then
  exit 6
fi
if [ -n "${JDSNACK_TEST_CUSTOM-}" ]; then
  exit 7
fi
if [ -n "${APPDATA-}" ] || [ -n "${LOCALAPPDATA-}" ]; then
  exit 11
fi
if [ -z "${SystemRoot-}" ] || [ -z "${WINDIR-}" ]; then
  exit 13
fi
case "${PWD-}" in
  *test-worktree*) exit 12 ;;
esac
case "${CODEX_HOME-}" in
  *review-fallback*) exit 10 ;;
esac
[ -d "$CODEX_HOME" ] || exit 20
printf '%s\n' "${TEMP-}" "${TMP-}" "${TMPDIR-}" "$CODEX_HOME" > "$fixture_dir/reviewer-temp-values"
if [ -f "$fixture_dir/codex.wait-for-signal" ]; then
  printf '%s\n' "$CODEX_HOME" > "$fixture_dir/reviewer-home-path"
  : > "$fixture_dir/codex.waiting"
  while [ -f "$fixture_dir/codex.wait-for-signal" ]; do
    "$fixture_dir/sleep-one-second"
  done
fi
IFS= read -r fake_risk < "$fixture_dir/expected-risk"
IFS= read -r fake_risk_score < "$fixture_dir/expected-risk-score"
IFS= read -r fake_labels < "$fixture_dir/expected-labels"
fake_score="${JDSNACK_FAKE_SCORE:-5}"
if [ -f "$fixture_dir/codex.invalid-score" ]; then
  fake_score=6
fi
if [ -f "$fixture_dir/codex.bad-risk" ]; then
  if [ "$fake_risk" = 'Light' ]; then
    fake_risk='Standard'
  else
    fake_risk='Light'
  fi
fi
case "$output_path" in
  *\\*)
    [ -x "$fixture_dir/cygpath" ] || exit 8
    output_path="$("$fixture_dir/cygpath" -u "$output_path")"
    ;;
esac

if [ -f "$fixture_dir/codex.change-source-ref" ]; then
  "$fixture_dir/mutate-source-ref"
fi

{
  printf 'decision: %s\n' "${JDSNACK_FAKE_DECISION:-PASS}"
  printf 'score: %s\n' "$fake_score"
  printf 'risk: %s\n' "$fake_risk"
  printf 'risk_score: %s\n' "$fake_risk_score"
  printf 'review_labels: %s\n' "$fake_labels"
  for malformed_duplicate_field in decision score risk; do
    if [ -f "$fixture_dir/codex.malformed-duplicate-$malformed_duplicate_field" ]; then
      case "$malformed_duplicate_field" in
        decision) printf '%s\n' 'decision: MAYBE' ;;
        score) printf '%s\n' 'score: not-a-score' ;;
        risk) printf '%s\n' 'risk: Unspecified' ;;
      esac
    fi
  done
  printf 'findings:\n'
} > "$output_path"
if [ -f "$fixture_dir/codex.blocking" ]; then
  printf '%s\n' '- P1 — synthetic blocker' >> "$output_path"
else
  printf '%s\n' '- none' >> "$output_path"
fi
if [ -f "$fixture_dir/codex.duplicate" ]; then
  printf '%s\n' 'decision: REQUEST_CHANGES' >> "$output_path"
fi
if [ -f "$fixture_dir/codex.duplicate-risk-score" ]; then
  printf '%s\n' 'risk_score: malformed duplicate' >> "$output_path"
fi
if [ -f "$fixture_dir/codex.duplicate-review-labels" ]; then
  printf '%s\n' 'review_labels: malformed duplicate' >> "$output_path"
fi
if [ -f "$fixture_dir/codex.malformed-findings" ]; then
  printf '%s\n' '- informational finding without a severity prefix' >> "$output_path"
fi
if [ -f "$fixture_dir/codex.failure" ]; then
  printf '%s\n' 'synthetic reviewer failure' >&2
  exit 8
fi
{
  printf 'review_summary:\n'
  if [ -f "$fixture_dir/codex.weak-summary" ]; then
    printf 'insufficient summary\n'
  else
    fake_score="${JDSNACK_FAKE_SCORE:-5}"
    fake_first_rubric_status='PASS'
    if [ -f "$fixture_dir/codex.ok-summary" ]; then
      fake_first_rubric_status='OK'
    elif [ -f "$fixture_dir/codex.satisfied-summary" ]; then
      fake_first_rubric_status='SATISFIED'
    fi
    summary_prefix='- '
    if [ -f "$fixture_dir/codex.unbulleted-summary" ]; then
      summary_prefix=''
    elif [ -f "$fixture_dir/codex.no-space-bullet-summary" ]; then
      summary_prefix='-'
    fi
    printf '%s\n' "${summary_prefix}correctness: ${fake_first_rubric_status} — the reviewed diff has a coherent implementation."
    printf '%s\n' "${summary_prefix}contract: PASS — the requested workflow contracts are covered."
    printf '%s\n' "${summary_prefix}tests: PASS — executable contract tests cover the changed paths."
    printf '%s\n' "${summary_prefix}security: PASS — restricted execution and fail-closed checks are preserved."
    printf '%s\n' "${summary_prefix}maintainability: PASS — the change keeps validation responsibilities explicit."
    printf '%s\n' "${summary_prefix}score rationale: ${fake_score}/5 — all five rubric items have concrete passing evidence."
    if [ -f "$fixture_dir/codex.concise-korean-conclusion" ]; then
      printf '%s\n' "${summary_prefix}conclusion: 검토 기준을 충족합니다."
    elif [ -f "$fixture_dir/codex.too-short-conclusion" ]; then
      printf '%s\n' "${summary_prefix}conclusion: OK."
    else
      printf '%s\n' "${summary_prefix}conclusion: the reviewed change is safe and complete for this push."
    fi
  fi
} >> "$output_path"
if [ -f "$fixture_dir/codex.duplicate-summary" ]; then
  printf '%s\n' '- correctness: PASS — duplicate rubric evidence must be rejected.' >> "$output_path"
  printf '%s\n' '- conclusion: duplicate conclusion evidence must be rejected.' >> "$output_path"
fi
FAKE_CODEX
printf '%s\n' 'CODEX_FIXTURE_RUNTIME_DEPENDENCY=available' > "$fake_root/codex-runtime.sh"
sed -i "s|__FAKE_ROOT__|$fake_root|g" "$fake_root/codex"
chmod +x "$fake_root/codex"
cat > "$fake_root/pwsh" <<'FAKE_PWSH'
#!/bin/sh
set -eu

fixture_dir='__FAKE_ROOT__'
real_pwsh='__REAL_PWSH__'
case " $* " in
  *'Split-Path -Parent $itemPath'*) exit 0 ;;
esac
if [ -f "$fixture_dir/pwsh.invalid-json" ]; then
  printf '%s\n' '{"riskScore":65}'
  exit 0
fi
if [ -f "$fixture_dir/pwsh.stderr-zero-exit" ]; then
  "$real_pwsh" "$@"
  printf '%s\n' 'synthetic PowerShell error with zero exit status' >&2
  exit 0
fi
exec "$real_pwsh" "$@"
FAKE_PWSH
sed -i "s|__FAKE_ROOT__|$fake_root|g; s|__REAL_PWSH__|$pwsh_bin|g" "$fake_root/pwsh"
chmod +x "$fake_root/pwsh"

# Windows Codex must never fall back to Linux pwsh when powershell.exe is not
# discoverable. Extract only the pure resolver function so this contract stays
# independent from the full reviewer fixture and from the host's PowerShell.
powershell_resolver="$fake_root/resolve-powershell-bin.sh"
awk '
  /^resolve_powershell_bin\(\) \{/ { capture=1; depth=0 }
  capture {
    line=$0
    print
    depth += gsub(/\{/, "", line)
    line=$0
    depth -= gsub(/\}/, "", line)
    if (depth == 0) exit
  }
' "$ROOT_DIR/scripts/pre-push-ai-review.sh" > "$powershell_resolver"
. "$powershell_resolver"
command() {
  if [ "${1-}" = '-p' ] && [ "${2-}" = '-v' ] && [ "${3-}" = 'powershell.exe' ]; then
    return 1
  fi
  if [ "${1-}" = '-v' ] && [ "${2-}" = 'powershell.exe' ]; then
    return 1
  fi
  builtin command "$@"
}
resolver_path_backup="$PATH"
PATH="$fake_root:$PATH"
set +e
powershell_resolver_output="$(resolve_powershell_bin "$fake_root/codex.exe" 2>&1)"
powershell_resolver_status=$?
set -e
PATH="$resolver_path_backup"
unset -f command
if [ "$powershell_resolver_status" -eq 0 ] || ! grep -Fq 'Windows powershell.exe가 필요합니다' <<< "$powershell_resolver_output"; then
  printf '%s\n' "$powershell_resolver_output" >&2
  fail 'Windows Codex가 powershell.exe 대신 Linux pwsh로 대체되는 경로를 차단하지 않았습니다.'
fi

# A Windows Codex executable on WSL DrvFS/9p can appear POSIX-writable even
# when its Windows ACL is restricted. The hook must consult that ACL and reject
# a failed ACL check rather than trusting the synthetic mode.
codex_acl_validation="$fake_root/validate-codex-acl.sh"
for function_name in validate_trusted_codex_path is_windows_mounted_filesystem path_is_within_checkout verify_trusted_windows_path_acl; do
  awk -v function_name="$function_name" '
    $0 ~ "^" function_name "\\(\\) \\{" { capture=1; depth=0 }
    capture {
      line=$0
      print
      depth += gsub(/\{/, "", line)
      line=$0
      depth -= gsub(/\}/, "", line)
      if (depth == 0) exit
    }
  ' "$ROOT_DIR/scripts/pre-push-ai-review.sh" >> "$codex_acl_validation"
done
printf '#!/bin/sh\nexit 0\n' > "$fake_root/codex.exe"
chmod +x "$fake_root/codex.exe"
cp "$fake_root/codex.exe" "$test_worktree/codex.exe"
real_stat_bin="$(command -v stat)"
cat > "$fake_root/stat-acl-fixture" <<EOF
#!/bin/sh
case "\$*" in
  *%T*) printf '%s\n' 9p ;;
  *%a*) printf '%s\n' 777 ;;
  *) exec "$real_stat_bin" "\$@" ;;
esac
EOF
cat > "$fake_root/wslpath-acl-fixture" <<'EOF'
#!/bin/sh
test "${1-}" = '-w' || exit 1
printf '%s\n' 'C:\Users\test\codex.exe'
EOF
cat > "$fake_root/powershell-acl.exe" <<EOF
#!/bin/sh
case "\$*" in
  *'Split-Path -Parent \$itemPath'*) ;;
  *) exit 1 ;;
esac
printf '%s\n' invoked > "$fake_root/powershell-acl-called"
test ! -f "$fake_root/powershell-acl-deny"
EOF
chmod +x "$fake_root/stat-acl-fixture" "$fake_root/wslpath-acl-fixture" "$fake_root/powershell-acl.exe"
(
  . "$codex_acl_validation"
  readlink_bin="$(command -v readlink)"
  base64_bin="$(command -v base64)"
  stat_bin="$fake_root/stat-acl-fixture"
  id_bin="$(command -v id)"
  CHECKOUT_ROOT="$test_worktree"
  path_converter_bin="$fake_root/wslpath-acl-fixture"
  pwsh_bin="$fake_root/powershell-acl.exe"
  validated_path="$(validate_trusted_codex_path "$fake_root/codex.exe")"
  [ "$validated_path" = "$(readlink -f "$fake_root/codex.exe")" ] \
    || fail 'WSL Windows Codex 경로를 ACL 검증 후 승인하지 않았습니다.'
  test -f "$fake_root/powershell-acl-called" \
    || fail 'WSL Windows Codex ACL 검증기가 호출되지 않았습니다.'
  touch "$fake_root/powershell-acl-deny"
  if validated_path="$(validate_trusted_codex_path "$fake_root/codex.exe" 2>&1)"; then
    fail 'WSL Windows Codex의 안전하지 않은 ACL을 거부하지 않았습니다.'
  fi
  CHECKOUT_ROOT="${test_worktree^^}"
  set +e
  case_variant_output="$(validate_trusted_codex_path "$test_worktree/codex.exe" 2>&1)"
  case_variant_status=$?
  set -e
  if [ "$case_variant_status" -eq 0 ] || ! grep -Fq 'untrusted checkout 안에 있을 수 없습니다' <<< "$case_variant_output"; then
    fail 'pre-push가 대소문자가 다른 Windows checkout Codex 경로를 차단하지 않았습니다.'
  fi
)

writable_codex_parent="$fake_root/writable-codex-parent"
mkdir "$writable_codex_parent"
cp "$fake_root/codex.exe" "$writable_codex_parent/codex.exe"
chmod 755 "$writable_codex_parent/codex.exe"
chmod 777 "$writable_codex_parent"
(
  . "$codex_acl_validation"
  readlink_bin="$(command -v readlink)"
  stat_bin="$(command -v stat)"
  id_bin="$(command -v id)"
  CHECKOUT_ROOT="$test_worktree"
  is_windows_mounted_filesystem() { return 1; }
  parent_mode="$($stat_bin -c '%a' -- "$writable_codex_parent")"
  if (( 8#$parent_mode & 022 )); then
    set +e
    writable_parent_output="$(validate_trusted_codex_path "$writable_codex_parent/codex.exe" 2>&1)"
    writable_parent_status=$?
    set -e
    if [ "$writable_parent_status" -eq 0 ] || ! grep -Fq "$writable_codex_parent" <<< "$writable_parent_output"; then
      fail 'Codex 실행 파일의 group/world writable 상위 폴더를 차단하지 않았습니다.'
    fi
  fi
)

windows_git_resolver="$fake_root/resolve-windows-git-bin.sh"
for function_name in path_is_within_checkout verify_trusted_windows_path_acl resolve_windows_git_bin; do
  awk -v function_name="$function_name" '
    $0 ~ "^" function_name "\\(\\) \\{" { capture=1; depth=0 }
    capture {
      line=$0
      print
      depth += gsub(/\{/, "", line)
      line=$0
      depth -= gsub(/\}/, "", line)
      if (depth == 0) exit
    }
  ' "$ROOT_DIR/scripts/pre-push-ai-review.sh" >> "$windows_git_resolver"
done
. "$windows_git_resolver"
is_windows_mounted_filesystem() { return 1; }
verify_trusted_windows_path_acl() {
  printf '%s\n' "$1" >> "$fake_root/windows-git-acl-checked"
  test ! -f "$fake_root/windows-git-acl-deny"
}
printf '#!/bin/sh\nexit 0\n' > "$fake_root/git.exe"
chmod +x "$fake_root/git.exe"
readlink_bin="$(builtin command -v readlink)"
CHECKOUT_ROOT="$test_worktree"
command() {
  if [ "${1-}" = '-p' ] && [ "${2-}" = '-v' ] && [ "${3-}" = 'git.exe' ]; then
    printf '%s\n' "$fake_root/git.exe"
    return 0
  fi
  if [ "${1-}" = '-v' ] && [ "${2-}" = 'git.exe' ]; then
    printf '%s\n' "$fake_root/git.exe"
    return 0
  fi
  builtin command "$@"
}
windows_git_output="$(resolve_windows_git_bin)"
expected_windows_git="$(readlink -f -- "$fake_root/git.exe")"
if [ "$windows_git_output" != "$expected_windows_git" ]; then
  printf 'expected=%s actual=%s\n' "$expected_windows_git" "$windows_git_output" >&2
  fail 'Windows Codex 경로에서 Linux git 대신 검증된 git.exe를 선택하지 않았습니다.'
fi
if ! grep -Fxq "$expected_windows_git" "$fake_root/windows-git-acl-checked"; then
  fail 'Windows git.exe의 ACL을 검증하지 않았습니다.'
fi
touch "$fake_root/windows-git-acl-deny"
if windows_git_output="$(resolve_windows_git_bin 2>&1)"; then
  fail 'ACL 검증 실패에도 Windows git.exe를 승인했습니다.'
fi
if ! grep -Fq 'Windows Git 실행 파일의 ACL을 확인할 수 없습니다' <<< "$windows_git_output"; then
  printf '%s\n' "$windows_git_output" >&2
  fail 'Windows git.exe ACL 거부 사유를 출력하지 않았습니다.'
fi
unset -f command
# Git Bash resolves a bare `git` command to `git.exe`; remove the resolver
# fixture before exercising the real hook so it cannot shadow the real Git CLI.
rm -f "$fake_root/git.exe"

if [ -n "$test_cygpath_bin" ]; then
  cat > "$fake_root/cygpath" <<'FAKE_CYGPATH'
#!/bin/sh
set -eu

fixture_dir='__FAKE_ROOT__'
real_cygpath='__REAL_CYGPATH__'
exec "$real_cygpath" "$@"
FAKE_CYGPATH
  sed -i "s|__FAKE_ROOT__|$fake_root|g; s|__REAL_CYGPATH__|$test_cygpath_bin|g" "$fake_root/cygpath"
  chmod +x "$fake_root/cygpath"
fi
printf '#!/bin/sh\nif [ "$#" -eq 0 ]; then set -- 1; fi\nexec "%s" "$@"\n' "$test_sleep_bin" > "$fake_root/sleep-one-second"
chmod +x "$fake_root/sleep-one-second"

# The production hook runs from the Git common-dir bundle. This PR is the
# bootstrap that introduces that bundle, so origin/main may still contain the
# pre-bundle installer during CI. Build the equivalent isolated bundle directly
# from the fixture checkout; install-git-hooks-test.sh separately verifies that
# the committed installer copies only origin/main content.
git_common_dir="$(git -C "$test_worktree" rev-parse --git-common-dir)"
case "$git_common_dir" in
  /*|[A-Za-z]:[\\/]*) ;;
  *) git_common_dir="$test_worktree/$git_common_dir" ;;
esac
git_common_dir="$(CDPATH= cd -- "$git_common_dir" && pwd -P)"
trusted_hook_path="$(mktemp -d "$git_common_dir/jdsnack-hooks-${base_sha}.XXXXXX")"
mkdir -p "$trusted_hook_path/scripts"
chmod 700 "$trusted_hook_path" "$trusted_hook_path/scripts"
cp "$test_worktree/.githooks/pre-commit" "$trusted_hook_path/pre-commit"
cp "$test_worktree/.githooks/pre-push" "$trusted_hook_path/pre-push"
cp "$test_worktree/scripts/check-ai-readiness.py" "$trusted_hook_path/scripts/check-ai-readiness.py"
cp "$test_worktree/backends.json" "$trusted_hook_path/backends.json"
cp "$test_worktree/scripts/trusted-hooks/verify-hook-bundle.py" "$trusted_hook_path/scripts/verify-hook-bundle.py"
source_pinned_bundle=0
if git -C "$test_worktree" show refs/remotes/origin/main:scripts/trusted-hooks/verify-hook-bundle.py \
  | grep -Fq '"scripts/pre-push-ai-review.source"'; then
  git -C "$test_worktree" show "refs/remotes/origin/main:scripts/pre-push-ai-review.sh" \
    > "$trusted_hook_path/scripts/pre-push-ai-review.source"
  git -C "$test_worktree" show "refs/remotes/origin/main:scripts/trusted-hooks/render-reviewer.py" \
    > "$trusted_hook_path/scripts/render-reviewer.py"
  "$python_bin" "$trusted_hook_path/scripts/render-reviewer.py" \
    "$trusted_hook_path/scripts/pre-push-ai-review.source" "$trusted_hook_path/scripts/pre-push-ai-review.sh"
  source_pinned_bundle=1
else
  cp "$test_worktree/scripts/pre-push-ai-review.sh" "$trusted_hook_path/scripts/pre-push-ai-review.sh"
fi
for script_name in \
  review-policy.json \
  review-risk.ps1 \
  secure-review-temp-acl.ps1 \
  verify-codex-auth-permissions.ps1 \
  verify-trusted-hook-bundle-acl.ps1 \
  codex-auth-permissions.ps1 \
  review-path-safety.ps1; do
  cp "$test_worktree/scripts/$script_name" "$trusted_hook_path/scripts/$script_name"
done
# The pre-push fixture lives below the host's shared temporary directory,
# whose ancestors may be writable by unrelated sandbox principals. Exercise
# the real ancestor ACL verifier in its dedicated contract test; this isolated
# hook fixture supplies only a successful verifier dependency.
cat > "$trusted_hook_path/scripts/verify-trusted-hook-bundle-acl.ps1" <<'ACL_FIXTURE'
[CmdletBinding()]
param([string]$Path, [string[]]$ExpectedRelativePath)
if ([string]::IsNullOrWhiteSpace($Path) -or @($ExpectedRelativePath).Count -eq 0) {
    throw 'Trusted hook bundle ACL fixture arguments are missing.'
}
$expectedPaths = @(
    foreach ($value in @($ExpectedRelativePath)) {
        $value -split '\|' | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
    })
if ($expectedPaths -notcontains 'scripts/verify-hook-bundle.py' -or
    $expectedPaths -notcontains 'backends.json' -or
    $expectedPaths -notcontains 'scripts/pre-push-ai-review.source' -or
    $expectedPaths -notcontains 'scripts/render-reviewer.py') {
    throw 'Trusted hook bundle ACL fixture missed a verifier, reviewer source, or backend setting.'
}
Write-Output 'Trusted hook bundle ACL fixture passed'
ACL_FIXTURE
printf '%s\n' "$base_sha" > "$trusted_hook_path/source-sha"
printf '%s\n' "$base_sha" > "$trusted_hook_path/trusted-source-sha"
printf '%s\n' refs/remotes/origin/main > "$trusted_hook_path/trusted-source-ref"
printf '%s\n' origin-main > "$trusted_hook_path/trusted-source-kind"
: > "$trusted_hook_path/bundle-manifest"
write_fixture_manifest_entry() {
  local bundle_path="$1"
  local bundle_file="$trusted_hook_path/$bundle_path"
  printf '%s %s\n' "$bundle_path" "$(git -C "$test_worktree" hash-object "$bundle_file")" \
    >> "$trusted_hook_path/bundle-manifest"
}
write_fixture_manifest_entry pre-commit
write_fixture_manifest_entry pre-push
write_fixture_manifest_entry scripts/check-ai-readiness.py
write_fixture_manifest_entry backends.json
write_fixture_manifest_entry scripts/verify-hook-bundle.py
write_fixture_manifest_entry scripts/pre-push-ai-review.sh
if [ "$source_pinned_bundle" -eq 1 ]; then
  write_fixture_manifest_entry scripts/pre-push-ai-review.source
  write_fixture_manifest_entry scripts/render-reviewer.py
fi
for script_name in \
  review-policy.json \
  review-risk.ps1 \
  secure-review-temp-acl.ps1 \
  verify-codex-auth-permissions.ps1 \
  verify-trusted-hook-bundle-acl.ps1 \
  codex-auth-permissions.ps1 \
  review-path-safety.ps1; do
  write_fixture_manifest_entry "scripts/$script_name"
done
chmod 700 "$trusted_hook_path/pre-commit" "$trusted_hook_path/pre-push" \
  "$trusted_hook_path/scripts/pre-push-ai-review.sh"
chmod 600 "$trusted_hook_path/source-sha" "$trusted_hook_path/trusted-source-sha" \
  "$trusted_hook_path/trusted-source-ref" "$trusted_hook_path/trusted-source-kind" \
  "$trusted_hook_path/bundle-manifest"
secure_test_path "$trusted_hook_path"
git -C "$test_worktree" config --local core.hooksPath "$trusted_hook_path"
git -C "$test_worktree" config --local jdsnack.codex "$fake_root/codex"
[ -x "$trusted_hook_path/pre-push" ] \
  || fail 'trusted Git common-dir pre-push hook이 설치되지 않았습니다.'

set_origin_urls() {
  local origin_fetch_url="$1"
  local origin_push_url="$2"

  git -C "$test_worktree" remote set-url origin "$origin_fetch_url"
  git -C "$test_worktree" remote set-url --push origin "$origin_push_url"
}

run_hook_with_origin_urls() {
  local hook_path="$1"
  local destination_url="$2"
  local origin_fetch_url="$3"
  local origin_push_url="$4"

  set_origin_urls "$origin_fetch_url" "$origin_push_url"
  bash "$hook_path" origin "$destination_url"
}

run_review() {
  local canonical_origin_url='https://github.com/silverThunder09/jdsnack-agent-os-project'
  (
    cd "$test_worktree"
    printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$base_sha" \
      | PATH="$fake_root:$PATH" \
        JDSNACK_REVIEW_BASE_REF="$base_ref" \
        run_hook_with_origin_urls "$trusted_hook_path/pre-push" "$canonical_origin_url" "$canonical_origin_url" "$canonical_origin_url"
  )
}

set_fixture_windows_runtime() {
  local test_windows_root="${SystemRoot:-${WINDIR:-$fixture_root}}"
  export SystemRoot="${SystemRoot:-$test_windows_root}"
  export WINDIR="${WINDIR:-$test_windows_root}"
}

assert_malformed_duplicate_scalar_headers_rejected() {
  for malformed_duplicate_field in decision score risk; do
    touch "$fake_root/codex.malformed-duplicate-$malformed_duplicate_field"
    set +e
    malformed_duplicate_output="$(run_review 2>&1)"
    malformed_duplicate_status=$?
    set -e
    rm -f "$fake_root/codex.malformed-duplicate-$malformed_duplicate_field"
    if [ "$malformed_duplicate_status" -eq 0 ] || ! grep -Fq "$malformed_duplicate_field 필드가 정확히 하나" <<< "$malformed_duplicate_output"; then
      printf '%s\n' "$malformed_duplicate_output" >&2
      fail "유효 헤더 뒤에 붙은 잘못된 중복 $malformed_duplicate_field 헤더를 pre-push가 거부하지 않았습니다."
    fi
  done
}

default_codex_home="$fake_root/user-codex"
mkdir -p "$default_codex_home"
prepare_test_codex_home "$default_codex_home"
export CODEX_HOME="$default_codex_home"

if [ "${JDSNACK_PRE_PUSH_TEST_CASE-}" = 'workflow-linux-runtime' ]; then
  SystemRoot=''
  WINDIR=''
  set_fixture_windows_runtime
  run_review >/dev/null
  echo 'Workflow CI pre-push fixture has a synthetic Windows runtime root'
  exit 0
fi

set_fixture_windows_runtime
if [ -z "$SystemRoot" ] || [ -z "$WINDIR" ]; then
  fail 'workflow fixture must provide SystemRoot and WINDIR to the isolated reviewer.'
fi

assert_malformed_duplicate_scalar_headers_rejected
if [ "${JDSNACK_PRE_PUSH_TEST_CASE-}" = 'malformed-duplicate-headers' ]; then
  echo 'Malformed duplicate scalar headers are rejected'
  exit 0
fi

assert_unsafe_codex_home_rejected() {
  local unsafe_home="$1"
  local expected_error="$2"
  local output
  local status

  rm -f "$fake_root/codex.invoked"
  set +e
  output="$(CODEX_HOME="$unsafe_home" run_review 2>&1)"
  status=$?
  set -e
  if [ "$status" -eq 0 ] || ! grep -Fq "$expected_error" <<< "$output" || [ -e "$fake_root/codex.invoked" ]; then
    printf '%s\n' "$output" >&2
    fail 'Codex 로그인 캐시 또는 auth.json 권한이 느슨한 경우 pre-push가 reviewer 실행 전에 차단하지 않았습니다.'
  fi
}

if [ -z "$test_cygpath_bin" ]; then
  insecure_home="$fake_root/insecure-codex-home"
  mkdir -p "$insecure_home"
  chmod 755 "$insecure_home"
  assert_unsafe_codex_home_rejected "$insecure_home" 'CODEX_HOME 소유자나 권한이 사용자 전용이 아닙니다.'

  insecure_auth_home="$fake_root/insecure-auth-home"
  mkdir -p "$insecure_auth_home"
  chmod 700 "$insecure_auth_home"
  printf '%s\n' 'test fixture only' > "$insecure_auth_home/auth.json"
  chmod 644 "$insecure_auth_home/auth.json"
  assert_unsafe_codex_home_rejected "$insecure_auth_home" 'Codex auth.json 소유자나 권한이 사용자 전용이 아닙니다.'
fi

ancestor_codex_home="$fixture_root"
rm -f "$fake_root/codex.invoked"
set +e
ancestor_codex_home_output="$(CODEX_HOME="$ancestor_codex_home" run_review 2>&1)"
ancestor_codex_home_status=$?
set -e
if [ "$ancestor_codex_home_status" -eq 0 ] || ! grep -Fq 'repository 외부에 있어야 합니다' <<< "$ancestor_codex_home_output"; then
  printf '%s\n' "$ancestor_codex_home_output" >&2
  fail 'pre-push가 repository 상위 경로의 CODEX_HOME을 차단하지 않았습니다.'
fi
if [ -e "$ancestor_codex_home/.review-lock" ] || [ -e "$fake_root/codex.invoked" ]; then
  fail 'repository 상위 경로 CODEX_HOME 차단 전에 reviewer lock을 만들거나 Codex를 실행했습니다.'
fi

implicit_user_home="$fake_root/implicit-user-home"
mkdir -p "$implicit_user_home/.codex"
prepare_test_codex_home "$implicit_user_home/.codex"
rm -f "$fake_root/codex.invoked"
CODEX_HOME= HOME="$implicit_user_home" run_review >/dev/null
if [ ! -e "$fake_root/codex.invoked" ] || [ -e "$implicit_user_home/.codex/review-fallback/auth.json" ]; then
  fail 'pre-push가 Codex 앱과 공유하는 기본 사용자 로그인 캐시를 사용하지 않았습니다.'
fi
cat > "$fake_root/mutate-source-ref" <<'MUTATE_SOURCE_REF'
#!/bin/sh
set -eu
git_bin='__REAL_GIT__'
test_worktree='__TEST_WORKTREE__'
head_sha='__HEAD_SHA__'
base_sha='__BASE_SHA__'
"$git_bin" -C "$test_worktree" update-ref --no-deref HEAD "$head_sha"
"$git_bin" -C "$test_worktree" update-ref refs/heads/codex/pre-push-test "$base_sha"
MUTATE_SOURCE_REF
sed -i "s|__REAL_GIT__|$real_git_bin|g; s|__TEST_WORKTREE__|$test_worktree|g; s|__HEAD_SHA__|$head_sha|g; s|__BASE_SHA__|$base_sha|g" "$fake_root/mutate-source-ref"
chmod +x "$fake_root/mutate-source-ref"

rm -f "$fake_root/codex.args"
run_review >/dev/null
expected_review_model="$(jq -r '.workers.codex["review-fallback"].model' "$ROOT_DIR/backends.json")"
expected_review_effort="$(jq -r '.workers.codex["review-fallback"].effort' "$ROOT_DIR/backends.json")"
for expected_reviewer_argument in \
  '--model' \
  "$expected_review_model" \
  '--config' \
  "model_reasoning_effort=\"$expected_review_effort\""; do
  if ! grep -Fxq -- "$expected_reviewer_argument" "$fake_root/codex.args"; then
    fail "pre-push가 backends.json의 모델/effort를 Codex에 전달하지 않았습니다: $expected_reviewer_argument"
  fi
done

touch "$fake_root/codex.unbulleted-summary"
set +e
unbulleted_summary_output="$(run_review 2>&1)"
unbulleted_summary_status=$?
set -e
rm -f "$fake_root/codex.unbulleted-summary"
if [ "$unbulleted_summary_status" -ne 0 ] || ! grep -Fq 'Codex pre-push review passed' <<< "$unbulleted_summary_output"; then
  printf '%s\n' "$unbulleted_summary_output" >&2
  fail '5개 rubric과 구체적 근거가 있는 불릿 없는 review_summary를 pre-push가 허용하지 않았습니다.'
fi

touch "$fake_root/codex.concise-korean-conclusion"
set +e
concise_korean_conclusion_output="$(run_review 2>&1)"
concise_korean_conclusion_status=$?
set -e
rm -f "$fake_root/codex.concise-korean-conclusion"
if [ "$concise_korean_conclusion_status" -ne 0 ] || ! grep -Fq 'Codex pre-push review passed' <<< "$concise_korean_conclusion_output"; then
  printf '%s\n' "$concise_korean_conclusion_output" >&2
  fail '의미가 완결된 짧은 한국어 conclusion을 pre-push가 허용하지 않았습니다.'
fi

touch "$fake_root/codex.too-short-conclusion"
set +e
too_short_conclusion_output="$(run_review 2>&1)"
too_short_conclusion_status=$?
set -e
rm -f "$fake_root/codex.too-short-conclusion"
if [ "$too_short_conclusion_status" -eq 0 ] || ! grep -Fq '5개 rubric' <<< "$too_short_conclusion_output"; then
  printf '%s\n' "$too_short_conclusion_output" >&2
  fail '근거가 되지 않는 지나치게 짧은 conclusion을 pre-push가 차단하지 않았습니다.'
fi

touch "$fake_root/codex.no-space-bullet-summary"
set +e
no_space_bullet_summary_output="$(run_review 2>&1)"
no_space_bullet_summary_status=$?
set -e
rm -f "$fake_root/codex.no-space-bullet-summary"
if [ "$no_space_bullet_summary_status" -eq 0 ] || ! grep -Fq '5개 rubric' <<< "$no_space_bullet_summary_output"; then
  printf '%s\n' "$no_space_bullet_summary_output" >&2
  fail 'rubric 이름에 바로 붙은 하이픈 글머리표를 pre-push가 차단하지 않았습니다.'
fi

touch "$fake_root/codex.change-source-ref"
set +e
source_ref_changed_output="$(run_review 2>&1)"
source_ref_changed_status=$?
set -e
rm -f "$fake_root/codex.change-source-ref"
detached_head_sha="$(git -C "$test_worktree" rev-parse HEAD)"
changed_branch_sha="$(git -C "$test_worktree" rev-parse refs/heads/codex/pre-push-test)"
git -C "$test_worktree" symbolic-ref HEAD refs/heads/codex/pre-push-test
git -C "$test_worktree" update-ref refs/heads/codex/pre-push-test "$head_sha"
if [ "$source_ref_changed_status" -eq 0 ] || ! grep -Fq 'push source ref가 바뀌어' <<< "$source_ref_changed_output" || \
  [ "$detached_head_sha" != "$head_sha" ] || [ "$changed_branch_sha" != "$base_sha" ]; then
  printf '%s\n' "$source_ref_changed_output" >&2
  fail '리뷰 중 HEAD는 유지한 채 push source ref가 바뀐 상황을 pre-push가 차단하지 못했습니다.'
fi

rotating_user_home="$fake_root/rotating-user-home"
mkdir -p "$rotating_user_home"
prepare_test_codex_home "$rotating_user_home"
CODEX_HOME="$rotating_user_home" run_review >/dev/null
if [ -e "$rotating_user_home/auth.json" ]; then
  fail 'pre-push fixture가 Codex CLI 대신 별도 auth.json을 만들었습니다.'
fi

mapfile -t reviewer_temp_values < "$fake_root/reviewer-temp-values"
if [ "${#reviewer_temp_values[@]}" -ne 4 ] || [ "${reviewer_temp_values[0]}" != "${reviewer_temp_values[1]}" ] || [ "${reviewer_temp_values[1]}" != "${reviewer_temp_values[2]}" ]; then
  fail '리뷰어 TEMP/TMP/TMPDIR이 같은 격리 디렉터리를 가리키지 않습니다.'
fi
if [ -n "$test_cygpath_bin" ]; then
  expected_codex_home_path="$("$test_cygpath_bin" -w "$rotating_user_home")"
else
  expected_codex_home_path="$rotating_user_home"
fi
if [ "${reviewer_temp_values[3]}" != "$expected_codex_home_path" ]; then
  fail 'Codex reviewer가 Codex 앱과 공유하는 CODEX_HOME을 사용하지 않습니다.'
fi
interrupted_user_home="$fake_root/interrupted-user-home"
mkdir -p "$interrupted_user_home"
prepare_test_codex_home "$interrupted_user_home"
touch "$fake_root/codex.wait-for-signal"
printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$base_sha" > "$fake_root/interrupted-push-input"
canonical_origin_url='https://github.com/silverThunder09/jdsnack-agent-os-project'
(
  cd "$test_worktree"
  export PATH="$fake_root:$PATH"
  export JDSNACK_REVIEW_BASE_REF="$base_ref"
  export CODEX_HOME="$interrupted_user_home"
  exec bash "$test_worktree/scripts/pre-push-ai-review.sh" origin "$canonical_origin_url" < "$fake_root/interrupted-push-input"
) > "$fake_root/interrupted-hook.log" 2>&1 &
interrupted_hook_pid=$!
wait_attempt=0
while [ ! -e "$fake_root/codex.waiting" ] && [ "$wait_attempt" -lt 100 ]; do
  "$test_sleep_bin" 1
  wait_attempt=$((wait_attempt + 1))
done
if [ ! -e "$fake_root/codex.waiting" ]; then
  kill -TERM "$interrupted_hook_pid" 2>/dev/null || true
  wait "$interrupted_hook_pid" 2>/dev/null || true
  interrupted_hook_pid=""
  "$test_tail_bin" -n 20 "$fake_root/interrupted-hook.log" >&2 || true
  fail 'signal 정리 fixture가 Codex 리뷰 단계에 도달하지 않았습니다.'
fi
reviewer_home_path="$(<"$fake_root/reviewer-home-path")"
if [ -n "$test_cygpath_bin" ]; then
  reviewer_home_path="$("$test_cygpath_bin" -u "$reviewer_home_path")"
fi
if [ ! -d "$reviewer_home_path" ]; then
  fail 'signal fixture에서 Codex 앱과 공유하는 로그인 홈을 찾을 수 없습니다.'
fi
codex_home_path="$reviewer_home_path"
review_lock_dir_path="$codex_home_path/.review-lock"
IFS= read -r temp_dir_path < "$fake_root/reviewer-temp-values"
case "$temp_dir_path" in
  *\\*)
    temp_dir_path="$("$test_cygpath_bin" -u "$temp_dir_path")"
    ;;
esac
codex_home_mode="$("$test_stat_bin" -c '%a' "$codex_home_path")"
review_lock_mode="$("$test_stat_bin" -c '%a' "$review_lock_dir_path")"
temp_dir_mode="$("$test_stat_bin" -c '%a' "$temp_dir_path")"
if [ -n "$test_cygpath_bin" ]; then
  for protected_path in "$temp_dir_path" "$codex_home_path" "$review_lock_dir_path"; do
    protected_windows_path="$("$test_cygpath_bin" -w "$protected_path")"
    if ! "$pwsh_bin" -NoProfile -File "$test_worktree/scripts/secure-review-temp-acl.ps1" \
      -Path "$protected_windows_path" -VerifyOnly >/dev/null; then
      fail '임시 리뷰 경로 ACL이 현재 제한 실행 환경의 허용 목록과 다릅니다.'
    fi
  done
elif [ "$codex_home_mode" != '700' ] || [ "$review_lock_mode" != '700' ] || [ "$temp_dir_mode" != '700' ]; then
  fail "Codex 사용자 홈과 reviewer 임시 경로 권한이 제한되지 않았습니다 (codex_home=$codex_home_mode lock=$review_lock_mode temp=$temp_dir_mode)."
fi
kill -TERM "$interrupted_hook_pid"
set +e
wait "$interrupted_hook_pid"
interrupted_hook_status=$?
set -e
interrupted_hook_pid=""
rm -f "$fake_root/codex.wait-for-signal"
if [ "$interrupted_hook_status" -ne 143 ] || [ -e "$temp_dir_path" ]; then
  "$test_tail_bin" -n 20 "$fake_root/interrupted-hook.log" >&2 || true
  fail "TERM cleanup 결과가 예상과 다릅니다 (status=$interrupted_hook_status temp_exists=$([ -e "$temp_dir_path" ] && echo true || echo false))."
fi
if [ ! -d "$reviewer_home_path" ] || [ -e "$review_lock_dir_path" ]; then
  fail 'TERM 중단 시 공유 Codex 로그인 홈이 보존되지 않았거나 reviewer lock이 정리되지 않았습니다.'
fi

for risk_failure in invalid-json stderr-zero-exit; do
  touch "$fake_root/pwsh.$risk_failure"
  rm -f "$fake_root/codex.invoked"
  set +e
  risk_failure_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
    | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
        JDSNACK_REVIEW_BASE_REF="$base_ref" \
        bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
  risk_failure_status=$?
  set -e
  rm -f "$fake_root/pwsh.$risk_failure"
  if [ "$risk_failure_status" -eq 0 ] || ! grep -Fq '결정론적 pre-push 위험도' <<< "$risk_failure_output"; then
    printf '%s\n' "$risk_failure_output" >&2
    fail "위험도 계산의 $risk_failure 결과를 pre-push가 차단하지 않았습니다."
  fi
  if [ -e "$fake_root/codex.invoked" ]; then
    fail "위험도 계산의 $risk_failure 결과가 Codex 리뷰 실행 전에 차단되지 않았습니다."
  fi
done

if [ ! -e "$fake_root/original-entry-invoked" ] || [ ! -e "$fake_root/runtime-dependency-invoked" ]; then
  fail 'Codex reviewer가 원본 실행 경로와 형제 runtime dependency를 보존하지 않았습니다.'
fi
if [ -e "$fake_root/copied-entry-invoked" ]; then
  fail 'Codex reviewer가 runtime sidecar가 분리되는 복사 실행 파일을 사용했습니다.'
fi

fork_origin_url='https://github.com/example-user/jdsnack-agent-os-project.git'
rm -f "$fake_root/codex.invoked"
(
  cd "$test_worktree"
  printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$base_sha" \
    | PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      run_hook_with_origin_urls "$test_worktree/scripts/pre-push-ai-review.sh" "$fork_origin_url" "$fork_origin_url" "$fork_origin_url"
) >/dev/null
if [ ! -e "$fake_root/codex.invoked" ]; then
  fail 'fork origin의 동일 repository push가 Codex reviewer까지 진행되지 않았습니다.'
fi

rm -f "$fake_root/codex.invoked"
set +e
origin_identity_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      run_hook_with_origin_urls "$test_worktree/scripts/pre-push-ai-review.sh" https://github.com/silverThunder09/jdsnack-agent-os-project https://github.com/silverThunder09/jdsnack-agent-os-project "$fork_origin_url") 2>&1)"
origin_identity_status=$?
set -e
if [ "$origin_identity_status" -eq 0 ] || ! grep -Fq '같은 GitHub repository' <<< "$origin_identity_output"; then
  printf '%s\n' "$origin_identity_output" >&2
  fail 'origin fetch/push repository 불일치를 pre-push가 차단하지 않았습니다.'
fi
if [ -e "$fake_root/codex.invoked" ]; then
  fail 'origin repository 불일치가 Codex reviewer 실행 전에 차단되지 않았습니다.'
fi
set_origin_urls https://github.com/silverThunder09/jdsnack-agent-os-project https://github.com/silverThunder09/jdsnack-agent-os-project

rm -f "$fake_root/codex.invoked"
set +e
tag_output="$(printf 'refs/tags/v1.0.0 %s refs/tags/v1.0.0 %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
tag_status=$?
set -e
if [ "$tag_status" -eq 0 ] || ! grep -Fq 'branch push만 허용됩니다' <<< "$tag_output"; then
  printf '%s\n' "$tag_output" >&2
  fail 'tag ref push를 pre-push가 차단하지 않았습니다.'
fi
if [ -e "$fake_root/codex.invoked" ]; then
  fail 'tag ref push가 Codex reviewer 실행 전에 차단되지 않았습니다.'
fi

set +e
remote_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" upstream https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
remote_status=$?
set -e
if [ "$remote_status" -eq 0 ] || ! grep -Fq 'remote는 origin으로 고정' <<< "$remote_output"; then
  printf '%s\n' "$remote_output" >&2
  fail 'origin 이외 remote push를 pre-push가 차단하지 않았습니다.'
fi
if [ -e "$fake_root/codex.invoked" ]; then
  fail 'origin 이외 remote push가 Codex reviewer 실행 전에 차단되지 않았습니다.'
fi

set +e
url_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://evil.example) 2>&1)"
url_status=$?
set -e
if [ "$url_status" -eq 0 ] || ! grep -Fq 'destination URL은 GitHub owner/repository' <<< "$url_output"; then
  printf '%s\n' "$url_output" >&2
  fail 'origin push URL override를 pre-push가 차단하지 않았습니다.'
fi
if [ -e "$fake_root/codex.invoked" ]; then
  fail 'origin push URL override가 Codex reviewer 실행 전에 차단되지 않았습니다.'
fi

rm -f "$fake_root/codex.invoked"
set +e
non_ff_remote_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$non_ff_remote_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
non_ff_remote_status=$?
set -e
if [ "$non_ff_remote_status" -eq 0 ] || ! grep -Fq 'non-fast-forward/force push' <<< "$non_ff_remote_output"; then
  printf '%s\n' "$non_ff_remote_output" >&2
  fail 'push 대상 HEAD와 무관한 기존 remote tip을 pre-push가 차단하지 않았습니다.'
fi
if [ -e "$fake_root/codex.invoked" ]; then
  fail 'non-fast-forward remote tip이 Codex reviewer 실행 전에 차단되지 않았습니다.'
fi

touch "$fake_root/codex.weak-summary"
set +e
weak_summary_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
weak_summary_status=$?
set -e
rm -f "$fake_root/codex.weak-summary"
if [ "$weak_summary_status" -eq 0 ] || ! grep -Fq '5개 rubric' <<< "$weak_summary_output"; then
  printf '%s\n' "$weak_summary_output" >&2
  fail '실질적인 rubric 근거가 없는 review_summary를 pre-push가 차단하지 않았습니다.'
fi

for unsupported_rubric_status in OK SATISFIED; do
  case "$unsupported_rubric_status" in
    OK) invalid_summary_marker="$fake_root/codex.ok-summary" ;;
    SATISFIED) invalid_summary_marker="$fake_root/codex.satisfied-summary" ;;
  esac
  touch "$invalid_summary_marker"
  set +e
  unsupported_summary_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
    | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
        JDSNACK_REVIEW_BASE_REF="$base_ref" \
        bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
  unsupported_summary_status=$?
  set -e
  rm -f "$invalid_summary_marker"
  if [ "$unsupported_summary_status" -eq 0 ] || ! grep -Fq '5개 rubric' <<< "$unsupported_summary_output"; then
    printf '%s\n' "$unsupported_summary_output" >&2
    fail "review_summary rubric의 $unsupported_rubric_status 상태를 pre-push가 차단하지 않았습니다."
  fi
done

set +e
touch "$fake_root/codex.duplicate-summary"
duplicate_summary_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
duplicate_summary_status=$?
set -e
rm -f "$fake_root/codex.duplicate-summary"
if [ "$duplicate_summary_status" -eq 0 ] || ! grep -Fq '5개 rubric' <<< "$duplicate_summary_output"; then
  printf '%s\n' "$duplicate_summary_output" >&2
  fail '중복 rubric·conclusion review_summary를 pre-push가 차단하지 않았습니다.'
fi

set +e
touch "$fake_root/codex.invalid-score"
invalid_score_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
invalid_score_status=$?
set -e
rm -f "$fake_root/codex.invalid-score"
if [ "$invalid_score_status" -eq 0 ] || ! grep -Fq 'score 필드가 정확히 하나' <<< "$invalid_score_output"; then
  printf '%s\n' "$invalid_score_output" >&2
  fail '범위를 벗어난 score를 pre-push가 차단하지 않았습니다.'
fi

touch "$fake_root/codex.duplicate"
set +e
duplicate_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
duplicate_status=$?
set -e
rm -f "$fake_root/codex.duplicate"
if [ "$duplicate_status" -eq 0 ] || ! grep -Fq 'decision 필드가 정확히 하나' <<< "$duplicate_output"; then
  printf '%s\n' "$duplicate_output" >&2
  fail '중복된 구조화 decision 필드를 pre-push가 차단하지 않았습니다.'
fi

for duplicate_field in risk-score review-labels; do
  touch "$fake_root/codex.duplicate-$duplicate_field"
  set +e
  duplicate_field_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
    | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
        JDSNACK_REVIEW_BASE_REF="$base_ref" \
        bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
  duplicate_field_status=$?
  set -e
  rm -f "$fake_root/codex.duplicate-$duplicate_field"
  if [ "$duplicate_field_status" -eq 0 ] || ! grep -Fq "${duplicate_field//-/_} 필드가 정확히 하나" <<< "$duplicate_field_output"; then
    printf '%s\n' "$duplicate_field_output" >&2
    fail "중복된 ${duplicate_field//-/_} 필드를 pre-push가 차단하지 않았습니다."
  fi
done

touch "$fake_root/codex.malformed-findings"
set +e
malformed_findings_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
malformed_findings_status=$?
set -e
rm -f "$fake_root/codex.malformed-findings"
if [ "$malformed_findings_status" -eq 0 ] || ! grep -Fq 'findings는' <<< "$malformed_findings_output"; then
  printf '%s\n' "$malformed_findings_output" >&2
  fail '비정형 findings 항목을 pre-push가 차단하지 않았습니다.'
fi

set +e
touch "$fake_root/codex.failure"
reviewer_failure_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
reviewer_failure_status=$?
set -e
rm -f "$fake_root/codex.failure"
if [ "$reviewer_failure_status" -eq 0 ] || ! grep -Fq '리뷰를 완료하지 못했습니다' <<< "$reviewer_failure_output"; then
  printf '%s\n' "$reviewer_failure_output" >&2
  fail 'Codex reviewer 실패 경로가 제한된 PATH에서도 hook 도구를 사용할 수 없습니다.'
fi

set +e
head_mismatch_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$base_sha" "$base_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
head_mismatch_status=$?
set -e
if [ "$head_mismatch_status" -eq 0 ] || ! grep -Fq '현재 checkout의 HEAD와' <<< "$head_mismatch_output"; then
  printf '%s\n' "$head_mismatch_output" >&2
  fail 'push head와 local HEAD 불일치를 pre-push가 차단하지 않았습니다.'
fi

rm -f "$fake_root/codex.invoked"
set +e
destination_ref_mismatch_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/main %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
destination_ref_mismatch_status=$?
set -e
if [ "$destination_ref_mismatch_status" -eq 0 ] || ! grep -Fq 'destination ref가 현재 checkout 브랜치' <<< "$destination_ref_mismatch_output"; then
  printf '%s\n' "$destination_ref_mismatch_output" >&2
  fail '현재 브랜치가 아닌 원격 destination ref push를 pre-push가 차단하지 않았습니다.'
fi
if [ -e "$fake_root/codex.invoked" ]; then
  fail '원격 destination ref 불일치가 Codex reviewer 실행 전에 차단되지 않았습니다.'
fi

rm -f "$fake_root/codex.invoked"
set +e
source_ref_mismatch_output="$(printf 'refs/heads/codex/unreviewed %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
source_ref_mismatch_status=$?
set -e
if [ "$source_ref_mismatch_status" -eq 0 ] || ! grep -Fq 'local ref가 현재 checkout 브랜치' <<< "$source_ref_mismatch_output"; then
  printf '%s\n' "$source_ref_mismatch_output" >&2
  fail '현재 브랜치가 아닌 local ref push를 pre-push가 차단하지 않았습니다.'
fi
if [ -e "$fake_root/codex.invoked" ]; then
  fail 'local ref 불일치가 Codex reviewer 실행 전에 차단되지 않았습니다.'
fi

touch "$fake_root/codex.bad-risk"
set +e
bad_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
bad_status=$?
set -e
rm -f "$fake_root/codex.bad-risk"
if [ "$bad_status" -eq 0 ] || ! grep -Fq 'push를 차단합니다' <<< "$bad_output"; then
  printf '%s\n' "$bad_output" >&2
  fail '불일치한 위험도 결과를 pre-push가 차단하지 않았습니다.'
fi

set +e
touch "$fake_root/codex.blocking"
blocking_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
blocking_status=$?
set -e
rm -f "$fake_root/codex.blocking"
if [ "$blocking_status" -eq 0 ] || ! grep -Fq 'blocker/major 또는 P0/P1' <<< "$blocking_output"; then
  printf '%s\n' "$blocking_output" >&2
  fail 'blocker/P1 findings를 pre-push가 차단하지 않았습니다.'
fi

set +e
multi_output="$(printf 'refs/heads/codex/one %s refs/remotes/origin/one %s\nrefs/heads/codex/two %s refs/remotes/origin/two %s\n' "$head_sha" "$head_sha" "$head_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
multi_status=$?
set -e
if [ "$multi_status" -eq 0 ] || ! grep -Fq '여러 ref가 한 번에 push되어' <<< "$multi_output"; then
  printf '%s\n' "$multi_output" >&2
  fail '다중 ref push를 pre-push가 차단하지 않았습니다.'
fi

rm -f "$fake_root/codex.invoked"
set +e
mixed_update_delete_output="$(printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\nrefs/heads/codex/deleted 0000000000000000000000000000000000000000 refs/heads/codex/deleted %s\n' "$head_sha" "$base_sha" "$head_sha" \
  | (cd "$test_worktree" && PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project) 2>&1)"
mixed_update_delete_status=$?
set -e
if [ "$mixed_update_delete_status" -eq 0 ] || ! grep -Fq '여러 ref가 한 번에 push되어' <<< "$mixed_update_delete_output"; then
  printf '%s\n' "$mixed_update_delete_output" >&2
  fail 'branch update와 branch deletion을 함께 보낸 push를 pre-push가 차단하지 않았습니다.'
fi
if [ -e "$fake_root/codex.invoked" ]; then
  fail '혼합 update/delete push가 다중 ref 검사 전에 Codex reviewer를 실행했습니다.'
fi

printf '\ndelete-only dirty fixture\n' >> "$test_worktree/scripts/README.md"
rm -f "$fake_root/codex.invoked"
set +e
delete_only_output="$(
  cd "$test_worktree"
  printf 'refs/heads/codex/pre-push-test 0000000000000000000000000000000000000000 refs/heads/codex/pre-push-test %s\n' "$head_sha" \
    | PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project 2>&1
)"
delete_only_status=$?
set -e
if [ "$delete_only_status" -eq 0 ] || ! grep -Fq 'Codex 리뷰 전에 staged·working-tree 변경' <<< "$delete_only_output"; then
  printf '%s\n' "$delete_only_output" >&2
  fail '삭제 ref 전용 push에서도 dirty checkout을 pre-push가 차단하지 않았습니다.'
fi
if [ -e "$fake_root/codex.invoked" ]; then
  fail '삭제 ref 전용 dirty checkout이 Codex reviewer 실행 전에 차단되지 않았습니다.'
fi

printf '\npre-push tracked fixture\n' >> "$test_worktree/scripts/README.md"
rm -f "$fake_root/codex.invoked"
set +e
tracked_output="$(
  cd "$test_worktree"
  printf 'refs/heads/codex/pre-push-test %s refs/heads/codex/pre-push-test %s\n' "$head_sha" '0000000000000000000000000000000000000000' \
    | PATH="$fake_root:$PATH" \
      JDSNACK_REVIEW_BASE_REF="$base_ref" \
      bash "$test_worktree/scripts/pre-push-ai-review.sh" origin https://github.com/silverThunder09/jdsnack-agent-os-project 2>&1
)"
tracked_status=$?
set -e
if [ "$tracked_status" -eq 0 ] || ! grep -Fq 'tracked checkout 상태가 다릅니다' <<< "$tracked_output"; then
  printf '%s\n' "$tracked_output" >&2
  fail 'tracked dirty checkout을 pre-push가 차단하지 않았습니다.'
fi
if [ -e "$fake_root/codex.invoked" ]; then
  fail 'tracked dirty checkout이 Codex reviewer 실행 전에 차단되지 않았습니다.'
fi

echo 'Pre-push AI review contract tests passed'
