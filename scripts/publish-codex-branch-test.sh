#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PUBLISH="$ROOT_DIR/scripts/publish-codex-branch.sh"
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
no_commit_output="$(CODEX_PUSH_ATTEMPTS=1 "$PUBLISH" --worktree "$TEST_ROOT/work" --branch codex/example --base-sha "$base_sha" 2>&1)"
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
output="$(CODEX_PUSH_ATTEMPTS=1 CODEX_PUSH_RETRY_DELAY_SECONDS=0 "$PUBLISH" --worktree "$TEST_ROOT/work" --branch codex/example --base-sha "$base_sha")"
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
auth_output="$(PATH="$TEST_ROOT/bin:$PATH" GIT_AUTH_LOG="$auth_log" GIT_REAL_BIN="$real_git" GH_TOKEN=fixture-token CODEX_PUSH_ATTEMPTS=1 CODEX_PUSH_RETRY_DELAY_SECONDS=0 "$PUBLISH" --worktree "$TEST_ROOT/work" --branch codex/auth --base-sha "$auth_base_sha")"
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
    "$PUBLISH" --worktree "$TEST_ROOT/work" --branch codex/retry --base-sha "$retry_base_sha" --create-only)"
assert_eq "codex push verified: $retry_head -> origin/codex/retry" "$retry_output" "create-only retry verification"
assert_eq "$(printf '%s\n' push ls-remote push ls-remote)" "$(cat "$TEST_ROOT/git-retry.log")" "create-only retry operations"

set +e
mismatched_output="$(CODEX_PUSH_ATTEMPTS=1 "$PUBLISH" --worktree "$TEST_ROOT/work" --branch codex/other 2>&1)"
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
stale_output="$(CODEX_PUSH_ATTEMPTS=1 "$PUBLISH" --worktree "$TEST_ROOT/work" --branch codex/example --base-sha "$local_sha" 2>&1)"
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

printf 'Codex branch publish tests passed\n'
