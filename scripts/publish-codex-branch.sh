#!/usr/bin/env bash
set -euo pipefail

WORKTREE=""
BRANCH=""
BASE_SHA=""
CREATE_ONLY=false
SYNC_MAIN=false
RESUME=false
PR_BODY_FILE=""
PREFLIGHT_ATTEMPT=1
MAX_ATTEMPTS="${CODEX_PUSH_ATTEMPTS:-3}"
RETRY_DELAY="${CODEX_PUSH_RETRY_DELAY_SECONDS:-5}"

usage() {
    cat <<'USAGE'
Usage: scripts/publish-codex-branch.sh --worktree PATH --branch codex/... [--base-sha SHA] [--create-only [--sync-main | --resume]] [--pr-body-file PATH [--preflight-attempt NUMBER]]

Publishes the worktree HEAD to origin and verifies the remote branch SHA.
With --create-only, an existing remote branch is left untouched.
With --sync-main, merge and validate a newer main before creating the branch.
With --resume, also validate a retained commit whose main is already current.
With --pr-body-file, validate the PR contract and record the result in the body.
Exit codes:
  0  push and remote verification succeeded
  20 push or remote verification failed
  21 local PR contract or document harness failed before push
  2  invalid command-line arguments
USAGE
}

fail() {
    printf 'codex push failed: %s\n' "$1" >&2
    exit 20
}

integration_failed() {
    if [ -n "${JDSNACK_LOOP_FAILURE_FILE:-}" ]; then
        printf '%s\n' "$1" > "$JDSNACK_LOOP_FAILURE_FILE" || true
    fi
    fail "$2"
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

refresh_main() {
    git_with_github_auth -C "$WORKTREE" fetch origin main --prune >/dev/null 2>&1 ||
        fail "could not refresh origin/main before publishing"
    main_sha="$(git -C "$WORKTREE" rev-parse --verify refs/remotes/origin/main)" ||
        fail "cannot resolve origin/main"
}

# On the Windows loop worker this script runs in WSL, but Java and Node are
# installed on Windows (the same tools Codex used for the ticket). Run the
# build tools through Windows PowerShell there; elsewhere run them directly.
# JDSNACK_BUILD_TOOLS=windows|native overrides the detection (tests use it so
# they behave the same on the Windows worker's WSL as on Linux CI).
use_windows_build_tools() {
    case "${JDSNACK_BUILD_TOOLS:-auto}" in
        windows) return 0 ;;
        native) return 1 ;;
    esac
    command -v powershell.exe >/dev/null 2>&1 && command -v wslpath >/dev/null 2>&1
}

# A Gradle daemon started here would inherit PowerShell's stdout and keep the
# WSL pipe open after the build ends, so the publish step never returns
# (#405 hung 90 minutes after "BUILD SUCCESSFUL"). Builds run --no-daemon.
run_windows_build() {
    local dir="$1" script="$2" windows_dir
    windows_dir="$(wslpath -w "$dir")" || return 1
    windows_dir="${windows_dir//\'/\'\'}"
    powershell.exe -NoProfile -NonInteractive -Command \
        "Set-Location -LiteralPath '$windows_dir' -ErrorAction Stop; $script; exit \$LASTEXITCODE" </dev/null
}

# Processes left over from the implementation step (a Vite or Playwright web
# server that outlived a killed e2e run, Gradle, Node) keep files in the work
# copy open, so npm ci cannot replace node_modules (#418: EPERM unlink on the
# rolldown binary). Stop only processes whose command line names this work copy.
release_worktree_processes() {
    local windows_dir cleanup_script
    windows_dir="$(wslpath -w "$WORKTREE")" || return 0
    cleanup_script="$(wslpath -aw "$(dirname "${BASH_SOURCE[0]}")/stop-worktree-processes.ps1")" || return 0
    powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$cleanup_script" -Worktree "$windows_dir" \
        </dev/null >/dev/null 2>&1 || true
}

run_backend_tests() {
    if use_windows_build_tools; then
        run_windows_build "$WORKTREE/backend" '& .\gradlew.bat --no-daemon test'
    else
        (cd backend && bash ./gradlew test)
    fi
}

# The worker PC runs this revalidation while other work shares the machine, so
# slow UI tests can pass the 5s Vitest default only on an idle machine. Allow
# more time per test here; PR CI still runs the suite with the project default.
FRONTEND_TEST_TIMEOUT_MS="${JDSNACK_FRONTEND_TEST_TIMEOUT_MS:-30000}"

run_frontend_tests() {
    if use_windows_build_tools; then
        run_windows_build "$WORKTREE/frontend" "npm ci --no-audit --no-fund; if (\$LASTEXITCODE) { exit \$LASTEXITCODE }; npm run test -- --testTimeout=$FRONTEND_TEST_TIMEOUT_MS"
    else
        (cd frontend && npm ci --no-audit --no-fund && npm run test -- --testTimeout="$FRONTEND_TEST_TIMEOUT_MS")
    fi
}

validate_integrated_head() (
    unset GH_TOKEN GITHUB_TOKEN JDSNACK_LOOP_FAILURE_FILE
    cd "$WORKTREE" || return 1
    git diff --check "$main_sha" "$local_sha" || return 1
    if use_windows_build_tools; then
        release_worktree_processes
    fi
    if ! git diff --quiet --no-renames "$main_sha" "$local_sha" -- backend/; then
        run_backend_tests || return 1
    fi
    if ! git diff --quiet --no-renames "$main_sha" "$local_sha" -- frontend/; then
        run_frontend_tests || return 1
    fi
)

validate_docs() {
    local status=0 output
    output="$(bash scripts/docs-harness.sh --worker 2>&1)" || status=$?
    printf '%s\n' "$output" >&2
    if [ "$status" -eq 75 ] && [ "${output##*$'\n'}" != 'docs harness: Windows profile fixture failure (#418)' ]; then
        return 1
    fi
    return "$status"
}

validate_preflight() (
    unset GH_TOKEN GITHUB_TOKEN JDSNACK_LOOP_FAILURE_FILE
    cd "$WORKTREE" || return 1
    local docs_status=0 contract_status=0 docs_result title annotated
    docs_result='문서 하네스 대상 경로 변경 없음'
    if ! git diff --quiet --no-renames "$main_sha" "$local_sha" -- scripts/ .github/ .agent-os/ docs/ evals/ \
        AGENTS.md README.md backends.json backend/README.md frontend/README.md; then
        validate_docs || docs_status=$?
        docs_result='문서 하네스 통과'
    fi
    case "$docs_status" in
        0) ;;
        75)
            printf 'warning: docs harness hit the Windows profile fixture issue (#418); PR CI will run it again\n' >&2
            docs_result='문서 하네스의 Windows 전용 오류는 경고 처리 (#418)'
            ;;
        *) docs_result='문서 하네스 실패' ;;
    esac

    if [ -n "$PR_BODY_FILE" ]; then
        if [ ! -s "$PR_BODY_FILE" ]; then
            printf 'ERROR: PR 본문 파일이 없거나 비어 있습니다.\n' >&2
            return 1
        fi
        title="$(git log --encoding=UTF-8 --reverse --no-merges --format=%B "$main_sha..$local_sha" -- | sed -n '1p')" || return 1
        annotated="$(mktemp "${PR_BODY_FILE}.XXXXXX")" || return 1
        trap 'rm -f "$annotated"' EXIT
        awk -v result="- 게시 전 로컬 PR 계약 통과 (검사 ${preflight_count}회, 수정 재시도 $((PREFLIGHT_ATTEMPT - 1))회). $docs_result. <!-- jdsnack-local-preflight -->" '
            /^- 게시 전 로컬 PR 계약 통과 .*<!-- jdsnack-local-preflight -->[[:space:]]*$/ { next }
            { print }
            !added && /^## 수행한 테스트([[:space:]]|$)/ { print ""; print result; added=1 }
        ' "$PR_BODY_FILE" > "$annotated" || return 1
        bash "$PUBLISH_SCRIPTS/pr-contract-test.sh" --local --base "$main_sha" --title "$title" --body-file "$annotated" || contract_status=$?
        [ "$contract_status" -eq 0 ] && { [ "$docs_status" -eq 0 ] || [ "$docs_status" -eq 75 ]; } || return 1
        mv -f "$annotated" "$PR_BODY_FILE" || return 1
        printf '%s\n' "$title" > "$PR_BODY_FILE.title" || return 1
    fi
    [ "$docs_status" -eq 0 ] || [ "$docs_status" -eq 75 ]
)

require_preflight() {
    local preflight_count=0
    if [ -n "$PR_BODY_FILE" ]; then
        rm -f "$PR_BODY_FILE.title"
        if [ -s "$PR_BODY_FILE.count" ]; then
            read -r preflight_count < "$PR_BODY_FILE.count"
            [[ "$preflight_count" =~ ^(0|[1-9][0-9]*)$ ]] || fail "invalid local preflight count"
        fi
        preflight_count=$((preflight_count + 1))
        printf '%s\n' "$preflight_count" > "$PR_BODY_FILE.count"
    fi
    if ! validate_preflight; then
        if [ -n "${JDSNACK_LOOP_FAILURE_FILE:-}" ]; then
            printf '%s\n' local_preflight_failed > "$JDSNACK_LOOP_FAILURE_FILE"
        fi
        printf 'codex push blocked: local PR preflight failed (attempt %s)\n' "$PREFLIGHT_ATTEMPT" >&2
        exit 21
    fi
}

prepare_create_only_head() {
    local remote_payload remote_code=0 previous_main attempt validate_builds="$RESUME"
    remote_payload="$(git_with_github_auth -C "$WORKTREE" ls-remote --exit-code origin "refs/heads/$BRANCH" 2>&1)" || remote_code=$?
    case "$remote_code" in
        0)
            if [ "${remote_payload%%$'\t'*}" = "$local_sha" ]; then
                if [ -n "$PR_BODY_FILE" ] && [ ! -s "$PR_BODY_FILE.title" ]; then
                    main_sha="$(git -C "$WORKTREE" merge-base "$main_sha" "$local_sha")" || fail "cannot resolve the PR merge base"
                    require_preflight
                fi
                printf 'codex push verified: %s -> origin/%s\n' "$local_sha" "$BRANCH"
                exit 0
            fi
            fail "origin/$BRANCH already exists at a different commit"
            ;;
        2) ;; # No remote branch yet.
        *) fail "cannot verify origin/$BRANCH: $remote_payload" ;;
    esac

    # Check again after the tests in case main moves while they run.
    for attempt in 1 2 3; do
        if ! git -C "$WORKTREE" merge-base --is-ancestor "$main_sha" "$local_sha"; then
            if ! env -u GH_TOKEN -u GITHUB_TOKEN -u JDSNACK_LOOP_FAILURE_FILE git -C "$WORKTREE" \
                -c user.name='JDSnack loop worker' -c user.email='jdsnack-loop@users.noreply.github.com' \
                -c rerere.enabled=false merge --no-edit "$main_sha"; then
                local unmerged
                unmerged="$(git -C "$WORKTREE" diff --name-only --diff-filter=U)"
                if git -C "$WORKTREE" rev-parse --verify -q MERGE_HEAD >/dev/null; then
                    if ! git -C "$WORKTREE" merge --abort; then
                        [ -z "$unmerged" ] || integration_failed main_merge_conflict "conflict while merging origin/main; could not abort the merge"
                        fail "could not abort the origin/main merge"
                    fi
                fi
                [ -z "$unmerged" ] || integration_failed main_merge_conflict "conflict while merging origin/main"
                fail "could not merge origin/main"
            fi
            local_sha="$(git -C "$WORKTREE" rev-parse HEAD)" || fail "cannot resolve the merged HEAD"
            validate_builds=true
        fi

        if [ "$validate_builds" = true ]; then
            validate_integrated_head || integration_failed main_validation_failed "validation after integrating origin/main failed"
        fi
        require_preflight
        [ "$(git -C "$WORKTREE" rev-parse HEAD)" = "$local_sha" ] && assert_clean ||
            integration_failed main_validation_failed "validation changed the worktree or HEAD"

        previous_main="$main_sha"
        refresh_main
        [ "$main_sha" != "$previous_main" ] || return 0
    done
    fail "origin/main advanced during validation; retry publishing the retained worktree"
}

assert_clean() {
    local changes
    changes="$(git -C "$WORKTREE" status --porcelain --untracked-files=normal)" || return 1
    [ -z "$changes" ] && ! git -C "$WORKTREE" rev-parse --verify -q MERGE_HEAD >/dev/null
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
        --pr-body-file|--preflight-attempt)
            [ "$#" -ge 2 ] || { usage >&2; exit 2; }
            if [ "$1" = --pr-body-file ]; then PR_BODY_FILE="$2"; else PREFLIGHT_ATTEMPT="$2"; fi
            shift 2
            ;;
        --create-only)
            CREATE_ONLY=true
            shift
            ;;
        --sync-main)
            SYNC_MAIN=true
            shift
            ;;
        --resume)
            SYNC_MAIN=true
            RESUME=true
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
[ "$SYNC_MAIN" = false ] || [ "$CREATE_ONLY" = true ] || { usage >&2; exit 2; }
[ -z "$PR_BODY_FILE" ] || [ "$SYNC_MAIN" = true ] || { usage >&2; exit 2; }
[[ "$PREFLIGHT_ATTEMPT" =~ ^[1-3]$ ]] || { usage >&2; exit 2; }
[ -d "$WORKTREE" ] || fail "worktree does not exist: $WORKTREE"
PUBLISH_SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
case "$PR_BODY_FILE" in
    ''|/*|[a-zA-Z]:/*) ;;
    *) PR_BODY_FILE="$PWD/$PR_BODY_FILE" ;;
esac
case "$MAX_ATTEMPTS" in
    ''|*[!0-9]*|0) fail "CODEX_PUSH_ATTEMPTS must be a positive integer" ;;
esac

current_branch="$(git -C "$WORKTREE" symbolic-ref --quiet --short HEAD 2>/dev/null || true)"
[ "$current_branch" = "$BRANCH" ] || fail "worktree branch does not match publish branch"

refresh_main

local_sha="$(git -C "$WORKTREE" rev-parse HEAD 2>/dev/null || true)"
[ -n "$local_sha" ] || fail "cannot resolve worktree HEAD"
if [ -n "$BASE_SHA" ] && [ "$local_sha" = "$BASE_SHA" ]; then
    fail "Codex did not create a new commit"
fi

if ! git -C "$WORKTREE" diff --quiet || ! git -C "$WORKTREE" diff --cached --quiet; then
    fail "worktree has uncommitted changes"
fi

if [ "$RESUME" = true ] || [ -n "$PR_BODY_FILE" ] || ! git -C "$WORKTREE" merge-base --is-ancestor "$main_sha" "$local_sha"; then
    [ "$SYNC_MAIN" = true ] || fail "origin/main advanced; rebase the branch before publishing"
    assert_clean || fail "worktree has uncommitted changes or an unfinished merge"
    prepare_create_only_head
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
