"""Validate PR contract titles and generate titles for loop bug commits."""

import argparse
import re
import subprocess
import sys


TITLE_FORMAT = re.compile(
    r"^(feat|fix|docs|test|refactor|style|chore|ci|perf|build|revert)"
    r"\([a-z0-9][a-z0-9._/-]*\): .+",
    re.DOTALL,
)
TECHNICAL_TOKEN = re.compile(
    r"(?=.*(?:[/_.:#$<>-]|\d|[A-Z]{2,}|[a-z][A-Z]))[A-Za-z0-9_./:#$<>-]+$"
)
BUG_SCOPES = {b"backend": "backend", b"frontend": "frontend", b"scripts": "loop", b".github": "ci"}
MAX_BUG_TITLE_LENGTH = 200


def title_error(title):
    if not TITLE_FORMAT.match(title):
        return "이 Conventional Commits 형식이 아닙니다"

    summary = title.split(": ", 1)[1].strip()
    tokens = summary.split()
    if re.search(r"[가-힣]", summary) or (
        tokens and all(TECHNICAL_TOKEN.fullmatch(token) for token in tokens)
    ):
        return None
    return " summary는 한국어 문장 또는 고정된 기술 식별자로 작성해야 합니다"


def bug_commit_title(worktree, issue_number, issue_title):
    if not re.fullmatch(r"[1-9][0-9]*", issue_number):
        raise ValueError("Bug commit title requires a positive issue number")

    paths = subprocess.check_output(
        ["git", "diff", "--cached", "--name-only", "--no-renames", "-z"], cwd=worktree
    )
    folders = {path.split(b"/", 1)[0] for path in paths.split(b"\0") if b"/" in path}
    scopes = {BUG_SCOPES[folder] for folder in folders.intersection(BUG_SCOPES)}
    scope = scopes.pop() if len(scopes) == 1 else "repo"

    summary = " ".join(issue_title.strip().removeprefix("[Bug]").split())
    for summary_text in (summary, "버그 수정"):
        title = f"fix({scope}): {summary_text} (#{issue_number})"
        if title.isprintable() and len(title) <= MAX_BUG_TITLE_LENGTH and title_error(title) is None:
            return title
    raise ValueError("Could not build a bug commit title that meets the PR contract")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    check = commands.add_parser("check")
    check.add_argument("label")
    check.add_argument("title")
    bug = commands.add_parser("bug")
    bug.add_argument("worktree")
    bug.add_argument("issue_number")
    bug.add_argument("issue_title")
    args = parser.parse_args()

    if args.command == "check":
        error = title_error(args.title)
        if error:
            print(f"{args.label}{error}: {args.title}", file=sys.stderr)
            return 1
        return 0

    try:
        print(bug_commit_title(args.worktree, args.issue_number, args.issue_title))
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
