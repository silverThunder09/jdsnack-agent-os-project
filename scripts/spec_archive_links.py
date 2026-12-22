"""Rewrite the Markdown destinations affected by one Spec archive move."""

from __future__ import annotations

import json
import posixpath
import re
import subprocess
import sys
from collections.abc import Iterable, Iterator
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote


DESTINATION = re.compile(
    r"(?:(?<!\\)\[[^\]\n]+\]\([ \t]*|^ {0,3}\[[^\]\n]+\]:[ \t]*)"
    r"(?:<(?P<wrapped>[^<>\r\n]+)>|(?P<bare>[^\s()<>]+))"
)
CODE_SPAN = re.compile(r"(`+)(?!`).*?(?<!`)\1(?!`)")
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)")
NON_RELATIVE = re.compile(r"^(?:[/#]|[a-zA-Z][a-zA-Z0-9+.-]*:)")
PROMOTION_DOC_DIRS = (".agent-os/", "docs/")
ARCHIVED_PLAN = re.compile(r"(\.agent-os/archive/specs/([^/]+))/plan\.md")


def rewrite_link_line(line: str, document: str, source: str, target: str) -> str:
    code_spans = [span.span() for span in CODE_SPAN.finditer(line)]
    directory = posixpath.dirname(document) or "."
    original_directory = source + directory[len(target):] if document.startswith(target + "/") else directory
    result = []
    previous = 0
    for match in DESTINATION.finditer(line):
        if any(start <= match.start() < end for start, end in code_spans):
            continue
        start, end = match.span("wrapped" if match["wrapped"] is not None else "bare")
        destination = re.split(r"[?#]", line[start:end], maxsplit=1)[0]
        if not destination or NON_RELATIVE.match(destination) or "\\" in destination:
            continue
        decoded = unquote(destination)
        resolved = posixpath.normpath(posixpath.join(original_directory, decoded))
        if resolved != source and not resolved.startswith(source + "/"):
            continue
        archive_path = target + resolved[len(source):]
        if posixpath.normpath(posixpath.join(directory, decoded)) == archive_path:
            continue
        relative = posixpath.relpath(archive_path, directory)
        if decoded.endswith("/"):
            relative += "/"
        result.extend([line[previous:start], quote(relative, safe="/-._~"), line[start + len(destination):end]])
        previous = end
    return "".join([*result, line[previous:]])


def rewrite_markdown(content: str, document: str, source: str, target: str) -> str:
    fence = ""
    result = []
    for line in content.splitlines(keepends=True):
        match = FENCE.match(line)
        if fence:
            if match and match[1].startswith(fence) and not match[2].strip():
                fence = ""
        elif match:
            fence = match[1]
        else:
            line = rewrite_link_line(line, document, source, target)
        result.append(line)
    return "".join(result)


def markdown_paths(repo: Path, include_untracked: bool = False) -> list[str]:
    if not (repo / ".git").exists():
        return []
    options = ["--others", "--exclude-standard"] if include_untracked else []
    result = subprocess.check_output(["git", "-C", str(repo), "ls-files", "-z", "--cached", *options, "--", "*.md"])
    return sorted(set(result.decode("utf-8").split("\0")) - {""})


def link_repairs(repo: Path, documents: list[str], source: str, target: str) -> Iterator[tuple[str, bytes]]:
    for document in documents:
        file = repo / document
        if not file.is_file() or file.resolve() != file:
            continue
        original = file.read_bytes().decode("utf-8")
        rewritten = rewrite_markdown(original, document, source, target)
        if rewritten != original:
            yield document, rewritten.encode("utf-8")


def archive_moves(files: Iterable[str]) -> Iterator[tuple[str, str]]:
    for file in files:
        match = ARCHIVED_PLAN.fullmatch(file)
        if match:
            yield f".agent-os/specs/{match[2]}", match[1]


def check_local(repairs: list[str], files: list[str], base: str) -> bool:
    def blob(ref: str, file: str) -> bytes | None:
        result = subprocess.run(["git", "show", f"{ref}:{file}"], capture_output=True)
        return result.stdout if result.returncode == 0 else None

    base = subprocess.check_output(["git", "merge-base", base, "HEAD"], text=True).strip()
    moves = [(source, target) for source, target in archive_moves(files)
             if blob(base, f"{source}/plan.md") is not None and blob("HEAD", f"{source}/plan.md") is None
             and blob(base, f"{target}/plan.md") is None and blob("HEAD", f"{target}/plan.md") is not None]
    if len(moves) != 1:
        return False
    for repair in repairs:
        before, after = blob(base, repair), blob("HEAD", repair)
        if before is None or after is None or before == after:
            return False
        if rewrite_markdown(before.decode("utf-8"), repair, *moves[0]).encode("utf-8") != after:
            return False
    return True


def check_patch(file: dict[str, Any], source: str, target: str) -> bool:
    # GitHub supplies the changed hunks. Check each consecutive replacement
    # and require the full reported line counts so omitted patches fail closed.
    if file["status"] != "modified" or not file.get("patch") or not file["additions"]:
        return False
    patch = file["patch"].split("\n")
    counts = {"-": 0, "+": 0}
    removed, added = [], []
    previous = None
    for line in [*patch, ""]:
        if line.startswith("-") or line.startswith("+"):
            counts[line[0]] += 1
            previous = removed if line[0] == "-" else added
            previous.append(line[1:] + "\n")
        elif line == r"\ No newline at end of file":
            if previous:
                previous[-1] = previous[-1].removesuffix("\n")
        else:
            if [rewrite_link_line(old, file["filename"], source, target) for old in removed] != added:
                return False
            removed, added = [], []
            previous = None
    return counts == {"-": file["deletions"], "+": file["additions"]}


def check_remote(repairs: list[str]) -> bool:
    files = {item["filename"]: item for page in json.load(sys.stdin) for item in page}
    moves = []
    for source, target in archive_moves(files):
        archived = files[f"{target}/plan.md"]
        source_plan = f"{source}/plan.md"
        if (archived["status"] == "renamed" and archived.get("previous_filename") == source_plan
                or archived["status"] == "added" and files.get(source_plan, {}).get("status") == "removed"):
            moves.append((source, target))
    return len(moves) == 1 and all(file in files and check_patch(files[file], *moves[0]) for file in repairs)


if __name__ == "__main__":
    mode, *args = sys.argv[1:]
    if mode == "local":
        base, files, *repairs = args
        passed = check_local(repairs, files.split("\n"), base)
    else:
        passed = check_remote(args)
    sys.exit(0 if passed else 1)
