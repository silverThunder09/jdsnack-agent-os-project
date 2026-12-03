#!/usr/bin/env bash
#
# Real job-posting e2e for /api/jd/fetch.
#
# Runs the backend of a checked-out PR head with the runner's local Gemini key and
# calls /api/jd/fetch with real Wanted/Saramin/JobKorea posting URLs. This is the
# only harness step that reaches real job boards and real Gemini OCR; CI smoke and
# Playwright e2e use fixtures and route mocks.
#
# Usage:
#   scripts/real-url-e2e.sh --worktree <pr-head-checkout> --env-file <local .env>
#   scripts/real-url-e2e.sh --base-url http://localhost:8080   # already running backend
#
# Exit codes: 0 all cases passed, 1 a case failed, 2 usage/setup error.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CASES_FILE="${JDSNACK_REAL_E2E_CASES:-$SCRIPT_DIR/real-url-e2e-cases.json}"
ENV_FILE="${JDSNACK_REAL_E2E_ENV_FILE:-}"
WORKTREE=""
BASE_URL=""
PORT="${JDSNACK_REAL_E2E_PORT:-18080}"
REPORT_FILE=""
REQUEST_TIMEOUT="${JDSNACK_REAL_E2E_REQUEST_TIMEOUT:-150}"
STARTUP_TIMEOUT="${JDSNACK_REAL_E2E_STARTUP_TIMEOUT:-180}"
BACKEND_PID=""
WORK_DIR=""

usage() {
    sed -n '3,16p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

setup_error() {
    printf 'real-url-e2e setup error: %s\n' "$1" >&2
    exit 2
}

while [ "$#" -gt 0 ]; do
    case "$1" in
        --worktree) WORKTREE="${2:-}"; shift 2 ;;
        --env-file) ENV_FILE="${2:-}"; shift 2 ;;
        --cases) CASES_FILE="${2:-}"; shift 2 ;;
        --base-url) BASE_URL="${2:-}"; shift 2 ;;
        --port) PORT="${2:-}"; shift 2 ;;
        --report) REPORT_FILE="${2:-}"; shift 2 ;;
        -h|--help) usage; exit 0 ;;
        *) usage >&2; setup_error "unknown argument: $1" ;;
    esac
done

command -v jq >/dev/null 2>&1 || setup_error "jq is required"
command -v curl >/dev/null 2>&1 || setup_error "curl is required"
[ -f "$CASES_FILE" ] || setup_error "cases file not found: $CASES_FILE"
jq -e 'type == "array" and length > 0 and all(.[]; (.id|type) == "string" and (.url|type) == "string" and (.sourceSite|type) == "string")' \
    "$CASES_FILE" >/dev/null 2>&1 || setup_error "cases file must be a non-empty array of {id,url,sourceSite}"
case "$PORT" in ''|*[!0-9]*) setup_error "port must be numeric" ;; esac

cleanup() {
    if [ -n "$BACKEND_PID" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
        kill "$BACKEND_PID" 2>/dev/null || true
        wait "$BACKEND_PID" 2>/dev/null || true
    fi
    if [ -n "$WORK_DIR" ]; then
        rm -rf "$WORK_DIR"
    fi
}
trap cleanup EXIT

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/jdsnack-real-e2e.XXXXXX")"

start_backend() {
    [ -d "$WORKTREE/backend" ] || setup_error "--worktree must contain backend/: $WORKTREE"
    [ -n "$ENV_FILE" ] || setup_error "--env-file or JDSNACK_REAL_E2E_ENV_FILE is required"
    [ -f "$ENV_FILE" ] || setup_error "env file not found: $ENV_FILE"

    # The key is loaded only into the backend process and never printed.
    if ! (set -a; . "$ENV_FILE"; set +a; [ -n "${GEMINI_API_KEY:-}" ]); then
        setup_error "GEMINI_API_KEY is required in the env file; real OCR cannot be skipped"
    fi

    printf 'Building backend jar from %s\n' "$WORKTREE"
    (cd "$WORKTREE/backend" && ./gradlew --no-daemon -q bootJar -x test) || setup_error "backend build failed"
    local jar
    jar="$(find "$WORKTREE/backend/build/libs" -maxdepth 1 -name '*.jar' ! -name '*-plain.jar' | head -n 1)"
    [ -n "$jar" ] || setup_error "backend jar not found"

    (
        set -a
        . "$ENV_FILE"
        set +a
        export JDSNACK_DIAGNOSIS_MODE=stub
        # Loopback-only temporary process: the smoke session endpoint authenticates the e2e client.
        export JDSNACK_AUTH_SMOKE_ENABLED=true
        exec java -jar "$jar" --server.port="$PORT"
    ) >"$WORK_DIR/backend.log" 2>&1 &
    BACKEND_PID=$!
    BASE_URL="http://127.0.0.1:$PORT"

    local waited=0
    until curl -fsS "$BASE_URL/api/health" >/dev/null 2>&1; do
        if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
            tail -n 40 "$WORK_DIR/backend.log" >&2 || true
            setup_error "backend exited before becoming healthy"
        fi
        if [ "$waited" -ge "$STARTUP_TIMEOUT" ]; then
            tail -n 40 "$WORK_DIR/backend.log" >&2 || true
            setup_error "backend did not become healthy in ${STARTUP_TIMEOUT}s"
        fi
        sleep 2
        waited=$((waited + 2))
    done
    printf 'Backend healthy at %s\n' "$BASE_URL"
}

if [ -z "$BASE_URL" ]; then
    start_backend
fi
BASE_URL="${BASE_URL%/}"

# /api/jd/fetch requires a session. Use the smoke session endpoint when the backend enables it.
COOKIE_JAR="$WORK_DIR/cookies.txt"
: >"$COOKIE_JAR"
login_status="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 -c "$COOKIE_JAR" \
    -X POST "$BASE_URL/internal/test-auth/session" 2>/dev/null)" || login_status="000"
if [ "$login_status" != "204" ]; then
    printf 'Smoke session unavailable (http %s); calling /api/jd/fetch without a session.\n' "$login_status" >&2
fi

failures=0
summary="$WORK_DIR/summary.md"
{
    printf '## Real URL e2e\n\n'
    printf '| case | result | site | mode | chars | detail |\n'
    printf '|---|---|---|---|---|---|\n'
} >"$summary"

case_count="$(jq 'length' "$CASES_FILE")"
for index in $(seq 0 $((case_count - 1))); do
    case_json="$(jq -c ".[$index]" "$CASES_FILE")"
    id="$(jq -r '.id' <<<"$case_json")"
    url="$(jq -r '.url' <<<"$case_json")"
    response="$WORK_DIR/response-$index.json"
    payload="$(jq -cn --arg url "$url" '{jdUrl: $url}')"

    http_status="$(curl -sS -o "$response" -w '%{http_code}' --max-time "$REQUEST_TIMEOUT" \
        -b "$COOKIE_JAR" -H 'Content-Type: application/json' -X POST --data "$payload" \
        "$BASE_URL/api/jd/fetch" 2>/dev/null)" || http_status="000"

    # Evaluate the response against the case; only metadata is reported, never the posting text.
    verdict="$(jq -r --argjson case "$case_json" --arg status "$http_status" '
        . as $r
        | ($r.data // {}) as $d
        | ($d.jdText // "") as $text
        | [
            (if $status != "200" or ($r.success != true) then
                "http \($status) \($r.error.code // "no-error-code")" else empty end),
            (if ($r.success == true) and ($d.sourceSite != $case.sourceSite) then
                "sourceSite \($d.sourceSite) != \($case.sourceSite)" else empty end),
            (if ($r.success == true) and (($text | length) < ($case.minChars // 300)) then
                "chars \($text | length) < \($case.minChars // 300)" else empty end),
            (($case.mustContain // [])[] as $needle
                | if ($r.success == true) and ($text | contains($needle) | not) then "missing \"\($needle)\"" else empty end),
            (if ($r.success == true) and ($case.fetchModes // null) != null
                    and (($case.fetchModes | index($d.fetchMode)) == null) then
                "fetchMode \($d.fetchMode) not in \($case.fetchModes | join(","))" else empty end)
          ] as $problems
        | [ (if ($problems | length) == 0 then "PASS" else "FAIL" end),
            ($d.sourceSite // "-"), ($d.fetchMode // "-"), (($text | length) | tostring),
            (if ($problems | length) == 0 then "-" else ($problems | join("; ")) end) ]
        | @tsv
    ' "$response" 2>/dev/null)" || verdict="$(printf 'FAIL\t-\t-\t0\thttp %s non-json response' "$http_status")"

    IFS=$'\t' read -r result site mode chars detail <<<"$verdict"
    printf '%s %s site=%s mode=%s chars=%s %s\n' "$result" "$id" "$site" "$mode" "$chars" "$detail"
    printf '| %s | %s | %s | %s | %s | %s |\n' "$id" "$result" "$site" "$mode" "$chars" "$detail" >>"$summary"
    if [ "$result" != "PASS" ]; then
        failures=$((failures + 1))
    fi
done

printf '\n%s of %s cases failed.\n' "$failures" "$case_count" >>"$summary"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    cat "$summary" >>"$GITHUB_STEP_SUMMARY"
fi
if [ -n "$REPORT_FILE" ]; then
    cp "$summary" "$REPORT_FILE"
fi

if [ "$failures" -gt 0 ]; then
    printf 'real-url-e2e: %s of %s cases failed\n' "$failures" "$case_count" >&2
    exit 1
fi
printf 'real-url-e2e: all %s cases passed\n' "$case_count"
