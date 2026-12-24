# Boilerlift

**Build n8n workflows with AI in minutes**

🌐 [boilerlift.com](https://boilerlift.com)

![A lift raising a block of generic workflow nodes](https://raw.githubusercontent.com/laurentvandelle/boilerlift/main/.github/assets/boilerlift-lift.gif)

[![npm version](https://img.shields.io/npm/v/boilerlift)](https://www.npmjs.com/package/boilerlift) [![CI](https://github.com/laurentvandelle/boilerlift/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/laurentvandelle/boilerlift/actions/workflows/verify.yml?query=branch%3Amain) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/laurentvandelle/boilerlift/blob/main/LICENSE) [![Node](https://img.shields.io/badge/node-%3E%3D22.18-brightgreen)](https://nodejs.org)

## The problem

Building a workflow is easy. Keeping it under control is not.

- **You copy-paste JSON** for every new client or environment.
- **You change production and hope**: nobody reviews the change first.
- **You lose track of versions**: each copy drifts from the others.

## The concept

The same workflow, in a file. Your AI agent writes it, Git tracks it, and you keep the n8n editor to see it and test it.

```ts
// contact.workflow.ts
const form = trigger({ type: 'n8n-nodes-base.formTrigger', version: 2.8, config: { name: 'Form received', … } });
const sheet = node({ type: 'n8n-nodes-base.googleSheets', version: 4.7, config: { name: 'Add to the sheet', … } });
const team = node({ type: 'n8n-nodes-base.slack', version: 2.7, config: { name: 'Tell the team', … } });

export default workflow('contact', 'Contact').add(form).to(sheet).to(team);
```

## The method

1. **Ask**: tell your AI agent what you want, in your own words.
2. **Review**: read the diff in Git before anything is sent to n8n.
3. **Test**: `lift deploy` sends a draft to n8n, where you open it and test it.
4. **Publish**: `lift publish` makes it live, when you decide.

## Why Boilerlift

- 🛡️ Nothing breaks: every change is checked before it leaves your machine, lands as a draft, and goes live only when you publish.
- 🗂️ Git is your source of truth and backup.
- 🌍 Every environment and client from one repo.
- 🤖 Ready for AI: typed workflows and `--json` output.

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
  - In a project, the `boilerlift-debug` skill finds the workflows that failed on prod, diagnoses the failure and fixes it up to a draft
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
