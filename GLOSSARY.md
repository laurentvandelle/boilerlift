# Boilerlift

Boilerlift is a command-line tool that keeps n8n workflows as typed files in Git and tests them like any other code.
It deploys them to the user's own n8n instance as drafts, and the published version keeps running until the user publishes.

## Terms

### The instance

- **Instance**: the user's own n8n server, reached at the `url` of a target and through its public API with the target's API key. Boilerlift never hosts one.
- **Project config**: `boilerlift.config.ts` at the project root, committed with it: the default export of `defineConfig`, which declares the targets. Every command that talks to n8n requires it. It reads its secrets from `process.env`, which Boilerlift fills from `./.env` first. _Avoid_: `.env`, which only holds variables.
- **Target**: one named entry of the project config: an instance `url`, its API key (`apiKey`, read from an environment variable the user names), and the folder of workflow files it receives (`workflows`). Its name is 1 to 13 of `a-z`, `0-9` and `-`, so its target tag fits an n8n tag name. `ping` and `deploy` run on one target, or on every one with `--all`, in declaration order. Several targets may share an instance or a folder. _Avoid_: environment, which is the process environment the config reads its values from.
- **Instance connection**: the link from Boilerlift to the instance, that `ping` checks. _Avoid_: connection, which is a link between two nodes.
- **Minimum n8n version**: the oldest n8n release that every Boilerlift command supports, for a given Boilerlift release. _Avoid_: floor, n8n version (alone).
- **API call**: one request that `lift api` sends to the public API of a target's instance, as given, with no check of its own. _Avoid_: raw request, passthrough.

### Workflows

- **Workflow file**: one workflow in the workflows folder of a target: a `.workflow.ts` file whose default export is an n8n export passed to `defineWorkflow`. Any other file in the folder, a `.json` export included, is not a workflow file. Its base name is its stable name. _Avoid_: JSON workflow.
- **Workflow link**: the URL of a workflow in the n8n editor of its instance, `<target url>/workflow/<id>`. `deploy`, `publish` and `status` show it for each workflow that exists on the instance. _Avoid_: n8n URL, editor URL.
- **Local workflow**: a workflow file that passed every check, ready to deploy: its stable name, path, name, nodes, connections and settings, and its pin data when the file has a `pinData` key.
- **Node**: one step of an n8n workflow, as the export lists it under `nodes`. _Avoid_: node for the runtime; write Node.js.
- **Community node**: a node that comes from an npm package installed on the instance; neither a native node nor a private `CUSTOM.*` node.
- **Native node**: a node that n8n ships itself, the AI (LangChain) nodes included; neither a community node nor a private `CUSTOM.*` node.
- **Code node**: the n8n node that runs JavaScript written by the workflow author; in a workflow file, its parameters are built from a TypeScript function.
- **Connection**: a link from the output of one node to another node, as the export lists it under `connections`. _Avoid_: connection for the instance connection.
- **Pin data**: the sample output a workflow pins on its nodes, keyed by node name (`pinData`). Deploy sends it; a workflow with no `pinData` key keeps the pins of its instance, and `{}` clears them.
- **Stable name**: the name of a workflow across runs and instances: the file base name without `.workflow.ts`, 1 to 64 of `a-z`, `0-9` and `-`.
- **Lock file**: `boilerlift.lock.json` at the project root, committed with it: for each instance (the cleaned-up `url` of a target), the n8n id of each stable name that `deploy` created there. `deploy` finds its workflows by these ids only. _Avoid_: stable tag, the identity before ADR 0009.

### Versions on the instance

- **Draft**: the latest saved version of a workflow on the instance. `deploy` writes only drafts.
- **Published**: the version of a workflow that runs on its triggers. It changes only when the user publishes, with `lift publish` or in the n8n editor. _Avoid_: live.
- **Archived**: a workflow deleted in the n8n editor. It stays on the instance, with its id, until it is unarchived. A workflow that is not archived is unarchived. _Avoid_: deleted, live.
- **Deleted**: a workflow removed from its instance for good; no id of it is left there. Only `lift clean --delete` deletes one, after archiving it.
- **Restored**: an archived workflow that `deploy` unarchived and brought back as an unpublished draft.

### Status

- **Status**: `lift status`, read-only: the state of each workflow of a target on its instance, and the next step.
- **State**: where one workflow stands, the first that holds in this order: `missing` (no lock entry, or its recorded id answers 404), `archived`, `differs` (differs from n8n: the local file and the draft differ, pin data counted as deploy counts it; status cannot tell which side changed), `draft-pending` (draft not yet published: the draft holds the local file but is not the published version), `up-to-date`. A lock entry with no workflow file left is `removed`. A workflow of the instance that the lock file does not record is `unmanaged` (not in my project). _Avoid_: drift, out of sync.
- **Diff**: `lift diff`, read-only: the changes, node by node, between a workflow file and its draft on the instance. _Avoid_: compare, drift.
- **Failed workflow**: a managed workflow whose latest execution on the prod target ended in error, whatever its mode (manual, trigger, webhook…). A workflow with no execution is not failed. _Avoid_: broken workflow, erroring workflow.

### Deploy

- **Deploy**: delivering every local workflow of a target to its instance: create the new ones, update the changed ones as drafts, restore the archived ones, skip the unchanged ones, and record the id of each one it creates in the lock file.
- **Plan**: what a deploy would do, worked out from reads only: one action per local workflow, the warnings, and the blocker if one stopped it. A dry run shows the plan; a real deploy applies it.
- **Action**: what deploy does with one local workflow: `created`, `recreated` (its recorded id answers 404, so it is created again from code), `updated`, `skipped`, `restored`, `failed` or `not-processed` (a blocker stopped the run first).
- **Blocker**: a failure that stops the whole run: the instance cannot be reached, it rejects the API key, it cannot save drafts, or the lock file cannot be written after a create. A failure on one workflow is not a blocker. _Avoid_: fatal, stop.
- **Missing node**: a community node the instance of a target cannot run as the workflow file writes it: its package is not installed or failed to load, the package does not have the node, or its `typeVersion` is newer than the installed one. Also a native node whose type or `typeVersion` the n8n version of the target does not have.
- **Dry run**: `deploy --dry-run` computes deploy's plan and writes nothing.
- **Removed**: a workflow removed from the project: the lock file records it for an instance, but no workflow file in the folder of any target on that instance has its stable name any more. `lift status` shows it as `removed`, with `lift clean` next. A workflow another target on the same instance still has a file for is not removed. _Avoid_: deleted, orphan.
- **Clean**: `lift clean`, archiving the removed workflows of a target after a `[y/N]` confirmation (or `--yes` / `--force`), and dropping their entries from the lock file. With `--delete`, it deletes them for good instead, archiving each one first. It never touches a workflow the lock file does not record. _Avoid_: prune.
- **Reset**: `lift reset --target <name>`, removing, on one target, every workflow Boilerlift recorded as deployed for that target's folder, plus the instance's removed workflows, after the target name is typed (or `--yes` / `--force`). It archives them, or deletes them for good with `--delete`, and drops their entries from the lock file. It keeps every entry whose file is in another target's folder on the same instance. _Avoid_: teardown, wipe.
- **Publish**: `lift publish`, making the draft of deployed workflows the published version, after a `[Y/n]` confirmation (or `--yes` / `--force`). Without names, it publishes every `draft-pending` workflow and reports the `differs` ones without publishing them; with names, only those, refusing a `differs` one and skipping an `up-to-date` one. It runs the smoke test of each workflow it publishes that has a smoke file first, and publishes nothing when one fails or cannot run, unless `--skip-smoke`.
- **Target tag**: The n8n tag named after the target, `boilerlift:<target>`, added on deploy, for display only.

### Smoke tests

- **Smoke test**: one run of a local workflow on a target's instance, as a smoke temp workflow, with the input of its smoke file, checked against the expected output of the nodes it names. _Avoid_: test, check.
- **Smoke file**: the `<stable name>.workflow.smoke.ts` file next to a workflow file that holds its one smoke test, written with `defineSmoke`.
- **Mock**: the output a smoke file or a temporary workflow test gives for one node, keyed by node name under `mocks`; that node then does not run. _Avoid_: sample; pin data, which a workflow keeps on its nodes.
- **Smoke temp workflow**: the temporary workflow a smoke test builds from the local file on the instance, runs and removes. _Avoid_: smoke copy, clone, temp workflow.
- **Smoke outcome**: what became of the smoke test of a workflow `lift publish` was to publish: `passed`, `failed` (a timeout included), `not-run` (a smoke test that could not run stopped the others first), `skipped` (`--skip-smoke`) or `none` (no smoke file).
- **Smoke hook**: a `before` or `after` function in a smoke file, run by `lift smoke` and `lift publish` on the author's machine around the run of the smoke temp workflow.

### Temporary workflow tests

- **Temporary workflow test**: a run of a local workflow on a target's instance, started from the author's own test, as a temporary workflow built from the local file, whose data goes back to the test, which does the checking. _Avoid_: smoke test, which Boilerlift checks itself.

### Credentials

- **Credential list**: `credentials/<target>.ts`, generated by `lift creds sync` and committed with the project: the key, name, type and n8n id of each credential of the instance of a target, never a secret. _Avoid_: credentials file for the n8n credential data.
- **Credential key**: the name of one credential in a credential list: the kebab-case slug of its n8n name, with `-2`, `-3`… when names collide, in the order of the n8n ids. Unique within a list.
- **Credential marker**: what `credential('key')` stores in a node, under the type of the key, in place of the n8n `{ id, name }`. `deploy` resolves it to the `{ id, name }` of the key in the credential list of the target it deploys to, under the type of that list, after checking the id on the instance.
- **Missing credential**: a key that the workflows of a target use and that the target does not provide: its credential list does not have it, or, for `deploy`, the instance no longer has its id or has it under another type.

### Command output

- **Progress step**: one thing a command is doing while it runs, named by its phase, and by its workflow and target when it has them. _Avoid_: step alone (it already describes a node and a planned deploy action).

### Project setup

- **Agent kit**: the agent instructions, skills and guard hook that `lift init` writes into a project: `AGENTS.md` and its routed docs; the `boilerlift-` skills in `.agents/skills/`, with their copy for Claude Code in `.claude/skills/`, which take a workflow request from interview to a draft on `prod` and the user's final choice (`boilerlift-ship`), fix a Failed workflow the same way (`boilerlift-debug`) and bring the project to a new version (`boilerlift-upgrade`), with their scripts in `.agents/scripts/`; and the guard hook in `.agents/hooks/`, which refuses to read `.env` and, where the agent's hooks can ask, asks before each Guarded command. The skills work in Claude Code, Codex, GitHub Copilot, Gemini CLI and opencode; the guard hook runs in all of them but opencode. _Avoid_: AI kit, Boilerlift skill.
- **Workspace**: the temporary place where `boilerlift-ship`, `boilerlift-debug` and `boilerlift-upgrade` work, next to the project folder, one at a time, removed once the work is saved or cancelled.
- **Get-started guide**: the tutorial an AI agent follows to take a person from nothing installed to a project connected to their instance, then through each mechanic of Boilerlift on the example workflow `lead-intake` (deploy, status and dry run, a change and a redeploy, credentials, the smoke test and the temporary workflow tests, publish) and, optionally, a migration: [`docs/get-started.md`](docs/get-started.md). _Avoid_: onboarding, setup wizard.
- **Migration**: bringing workflows the person chooses from an instance into a new project, as workflow files with lock entries that link them to their existing n8n workflows. _Avoid_: import, adoption.
- **Project template**: the files every new project starts from, kept in the `boilerlift-template` repository, which is edited there and nowhere else. Each Boilerlift version `X.Y.Z` has its own template, tagged `vX.Y.Z`, that depends on that version; `lift init` creates the project from the template of its own version. Its default branch always holds the template of the latest version, so "Use this template" on GitHub gives the same files. _Avoid_: boilerplate, starter, scaffold, template repo.
- **Template branch**: the boilerlift-template branch that a boilerlift pull request or release is checked against: the branch with the pull request branch's name, else `main`. A release takes the one named in its release pull request's `Template branch:` line, else `main`.
- **Release pull request**: the `chore(release): vX.Y.Z` pull request from `release/vX.Y.Z`, opened by the `boilerlift:release` skill, whose merge publishes that version.
- **Guarded command**: a command the agent runs only after the user's yes in the chat: `lift publish`, `lift smoke`, a direct Vitest run of the workflow tests (outside `npm run test:workflows` and `npm run verify:all`), a real `lift clean` or `lift reset` (without `--dry-run`), a `lift deploy` that isn't `-t prod`, a real `lift deploy --skip-node-check`, an n8n API write (`lift api` with a method other than `GET`), or a `lift api` call that names a target other than prod. In Claude Code and GitHub Copilot, the guard hook of the Agent kit asks the user to approve it once more. _Avoid_: dangerous command, protected action.

### Product cards

- **Product card**: an issue of boilerlift with Card type set on project 3. _Avoid_: backlog card, ticket.
- **Untriaged issue**: an issue of boilerlift with no Card type. _Avoid_: raw issue.
- **Ready card**: a product card whose Status is Ready. _Avoid_: triaged card.
- **Product interview**: the interview that settles what a card does and why, before the card exists. _Avoid_: card interview.
- **Ship interview**: the interview that turns a card into a plan for a pull request. _Avoid_: technical interview.
