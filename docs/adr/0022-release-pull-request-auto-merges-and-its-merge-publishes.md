---
status: accepted
---

# The release pull request auto-merges, and its merge publishes

Supersedes ADR-0013. The maintainer's one "yes" in the `boilerlift:release` skill, on the version, the notes and the Template branch, is the only OK a release takes. The skill opens the `chore(release): vX.Y.Z` pull request from `release/vX.Y.Z` with auto-merge (squash) on, fixes failing checks itself (2 attempts per failure, then auto-merge off and the pull request left open), and follows the run. `.github/workflows/release.yml` runs on `pull_request: closed` and releases only the merge of a release pull request: head branch `release/vX.Y.Z`, title starting with `chore(release):`, same repository. It tags the merge commit and reads the Template branch from the `Template branch: <name>` line of the pull request description (`main` without one). `workflow_dispatch` stays, only to finish a half-done release. The goal: no second and third OK for what the "yes" already decided, while nothing publishes unless verify, build and the fresh-project check pass.

## Considered options

- **Keep the dispatch after the merge (ADR-0013).** Rejected: the merge and the ask to publish repeated the "yes", and the dispatch had to wait for the merge commit to be the head of `main`.
- **Run on `push` to `main` and look up the pull request of the commit.** Rejected: every push to `main` would run the workflow, and the Template branch is in the pull request event payload, not in the commit.
- **An agent in CI fixes failing checks.** Rejected for now: the skill session that wrote the release fixes it, with the same limits, and a failed publish run is only reported.

## Consequences

- Auto-merge runs with the maintainer's token, so its merge starts workflows; the repository must allow auto-merge and squash merging, and the `main` ruleset must not wait for a review the maintainer cannot give.
- The Template branch line is the single place a release names its Template branch: `verify.yml` reads it for the fresh-project check of a release pull request, and runs again on `edited` so a changed line is checked.
- The workflow file keeps its name, `release.yml`, which the npm trusted publisher matches. The outcome is commented on the merged pull request with the workflow's `GITHUB_TOKEN`.
