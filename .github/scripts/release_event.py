#!/usr/bin/env python3
"""Reads what a run of release.yml releases (step `event` of release.yml).

A release pull request is a pull request whose head branch is `release/vX.Y.Z` and whose title starts
with `chore(release):`; nothing else tells it apart. Its merge releases: the run checks out and tags the
merge commit, and takes the Template branch from the `Template branch: <name>` line of its description
(`main` when the line is missing). A release pull request closed without merging, one from a fork, or
any other pull request, releases nothing: the job's `if:` skips those runs, and this step fails when a
pull request passed it without being a release merge (`release/next`, say). A `workflow_dispatch`
finishes a half-done release: it releases the commit it runs on, with its `template_branch` input.

Environment: GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_SHA, TEMPLATE_BRANCH (dispatch input), GITHUB_OUTPUT.
Step outputs: `sha`, `template_branch` and `pr` (the pull request number, empty for a dispatch).
"""

import json
import os
import re
import sys
from collections.abc import Mapping

MAIN = "main"
RELEASE_BRANCH = re.compile(r"release/v\d+\.\d+\.\d+")
RELEASE_TITLE = "chore(release):"
TEMPLATE_LINE = re.compile(r"^Template branch:[ \t]*(\S+)[ \t]*$", re.MULTILINE)


def is_release_pull_request(head_ref: str, title: str) -> bool:
    """True for a pull request from `release/vX.Y.Z` whose title starts with `chore(release):`."""
    return RELEASE_BRANCH.fullmatch(head_ref) is not None and title.startswith(RELEASE_TITLE)


def repository(side: Mapping) -> str:
    return (side.get("repo") or {}).get("full_name", "")


def is_release_merge(pull_request: Mapping) -> bool:
    """True when a `pull_request` event's pull request is a release pull request of this repository
    (not a fork) that was merged."""
    head, base = pull_request.get("head", {}), pull_request.get("base", {})
    return (
        bool(pull_request.get("merged"))
        and repository(head) == repository(base) != ""
        and is_release_pull_request(head.get("ref", ""), pull_request.get("title", ""))
    )


def template_branch_from_body(body: str | None) -> str:
    """The Template branch of a release pull request description: its `Template branch: <name>` line, else `main`."""
    match = TEMPLATE_LINE.search((body or "").replace("\r\n", "\n"))
    return match.group(1) if match else MAIN


def decide(event_name: str, event: Mapping, sha: str, template_input: str) -> dict[str, str] | None:
    """The step outputs for one run of release.yml, or None when the run is not a release."""
    if event_name == "workflow_dispatch":
        return {"sha": sha, "template_branch": template_input or MAIN, "pr": ""}
    pull_request = event.get("pull_request", {})
    if event_name != "pull_request" or not is_release_merge(pull_request):
        return None
    return {
        "sha": pull_request.get("merge_commit_sha") or sha,
        "template_branch": template_branch_from_body(pull_request.get("body")),
        "pr": str(pull_request.get("number", "")),
    }


def main() -> int:
    with open(os.environ["GITHUB_EVENT_PATH"]) as file:
        event = json.load(file)
    outputs = decide(os.environ["GITHUB_EVENT_NAME"], event, os.environ.get("GITHUB_SHA", ""), os.environ.get("TEMPLATE_BRANCH", ""))

    if outputs is None:
        print("::error::Not the merge of a release pull request (release/vX.Y.Z, chore(release): title): nothing to release.")
        return 1
    print(f"Release of {outputs['sha']} with the Template branch {outputs['template_branch']}.")

    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        for key, value in outputs.items():
            output.write(f"{key}={value}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
