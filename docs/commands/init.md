# `lift init`

Creates a new Boilerlift project in a folder: it writes the files a person or an AI agent needs to work on a first workflow, then prints the next steps. It needs no `boilerlift.config.ts`.

```sh
lift init my-app          # in my-app, created when missing
lift init my-app --json   # the result as JSON, for scripts and AI agents
```

While it runs, it shows what it is doing on stderr (`Downloading the project template`): one live line in a terminal, one line per step in CI or a pipe. With `--json`, it shows none.

`lift help init` prints every option and the exit codes.

## Requirements

`lift init` needs [git](https://git-scm.com/downloads) on the PATH and a network connection: it fetches the Project template with `git clone --depth 1` of the tag `vX.Y.Z` of [boilerlift-template](https://github.com/laurentvandelle/boilerlift-template), where `X.Y.Z` is the version of `lift` that runs. The clone goes into a temp folder, which is removed afterwards.

The folder must be new, empty, or hold only `.git`: init never writes into a folder that holds anything else. To bring an existing project to a new version of Boilerlift, use its `boilerlift-upgrade` skill: see the [upgrade guide](../upgrade.md).

## What it writes

The project is the [Project template](https://github.com/laurentvandelle/boilerlift-template) of this version of `lift`, as is:

| File | What it is |
| --- | --- |
| `boilerlift.config.ts` | One target, `prod`: `url` from `N8N_URL`, `apiKey` from `N8N_API_KEY`, workflows in `./src/workflows` (see [Configure your targets](../configuration.md)) |
| `src/workflows/lead-intake/lead-intake.workflow.ts` | An example workflow, built with the [n8n Workflow SDK](https://www.npmjs.com/package/@n8n/workflow-sdk): a contact form that checks the domain of the email with a public DNS lookup, qualifies the lead in a Code node, then shows one ending per route (`sales`, `nurture`, `spam`), with no credentials |
| `src/workflows/lead-intake/lead-intake.code.ts`, `lead-intake.code.test.ts` | The function of that Code node, which the workflow turns into the node's parameters with `code()` (see [Code nodes](../workflows.md#code-nodes)), and its Vitest test |
| `src/workflows/lead-intake/lead-intake.pin-data.ts` | The form submission pinned on the trigger in n8n |
| `src/workflows/lead-intake/lead-intake.notes.ts` | The notes that explain the workflow in n8n: an overview, and one numbered box per section. Every workflow has a notes file: `npm run verify` fails without it |
| `src/workflows/lead-intake/lead-intake.workflow.smoke.ts` | The smoke test of the workflow (see [`lift smoke`](smoke.md)) |
| `src/workflows/lead-intake/lead-intake.workflow.test.ts` | The workflow tests, which `npm run test:workflows` runs on n8n with every external service mocked (see [Test a workflow from your own tests](../temporary-workflow-tests.md)). Every workflow has a workflow test file: `npm run verify` fails without it |
| `src/common/workflow.ts`, `workflow.test.ts` | What the workflows import from `#common/workflow`, and its test: `sdkWorkflow()`, which turns an SDK workflow and its notes into the default export of a workflow file, `credential()` typed for an SDK node, and `code()`, a wrapper of the one of `boilerlift`, with the Code node types |
| `src/common/workflow-notes.ts`, `workflow-notes.test.ts` | What `sdkWorkflow()` draws a notes file with, and its test |
| `src/common/workflow-test.ts`, `workflow-test.test.ts` | `runWorkflowTest()`, which every workflow test runs its workflow with, and its test: it refuses a node that may reach outside n8n without a mock, and can make a node fail |
| `package.json` | `"type": "module"`, the `#common/*` and `#hooks/*` imports, `boilerlift`, the n8n Workflow SDK, ESLint, TypeScript and Vitest as devDependencies, and the scripts `verify` (`lint`, `typecheck`, `test`), `verify:all` (`verify`, then the workflow tests your changes affect, on n8n), `test:workflows`, `ping`, `check` (`lift deploy --dry-run`), `deploy`, `status`, `n8n:publish`, `creds`, `clean` and `skills:sync` |
| `tsconfig.json` | Type-checking for the config, `src/`, `credentials/`, the lint and test configs and `.agents/` |
| `vitest.config.ts` | `npm test`: the tests that need no n8n, so every test but the workflow tests |
| `vitest.workflows.config.ts` | `npm run test:workflows`: the workflow tests only, run on n8n |
| `eslint.config.mts` | `npm run lint`: no relative import out of a folder, a workflow imports only its own folder and `src/common/`, a code file, a pin-data file or a notes file imports nothing but types, a workflow file takes `code`, `credential` and `sdkWorkflow` from `#common/workflow`, a workflow test does not import `runTemporaryWorkflow`, only tests import Vitest |
| `.env.example` | `N8N_URL=` and `N8N_API_KEY=`, with empty values |
| `.gitignore` | `node_modules`, `.env` and `package-lock.json` |
| `README.md` | How to get started, the skills, the tests and the files |

It also writes the Agent kit, for AI agents:

| File | What it is |
| --- | --- |
| `AGENTS.md` | Instructions for AI agents: every command, run with `--json`, how to read the result and the exit codes, the Guarded commands (ask for a yes in the chat first), `lift api` for one call to the n8n public API, and the `boilerlift-*` skills |
| `CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md` | Point Claude Code, Gemini CLI and GitHub Copilot to `AGENTS.md` |
| `src/workflows/AGENTS.md`, `src/common/AGENTS.md` | The rules of each folder |
| `ARCHITECTURE.md`, `GLOSSARY.md` | The layout of the project, and the words of n8n and Boilerlift |
| `docs/` | How to write and maintain the instruction files, the tests and an architecture decision, and which rules a check enforces |
| `.agents/skills/boilerlift-ship/` | The entry skill: `/boilerlift-ship <what the workflow should do>` interviews the user, settles the n8n credentials on the way, and shows a mermaid diagram of the nodes and a short summary. Once the user gives the go-ahead, it writes the files in a temporary workspace next to the project folder, checks them, deploys a draft on `prod` and reports in plain words. The user then goes live, saves without going live, asks for a correction or cancels everything |
| `.agents/skills/boilerlift-debug/` | `/boilerlift-debug [link]`, or the user saying a workflow failed: finds the managed workflows whose latest execution on `prod` ended in error (or reads the linked workflow or execution) and diagnoses the failure. Once the user agrees with the diagnosis and the change, it fixes the workflow in the same kind of workspace, and ends with the same final choice as `boilerlift-ship` |
| `.agents/skills/boilerlift-upgrade/` | `/boilerlift-upgrade [version]`: brings the project to the latest version of Boilerlift, or to the one named. It shows what changes, asks only about the real choices, then upgrades in a workspace once the user gives the go-ahead. It never publishes (see the [upgrade guide](../upgrade.md)) |
| `.agents/skills/boilerlift-interviewing/` | An interview on any topic, in rounds of multiple-choice questions, until shared understanding |
| `.agents/skills/boilerlift-plan/` | The diagram and the summary of the workflow, shown in the chat only |
| `.agents/scripts/` | What the skills run, with their tests: `workspace.ts` opens, saves and cancels the workspace, `upgrade.ts` compares the project with a newer template and applies what needs no decision, `workflow-tests.ts` finds the workflows without a workflow test and runs the tests a change affects, `workflow-notes.ts` finds the workflows without a valid notes file, and `sync-skills.ts` writes the copies of the skills |
| `.claude/skills/` | The copy of these skills that Claude Code reads, written by `npm run skills:sync`. Edit the skills in `.agents/skills/` only |
| `.agents/hooks/` | The guard hook, `guard.ts`, with one adapter per coding agent and their tests. Where the agent's hooks can ask (Claude Code, GitHub Copilot), it asks the user before each Guarded command. It refuses to read a `.env` file (`.env.example` is fine) |
| `.claude/settings.json`, `.codex/hooks.json`, `.gemini/settings.json`, `.github/hooks/guard.json` | Wire the hook for each agent |

The project of version `X.Y.Z` holds the same files as the tag `vX.Y.Z` of boilerlift-template. "Use this template" on GitHub gives `main`, the template of the latest version: see [Without `lift init`](../manual-install.md#without-lift-init).

## Next steps

init only writes files. It never runs `git init` or `npm install`, and never writes `.env`, so no secret is ever written.

```text
✓ .agents/hooks/adapters.test.ts
✓ .agents/hooks/claude.ts
…
✓ tsconfig.json

The project is not ready yet. Run these commands, in order, to finish the setup:
→ cd my-app
→ git init
→ npm install
→ cp .env.example .env, then fill in N8N_URL and N8N_API_KEY
→ npx lift ping
```

`✓` created, `✗` could not be written, with the reason. `git init` is left out when the folder already held `.git`, and `cd` when the folder is `.`. The project is not usable until the commands after the `→` are run.

## When it stops

| Situation | Exit | What is written |
| --- | --- | --- |
| No folder given, or two | 1 | Nothing |
| The folder is a file, or holds anything but `.git` | 1 | Nothing. The message names the folder and links the [upgrade guide](../upgrade.md) |
| git is not installed, or not on the PATH | 13 | Nothing. The message names the template URL and links the git download page |
| boilerlift-template has no tag for this version (a local or unreleased build) | 13 | Nothing. The message names the missing tag. There is no fallback to `main` |
| The network is down, or the repository cannot be reached | 13 | Nothing. The message gives git's own reason |
| A file cannot be written (permission denied, full disk) | 12 | Every other file. The failed ones are marked `✗` with the reason, and nothing is rolled back |

The template is fetched in full before the folder is created, so a failed fetch leaves no folder behind.

## JSON

```json
{
  "folder": "my-app",
  "files": [
    { "path": ".env.example", "status": "created" },
    { "path": "README.md", "status": "failed", "reason": "EACCES: permission denied, open '…'" }
  ],
  "next": ["cd my-app", "git init", "npm install", "cp .env.example .env, then fill in N8N_URL and N8N_API_KEY", "npx lift ping"],
  "exitCode": 12
}
```

`path` is relative to the project folder. `status` is `created` or `failed`.

When init stops before writing anything, `--json` prints the error instead, with its `kind` (`no-folder`, `too-many-folders`, `folder-is-file`, `folder-not-empty`, `git-not-found`, `tag-not-found` or `fetch-failed`):

```json
{
  "error": { "kind": "tag-not-found", "message": "Cannot get the Project template from https://github.com/laurentvandelle/boilerlift-template.git: it has no tag v0.3.0, the tag of this version of lift." },
  "exitCode": 13
}
```
