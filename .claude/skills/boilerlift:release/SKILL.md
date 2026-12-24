---
name: "boilerlift:release"
description: 'Releases boilerlift from one "yes". Reads the commits and the diff since the last v* tag, proposes the next version, runs verify and build (fixing a failure up to 2 times), writes the Keep a Changelog notes and asks for the Template branch, then after an explicit "yes" opens a `chore(release): vX.Y.Z` pull request with auto-merge on. It fixes failing checks on that pull request (up to 2 attempts each), waits for the merge, and follows the `.github/workflows/release.yml` run that the merge starts, which checks a fresh project from boilerlift-template, publishes to npm, tags, creates the GitHub release and tags boilerlift-template. Use when the maintainer asks to release, cut a version, ship a version or publish boilerlift, or to finish a half-done release.'
---

# Release boilerlift

A release takes one OK from the maintainer: the explicit "yes" on the version, the notes and the Template branch. On that "yes" this skill opens the release pull request with auto-merge on; the merge starts `.github/workflows/release.yml`, which publishes. This skill never publishes, tags or creates a GitHub release itself, and never pushes to `main`: the workflow does all three. Why the flow works this way: `docs/adr/0022-release-pull-request-auto-merges-and-its-merge-publishes.md`.

## Auto-fix

Steps 5 and 9 fix failures themselves, with these limits:

- At most 2 fix attempts per failure. An attempt is one fix commit, then the failing command or check again.
- A fix is a `fix(...)` or `chore(...)` commit on `release/vX.Y.Z`, with only the files of that fix. It never touches `package.json`'s version, never weakens or skips a check, a test or a lint rule, and never pushes to `main`.
- Fix only causes in this repository. A cause elsewhere (boilerlift-template, GitHub, npm, the network) is reported, not fixed: it counts as still failing.
- Keep a list of the fixes, one line each (commit subject and why). It goes in the release pull request description. A fix that a CLI user would notice also gets a bullet in the version's CHANGELOG section (step 6, or a CHANGELOG edit in the fix commit once the pull request is open).

## 1. Start from an up-to-date main

```bash
git fetch origin --tags
git status --short --branch
```

Stop when the working tree is not clean, the branch is not `main`, or `main` is behind `origin/main`. Say why.

## 2. Read everything since the last release

```bash
last=$(git describe --tags --abbrev=0 --match 'v*' 2>/dev/null)
```

- A tag was found: the range is `$last..HEAD`.
- No tag yet: the range is everything since the first commit (`HEAD`).

Read every commit in the range (`git log <range> --format='%H%n%s%n%b%n---'`) and what changed (`git diff $last..HEAD` after a tag; with no tag, `git log --stat HEAD` and the files as they stand). No commit in the range: stop and say there is nothing to release.

Then compare the minimum n8n version at the last tag and at `HEAD` (skip this with no tag yet):

```bash
git show "$last":src/core/n8n/n8n-api.ts | grep 'MIN_N8N_VERSION ='
grep 'MIN_N8N_VERSION =' src/core/n8n/n8n-api.ts
```

Note whether it rose, and note each new feature in the range that needs a newer n8n than the minimum (it detects support on the instance at run time, as `deploy` does with `publishIfActive`). Steps 3, 6 and 6b use both. Why: `docs/adr/0023-boilerlift-versions-apart-from-n8n.md`.

## 3. Propose the version

The current version is `version` in `package.json`, the single source of the release version (`lift --version` reads it).

- **First release** (no `v*` tag yet): the version is `0.1.0`, whatever the commits say.
- **Below 1.0**:
  - a breaking change (`!` after the type, or a `BREAKING CHANGE` footer): minor bump;
  - a `feat` commit: minor bump;
  - anything else: patch bump.
- **1.0 and above**: `feat` gives a minor bump, anything else a patch. Point out each breaking change and let the maintainer decide on a major bump.
- **A raised minimum n8n version** (step 2) is a breaking change, whatever the commits say: minor bump below 1.0, major from 1.0 (propose it, the maintainer confirms).
- **Non-conventional commits** are released too. File each one under the Keep a Changelog section it belongs to, but never let one raise the proposed bump above patch.
- **Major** happens only when the maintainer chooses it. Never propose it yourself.
- No pre-releases (`beta`, `rc`).

The maintainer confirms the proposal or names another version in step 7.

## 4. Prepare the release branch locally

```bash
git switch -c release/vX.Y.Z
npm version X.Y.Z --no-git-tag-version
```

`npm version` updates `package.json` and `package-lock.json`. Leave them, and the files of steps 6 and 6b, uncommitted until step 8a.

## 5. Check, and fix

```bash
npm run verify
npm run build
```

Either fails: fix the cause as in **Auto-fix**, commit the fix alone (`git add <its files>`, never the release files: CHANGELOG.md, package.json, package-lock.json, README.md and the docs of step 6b), and run both again. Still failing after 2 attempts: stop, show the error, and throw the release away as in step 8b. Nothing has left the machine.

## 6. Write the release notes

Write in English, in [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format: one `## [X.Y.Z] - YYYY-MM-DD` heading (today's date), then only the sections that have entries, in this order: `### Added`, `### Changed`, `### Deprecated`, `### Removed`, `### Fixed`, `### Security`.

- One bullet per change a user of the CLI or the package would notice, written for them, not a copy of the commit subject. Merge commits that make one change into one bullet. A fix of step 5 that a CLI user would notice gets its bullet too.
- Leave out changes with no effect on users (CI, tests, refactors, internal docs) unless nothing else changed.
- Breaking changes go first in their section and start with `**Breaking:**`.
- A raised minimum n8n version gets a `**Breaking:**` bullet under `### Changed` that names the new minimum (for example `**Breaking:** Boilerlift now needs n8n 2.40.0 or later.`). Never a `### Breaking` section.
- A new feature that needs a newer n8n than the minimum names that n8n version in its `### Added` bullet.
- No link references at the bottom of the file: the workflow takes the release body from the lines between this heading and the next `## [` heading.

Insert the new section in `CHANGELOG.md` after the introduction, above the previous release, so the newest version comes first.

## 6b. Update the n8n requirements

The `## Requirements` table of `README.md` has one row per range of releases with the same minimum n8n version: columns `boilerlift`, `Minimum n8n version`, `Needs a newer n8n`. Released versions only.

- **The minimum rose**: add a row that starts at this release (`X.Y.Z – X.Y.x` below 1.0, `X.Y.Z – X.x` from 1.0), with the new minimum, and end the previous row at the release before. Also update the minimum written in `docs/faq.md` (both mentions), `docs/manual-install.md` and `docs/get-started.md`.
- **A new feature needs a newer n8n**: name the feature and its n8n version in the `Needs a newer n8n` column of the row that holds this release (`none` until then). A row starts only at a release that changes a minimum.
- **No change, minor release**: extend the last row's upper bound (`0.4.x` → `0.5.x`).
- **No change, patch release**: change nothing.

## 7. Ask the Template branch, then the "yes"

Ask the maintainer which Template branch the release ships: the boilerlift-template branch whose template changes go out with this version. No answer, or none, means `main`.

Show the maintainer, then wait:

1. the proposed version and why (the bump rule that applied);
2. the release notes;
3. the Template branch;
4. the fixes of step 5, or none;
5. `git diff CHANGELOG.md package.json package-lock.json README.md`, plus `docs/faq.md docs/manual-install.md docs/get-started.md` when the minimum changed.

Ask for an explicit "yes": it opens the release pull request, which merges by itself once its checks pass, and its merge publishes.

## 8a. On an explicit "yes"

Write the pull request description to a file: the new CHANGELOG section, then a `## Fixes` section with the list of fixes when there are any, then, alone on its last line:

```
Template branch: <name>
```

`release.yml` reads the Template branch from that line, and so does the fresh-project check of `verify.yml`; no line means `main`.

```bash
git add CHANGELOG.md package.json package-lock.json README.md   # and the docs of step 6b when the minimum changed
git commit -m "chore(release): vX.Y.Z"
git push -u origin release/vX.Y.Z
gh pr create --base main --head release/vX.Y.Z --title "chore(release): vX.Y.Z" --body-file <the description file>
gh pr merge <number> --auto --squash --subject "chore(release): vX.Y.Z (#<number>)"
```

Auto-merge runs with the maintainer's token, so its merge starts `release.yml`. Give the maintainer the pull request URL, then go on to step 9 without waiting for an answer.

## 8b. Anything other than an explicit "yes"

Throw the release away. Nothing has left the machine, and nothing must:

```bash
git restore --staged --worktree CHANGELOG.md package.json package-lock.json README.md docs/faq.md docs/manual-install.md docs/get-started.md
git switch main
git branch -D release/vX.Y.Z
```

The fix commits of step 5 go with the branch: list them, so the maintainer can redo them in a feature pull request. No push, no pull request, no tag, no GitHub release, no npm version, no change on `main`.

## 9. Wait for the checks and the merge

```bash
gh pr checks <number> --watch --required
gh pr view <number> --json state,mergeCommit,autoMergeRequest
```

Right after the pull request opens, `gh pr checks` may report no checks yet: wait a little and run it again.

- **A required check fails**: read its log (`gh run view <run id> --log-failed`), fix the cause as in **Auto-fix**, push the fix commit to `release/vX.Y.Z`, add it to the `## Fixes` section of the description (`gh pr edit <number> --body-file <the description file>`, keeping the `Template branch:` line last), and watch the checks again. Auto-merge stays on.
- **Still failing after 2 attempts, or a cause outside this repository**: turn auto-merge off and stop. Report the failing check and its output. Nothing merges, publishes or tags; the pull request stays open for the maintainer.

  ```bash
  gh pr merge <number> --disable-auto
  ```

- **Every required check passes**: auto-merge merges the pull request. Check `gh pr view` until its state is `MERGED`. A pull request still `OPEN` with auto-merge on is waiting for something other than checks (a review, a ruleset): say what, and stop.

## 10. Follow the release run

The merge starts `release.yml` on the `pull_request` `closed` event of `release/vX.Y.Z`:

```bash
gh run list --workflow release.yml --event pull_request --branch release/vX.Y.Z --limit 1 --json databaseId,url,status
gh run watch <databaseId> --exit-status
```

The run may take a few seconds to appear. Its `release` job runs only for the merge of a release pull request (other closed pull requests show it skipped). It reads the merge commit and the Template branch, then runs `npm run verify` and `npm run build`, packs boilerlift once, and checks a fresh project from the Template branch against that `.tgz` (`npm install`, then `npm run verify`); the Template branch must fast-forward boilerlift-template `main`. Only then does it publish that `.tgz` as `boilerlift@X.Y.Z` to npm with provenance, tag the merge commit `vX.Y.Z`, and create the GitHub release whose body is the new CHANGELOG section. It then waits until npm serves the version, up to 15 minutes, since npm accepts a package a few minutes before it can be installed. Last, it fast-forwards boilerlift-template `main` to the checked SHA, sets `"boilerlift": "^X.Y.Z"` there, commits `chore(release): vX.Y.Z`, tags it `vX.Y.Z`, and deletes the Template branch unless it is `main`. It comments the outcome (the release summary table) on the merged pull request.

Report the run URL and its outcome:

- **Success**: the npm version (`npm view boilerlift@X.Y.Z version`), the `vX.Y.Z` tag, the GitHub release URL and the boilerlift-template `vX.Y.Z` tag.
- **Failure**: the failed step and its cause, from `gh run view <databaseId> --log-failed`. Do not fix a failed publish run here, and do not publish, tag or release by hand: the maintainer decides how to finish (see below).

## When a release is half done

Every step of `.github/workflows/release.yml` checks before it acts: it skips the npm publish when `npm view boilerlift@X.Y.Z` returns a version, the tag when `vX.Y.Z` exists, the GitHub release when it exists, and the boilerlift-template step when boilerlift-template has the tag `vX.Y.Z` (it only tags `main` when `main` already depends on `^X.Y.Z`). Its job summary, and its comment on the release pull request, list npm, tag, GitHub release and boilerlift-template as published, skipped (already done) or not done; npm is `accepted by npm, not confirmed available` when the run did not see npm serve the version.

When `Wait until npm serves the version` timed out, re-run only once `npm view boilerlift@X.Y.Z version` prints the version: before that, the run would publish it again, and npm refuses a version it already has.

Once the cause is fixed and the maintainer asks to finish, re-run the failed run (`gh run rerun <databaseId>`), or, when the merge commit of the release pull request is the head of `main` (`git ls-remote origin refs/heads/main`), dispatch the workflow on `main`, with the Template branch of the release pull request:

```bash
gh workflow run release.yml --ref main -f template_branch=<branch>
gh run list --workflow release.yml --event workflow_dispatch --limit 1 --json databaseId,url
gh run watch <databaseId> --exit-status
```

A dispatch tags the commit it runs on, so never dispatch when `main` has moved past the merge commit: re-run the failed run instead. Report as in step 10.

## One-time setup on npmjs.com and GitHub

The workflow authenticates with npm trusted publishing (OIDC): there is no npm token in the repository secrets. The maintainer sets it up once, by hand, on npmjs.com: package `boilerlift` → Settings → Trusted publishing → GitHub Actions, with owner `laurentvandelle`, repository `boilerlift`, workflow `release.yml`, no environment.

npm configures a trusted publisher on an existing package only, and a new trusted publisher expires unless it publishes within 2 days. When `boilerlift` is not on npm yet, the maintainer bootstraps it before the first release:

1. Publish a placeholder `0.0.1` by hand: `npm login`, then `npm publish --access public` on an up-to-date `main` still at `0.0.1`. CHANGELOG.md has no `0.0.1` section, so the release workflow would never act on it.
2. Configure the trusted publisher as above.
3. Within 2 days, run this skill for `0.1.0`: the merge of its release pull request publishes `0.1.0` with provenance, tags it and creates its GitHub release.
4. Optionally deprecate the placeholder: `npm deprecate boilerlift@0.0.1 "placeholder before the first release"`.

Check first with `npm view boilerlift version`: a version printed means the package exists and only step 2 may be left.

### Auto-merge on boilerlift

`gh pr merge --auto` needs `laurentvandelle/boilerlift` → Settings → General → Pull Requests → **Allow auto-merge** and **Allow squash merging** on. The `main` ruleset must not require a review the maintainer cannot give on their own pull request, or the release pull request waits forever.

### GitHub App for boilerlift-template

The workflow writes to boilerlift-template with a GitHub App, never a personal token: `actions/create-github-app-token` mints a short-lived token per run. The maintainer sets it up once, by hand:

1. GitHub → Settings → Developer settings → GitHub Apps → New GitHub App, owned by `laurentvandelle`. No webhook. Repository permissions: Contents read and write, Metadata read-only. Only on this account.
2. Generate a private key (a `.pem` file) and note the App ID.
3. Install the app on `laurentvandelle/boilerlift-template` only (Only select repositories).
4. In `laurentvandelle/boilerlift` → Settings → Secrets and variables → Actions, add the repository secrets `TEMPLATE_APP_ID` (the App ID) and `TEMPLATE_APP_PRIVATE_KEY` (the whole `.pem` content).
5. If boilerlift-template `main` has a ruleset, let the app bypass it, or the push that fast-forwards `main` and the tag `v*` is refused.

The template commit is authored by the app's bot user.
