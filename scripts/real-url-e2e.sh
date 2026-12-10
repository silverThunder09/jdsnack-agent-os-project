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
#   scripts/real-url-e2e.sh --analysis --worktree . --env-file .env # TC-12: five live analyses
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
ANALYSIS=false
REQUEST_TIMEOUT="${JDSNACK_REAL_E2E_REQUEST_TIMEOUT:-150}"
STARTUP_TIMEOUT="${JDSNACK_REAL_E2E_STARTUP_TIMEOUT:-180}"
BACKEND_PID=""
WORK_DIR=""

usage() {
    sed -n '3,17p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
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
        --analysis) ANALYSIS=true; shift ;;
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

if [ "$ANALYSIS" = true ]; then
    # Select the first configured posting per site and keep the order stable.
    jq -e '. as $cases
        | [("wanted", "saramin", "jobkorea") as $site | first($cases[] | select(.sourceSite == $site))]
        | select(length == 3)' "$CASES_FILE" >"$WORK_DIR/analysis-cases.json" \
        || setup_error "--analysis requires one Wanted, Saramin and JobKorea case each"
    CASES_FILE="$WORK_DIR/analysis-cases.json"
fi

java_major() {
    # Prints the major version of the given java launcher (8 for 1.8), or nothing.
    "$1" -version 2>&1 | sed -n 's/.*version "\([0-9][0-9]*\)\.*\([0-9]*\).*/\1 \2/p' | head -n 1 |
        awk '{ print ($1 == 1 ? $2 : $1) }'
}

# The backend targets Java 17. Gradle finds a matching toolchain by itself, but
# `java` on PATH can be older (the Windows runner has Java 11 first), so pick a
# launcher that can run the jar: JDSNACK_JAVA_BIN, JAVA_HOME, PATH, then common
# JDK install folders.
resolve_java() {
    local candidate major
    for candidate in "${JDSNACK_JAVA_BIN:-}" "${JAVA_HOME:+$JAVA_HOME/bin/java}" "$(command -v java 2>/dev/null || true)" \
        /c/Program\ Files/Java/jdk-*/bin/java* /c/Program\ Files/Eclipse\ Adoptium/jdk-*/bin/java* \
        /c/Program\ Files/Amazon\ Corretto/jdk*/bin/java* /c/Program\ Files/Microsoft/jdk-*/bin/java* \
        /usr/lib/jvm/*/bin/java; do
        [ -n "$candidate" ] && [ -x "$candidate" ] || continue
        case "$candidate" in *javaw*|*.pdb) continue ;; esac
        major="$(java_major "$candidate")"
        if [ -n "$major" ] && [ "$major" -ge 17 ]; then
            printf '%s\n' "$candidate"
            return 0
        fi
    done
    return 1
}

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
    local java_bin
    java_bin="$(resolve_java)" || setup_error "Java 17 or newer not found; set JDSNACK_JAVA_BIN"
    printf 'Running backend with %s\n' "$java_bin"

    (
        set -a
        . "$ENV_FILE"
        set +a
        if [ "$ANALYSIS" = true ]; then
            export JDSNACK_DIAGNOSIS_MODE=ai-local JDSNACK_AI_USAGE_DAILY_LIMIT=5
        else
            export JDSNACK_DIAGNOSIS_MODE=stub
        fi
        # Loopback-only temporary process: the smoke session endpoint authenticates the e2e client.
        export JDSNACK_AUTH_SMOKE_ENABLED=true
        exec "$java_bin" -jar "$jar" --server.address=127.0.0.1 --server.port="$PORT"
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
SESSION_HEADERS="$WORK_DIR/session-headers.txt"
: >"$COOKIE_JAR"
login_status="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 -c "$COOKIE_JAR" \
    -D "$SESSION_HEADERS" -X POST "$BASE_URL/internal/test-auth/session" 2>/dev/null)" || login_status="000"
if [ "$ANALYSIS" = true ]; then
    [ "$login_status" = "204" ] || setup_error "--analysis requires an enabled smoke session endpoint"
    grep -Eiq '^X-JDSnack-Diagnosis-Mode:[[:blank:]]*AI_LOCAL[[:space:]]*$' "$SESSION_HEADERS" \
        || setup_error "--analysis requires the backend to report ai-local mode"
fi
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

run_analyses() {
    local resume_file="$WORK_DIR/resume.txt" payload="$WORK_DIR/analysis-request.json" upload_path
    local response outcome http_status seconds run index id site url detail
    cat >"$resume_file" <<'RESUME'
백엔드 개발자
서비스 개발팀 (2021.03 ~ 2024.02)
Java와 Spring Boot로 REST API를 설계하고 운영했습니다.
JPA와 MyBatis로 데이터 접근 계층을 구현하고 PostgreSQL 쿼리를 최적화했습니다.
Redis를 활용해 캐싱을 적용하고 응답 시간을 줄였습니다.
Docker와 AWS에서 서비스를 배포하고 GitHub Actions로 CI/CD를 자동화했습니다.
JUnit으로 회귀 테스트를 작성하고 팀 코드 리뷰로 API 변경을 검증했습니다.
로그와 모니터링 지표를 분석해 운영 장애의 원인을 찾아 대응했습니다.
RESUME
    upload_path="$payload"
    # Native Windows curl needs a filesystem path after @, including for Git Bash's /tmp.
    if command -v cygpath >/dev/null 2>&1; then
        upload_path="$(cygpath -m "$payload")"
    fi
    printf '\n## JD match analysis (TC-12)\n\n| run | case | site | seconds | result |\n|---|---|---|---|---|\n' >>"$summary"
    for run in 1 2 3 4 5; do
        index=$(((run - 1) % case_count))
        IFS=$'\t' read -r id site url < <(jq -br ".[$index] | [.id, .sourceSite, .url] | @tsv" "$CASES_FILE")
        jq -bc --rawfile resume "$resume_file" --arg url "$url" \
            '{resumeText: ($resume | rtrimstr("\n")), jdText: .data.jdText, jdUrl: $url}' \
            "$WORK_DIR/response-$index.json" >"$payload"
        response="$WORK_DIR/analysis-$run.json"
        outcome="$(curl -sS -o "$response" -w '%{http_code} %{time_total}' --max-time "$REQUEST_TIMEOUT" \
            -b "$COOKIE_JAR" -H 'Content-Type: application/json' -X POST --data-binary "@$upload_path" \
            "$BASE_URL/api/analysis" 2>/dev/null)" || true
        read -r http_status seconds <<<"$outcome"
        detail="$(jq -br --slurpfile request "$payload" --arg status "$http_status" '
            $request[0].resumeText as $resume
            | .data.match.result as $m
            | if $status != "200" or .success != true or .data.match.error != null or $m == null then
                "FAIL (http \($status) \(.data.match.error.code // .error.code // "missing match"))"
              elif ($m.jdSections.source | IN("HEADING", "MIXED", "AI") | not)
                   or ($m.responsibilities | type) != "array" or ($m.responsibilities | length) == 0
                   or ($m.responsibilities | map(.item)) != $m.jdSections.responsibilities
                   or (all($m.responsibilities[]; .verdict | IN("DONE", "SIMILAR", "NO_EVIDENCE")) | not)
                   or ($m.requirements | type) != "array" or ($m.preferred | type) != "array"
                   or ($m.experience | type) != "object" or ($m.techStack | type) != "object" then
                "FAIL (invalid sections or assessments)"
              else
                [$m.responsibilities[], $m.requirements[], $m.preferred[]] as $items
                | [$items[].evidence[]?] as $quotes
                | if any($items[]; (.evidence | type) != "array" or (.evidence | length) > 2)
                     or ($quotes | length) == 0
                     or any($quotes[]; . as $quote
                         | type != "string" or length == 0 or length > 200 or ($resume | contains($quote) | not)) then
                    "FAIL (missing or unverified evidence)"
                  else "PASS" end
              end' "$response" 2>/dev/null)" || detail="FAIL (http ${http_status:-000} missing or invalid response)"
        printf '%s analysis %s/5 case=%s site=%s seconds=%s\n' "$detail" "$run" "$id" "$site" "${seconds:--}"
        printf '| %s | %s | %s | %s | %s |\n' "$run" "$id" "$site" "${seconds:--}" "$detail" >>"$summary"
        if [ "$detail" != "PASS" ]; then
            failures=$((failures + 1))
        fi
    done
}

if [ "$ANALYSIS" = true ]; then
    if [ "$failures" -eq 0 ]; then
        run_analyses
    else
        printf '\nTC-12 failed: could not fetch all three required postings.\n' | tee -a "$summary" >&2
    fi
fi

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    cat "$summary" >>"$GITHUB_STEP_SUMMARY"
fi
if [ -n "$REPORT_FILE" ]; then
    cp "$summary" "$REPORT_FILE"
fi

if [ "$failures" -gt 0 ]; then
    printf 'real-url-e2e: %s failures\n' "$failures" >&2
    exit 1
fi
printf 'real-url-e2e: all %s cases passed\n' "$case_count"
if [ "$ANALYSIS" = true ]; then
    printf 'real-url-e2e: all 5 analyses passed\n'
fi
