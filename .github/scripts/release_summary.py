#!/usr/bin/env python3
"""Writes the job summary of release.yml (step `summary`, which always runs).

Each of npm, tag, GitHub release and template (the boilerlift-template commit and tag) is `published`, `skipped (already done)` or `not done`.
npm is `published` only once the `npm_available` step saw the version served, else `accepted by npm, not confirmed available`.
Reads the outputs of the `check` step, the outcomes of the publish steps and RUN_URL from the environment.
Also writes the summary to $RUNNER_TEMP/release-summary.md (step output `file`), the comment that the next
step posts on the merged release pull request.
"""

import os
import sys
from collections.abc import Mapping
from pathlib import Path

STEPS = (("npm", "NPM"), ("tag", "TAG"), ("GitHub release", "RELEASE"), ("boilerlift-template", "TEMPLATE"))


def status(env: Mapping[str, str], step: str) -> str:
    """The status of one step (`NPM`, `TAG`, `RELEASE` or `TEMPLATE`)."""
    if env.get("CHECK_OUTCOME") != "success":
        return "not done"
    if env.get("WORK") != "true":
        return "skipped (already done)" if env.get("REASON", "").endswith("fully released") else "not done"
    if env.get(f"{step}_NEEDED") != "true":
        return "skipped (already done)"
    if env.get(f"{step}_OUTCOME") != "success":
        return "not done"
    if step == "NPM" and env.get("NPM_AVAILABLE_OUTCOME") != "success":
        return "accepted by npm, not confirmed available"
    return "published"


def render(env: Mapping[str, str]) -> str:
    """The Markdown job summary."""
    lines = [f"## Release {env.get('TAG') or '(version unknown)'}", ""]
    if env.get("REASON"):
        lines += [f"{env['REASON']}.", ""]
    lines += ["| Step | Status |", "| --- | --- |"]
    lines += [f"| {label} | {status(env, step)} |" for label, step in STEPS]
    if env.get("RUN_URL"):
        lines += ["", f"Run: {env['RUN_URL']}"]
    return "\n".join(lines) + "\n"


def main() -> int:
    text = render(os.environ)
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
        summary.write(text)
    comment = Path(os.environ["RUNNER_TEMP"]) / "release-summary.md"
    comment.write_text(text)
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        output.write(f"file={comment}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
