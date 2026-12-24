#!/usr/bin/env python3
"""Waits until npm serves the released version (step `npm_available` of release.yml).

`npm publish` returns as soon as npm accepts the package, which npm then processes for a few minutes. The
version can be installed only once the registry lists it and serves its tarball. Read-only: it fails when
that takes longer than TIMEOUT_SECONDS, so boilerlift-template never depends on a version nobody can install.
Reads VERSION from the environment and the package name from package.json.
"""

import json
import os
import sys
import time
import urllib.request
from collections.abc import Callable
from pathlib import Path

REGISTRY = "https://registry.npmjs.org"
TIMEOUT_SECONDS = 15 * 60
INTERVAL_SECONDS = 15
REQUEST_TIMEOUT_SECONDS = 10


def tarball_url(document: dict, version: str) -> str | None:
    """The tarball of `version` in the registry document of a package, or None when it does not list that version."""
    return document.get("versions", {}).get(version, {}).get("dist", {}).get("tarball")


def uncached(url: str, token: str) -> str:
    """`url` with a query of its own. The registry's CDN keeps a 404 for minutes: asking the plain url too early would make installs fail."""
    return f"{url}?release-check={token}"


def wait_until(
    ready: Callable[[], bool],
    timeout: float,
    interval: float,
    now: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
) -> bool:
    """True as soon as `ready` is, False when it still is not once `timeout` seconds have passed."""
    deadline = now() + timeout
    while not ready():
        if now() + interval > deadline:
            return False
        sleep(interval)
    return True


def is_served(name: str, version: str) -> bool:
    """True when the registry lists `version` and serves its tarball. An unreadable answer counts as not yet."""
    token = str(time.time_ns())
    try:
        with urllib.request.urlopen(uncached(f"{REGISTRY}/{name}", token), timeout=REQUEST_TIMEOUT_SECONDS) as response:
            tarball = tarball_url(json.load(response), version)
        if tarball is None:
            print(f"{name}@{version}: not listed yet.", flush=True)
            return False
        request = urllib.request.Request(uncached(tarball, token), method="HEAD")
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS):
            return True
    except (OSError, ValueError) as error:
        print(f"{name}@{version}: not served yet ({error}).", flush=True)
        return False


def main() -> int:
    name = json.loads(Path("package.json").read_text())["name"]
    version = os.environ["VERSION"]
    if wait_until(lambda: is_served(name, version), TIMEOUT_SECONDS, INTERVAL_SECONDS):
        print(f"{name}@{version} can be installed from npm.")
        return 0
    print(
        f"::error::npm does not serve {name}@{version} after {TIMEOUT_SECONDS // 60} minutes. boilerlift-template was not updated. "
        f"Once `npm view {name}@{version} version` prints it, re-run this job."
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
