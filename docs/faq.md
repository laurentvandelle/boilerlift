# Boilerlift FAQ

Build your n8n workflows like real software. [boilerlift.com](https://boilerlift.com)

## Getting started

### What is Boilerlift?

Boilerlift is an open source CLI to build your n8n workflows like real software: write them in TypeScript, test them before they go live, deploy them from Git. Each workflow is a file in your Git repository; `lift deploy` delivers it to your n8n instance as a draft, and `lift publish` makes it live. [README](../README.md)

### What do I need to run Boilerlift?

Node.js 22.18 or later, and an n8n instance at version 2.35.0 or later ([Requirements](https://github.com/laurentvandelle/boilerlift#requirements)) with an API key (n8n → Settings → n8n API). `lift init` also needs git and a network connection, because it downloads the Project template with git. [Manual install](manual-install.md)

### How do I install Boilerlift?

Run `npm install -g boilerlift`. It installs the `lift` command, with `boilerlift` as an alias. The global install is optional: in a project, `npx lift` runs the copy the project installed. [Manual install](manual-install.md)

### Can my AI agent set up Boilerlift for me?

Yes. Paste the setup prompt of the README into your AI agent (Claude Code, Cursor, Codex…). It sets up your project, connects it to your n8n instance, then teaches you Boilerlift step by step on an example workflow, one question at a time. It never asks for your n8n API key in the chat: you type it into `.env` yourself. [Get started](get-started.md)

### Can I set up Boilerlift without an AI agent?

Yes. Run `npx boilerlift init my-n8n-workflows`, then `git init` and `npm install` in the new folder. Copy `.env.example` to `.env`, set `N8N_URL` and `N8N_API_KEY`, and check the connection with `npx lift ping`. [Manual install](manual-install.md)

### Can I bring my existing n8n workflows into a Boilerlift project?

Yes. The AI-guided setup ends by listing the workflows you already have in n8n and bringing the ones you pick into the project, as files linked to the same workflows in n8n, so a later deploy updates them instead of creating copies. It only reads n8n while doing so. You can also export a workflow from n8n (editor → ⋯ → Download) and paste the JSON into `defineWorkflow` in a `.workflow.ts` file. [Get started](get-started.md)

## Operations

### How does Boilerlift protect my workflows in production?

With three barriers: `npm run verify` (ESLint, TypeScript types, credentials checked offline and Vitest unit tests), a deploy that always lands as a draft without touching the live version, and smoke tests (`defineSmoke`) that `lift publish` runs automatically for the workflows that have one, and that block publishing when they fail. [`lift publish`](commands/publish.md)

### How are AI agents kept in check?

The template provides `AGENTS.md`, 5 dedicated AI Skills (including `/boilerlift-debug` to diagnose an error on prod and `/boilerlift-upgrade` to move to a new version) and `PreToolUse` hooks for Claude, Codex, Copilot and Gemini that forbid reading `.env` files. With Claude and Copilot, these hooks also require a human confirmation before any publish, clean or reset. With other agents, that confirmation is an instruction in `AGENTS.md`. [`lift init`](commands/init.md)

### Do I need an n8n Enterprise license to manage dev, staging, prod and backups?

No. A single Git repo keeps your workflows, backed up at each push, and describes all your targets in `boilerlift.config.ts`. `lift creds sync` automatically maps the right credentials to each environment, on n8n Community as well as n8n Cloud. [Configure your targets](configuration.md)

### What if someone changes a workflow in the n8n interface, or if I already have workflows?

This is a deliberate choice: Boilerlift was designed like Terraform or a cloud CLI (Infrastructure as Code). The n8n interface plays the role of a cloud provider’s console, to observe, test and monitor your workflows, not to change them by hand. The code in Git remains the single source of truth, and since all workflows are written and changed with AI (or in the IDE), no manual action in the editor is needed. `lift status` and `lift diff` detect any drift from the interface, and `lift deploy` reapplies the state of the repo, as a draft. For existing workflows, there is no automatic pull command, but your AI agent can import the ones you pick by following the get-started guide. The simplest path is to adopt it gradually, starting with your new critical workflows. [Get started](get-started.md)

## Commands

### How do I start a new Boilerlift project?

Run `lift init my-app`. It creates the folder, which must be new or empty, with `boilerlift.config.ts`, an example workflow, `.env.example` and the Agent kit for AI agents, then prints the next steps. It never runs `git init` or `npm install`, and never writes `.env`. [`lift init`](commands/init.md)

### How do I move an existing project to a new version of Boilerlift?

Run `/boilerlift-upgrade` in Claude Code, or ask your AI agent to use the `boilerlift-upgrade` skill. It updates the `boilerlift` package and the files that came from the Project template, keeps what you changed, and asks you only about the real choices. It never publishes, so your live workflows keep running. A project too old to have the skill starts from a prompt to paste, and you can also do it by hand. [Upgrade guide](upgrade.md)

### How do I check that Boilerlift can reach my n8n instance?

Run `lift ping`. It only reads: it checks that Node.js is recent enough, that the instance answers, and that the public API accepts your key. Each failed check prints the next step, and the key is never printed. [`lift ping`](commands/ping.md)

### How do I see which n8n workflows are deployed, changed or waiting to be published?

Run `lift status`. For each workflow of the target it shows where it stands on the n8n instance (missing, archived, differs, draft not yet published, up to date) and the next command to run. It only reads: nothing changes on the instance. [`lift status`](commands/status.md)

### How do I see what changed in a workflow in the n8n editor before I deploy?

Run `lift diff`. It shows, node by node, how each workflow file differs from its current n8n draft: the content the next `lift deploy` overwrites. It only reads. [`lift diff`](commands/diff.md)

### How do I check a workflow still works before I deploy or publish?

Write a smoke file next to the workflow file, `<stable name>.workflow.smoke.ts`, with `defineSmoke`: the trigger, its input and the expected output of some nodes. Then run `lift smoke`. It builds a temporary workflow from the local file on the n8n instance, runs it with that input, checks the output and removes it. The real workflow, its draft and its published version are never touched, but the nodes still call their services. [`lift smoke`](commands/smoke.md)

### How do I deploy n8n workflows from my repository?

Run `lift deploy`. It checks every workflow file first, then delivers each one to the n8n instance of the target as a draft: the published version keeps running until you publish. `lift deploy --dry-run` shows what it would do without writing anything. [`lift deploy`](commands/deploy.md)

### How do I publish deployed n8n workflows?

Run `lift publish`. It lists the drafts waiting to be published, asks once, and on your yes runs the smoke test of each one that has a smoke file, then each draft becomes the published version; a failed smoke test publishes nothing. Name workflows to publish only those, and add `--yes` to skip the question. [`lift publish`](commands/publish.md)

### How do I remove from n8n a workflow I deleted from my project?

Run `lift clean`. It archives, on the n8n instance, the workflows you removed from the project, after a confirmation, and drops their entries from `boilerlift.lock.json`. An archived workflow can be unarchived in n8n. `lift clean --delete` deletes them for good instead, which cannot be undone. [`lift clean`](commands/clean.md)

### How do I remove every workflow Boilerlift deployed to one environment?

Run `lift reset --target dev`. It archives every workflow Boilerlift recorded as deployed on that target, after you type the target name, and never touches a workflow Boilerlift never deployed. Use it to leave a test server clean, or to undo a deploy to the wrong environment. [`lift reset`](commands/reset.md)

### How do I use n8n credentials in a workflow file?

Run `lift creds sync`. It writes the key, name, type and n8n id of each credential of the target to `credentials/<target>.ts`, never a secret, so a workflow picks a credential with `credential('key')` and editor autocompletion. It also lists the credentials your workflows use that the target does not have. [`lift creds sync`](commands/creds.md)

### Can I call the n8n API with my project's API key?

Yes. `lift api GET /workflows` makes one call to the n8n public API of a target, with the same instance and API key as `lift deploy`, for what no other `lift` command does. It checks nothing about the endpoint and asks no confirmation before a write. [`lift api`](commands/api.md)

### How do I see every Boilerlift command and its options?

`lift help` lists every command, and `lift help <command>` prints its options and exit codes. `lift version` prints the installed version. [README](../README.md)

## Comparisons

### Why choose Boilerlift over n8n MCP?

n8n MCP is ideal for fast prototyping or adjusting a small one-off flow. It can also test a workflow with simulated data, but nothing requires doing so before publishing. With Boilerlift, smoke tests live in Git, and `lift publish` runs them and stops if one of them fails. You also get pull request reviews, the history and multiple environments from a single repo, without an n8n Enterprise license. [Read the full comparison](https://boilerlift.com/en/articles/boilerlift-vs-n8n-mcp/)

### How is it different from n8n-as-code?

Both manage workflows in TypeScript, in Git, across several environments. n8n-as-code is an all-in-one suite centered on syncing (pull / push), with a VS Code extension. Boilerlift is a CLI with no runtime dependencies and no telemetry, and it goes one way: the repo is the reference. It focuses on validation, with smoke tests that block `lift publish`, Vitest unit tests on Code nodes and safety hooks for AI agents. [Read the full comparison](https://boilerlift.com/en/articles/boilerlift-vs-n8n-as-code/)

### Why use Boilerlift instead of exporting n8n workflows as JSON by hand?

With Boilerlift, the workflow file is the n8n export, unchanged, and it is also what gets deployed. `lift deploy` checks every file before anything is sent, then delivers it to each target as a draft, and `boilerlift.lock.json` links each file to its workflow in n8n by id, so a later deploy updates the same workflow. [Write a workflow](workflows.md)

### Why use Boilerlift instead of editing workflows only in the n8n editor?

With Boilerlift, the file in your Git repository is the source of truth: every change is a Git diff you can review, and every push is a backup. Changes land as drafts and go live only when you publish. A change made in the n8n editor shows in `lift status` and `lift diff` before a deploy replaces it. [`lift diff`](commands/diff.md)

## Troubleshooting

### Why is my n8n API key refused?

The key is wrong, incomplete or was deleted. Create a new one in n8n under Settings → n8n API, put it in `.env`, then run `lift ping` again. When your workflows use `credential()`, the key also needs the `credential:list` scope, or the command exits 9. When they use community nodes, `lift deploy` needs the `communityPackage:list` scope to check them: without it, it deploys with a warning. [`lift ping`](commands/ping.md)

### What if my n8n instance is too old for Boilerlift?

Boilerlift needs n8n 2.35.0 or later ([Requirements](https://github.com/laurentvandelle/boilerlift#requirements)). `lift ping` does not check the version, because only recent n8n versions give it, in their API spec. `lift deploy` reads that spec before writing anything: when the instance cannot save drafts, it stops, changes nothing and exits 6. [`lift deploy`](commands/deploy.md)

### Why does deploy say a native node is missing?

The n8n version of the instance does not have a node of that type, or not in that `typeVersion`: a typo, or a node from another n8n version. `lift deploy` stops that target before writing anything and exits 16. Fix the node in the workflow file, or upgrade n8n, then deploy again. The nodes of each n8n version are read from jsDelivr, which gets that version only; without internet access, the deploy goes on with a warning. [Native nodes](commands/deploy.md#native-nodes)

### Why does deploy say a community node is missing?

A workflow uses a node from an npm package that the instance does not have, could not load, or has in an older version, so the workflow could not run there. `lift deploy` stops that target before writing anything and exits 16. Install or update the package in n8n under Settings → Community nodes, then deploy again. If you installed the package by hand on the server, n8n does not list it: use `lift deploy --skip-node-check`. [Community nodes](commands/deploy.md#community-nodes)

### What if Boilerlift cannot reach my n8n instance?

`lift ping` checks that the instance answers, and prints the next step when it does not. The `url` of the target is probably wrong: it is the root address you open in your browser. Commands that cannot reach the instance exit 3 and tell you to run `lift ping`. [`lift ping`](commands/ping.md)

### Can I run Boilerlift in CI?

Yes. Commands such as `ping`, `status`, `deploy` and `publish` take `--json` for scripts, and `publish`, `clean` and `reset` take `--yes` to skip their question. A variable already set in the environment wins over `.env`, so CI can provide the URL and API key. Commit `boilerlift.lock.json` after each deploy that changes it: a deploy from CI without it would create the workflows again. [`lift deploy`](commands/deploy.md)

## About

### Is it free and open source, and what is the lock-in risk?

Boilerlift is free under the MIT license, with 0 runtime dependencies and 0 telemetry. Workflows are written with the official `@n8n/workflow-sdk` and deployed as standard n8n workflows: even if you stop using Boilerlift one day, your workflows keep running normally in n8n. [MIT License](../LICENSE)
