#!/usr/bin/env bash
set -euo pipefail

WORKTREE=""
BRANCH=""
BASE_SHA=""
CREATE_ONLY=false
MAX_ATTEMPTS="${CODEX_PUSH_ATTEMPTS:-3}"
RETRY_DELAY="${CODEX_PUSH_RETRY_DELAY_SECONDS:-5}"

usage() {
    cat <<'USAGE'
Usage: scripts/publish-codex-branch.sh --worktree PATH --branch codex/... [--base-sha SHA] [--create-only]

Publishes the worktree HEAD to origin and verifies the remote branch SHA.
With --create-only, an existing remote branch is left untouched.
Exit codes:
  0  push and remote verification succeeded
  20 push or remote verification failed
  2  invalid command-line arguments
USAGE
}

fail() {
    printf 'codex push failed: %s\n' "$1" >&2
    exit 20
}

git_with_github_auth() {
    if [ -n "${GH_TOKEN:-}" ]; then
        local basic_credential
        basic_credential="$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\r\n')" || return $?
        # Clear checkout headers before adding the Git HTTP Basic credential.
        GIT_TERMINAL_PROMPT=0 \
        GIT_CONFIG_COUNT=2 \
        GIT_CONFIG_KEY_0='http.https://github.com/.extraheader' \
        GIT_CONFIG_VALUE_0='' \
        GIT_CONFIG_KEY_1='http.https://github.com/.extraheader' \
        GIT_CONFIG_VALUE_1="AUTHORIZATION: basic $basic_credential" \
        git "$@"
    else
        git "$@"
    fi
}

while [ "$#" -gt 0 ]; do
    case "$1" in
        --worktree)
            [ "$#" -ge 2 ] || { usage >&2; exit 2; }
            WORKTREE="$2"
            shift 2
            ;;
        --branch)
            [ "$#" -ge 2 ] || { usage >&2; exit 2; }
            BRANCH="$2"
            shift 2
            ;;
        --base-sha)
            [ "$#" -ge 2 ] || { usage >&2; exit 2; }
            BASE_SHA="$2"
            shift 2
            ;;
        --create-only)
            CREATE_ONLY=true
            shift
            ;;
        --help|-h)
            usage
            exit 0
            ;;
        *)
            usage >&2
            exit 2
            ;;
    esac
done

[ -n "$WORKTREE" ] || { usage >&2; exit 2; }
[ -n "$BRANCH" ] || { usage >&2; exit 2; }
[ -d "$WORKTREE" ] || fail "worktree does not exist: $WORKTREE"
case "$MAX_ATTEMPTS" in
    ''|*[!0-9]*|0) fail "CODEX_PUSH_ATTEMPTS must be a positive integer" ;;
esac

current_branch="$(git -C "$WORKTREE" symbolic-ref --quiet --short HEAD 2>/dev/null || true)"
[ "$current_branch" = "$BRANCH" ] || fail "worktree branch does not match publish branch"

if ! git_with_github_auth -C "$WORKTREE" fetch origin main --prune >/dev/null 2>&1; then
    fail "could not refresh origin/main before publishing"
fi

local_sha="$(git -C "$WORKTREE" rev-parse HEAD 2>/dev/null || true)"
[ -n "$local_sha" ] || fail "cannot resolve worktree HEAD"
if [ -n "$BASE_SHA" ] && [ "$local_sha" = "$BASE_SHA" ]; then
    fail "Codex did not create a new commit"
fi

if ! git -C "$WORKTREE" diff --quiet || ! git -C "$WORKTREE" diff --cached --quiet; then
    fail "worktree has uncommitted changes"
fi

if ! git -C "$WORKTREE" merge-base --is-ancestor refs/remotes/origin/main "$local_sha"; then
    fail "origin/main advanced; rebase the branch before publishing"
fi

push_options=()
if [ "$CREATE_ONLY" = true ]; then
    # The empty expected value requires the remote ref to be absent.
    push_options+=("--force-with-lease=refs/heads/$BRANCH:")
fi

last_error=""
attempt=1
while [ "$attempt" -le "$MAX_ATTEMPTS" ]; do
    last_error=""
    if ! push_output="$(git_with_github_auth -C "$WORKTREE" push "${push_options[@]}" origin "refs/heads/$BRANCH:refs/heads/$BRANCH" 2>&1)"; then
        last_error="${push_output:-git push failed}"
    fi
    printf '%s\n' "$push_output" >&2

    # A retry can be rejected after the first attempt created the ref.
    if [ -z "$last_error" ] || [ "$CREATE_ONLY" = true ]; then
        if remote_payload="$(git_with_github_auth -C "$WORKTREE" ls-remote --exit-code origin "refs/heads/$BRANCH" 2>&1)"; then
            remote_sha="$(printf '%s\n' "$remote_payload" | awk 'NR == 1 { print $1 }')"
            if [ "$remote_sha" = "$local_sha" ]; then
                printf 'codex push verified: %s -> origin/%s\n' "$local_sha" "$BRANCH"
                exit 0
            fi
            last_error="${last_error:-origin/$BRANCH is ${remote_sha:-unreadable} but worktree HEAD is $local_sha}"
        else
            last_error="${last_error:-cannot verify origin/$BRANCH: $remote_payload}"
        fi
    fi

    if [ "$attempt" -lt "$MAX_ATTEMPTS" ]; then
        printf 'codex push attempt %s/%s failed; retrying in %ss\n' "$attempt" "$MAX_ATTEMPTS" "$RETRY_DELAY" >&2
        sleep "$RETRY_DELAY"
    fi
    attempt=$((attempt + 1))
done

fail "$last_error"
