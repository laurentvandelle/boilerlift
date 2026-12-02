#!/usr/bin/env python3
"""Exercise tab_names.py through its command line.

Run by hand from the repository root: python3 .claude/skills/boilerlift:ship/scripts/test_tab_names.py   (prints "ok", exits 1 on the first failure)
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
MAIN = SCRIPTS / "tab_names.py"
NAME_MAX = 50


def fail(msg: str):
    print(f"FAIL: {msg}", file=sys.stderr)
    sys.exit(1)


def check(cond, msg: str):
    if not cond:
        fail(msg)


def run(*args):
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
    return subprocess.run(
        [sys.executable, str(MAIN), *args], capture_output=True, text=True, encoding="utf-8", check=False, env=env
    )


def names(number, title):
    res = run("--id", str(number), "--title", title)
    check(res.returncode == 0, f"exit {res.returncode} for {title!r}: {res.stderr}")
    data = json.loads(res.stdout)
    check(set(data) == {"ship", "code"}, f"keys: {sorted(data)}")
    for name in data.values():
        check(len(name) <= NAME_MAX, f"{name!r} is {len(name)} chars")
    return data


def static_checks():
    for path in (MAIN, Path(__file__)):
        try:
            compile(path.read_text(encoding="utf-8"), str(path), "exec")
        except SyntaxError as exc:
            fail(f"{path.name} does not compile: {exc}")
        check(os.access(path, os.X_OK), f"{path.name} is not executable")


def flow_checks():
    short = names(109, "Name ship and coding tabs after the card")
    check(short["ship"] == "Ship #109 Name ship and coding tabs after the card", f"short ship: {short}")
    check(short["code"] == "Code #109 Name ship and coding tabs after the card", f"short code: {short}")

    kept = names(14, "  Écran « Paiement »\tcassé,\n  l'utilisateur ")
    check(kept["ship"] == "Ship #14 Écran « Paiement » cassé, l'utilisateur", f"cleaned title: {kept}")

    exact = "x" * (NAME_MAX - len("Ship #7 "))
    check(names(7, exact)["ship"] == f"Ship #7 {exact}", "a title that fits exactly was cut")

    long = names(14, "Recognise my deployed workflows by their n8n id, recorded in my project")
    check(long["ship"] == "Ship #14 Recognise my deployed workflows by their…", f"long ship: {long}")
    check(long["code"] == "Code #14 Recognise my deployed workflows by their…", f"long code: {long}")

    word = names(3, "A" * 80)
    check(word["ship"] == "Ship #3 " + "A" * (NAME_MAX - len("Ship #3 ") - 1) + "…", f"one long word: {word}")
    check(len(word["ship"]) == NAME_MAX, "a mid-word cut should fill the limit")

    first = names(3, "B" * 60 + " short")
    check(first["ship"].startswith("Ship #3 BBB") and first["ship"].endswith("B…"), f"long first word: {first}")

    empty = names(5, "   ")
    check(empty == {"ship": "Ship #5", "code": "Code #5"}, f"blank title: {empty}")

    hashed = names("#21", "Fix it")
    check(hashed["code"] == "Code #21 Fix it", f"#-prefixed id: {hashed}")

    for args in ([], ["--id", "abc", "--title", "x"], ["--id", "0", "--title", "x"], ["--title", "x"]):
        res = run(*args)
        check(res.returncode == 2 and res.stderr.startswith("error:"), f"usage {args}: {res.returncode} {res.stderr}")
    helped = run("--help")
    check(helped.returncode == 0 and "Exit codes" in helped.stdout, "--help lacks the exit codes")


def main() -> int:
    static_checks()
    flow_checks()
    print("ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
