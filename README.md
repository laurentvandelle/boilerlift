# Boilerlift

**Build your n8n workflows like real software.**

Lightweight workflow as code for n8n: write it in TypeScript, test it before it goes live, deploy it from Git.

🌐 [boilerlift.com](https://boilerlift.com)

![A lift raising a block of generic workflow nodes](https://raw.githubusercontent.com/laurentvandelle/boilerlift/main/.github/assets/boilerlift-lift.gif)

[![npm version](https://img.shields.io/npm/v/boilerlift)](https://www.npmjs.com/package/boilerlift) [![CI](https://github.com/laurentvandelle/boilerlift/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/laurentvandelle/boilerlift/actions/workflows/verify.yml?query=branch%3Amain) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/laurentvandelle/boilerlift/blob/main/LICENSE) [![Node](https://img.shields.io/badge/node-%3E%3D22.18-brightgreen)](https://nodejs.org)

## The problem

**Same bug. Who finds it first?**

Someone renames a field in a form, and the phone number no longer reaches your sheet.

- **Before, edited in n8n: found by your client.** You change the workflow in the editor and no test is required. The bug is live, and three days later your client asks: "Nobody has called us back since Friday. Is that normal?"
- **After, with Boilerlift: found before production.** You change the workflow in code. Types, unit tests and a smoke test check it, the smoke test fails, and nothing is published. Production still works.

You write the tests, or your AI agent does. Smoke tests run in a temporary workflow, away from the published version.

## Workflow as code

**The same workflow, in a file.** An n8n workflow is a chain of blocks: when this happens, do that. Workflow as code writes that chain in a text file, so you can treat it like any other code.

```ts
// contact.workflow.ts
const form = trigger({ type: 'n8n-nodes-base.formTrigger', version: 2.8, config: { name: 'Form received', … } });
const sheet = node({ type: 'n8n-nodes-base.googleSheets', version: 4.7, config: { name: 'Add to the sheet', … } });
const team = node({ type: 'n8n-nodes-base.slack', version: 2.7, config: { name: 'Tell the team', … } });

export default workflow('contact', 'Contact').add(form).to(sheet).to(team);
```

- **Read it**: one block, a few lines. You, your team and your AI agent can all write it.
- **Compare it**: Git shows each change line by line, with who made it and when.
- **Go back**: every version stays in Git. Pick an older one and deploy it again.

## The method

**Follow one workflow, from idea to production.**

1. **Ask**: tell your AI agent what you want, in your own words.
2. **Review**: read the diff in Git before anything is sent to n8n.
3. **Test**: `lift deploy` sends a draft to n8n, where you open it and test it.
4. **Publish**: `lift publish` makes it live, when you decide.

## Why Boilerlift rather than n8n MCP alone?

**With n8n MCP, testing is optional. With Boilerlift, it is built in.**

- **n8n MCP alone** is great for a quick prototype: the agent edits in n8n, tests if it decides to, and publishes.
- **Boilerlift** is made for workflows your business relies on: the agent writes code, Git keeps it reviewed and backed up, and your smoke tests run before publishing. If one fails, nothing is published.

[Read the full comparison](https://boilerlift.com/en/articles/boilerlift-vs-n8n-mcp/)

## The benefits

**The engineering toolbox for your n8n workflows.**

- 🛡️ **A blocking validation layer before prod.** Unit tests on Code nodes, credentials checked offline and, for each workflow that has one, a smoke test that blocks `lift publish` when it fails.
- 🚀 **Safe multi-target deploys.** Each target is checked before anything is written to it, `--dry-run` shows what would change, and a deploy lands as a draft until you publish it.
- 🤖 **Native guardrails for AI agents.** A new project comes with hooks that block reading `.env` files (Claude, Codex, Copilot, Gemini) and ask you before publishing (Claude, Copilot), plus 5 AI skills, including `/boilerlift-ship`, `/boilerlift-debug` and `/boilerlift-upgrade`.
- 🗂️ **Backup in Git and teamwork.** Git is the source of truth: a backup at each push, the full history and pull request reviews. `lift status` and `lift diff` show where each environment stands.
- 🌍 **dev, staging and prod without an Enterprise license.** One repo for all your environments, with credentials mapped per target.
- 🪶 **Lightweight workflow as code.** MIT license, 0 runtime dependencies, 0 telemetry, built on the official @n8n/workflow-sdk.

## Get started

No fancy commands. Just a prompt.

```text
Read https://raw.githubusercontent.com/laurentvandelle/boilerlift/main/docs/get-started.md
and follow it to set up Boilerlift with me, one step at a time.
```

Paste it into your AI agent (Claude Code, Cursor, Codex…). It sets up your project and connects it to your n8n instance, then teaches you Boilerlift step by step on an example workflow, one question at a time. If you already have workflows in n8n, it can bring the ones you pick into your project.

Developer, or no AI agent? See the [manual install](https://github.com/laurentvandelle/boilerlift/blob/main/docs/manual-install.md).

## Requirements

Each Boilerlift release supports n8n from its minimum version on. On an instance older than the minimum, `lift deploy` stops before writing anything and exits 6.

| boilerlift    | Minimum n8n version | Needs a newer n8n                                  |
| ------------- | ------------------- | -------------------------------------------------- |
| 0.1.0 – 0.7.x | 2.35.0              | Native node check of `lift deploy` (0.7.0): 2.49.0 |

## Docs

- [Get started with an AI agent](https://github.com/laurentvandelle/boilerlift/blob/main/docs/get-started.md): the guide your agent follows
- [Manual install](https://github.com/laurentvandelle/boilerlift/blob/main/docs/manual-install.md): install and set up Boilerlift yourself
- [`lift init`](https://github.com/laurentvandelle/boilerlift/blob/main/docs/commands/init.md): create a project from the Project template, with the Agent kit for AI agents
  - In a project, the `boilerlift-debug` skill finds the workflows that failed on prod, diagnoses the failure and fixes it up to a draft, then you choose to go live or not
- [Move a project to a new version](https://github.com/laurentvandelle/boilerlift/blob/main/docs/upgrade.md): upgrade an existing project with its `boilerlift-upgrade` skill, or by hand
- [Write a workflow](https://github.com/laurentvandelle/boilerlift/blob/main/docs/workflows.md)
- [Configure your targets](https://github.com/laurentvandelle/boilerlift/blob/main/docs/configuration.md)
- [`lift ping`](https://github.com/laurentvandelle/boilerlift/blob/main/docs/commands/ping.md): check the connection to your instance
- [`lift status`](https://github.com/laurentvandelle/boilerlift/blob/main/docs/commands/status.md): see where each workflow stands on your instance, and the next step
- [`lift diff`](https://github.com/laurentvandelle/boilerlift/blob/main/docs/commands/diff.md): see, node by node, how each workflow file differs from its n8n draft before a deploy overwrites it
- [`lift smoke`](https://github.com/laurentvandelle/boilerlift/blob/main/docs/commands/smoke.md): run each workflow on n8n with the data of its smoke file, on a temporary workflow, and check its output
- [Test a workflow from your own tests](https://github.com/laurentvandelle/boilerlift/blob/main/docs/temporary-workflow-tests.md): run a workflow on n8n from Vitest or another test runner, with mocks, and check the data it returns
- [`lift deploy`](https://github.com/laurentvandelle/boilerlift/blob/main/docs/commands/deploy.md): deliver your workflows, or preview with `--dry-run`
- [`lift publish`](https://github.com/laurentvandelle/boilerlift/blob/main/docs/commands/publish.md): publish your deployed drafts, after a confirmation
- [`lift clean`](https://github.com/laurentvandelle/boilerlift/blob/main/docs/commands/clean.md): archive the workflows you removed from the project, or delete them for good with `--delete`, after a confirmation
- [`lift reset`](https://github.com/laurentvandelle/boilerlift/blob/main/docs/commands/reset.md): remove every workflow Boilerlift deployed on one target, after you type its name
- [`lift creds sync`](https://github.com/laurentvandelle/boilerlift/blob/main/docs/commands/creds.md): write the credentials of your instance to your project, and see the ones your workflows miss
- [`lift api`](https://github.com/laurentvandelle/boilerlift/blob/main/docs/commands/api.md): make one call to the n8n public API of a target, with its API key, for what no other command does

`lift help` lists every command and `lift help <command>` its options; `lift version` prints the installed version.

## Contributing

See [CONTRIBUTING.md](https://github.com/laurentvandelle/boilerlift/blob/main/CONTRIBUTING.md).

## License

[MIT](https://github.com/laurentvandelle/boilerlift/blob/main/LICENSE)

Boilerlift is an independent open source project. Not affiliated with n8n GmbH.
