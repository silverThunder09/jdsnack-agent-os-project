#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="${REPO_ROOT:-$(git rev-parse --show-toplevel 2>/dev/null || true)}"
BRANCH=""
WORKTREE=""
STANDALONE="${CODEX_WINDOWS_WORKTREE:-false}"

usage() {
    cat <<'USAGE'
Usage: scripts/create-codex-worktree.sh --branch codex/...|automation/spec-... --worktree PATH [--standalone]

Fetches origin/main and creates a new Codex worktree from that exact remote base.
Use --standalone to keep the branch and Git metadata in a separate clone.
Without --standalone, the branch must not already exist in the source repository.
USAGE
}

fail() {
    printf 'codex worktree creation failed: %s\n' "$1" >&2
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
        --branch)
            [ "$#" -ge 2 ] || { usage >&2; exit 2; }
            BRANCH="$2"
            shift 2
            ;;
        --worktree)
            [ "$#" -ge 2 ] || { usage >&2; exit 2; }
            WORKTREE="$2"
            shift 2
            ;;
        --standalone)
            STANDALONE=true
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

[ -n "$REPO_ROOT" ] || fail "repository root is unknown"
[ -n "$BRANCH" ] || { usage >&2; exit 2; }
[ -n "$WORKTREE" ] || { usage >&2; exit 2; }
case "$BRANCH" in
    codex/*|automation/spec-*) ;;
    *) fail "branch must use the codex/ or automation/spec- prefix" ;;
esac
[ "$WORKTREE" != "$REPO_ROOT" ] || fail "worktree must be separate from the repository root"

git_with_github_auth -C "$REPO_ROOT" fetch origin main --prune >&2 || fail "could not fetch origin/main"
git -C "$REPO_ROOT" show-ref --verify --quiet refs/remotes/origin/main || fail "origin/main is unavailable"

if [ -e "$WORKTREE" ] && [ "$(find "$WORKTREE" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]; then
    fail "worktree path is not empty: $WORKTREE"
fi

if [ "$STANDALONE" = true ]; then
    origin_url="$(git -C "$REPO_ROOT" remote get-url origin 2>/dev/null || true)"
    origin_push_url="$(git -C "$REPO_ROOT" remote get-url --push origin 2>/dev/null || true)"
    [ -n "$origin_url" ] || fail "origin URL is unavailable"
    git clone --no-hardlinks --no-checkout "$REPO_ROOT" "$WORKTREE" >&2 || fail "standalone Codex clone failed"
    git -C "$WORKTREE" remote set-url origin "$origin_url" || fail "could not set standalone clone origin URL"
    if [ -n "$origin_push_url" ]; then
        git -C "$WORKTREE" remote set-url --push origin "$origin_push_url" || fail "could not set standalone clone push URL"
    fi
    base_sha="$(git -C "$REPO_ROOT" rev-parse refs/remotes/origin/main)"
    git -C "$WORKTREE" update-ref refs/remotes/origin/main "$base_sha" || fail "could not copy origin/main to standalone clone"
    # The clone can inherit the source checkout's current branch name.
    git -C "$WORKTREE" switch -C "$BRANCH" "$base_sha" >&2 || fail "standalone Codex branch creation failed"
else
    git -C "$REPO_ROOT" worktree add -b "$BRANCH" "$WORKTREE" refs/remotes/origin/main >&2 || fail "git worktree add failed"
fi
printf 'created %s from origin/main at %s\n' "$BRANCH" "$(git -C "$WORKTREE" rev-parse HEAD)"
