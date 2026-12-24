# Boilerlift FAQ

Build n8n workflows with AI in minutes: [boilerlift.com](https://boilerlift.com)

## Getting started

### What is Boilerlift?

Boilerlift is an open source CLI that builds your n8n workflows with your AI agent, versions them in Git and deploys them to every environment and client. Each workflow is a file in your Git repository; `lift deploy` delivers it to your n8n instance as a draft, and `lift publish` makes it live. [README](../README.md)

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

## Workflows

### How do I version n8n workflows in Git?

With Boilerlift, each n8n workflow is a typed code file in your own Git repository, so history, diffs and backup come from Git. You edit the file, commit it, then run `lift deploy` to send it to your n8n instance as a draft. [Write a workflow](workflows.md)

### Can I build n8n workflows with Claude Code or Cursor?

Yes. Paste the setup prompt into Claude Code, Cursor or Codex and your AI agent sets up Boilerlift with you, one question at a time. Workflows are typed code and commands such as `lift status --json` answer in JSON, so your agent writes and checks workflows like any other code. [Get started](get-started.md)

## Deploy

### How do I review changes to n8n workflows before they go live?

Every change is a Git diff, so you review it in a pull request like any code. `lift deploy -t prod --dry-run` checks a deploy without changing anything, and a real deploy lands as a draft that goes live only when you run `lift publish`. [The deploy command](commands/deploy.md)

### How to deploy n8n workflows from staging to prod?

One repo targets every environment. Deploy to your staging target with `lift deploy -t dev` and test the draft there. When it works, run `lift deploy -t prod`, then `lift publish -t prod` to make it live. [Configure your targets](configuration.md)

### How to manage n8n workflows for multiple clients?

Each client is a target of the same repo, with its own n8n instance. `lift deploy -t acme` deploys to one client, `lift deploy --all` to every target, and `lift status --all` shows where each workflow stands. [Configure your targets](configuration.md)

## Operations

### How are n8n credentials handled across environments?

The API key of each n8n instance stays in a local file, never in chat. `lift creds sync -t prod` reads the credentials of that target, so a workflow picks one by its key, and tells you which ones the target is missing. [The creds command](commands/creds.md)

### How do I debug a failed n8n execution?

Start your project from the Boilerlift template and run its `boilerlift-debug` skill in your AI agent. It finds the failed execution on prod, diagnoses the cause, and deploys a fixed draft that goes live only on a separate yes from you. [Boilerlift template](https://github.com/laurentvandelle/boilerlift-template)

### How do I back up my n8n workflows?

Your workflows live as code in your Git repository, so every push is a backup with its full history. To put a workflow back on an instance, `lift deploy -t prod` sends the files from your repo as drafts. [Write a workflow](workflows.md)

## Commands

### How do I start a new Boilerlift project?

Run `lift init my-app`. It creates the folder, which must be new or empty, with `boilerlift.config.ts`, an example workflow, `.env.example` and the Agent kit for AI agents, then prints the next steps. It never runs `git init` or `npm install`, and never writes `.env`. [`lift init`](commands/init.md)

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

### Is Boilerlift free and open source?

Yes. Boilerlift is free and open source under the MIT license, and you install it from npm. It is still a pre-release CLI, so expect changes between versions. [MIT License](../LICENSE)
