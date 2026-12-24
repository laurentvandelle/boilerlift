# `lift publish`

Publishes the drafts that `lift deploy` delivered: on the n8n instance of the target, each draft becomes the published version, and the workflow runs it on its triggers. The smoke test of each one that has a smoke file runs first, and nothing is published until you confirm.

```sh
lift publish                       # every draft waiting to be published, after a [Y/n] question
lift publish daily-report          # only the named workflows (stable names)
lift publish daily-report -t prod  # on the target named prod
lift publish --all                 # on every target: one listing, one question
lift publish --yes                 # or -y, -f, --force: no question
lift publish --skip-smoke          # publish without running any smoke test
lift publish --json --yes          # the result as JSON, for scripts and AI agents
```

While it runs, it shows what it is doing on stderr (`Publishing orders (2/5)`): one live line in a terminal, one line per step in CI or a pipe. With `--json`, it shows none.

`lift help publish` prints every option and the exit codes. The targets come from `boilerlift.config.ts` (see [Configure your targets](../configuration.md)).

## Smoke tests

Before it publishes anything, `publish` runs the smoke test of every workflow it is about to publish (a draft waiting to be published) that has a smoke file, on every selected target, one after another. Each runs as [`lift smoke`](smoke.md) runs it: a smoke temp workflow built from the local file, never the draft or the published version.

> [!WARNING]
> A smoke test runs for real on the instance. Every node runs, except the nodes with mocks in the smoke file: a node that sends an email, posts a message or writes to a database does it, on every publish. Give a mock to each node you do not want to run, or publish with `--skip-smoke`.

- Every smoke test passes: the drafts are published, each result carrying `smoke test passed (execution <id>)`.
- A smoke test fails, or times out: the other smoke tests still run, so every failure shows, then nothing is published, on any target, and `publish` exits 5. A timed-out one fails with its timeout as its reason: `smoke test failed: timed out after 300 s`.
- A smoke test cannot run (the instance cannot be reached, rejects the API key, or does not create the smoke temp workflow): the smoke tests stop there, none runs after it, on any target, and nothing is published. `publish` exits with the code of that error, 3 for an unreachable instance.
- A workflow with no smoke file is published as before: `no smoke test`.
- A smoke temp workflow that cannot be removed after its smoke test passed does not stop publish: a warning names it with its link, and the next `lift publish` or `lift smoke` removes it.
- A workflow `publish` does not publish (already published, differs from n8n) is never smoke tested.

A smoke test waits the `timeout` of its smoke file, or 5 minutes. `publish` has no `--timeout`. The `before` and `after` smoke hooks of a smoke file run as in [`lift smoke`](smoke.md), each within that wait; a hook that fails fails the smoke test, with its `hookError`.

`--skip-smoke` publishes without running any smoke test; each workflow with a smoke file shows `smoke test skipped`. A smoke file that does not load then does not stop publish either; without `--skip-smoke` it stops publish before anything runs, with exit 1.

```text
lift publish · dev (https://n8n.example.com)

✗ daily-report  not published  smoke test failed (execution 1201)
  node Format: [0].email
    expected "ada@example.com"
    received ""
– weekly        not published  no smoke test

Nothing published: publish was stopped by failed smoke tests.
```

## Confirmation

Before publishing, `publish` lists the workflows of every selected target on stderr, marking those it smoke tests first, then asks once:

```text
lift publish · dev (https://n8n.example.com)

^ daily-report  draft not yet published, will be smoke tested, then published
^ weekly        draft not yet published, will be published, no smoke test
✗ crm-import    differs from n8n, not published
  → lift deploy  first

The smoke tests run their nodes for real, except the nodes with mocks: they can send messages or write data.

Publish 2 workflows? [Y/n]
```

With `--skip-smoke`, a workflow with a smoke file reads `draft not yet published, will be published, smoke test skipped`.

It reads the answer from stdin, TTY or not, so a person and an agent answer the same way. Enter, `y` or `yes` runs the smoke tests, then publishes. Any other answer, or a closed stdin, runs nothing, prints `Nothing published.` and exits 1. `-y`, `--yes`, `-f` and `--force` skip the question. When nothing is waiting, `publish` asks nothing.

With `--json`, the question still goes to stderr, so stdout holds only the JSON result. A declined run prints `{ "published": false, "message": "Nothing published.", "next": "lift publish … --yes" }`.

## Which workflows

- Without names: every workflow of the project whose draft is waiting to be published (the `draft-pending` state of [`lift status`](status.md)). With none, it prints `Nothing to publish: no draft is waiting to be published.` and exits 0.
  - A workflow whose local file differs from the n8n draft (`differs`), often after a change made in the n8n editor, is listed as `not published` with `lift deploy` as its next step, in the question and in the result. It is never published, and it is not an error: `publish` still exits 0. `lift deploy` replaces the change made in n8n with the local file. When every workflow differs, the last line reads `Nothing published: 1 workflow differs from n8n.` (or `<n> workflows differ`).
- With names: only those workflows, by stable name.
  - A name that matches no workflow file, has no id in `boilerlift.lock.json` (or n8n no longer has that id), or is archived in n8n is unknown. Nothing is published, on any target, and nothing is asked. Each unknown name is listed with its next step (`lift deploy` or `lift status`), and `publish` exits 1.
  - A workflow whose local file differs from the n8n draft (`differs`) is not published: run `lift deploy` first. The others are still published, and `publish` exits 5.
  - A workflow already published (`up-to-date`) is skipped and reported as `already published`. It is not an error.

Your workflows are found by the ids of `boilerlift.lock.json` only, never by name or tag. `publish` never writes `boilerlift.lock.json`.

A node that picks a credential with `credential('key')` is compared with the n8n id and name of that key in `credentials/<target>.ts`, as `deploy` sends it, so the draft deploy just delivered is published. A key that does not resolve stops publish before anything is asked or published, with the same error as deploy, ending `then run publish again`; see [`lift status`](status.md).

With `--all`, every target is read first. If one has a problem (an unknown name, an invalid file, a failed read), nothing is published on any target.

```text
lift publish · dev (https://n8n.example.com)

✗ crm-import    not published  differs from n8n: the local file and the n8n draft differ  https://n8n.example.com/workflow/crm1
  → Run lift deploy first (it replaces any change made in the n8n editor), then lift publish crm-import
^ daily-report  published  https://n8n.example.com/workflow/rep1 (the workflow now runs this version)

1 published, 0 already published, 1 to deploy first, 0 failed.
```

Each line but a failure shows the workflow link, `<target url>/workflow/<id>`, so a click opens the workflow in the n8n editor. With `--json`, each result carries the same link as `url`, or `null` for a failure.

Without names, the last line counts only `published` and `failed`: workflows already published or to deploy first are not part of the run.

## Exit codes

0 when every workflow was published or already published, or nothing was waiting. 1 on a usage error, an invalid `boilerlift.config.ts`, `boilerlift.lock.json`, workflow file or smoke file, an unknown name, or a confirmation that was not yes. 3 when the instance cannot be reached, a read fails or a smoke test cannot run, 4 when the API key is rejected, 8 when workflows use credentials the target does not provide, 9 when they use `credential()` and the API key lacks the `credential:list` scope: nothing was published. 5 when a smoke test failed or timed out (nothing was published), or when at least one workflow was not published (it differs from n8n, or n8n refused it); the others were.

## JSON

Each result carries its `action` (`published`, `already-published`, `refused`, `differs` (without names) or `failed`, with its `error`), `smoke` and `next`, the command to run, or `null`. For a workflow that n8n refused to publish, `next` is `lift deploy`, as for one that differs from n8n. The types live in [`src/core/publish/publish.model.ts`](../../src/core/publish/publish.model.ts).

`smoke` is `null` for a workflow `publish` was not to publish. Otherwise it carries `outcome` (`passed`, `failed`, `not-run` when a smoke test that could not run stopped the others first, `skipped` under `--skip-smoke`, or `none` without a smoke file), `executionId`, `reason` (`timed out after 300 s` for a timeout, else `null`), and `mismatches`, `error`, `hookError` and `removal` as [`lift smoke --json`](smoke.md#--json) gives them. Each target also carries `leftovers`, as `lift smoke --json`.

When the smoke tests stop publish, each workflow publish was to publish has the `action` `not-published`, with its own `smoke`; `next` is `lift smoke --id <id>` for a failed one. `message` says why nothing was published, `error` is the call that stopped the smoke tests (or `null`), and `exitCode` is 5, or the code of that call.

## Calls

The reads of `lift status` for the workflows of the project (`GET /api/v1/credentials` when a workflow uses `credential()`, then `GET /api/v1/workflows/{id}`), then the calls of [`lift smoke`](smoke.md#calls) for each smoke test (every page of `GET /api/v1/workflows` first, for the leftovers), then `POST /api/v1/workflows/{id}/activate` for each workflow it publishes.
