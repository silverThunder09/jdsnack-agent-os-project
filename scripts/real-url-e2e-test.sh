#!/usr/bin/env bash
#
# Contract test for scripts/real-url-e2e.sh against local mock APIs.
# It never reaches real job boards or Gemini.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$ROOT_DIR/scripts/real-url-e2e.sh"
TMP_DIR="$(mktemp -d)"
SERVER_PID=""

cleanup() {
    if [ -n "$SERVER_PID" ]; then
        kill "$SERVER_PID" 2>/dev/null || true
        wait "$SERVER_PID" 2>/dev/null || true
    fi
    rm -rf "$TMP_DIR"
}
trap cleanup EXIT

fail() {
    printf 'real-url-e2e contract failed: %s\n' "$1" >&2
    exit 1
}

cat >"$TMP_DIR/server.py" <<'PY'
import json
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

BODY = "주요업무\n- API 개발\n자격요건\n- Java 경험\n" + "본문 " * 200
RESPONSES = {
    "https://example.test/ok": {"success": True, "data": {"jdText": BODY, "sourceUrl": "x", "title": "t", "fetchMode": "html", "sourceSite": "wanted"}},
    "https://example.test/ocr": {"success": True, "data": {"jdText": BODY, "sourceUrl": "x", "title": "t", "fetchMode": "image-ocr", "sourceSite": "jobkorea"}},
    "https://example.test/short": {"success": True, "data": {"jdText": "짧은 본문", "sourceUrl": "x", "title": "t", "fetchMode": "html", "sourceSite": "saramin"}},
    "https://example.test/saramin": {"success": True, "data": {"jdText": BODY, "fetchMode": "html", "sourceSite": "saramin"}},
    "https://example.test/bad-evidence": {"success": True, "data": {"jdText": BODY, "fetchMode": "html", "sourceSite": "saramin"}},
    "https://example.test/timeout": {"success": True, "data": {"jdText": BODY, "fetchMode": "html", "sourceSite": "saramin"}},
}

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        session_path = "/internal/test-auth/session"
        if self.path.endswith(session_path):
            mode = self.path[:-len(session_path)].strip("/")
            self.send_response(204)
            self.send_header("Set-Cookie", "JSESSIONID=e2e; Path=/")
            if mode != "no-mode":
                self.send_header("X-JDSnack-Diagnosis-Mode", mode.upper() or "AI_LOCAL")
            self.end_headers()
            return
        if "JSESSIONID=e2e" not in (self.headers.get("Cookie") or ""):
            payload = json.dumps({"success": False, "data": None, "error": {"code": "AUTHENTICATION_REQUIRED", "message": "x"}}).encode("utf-8")
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        request = json.loads((self.rfile.read(length) or b"{}").decode("utf-8"))
        url = request.get("jdUrl", "")
        body = RESPONSES.get(url)
        status = 200
        if self.path == "/api/analysis" and body:
            quote = "Java와 Spring Boot로 REST API를 설계하고 운영했습니다."
            if request.get("jdText") != BODY or quote not in request.get("resumeText", ""):
                self.send_error(400)
                return
            if url.endswith("/bad-evidence"):
                quote = "이력서에 없는 인용"
            match = {"result": {
                "jdSections": {"source": "HEADING", "responsibilities": ["API 개발"]},
                "responsibilities": [{"item": "API 개발", "verdict": "DONE", "evidence": [quote]}],
                "preferred": [], "requirements": [],
                "experience": {"status": "UNKNOWN"},
                "techStack": {"matched": [], "similar": [], "missing": []},
            }, "error": None}
            if url.endswith("/timeout"):
                match = {"result": None, "error": {"code": "GEMINI_API_REQUEST_FAILED"}}
            body = {"success": True, "data": {"match": match, "sentence": {"result": {"edits": []}}}}
        if body is None:
            status = 422
            body = {"success": False, "data": None, "error": {"code": "JD_FETCH_EMPTY_CONTENT", "message": "x"}}
        payload = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

server = HTTPServer(("127.0.0.1", 0), Handler)
print(server.server_address[1], flush=True)
server.serve_forever()
PY

python3 "$TMP_DIR/server.py" >"$TMP_DIR/port" &
SERVER_PID=$!
for _ in $(seq 1 50); do
    [ -s "$TMP_DIR/port" ] && break
    sleep 0.1
done
PORT="$(head -n 1 "$TMP_DIR/port")"
[ -n "$PORT" ] || fail "mock server did not start"
BASE_URL="http://127.0.0.1:$PORT"

cat >"$TMP_DIR/pass.json" <<'JSON'
[
  {"id": "ok", "url": "https://example.test/ok", "sourceSite": "wanted", "minChars": 100, "mustContain": ["주요업무", "자격요건"]},
  {"id": "ocr", "url": "https://example.test/ocr", "sourceSite": "jobkorea", "fetchModes": ["image-ocr"]}
]
JSON
bash "$SCRIPT" --base-url "$BASE_URL/no-mode" --cases "$TMP_DIR/pass.json" --report "$TMP_DIR/pass.md" >"$TMP_DIR/pass.out" 2>&1 \
    || { cat "$TMP_DIR/pass.out" >&2; fail "passing cases must exit 0"; }
grep -Fq '| ok | PASS |' "$TMP_DIR/pass.md" || fail "report must list passing case"
grep -Fq '0 of 2 cases failed.' "$TMP_DIR/pass.md" || fail "report must count failures"

check_failure() {
    local name="$1" cases="$2" expected="$3"
    printf '%s\n' "$cases" >"$TMP_DIR/$name.json"
    set +e
    bash "$SCRIPT" --base-url "$BASE_URL" --cases "$TMP_DIR/$name.json" >"$TMP_DIR/$name.out" 2>&1
    local code=$?
    set -e
    [ "$code" -eq 1 ] || { cat "$TMP_DIR/$name.out" >&2; fail "$name must exit 1, got $code"; }
    grep -Fq -- "$expected" "$TMP_DIR/$name.out" || { cat "$TMP_DIR/$name.out" >&2; fail "$name must report: $expected"; }
}

check_failure short '[{"id":"short","url":"https://example.test/short","sourceSite":"saramin","minChars":100}]' 'chars 5 < 100'
check_failure missing '[{"id":"missing","url":"https://example.test/ok","sourceSite":"wanted","mustContain":["우대사항"]}]' 'missing "우대사항"'
check_failure site '[{"id":"site","url":"https://example.test/ok","sourceSite":"saramin","minChars":10}]' 'sourceSite wanted != saramin'
check_failure mode '[{"id":"mode","url":"https://example.test/ok","sourceSite":"wanted","fetchModes":["image-ocr"]}]' 'fetchMode html not in image-ocr'
check_failure error '[{"id":"error","url":"https://example.test/unknown","sourceSite":"wanted"}]' 'http 422 JD_FETCH_EMPTY_CONTENT'

# TC-12: run five ordered analyses from three fetched postings and report timing without content.
cat >"$TMP_DIR/analysis.json" <<'JSON'
[
  {"id":"ok","url":"https://example.test/ok","sourceSite":"wanted"},
  {"id":"saramin","url":"https://example.test/saramin","sourceSite":"saramin"},
  {"id":"ocr","url":"https://example.test/ocr","sourceSite":"jobkorea"},
  {"id":"later","url":"https://example.test/unknown","sourceSite":"wanted"}
]
JSON

# Require a file upload even on systems that preserve UTF-8 in command arguments.
mkdir -p "$TMP_DIR/bin"
cat >"$TMP_DIR/bin/curl" <<'BASH'
#!/usr/bin/env bash
if [[ "${!#}" == */api/analysis ]]; then
    args=("$@")
    for ((i = 0; i + 1 < ${#args[@]}; i++)); do
        if [[ "${args[i]}" == --data-binary && "${args[i+1]}" == @* && -s "${args[i+1]#@}" ]]; then
            exec "$REAL_CURL" "$@"
        fi
    done
    exit 1
fi
exec "$REAL_CURL" "$@"
BASH
chmod +x "$TMP_DIR/bin/curl"
REAL_CURL="$(command -v curl)" PATH="$TMP_DIR/bin:$PATH" \
    bash "$SCRIPT" --analysis --base-url "$BASE_URL" --cases "$TMP_DIR/analysis.json" --report "$TMP_DIR/analysis.md" \
    >"$TMP_DIR/analysis.out" 2>&1 || { tail -n 20 "$TMP_DIR/analysis.out" >&2; fail "five valid analyses must pass"; }
[ "$(grep -Ec '^\| [1-5] \| .* \| [0-9.]+ \| PASS \|$' "$TMP_DIR/analysis.md")" -eq 5 ] \
    || fail "report must include five successful analyses and timings"
expected_order=$'ok wanted\nsaramin saramin\nocr jobkorea\nok wanted\nsaramin saramin'
actual_order="$(awk -F ' [|] ' '/^\| [1-5] \|/ { print $2, $3 }' "$TMP_DIR/analysis.md")"
[ "$actual_order" = "$expected_order" ] || fail "analysis must repeat the first posting per site in order"
if grep -Fq 'Java와 Spring Boot로 REST API' "$TMP_DIR/analysis.out" "$TMP_DIR/analysis.md"; then
    fail "analysis report must omit resume content and evidence"
fi

for failure in bad-evidence timeout; do
    jq --arg failure "$failure" '.[1].url = "https://example.test/" + $failure' \
        "$TMP_DIR/analysis.json" >"$TMP_DIR/$failure.json"
    set +e
    bash "$SCRIPT" --analysis --base-url "$BASE_URL" --cases "$TMP_DIR/$failure.json" --report "$TMP_DIR/$failure.md" \
        >"$TMP_DIR/$failure.out" 2>&1
    code=$?
    set -e
    [ "$code" -eq 1 ] || fail "$failure must fail the verification"
    [ "$(grep -Ec '^\| [1-5] \|' "$TMP_DIR/$failure.md")" -eq 5 ] || fail "report must show all five attempts"
done
grep -Fq 'FAIL (missing or unverified evidence)' "$TMP_DIR/bad-evidence.md" || fail "must reject invented evidence"
grep -Fq 'GEMINI_API_REQUEST_FAILED' "$TMP_DIR/timeout.md" || fail "must reject match errors even with a sentence result"

for mode in fixture stub no-mode; do
    set +e
    bash "$SCRIPT" --analysis --base-url "$BASE_URL/$mode" --cases "$TMP_DIR/analysis.json" \
        --report "$TMP_DIR/$mode.md" >"$TMP_DIR/$mode.out" 2>&1
    code=$?
    set -e
    [ "$code" -eq 2 ] || fail "$mode must exit 2, got $code"
    grep -Fq -- '--analysis requires the backend to report ai-local mode' "$TMP_DIR/$mode.out" \
        || fail "$mode must report the mode requirement"
    [ ! -e "$TMP_DIR/$mode.md" ] || fail "$mode must not produce an analysis report"
done

# Posting text must never be printed; only metadata is reported.
if grep -Fq 'API 개발' "$TMP_DIR/pass.out" "$TMP_DIR/pass.md"; then
    fail "posting text must not be printed"
fi

# Running a PR head without a Gemini key must fail instead of skipping OCR.
mkdir -p "$TMP_DIR/head/backend"
printf 'GEMINI_MODEL=gemini-2.5-flash\n' >"$TMP_DIR/no-key.env"
set +e
GEMINI_API_KEY= bash "$SCRIPT" --worktree "$TMP_DIR/head" --env-file "$TMP_DIR/no-key.env" --cases "$TMP_DIR/pass.json" >"$TMP_DIR/nokey.out" 2>&1
code=$?
set -e
[ "$code" -eq 2 ] || fail "missing GEMINI_API_KEY must exit 2, got $code"
grep -Fq 'GEMINI_API_KEY is required' "$TMP_DIR/nokey.out" || fail "missing key must be reported"

# The shipped case list must be valid and cover every supported job board.
jq -e '[.[].sourceSite] | (index("wanted") != null) and (index("saramin") != null) and (index("jobkorea") != null)' \
    "$ROOT_DIR/scripts/real-url-e2e-cases.json" >/dev/null || fail "case list must cover wanted, saramin and jobkorea"

printf 'Real URL e2e contract passed\n'
