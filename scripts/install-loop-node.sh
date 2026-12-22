#!/usr/bin/env bash
set -euo pipefail
# Installs the pinned Linux Node.js that runs scripts/loop-run.mjs (ADR-048)
# into the WSL home and prints the node binary path as the last line.
# install-loop-worker.ps1 calls it; the download is checked against the
# release's SHASUMS256.txt before it replaces an existing copy.

VERSION="${JDSNACK_LOOP_NODE_VERSION:-v24.19.0}"
BASE_URL="${JDSNACK_LOOP_NODE_BASE_URL:-https://nodejs.org/dist}"
ROOT="${JDSNACK_LOOP_NODE_ROOT:-$HOME/.local/share/jdsnack-loop}"
DEST="$ROOT/node-$VERSION"
BIN="$DEST/bin/node"

if [ -x "$BIN" ] && [ "$("$BIN" -v 2>/dev/null)" = "$VERSION" ]; then
  printf 'Node.js %s is already installed.\n%s\n' "$VERSION" "$BIN"
  exit 0
fi

case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) printf 'unsupported CPU: %s\n' "$(uname -m)" >&2; exit 2 ;;
esac
name="node-$VERSION-linux-$arch.tar.xz"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

curl -fsSL "$BASE_URL/$VERSION/SHASUMS256.txt" -o "$work/SHASUMS256.txt"
curl -fsSL "$BASE_URL/$VERSION/$name" -o "$work/$name"
grep -E "  $name\$" "$work/SHASUMS256.txt" > "$work/expected" || { printf 'no checksum for %s\n' "$name" >&2; exit 1; }
(cd "$work" && sha256sum -c --quiet expected)
mkdir "$work/node"
tar -xJf "$work/$name" -C "$work/node" --strip-components=1
[ "$("$work/node/bin/node" -v)" = "$VERSION" ] || { printf 'downloaded node is not %s\n' "$VERSION" >&2; exit 1; }

mkdir -p "$ROOT"
rm -rf "$DEST.new"
mv "$work/node" "$DEST.new"
rm -rf "$DEST"
mv "$DEST.new" "$DEST"
printf 'Installed Node.js %s.\n%s\n' "$VERSION" "$BIN"
