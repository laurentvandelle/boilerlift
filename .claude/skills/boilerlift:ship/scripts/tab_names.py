#!/usr/bin/env python3
"""Build the tab names boilerlift:ship gives its own session and the coding session.

    tab_names.py --id <issue number> --title "<card title>"

stdout: {"ship": "Ship #<n> <title>", "code": "Code #<n> <title>"}

Rules:
- the title is the card title as written (accents, case, punctuation kept), only
  trimmed, with every run of whitespace collapsed to one space
- each whole name, prefix and "…" included, is at most NAME_MAX characters
- the role and "#<n>" always stay whole
- a title too long is cut at the last word boundary that fits and ends with "…";
  when the first word alone does not fit, it is cut mid-word at the limit

Exit codes: 0 ok, 2 usage error (one "error:" line on stderr).
"""
from __future__ import annotations

import argparse
import json
import sys

NAME_MAX = 50
ELLIPSIS = "…"


class UsageError(Exception):
    pass


def clean_title(title: str) -> str:
    return " ".join(title.split())


def tab_name(role: str, number: int, title: str) -> str:
    prefix = f"{role} #{number}"
    title = clean_title(title)
    if not title:
        return prefix
    full = f"{prefix} {title}"
    if len(full) <= NAME_MAX:
        return full
    room = NAME_MAX - len(prefix) - 1 - len(ELLIPSIS)
    if room <= 0:
        return prefix
    words = title.split(" ")
    kept = ""
    for word in words:
        candidate = f"{kept} {word}" if kept else word
        if len(candidate) > room:
            break
        kept = candidate
    if not kept:
        kept = words[0][:room]
    return f"{prefix} {kept}{ELLIPSIS}"


def tab_names(number: int, title: str) -> dict:
    return {"ship": tab_name("Ship", number, title), "code": tab_name("Code", number, title)}


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise UsageError(message)


def parse(argv):
    parser = Parser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--id", required=True, help="card issue number, with or without #")
    parser.add_argument("--title", required=True, help="card title as written")
    args = parser.parse_args(argv)
    raw = args.id.lstrip("#")
    if not raw.isdigit() or int(raw) <= 0:
        raise UsageError(f"--id must be a positive issue number, got {args.id!r}")
    return int(raw), args.title


def main(argv=None) -> int:
    try:
        number, title = parse(sys.argv[1:] if argv is None else argv)
    except UsageError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(tab_names(number, title), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
