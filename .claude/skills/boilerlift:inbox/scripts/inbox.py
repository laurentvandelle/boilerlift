#!/usr/bin/env python3
"""Capture a boilerlift idea as a GitHub issue.

Usage:
  inbox.py --title "Short English title" --label enhancement <<'EOF'
  the idea, in English
  EOF

The body is read from stdin. --label is the issue's native type label: bug, documentation or enhancement.
The label is applied only when it exists in the repository: a missing one is skipped, the issue is still
created, and "warnings" names it (for example "label documentation missing"). The issue gets no field:
project 3's own automations put it in the board's Backlog column with no Card type, and
/boilerlift:create-product-card triages it later.

stdout: one JSON object {"url", "number", "title", "labels", "warnings"}.  stderr: a single "error:" line on failure.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys

REPO = "laurentvandelle/boilerlift"
MAX_TITLE = 80
LABELS = ["bug", "documentation", "enhancement"]

EXIT_CODES = """\
exit 0  issue created
exit 2  bad title, missing --label or empty body: fix the title or the label only, never the body
exit 3  gh not authenticated or token expired
exit 4  gh CLI not installed
exit 6  a gh call failed"""


class Fail(Exception):
    def __init__(self, code: int, message: str):
        super().__init__(message)
        self.code = code


def gh(*args: str, stdin: str | None = None) -> str:
    proc = subprocess.run(["gh", *args], input=stdin, capture_output=True, text=True)
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout).strip().removeprefix("error: ").replace("\n", " ")
        if "auth login" in err or "not logged" in err.lower() or "401" in err or "Bad credentials" in err:
            raise Fail(3, f"{err} -- run: gh auth login")
        raise Fail(6, f"gh {' '.join(args[:2])} failed: {err}")
    return proc.stdout


def present_labels(wanted: list[str], existing: list[str]) -> tuple[list[str], list[str]]:
    """(labels that exist in the repository, one warning per label that does not)."""
    have = {l.lower() for l in existing}
    keep = [l for l in wanted if l.lower() in have]
    return keep, [f"label {l} missing" for l in wanted if l.lower() not in have]


def repo_labels() -> list[str]:
    return [l["name"] for l in json.loads(gh("label", "list", "--repo", REPO, "--json", "name", "--limit", "200"))]


def create(title: str, body: str, labels: list[str]) -> str:
    args = ["issue", "create", "--repo", REPO, "--title", title, "--body-file", "-"]
    for l in labels:
        args += ["--label", l]
    return gh(*args, stdin=body)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, epilog=EXIT_CODES, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--title", required=True)
    ap.add_argument("--label", required=True, choices=LABELS)
    a = ap.parse_args()
    title = a.title.strip()
    if sys.stdin.isatty():
        # without a heredoc, read() would wait forever
        print("error: no body -- pass the idea on stdin with a heredoc", file=sys.stderr)
        return 2
    body = sys.stdin.read().strip()
    if not title or "\n" in title or len(title) > MAX_TITLE:
        print(f"error: --title must be one line of 1 to {MAX_TITLE} characters (got {len(title)})", file=sys.stderr)
        return 2
    if not body:
        print("error: empty body -- pass the idea on stdin", file=sys.stderr)
        return 2
    if not shutil.which("gh"):
        print("error: gh CLI not found -- install it from https://cli.github.com", file=sys.stderr)
        return 4
    try:
        labels, warnings = present_labels([a.label], repo_labels())
        out = create(title, body, labels).strip().splitlines()
    except Fail as e:
        print(f"error: {e}", file=sys.stderr)
        return e.code
    url = out[-1] if out else ""
    number = url.rsplit("/", 1)[-1]
    if "/issues/" not in url or not number.isdigit():
        print(f"error: gh issue create returned no issue URL (got {url!r}) -- check the repo issues before retrying", file=sys.stderr)
        return 6
    print(json.dumps({"url": url, "number": int(number), "title": title, "labels": labels, "warnings": warnings}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
