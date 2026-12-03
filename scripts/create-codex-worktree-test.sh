#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CREATE="$ROOT_DIR/scripts/create-codex-worktree.sh"
TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jdsnack-worktree.XXXXXX")"

cleanup() {
    git -C "$TEST_ROOT/work" worktree remove --force "$TEST_ROOT/feature" >/dev/null 2>&1 || true
    rm -rf "$TEST_ROOT"
}
trap cleanup EXIT HUP INT TERM

git init --bare -q "$TEST_ROOT/remote.git"
git init -q "$TEST_ROOT/work"
git -C "$TEST_ROOT/work" config user.name test
git -C "$TEST_ROOT/work" config user.email test@example.com
printf 'initial\n' > "$TEST_ROOT/work/state.txt"
git -C "$TEST_ROOT/work" add state.txt
git -C "$TEST_ROOT/work" commit -qm initial
git -C "$TEST_ROOT/work" branch -M main
git -C "$TEST_ROOT/work" remote add origin "$TEST_ROOT/remote.git"
git -C "$TEST_ROOT/work" push -q -u origin main
expected_origin_url="$(git -C "$TEST_ROOT/work" remote get-url origin)"

old_main_sha="$(git -C "$TEST_ROOT/work" rev-parse HEAD)"
printf 'remote main advanced\n' >> "$TEST_ROOT/work/state.txt"
git -C "$TEST_ROOT/work" add state.txt
git -C "$TEST_ROOT/work" commit -qm 'advance remote main'
remote_main_sha="$(git -C "$TEST_ROOT/work" rev-parse HEAD)"
git -C "$TEST_ROOT/work" push -q origin main
git -C "$TEST_ROOT/work" update-ref refs/heads/main "$old_main_sha"

output="$(REPO_ROOT="$TEST_ROOT/work" "$CREATE" --branch codex/example --worktree "$TEST_ROOT/feature")"
case "$output" in
    *"created codex/example from origin/main at $remote_main_sha"*) ;;
    *)
        printf 'FAIL: unexpected create output (%s)\n' "$output" >&2
        exit 1
        ;;
esac

actual_sha="$(git -C "$TEST_ROOT/feature" rev-parse HEAD)"
if [ "$actual_sha" != "$remote_main_sha" ]; then
    printf 'FAIL: worktree did not start from origin/main (expected %s, got %s)\n' "$remote_main_sha" "$actual_sha" >&2
    exit 1
fi

windows_output="$(CODEX_WINDOWS_WORKTREE=true REPO_ROOT="$TEST_ROOT/work" "$CREATE" --branch codex/windows-example --worktree "$TEST_ROOT/feature-windows")"
case "$windows_output" in
    *"created codex/windows-example from origin/main at $remote_main_sha"*) ;;
    *)
        printf 'FAIL: unexpected standalone clone output (%s)\n' "$windows_output" >&2
        exit 1
        ;;
esac
test -d "$TEST_ROOT/feature-windows/.git"
test "$(git -C "$TEST_ROOT/feature-windows" rev-parse HEAD)" = "$remote_main_sha"
test "$(git -C "$TEST_ROOT/feature-windows" branch --show-current)" = codex/windows-example
test "$(git -C "$TEST_ROOT/feature-windows" remote get-url origin)" = "$expected_origin_url"

python3 - "$CREATE" "$TEST_ROOT" "$remote_main_sha" <<'PY'
import os
from base64 import b64encode
import subprocess
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

create, root, expected_sha = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
work = root / "work"
credential = b64encode(b"x-access-token:fixture-token").decode("ascii")
subprocess.run(["git", "-C", str(root / "remote.git"), "update-server-info"], check=True)


class GitRemote(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get_all("Authorization") != [f"basic {credential}"]:
            self.send_error(400, "Expected one Authorization Basic header with the workflow token")
            return
        super().do_GET()

    def log_message(self, format, *args):
        pass


with ThreadingHTTPServer(("127.0.0.1", 0), partial(GitRemote, directory=root)) as server:
    url = f"http://127.0.0.1:{server.server_port}/"
    key = f"http.{url}.extraheader"
    # Swap only the host so real Git can send its HTTP request to the fixture.
    test_create = root / "create-with-http-fixture.sh"
    test_create.write_bytes(
        create.read_bytes().replace(b"http.https://github.com/.extraheader", key.encode())
    )
    git = ["git", "-C", str(work)]
    subprocess.run([*git, "remote", "set-url", "origin", url + "remote.git"], check=True)
    subprocess.run([*git, "config", "--local", key, "AUTHORIZATION: basic checkout-fixture"], check=True)
    feature = root / "feature-auth"
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        subprocess.run(
            ["bash", test_create.as_posix(), "--branch", "codex/auth", "--worktree", feature.as_posix()],
            env={**os.environ, "REPO_ROOT": work.as_posix(), "GH_TOKEN": "fixture-token"},
            check=True,
        )
    finally:
        server.shutdown()
    actual_sha = subprocess.check_output(["git", "-C", str(feature), "rev-parse", "HEAD"], text=True)
    assert actual_sha.strip() == expected_sha
    checkout_header = subprocess.check_output([*git, "config", "--local", key], text=True)
    assert checkout_header.strip() == "AUTHORIZATION: basic checkout-fixture"
PY

printf 'Codex worktree creation tests passed\n'
printf 'Windows-compatible standalone clone contract passed\n'
