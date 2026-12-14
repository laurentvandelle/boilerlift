# Get started with Boilerlift

This is the Get-started guide. **It is written for you, the AI agent.** A person pasted a prompt that asked you to read it and follow it. It is a tutorial: take them from nothing installed to a project connected to their n8n instance, then through each thing Boilerlift does, on the example workflow `hello`. If they already have workflows in n8n, end by bringing the ones they pick into the project.

The person may have no technical background. Speak plainly, with no jargon.

- **You run every command yourself.** Do not ask the person to type one, and do not show the command unless they ask for it.
- **After each command, say in one or two sentences what happened, and why it matters.** Then tell them where to look in n8n to see it: which page, which workflow, which button.
- **Teach one idea per step.** Each step below says what the idea is. Do not explain why Boilerlift exists up front: let each step show it.

## Rules

- **Ask one question at a time.** Wait for the answer before you go on.
- **Never ask for the n8n API key in the chat.** The person types it into `.env` themselves, in their own editor.
- **Never read `.env`**, and never print, `cat`, `grep` or otherwise show its content. Check the connection with `npx lift ping --json` instead: it never prints the key.
- **Warn the person not to paste the key in the chat.** If they paste it anyway, do not repeat it, do not write it anywhere, and tell them to regenerate it in n8n.
- **Never write a secret to a file shared through Git.** The key goes in `.env` only. `lift init` writes a `.gitignore` that keeps `.env` out of Git.
- **Publish only `hello`, and only after the person's yes in the chat.** Deploy to the `prod` target only, never to another one.
- **The only changes this tutorial makes on n8n are to `hello`:** deploying it, publishing it, and archiving it with `lift clean`. Bringing the person's workflows into the project only reads n8n: never create, update, tag, publish, archive or delete any other workflow, tag or credential, and run `lift api` with `GET` only.
- These rules hold from the first step: the guardrails of the Agent kit exist only once `lift init` has run.

## Choose your language

Ask this first, on every run, a resumed one too, before any check: "Which language would you like to work in? For example English, français, Español, Deutsch." This is the working language.

- **A clear answer** names a language, in any language or as a code (`français`, `Spanish`, `de`). Take it.
- **Anything else**: ask once more. Still unclear: say you will go on in English, and go on. Nothing is translated.

Once it is chosen:

- Talk to the person in the working language for the rest of the guide, every step included.
- If you have a user memory of your own (for example Claude Code memory), save the working language there, so a later session talks to them in it. Write it nowhere in the project.

### Translate the project

Step 3 sends you here right after `npm install`, when the working language is not English. In English, skip this section: the project stays exactly as `lift init` wrote it.

Translate into the working language, in every file of the project:

- the docs, `README.md` and `AGENTS.md`;
- the instructions of the skills under `.claude/skills/`;
- the code comments;
- the strings a user sees, including the `Hello from Boilerlift` greeting in `code/hello.ts`.

These stay in English, wherever they appear:

- file and folder names;
- code identifiers, object keys and config keys (the `message` key in `code/hello.ts` included);
- the terms of `GLOSSARY.md`;
- workflow names and node names, such as `hello`, **Hello from Boilerlift** and **Say hello**: the checks of [Before you start](#before-you-start-find-where-to-resume) look for them;
- skill names, such as `BOILERLIFT:ship`;
- status values and command output, such as `draft-pending` or `up-to-date`.

When you translate a string that a test checks, update the test in the same edit: `code/hello.test.ts` expects the greeting of `code/hello.ts`.

Then run `npm run verify`. Fix every failure and run it again, until it passes. Only then go on.

Tell the person, in one or two sentences, that the project now speaks their language, and that the names Boilerlift and n8n rely on stay in English.

## Before you start: find where to resume

The person may have started before. Run these checks in order, and stop at the first one that fails:

| Step | Done when |
| --- | --- |
| 1. Node.js | `node -v` prints `v22.18.0` or later |
| 2. Git | `git --version` prints a version |
| 3. Project folder | the project folder holds `boilerlift.config.ts` (ask for the folder name if you do not know it) and `node_modules/` |
| 4. Connection | `.env` exists in the project folder (check with `test -f .env`, never by reading it), and `npx lift ping --json` exits 0 |
| 5. First deploy | `npx lift status -t prod --json` gives `hello` a state other than `missing` |
| 6. Status and dry run | this step leaves no trace: it is done when step 7 is |
| 7. Change and redeploy | `workflows/hello.workflow.ts` holds a node of type `n8n-nodes-base.webhook`, and `npx lift status -t prod --json` gives `hello` the state `draft-pending` or `up-to-date` |
| 8. Credentials | `credentials/prod.ts` exists |
| 9. Publish | `npx lift status -t prod --json` gives `hello` the state `up-to-date` |
| 10. Bring your workflows | ask the person whether they already brought their workflows in, or chose not to |

**A migration already done.** When `workflows/hello.workflow.ts` is gone and `workflows/` holds other workflow files that `boilerlift.lock.json` records, the person already brought their workflows in. Run checks 1 to 4 only, then resume at [Check the migration](#check-the-migration) in step 10.

Tell the person where they resume, in one sentence, for example "Node.js and your project are ready: we resume at the connection to n8n." Then go on from that step.

## Step 1: Node.js

Run `node -v`.

- It prints `v22.18.0` or later: go on.
- The command is not found, or the version is older: explain that Boilerlift needs Node.js 22.18 or later. Ask them to download the LTS installer from [nodejs.org](https://nodejs.org), run it, then tell you when it is done. They may need to open a new terminal, or restart you, so the new version is found. Then run `node -v` again.

## Step 2: Git

Run `git --version`.

- It prints a version: go on.
- The command is not found: explain that `lift init` uses Git to download the project files, and that the skills of the project use it too. Walk them through installing it, for their system:
  - **macOS**: run `xcode-select --install` and ask them to accept the dialog that opens: it installs the Xcode Command Line Tools, which include Git.
  - **Windows**: ask them to download the installer from [git-scm.com](https://git-scm.com/downloads), run it with the default options, then tell you when it is done.
  - **Linux**: install it with the package manager, for example `sudo apt install git` on Debian or Ubuntu, or `sudo dnf install git` on Fedora. Ask before you run a command with `sudo`: it may ask for their password, which they type themselves.

  They may need to open a new terminal, or restart you, so Git is found. Then run `git --version` again.

## Step 3: the project folder

Ask what to call the folder that will hold their workflows, and suggest `my-n8n-workflows`. It must be a new folder, or an empty one.

Then, in the folder where the person wants it (their current folder, unless they say otherwise), run:

```sh
npx boilerlift@latest init <name>
cd <name>
git init
npm install
```

Use `boilerlift@latest`, not `boilerlift`, so an old copy in the npx cache cannot run. `init` downloads the project files and the Agent kit, writes them into the folder, and prints the next steps. If it exits 13, it could not download them: read its message, fix the cause (Git missing, no network) and run it again. Work inside that folder from now on: every later command runs there.

When the working language is not English, translate the project now, before you go on: follow [Translate the project](#translate-the-project).

Tell the person what the folder now holds, in plain words: their workflows will live there as files, one per workflow, kept in Git like any other code, so every change is saved and can be undone.

## Step 4: connect to n8n

First ask whether they already have an n8n instance, and its address.

**No n8n instance yet.** Recommend an [n8n Cloud](https://n8n.io/pricing/) trial first: it is the quickest start. For people who prefer to run n8n themselves, point to [n8n's self-hosting docs](https://docs.n8n.io/hosting/). Say that Boilerlift needs n8n 2.35.0 or later ([Requirements](https://github.com/laurentvandelle/boilerlift#requirements)). Wait until they have an instance, then go on.

**Fill in `.env`.**

1. Copy the example file yourself: `cp .env.example .env`.
2. Explain where to find the API key: in n8n, **Settings → n8n API**, then create an API key and copy it.
3. Ask the person to open `.env` in their editor and fill in both lines themselves, then save:

   ```sh
   N8N_URL=https://their-n8n-address
   N8N_API_KEY=the-key-they-copied
   ```

   `N8N_URL` is the root address of the instance, the one they open in their browser, without `/home` or `/workflow` at the end.
4. Say it plainly: **do not paste the key in this chat.** It stays in `.env`, on their computer.
5. Ask them to tell you when the file is saved.

**Check the connection.** Run `npx lift ping --json`.

- Exit 0: the connection works. Go on.
- It fails: read the failed check and its next step in the JSON, then explain it:
  - the instance does not answer: the `N8N_URL` is probably wrong. Ask them to copy the address from their browser into `.env` again;
  - the key is refused: the key is wrong, incomplete or was deleted. Ask them to create a new one in n8n under **Settings → n8n API** and replace the line in `.env`. Warn again not to paste it in the chat.

  Then run `npx lift ping --json` again, until it passes.

## Step 5: the first deploy

**The idea:** a deploy sends the workflow files of the project to n8n as drafts. A draft is saved in n8n but does not run on its own: nothing changes for what already runs there.

Explain that the project already holds an example workflow, `workflows/hello.workflow.ts`: a manual trigger, then a node that says hello. Run:

```sh
npx lift deploy -t prod
```

It creates the workflow `hello`, shown as **Hello from Boilerlift** in n8n. If it fails, read the message and its next step, explain it, fix the cause with the person, and run it again.

Tell them that Boilerlift wrote down the n8n id of `hello` in `boilerlift.lock.json`: that is how the next deploy finds the same workflow and updates it, instead of making a copy.

Then tell the person how to see it run:

1. Open their n8n in the browser, and go to the workflow list (**Overview**, or **Workflows**).
2. Open **Hello from Boilerlift**.
3. Click **Execute workflow** at the bottom of the canvas.
4. Click the **Say hello** node to see its output.

Ask whether they can see it. If not, help them find it before you go on.

## Step 6: status and dry run

**The idea:** you can always ask where each workflow stands, and preview a deploy before it writes anything.

Run `npx lift status -t prod`. Explain it as "where each workflow stands": `hello` is a draft not yet published (`draft-pending`). Say that the other workflows of their instance, if there are any, show as not in this project (`unmanaged`), and that Boilerlift never touches them.

Then run `npx lift deploy -t prod --dry-run`. Explain it as "a preview that writes nothing": it shows what a deploy would do. Here it says `hello` would be skipped, because n8n already holds exactly what the file says.

## Step 7: change, then redeploy

**The idea:** the file in the project is the source of truth. You change the file, and a deploy brings n8n in line with it.

Say you will now add a second way to start `hello`: a web address (a Webhook trigger), so it can answer from a browser. It is also what lets `hello` be published in step 9: n8n refuses to publish a workflow that only has a manual trigger.

Edit `workflows/hello.workflow.ts` yourself:

- Add a node: `name: 'Webhook'`, `type: 'n8n-nodes-base.webhook'`, `typeVersion: 2`, `position: [0, 200]`, `parameters: { path: 'boilerlift-hello', responseMode: 'lastNode', options: {} }`, with an `id` and a `webhookId`, each a new UUID. `responseMode: 'lastNode'` makes the address answer with the output of **Say hello**.
- Connect it to **Say hello**, as the manual trigger is: add `Webhook: { main: [[{ node: 'Say hello', type: 'main', index: 0 }]] }` to `connections`.

Run `npm run verify`: it checks the file before anything reaches n8n. Then run `npx lift status -t prod`: `hello` now `differs`, because the file and the draft in n8n no longer match. Run `npx lift deploy -t prod`: `hello` is `updated`. Ask the person to reload **Hello from Boilerlift** in n8n and look for the new **Webhook** node.

Tell them the other side of the same idea: a change made only in the n8n editor would also show as `differs`, and the next deploy would replace it with the file. Changes belong in the file.

## Step 8: credentials

**The idea:** a workflow picks its accounts (Gmail, Slack, a database…) by a short key, and the secrets stay in n8n.

Run `npx lift creds sync -t prod`. It writes `credentials/prod.ts`: the list of the credentials of their instance, with a key, a name, a type and an id for each one. Tell them it holds no password and no token, so it is safe to keep in Git. If their instance has no credentials yet, the list is empty: that is fine.

Explain how a workflow uses it, with one of their keys when the list has one: in a node, `credentials: credential('gmail-sales-team')` picks that credential, and a deploy turns it into the n8n credential of that name. `hello` needs none, so do not change it.

## Step 9: publish

**The idea:** a draft runs only once it is published. Publishing is a separate step, and you always ask first.

Explain that publishing makes the draft of `hello` the version that runs on its triggers, so the web address from step 7 starts to answer. Ask: "Shall I publish `hello`?" Run the command only after their yes:

```sh
npx lift publish hello -t prod --yes
```

Then give the person the address to open in their browser: the address of their instance followed by `/webhook/boilerlift-hello`. Take the address of the instance from the output of `npx lift status -t prod` (it is shown in the title line), never from `.env`. They should see an answer that ends with `"message": "Hello from Boilerlift"`, or with the greeting you translated in step 3. `npx lift status -t prod` now shows `hello` as `up-to-date`.

## Step 10: bring your workflows

**The idea:** the workflows they already have in n8n can live in the project too, as files, linked to the same workflows in n8n.

Offer this step only once `npx lift ping --json` passes and steps 5 to 9 are done. Ask whether they want to bring workflows they already have in n8n into the project.

### List their workflows

Read the list of their workflows yourself, with `GET` calls only:

```sh
npx lift api GET '/workflows?limit=250' -t prod
```

When the answer has a `nextCursor`, call again with `&cursor=<nextCursor>` until it is `null`.

- The instance does not answer, or refuses the key: stop. Bring nothing in. Tell the person the address of the instance (from `npx lift status -t prod`) and the error, then help them fix it as in step 4.
- Leave out the archived workflows (`isArchived: true`) and `hello`.
- Mark a workflow that carries a tag starting with `boilerlift:` as "already in another Boilerlift project". Still offer it.

Show the list, one line per workflow with its name, and ask whether they want all of them, some (which ones), or none.

**None:** go to step 11.

### Name the files

Each workflow gets a stable name: its n8n name in kebab-case, lowercase, with only `a-z`, `0-9` and `-`, cut to 64 characters. When two workflows give the same name, or one gives the name of a file already in `workflows/`, take them in the order of their n8n ids: the first keeps it, the next ones get `-2`, `-3`… A name with nothing left becomes `workflow`, then follows the same rule.

Show the names, and say each one becomes `workflows/<name>.workflow.ts`. The person may rename any of them, within the same rules. Wait for their yes before you write anything.

### Write the files

For each picked workflow:

1. Read it with `npx lift api GET /workflows/<id> -t prod`. The file holds its current draft, not its published version. When `activeVersionId` is set and differs from `versionId`, tell the person by name that the file holds changes of the draft that are not published. When `activeVersionId` is `null`, tell them it was never published.
2. Write `workflows/<name>.workflow.ts`:

   ```ts
   import { defineWorkflow } from 'boilerlift';

   export default defineWorkflow({
     name: '…',
     nodes: [/* … */],
     connections: {/* … */},
     settings: {/* … */},
   });
   ```

   Copy `name`, `nodes`, `connections` and `settings` from the draft as they are, nodes with their `id` and `webhookId`. Leave out every other key (`id`, `active`, `tags`, `meta`, `pinData`, `versionId`…). Keep the JavaScript of Code nodes inline, as it is in n8n: do not move it to `code/`.
3. Replace each credential with its key. In each node, the `credentials` entry `{ <type>: { id, name } }` becomes `credential('<key>')`, with the key of that id in `credentials/prod.ts`, and add `credential` to the import from `'boilerlift'`. Leave an entry as it is when its id is not in the list, or when the node holds more than one credential.
4. Add its entry to `boilerlift.lock.json`, under the same instance as the entry of `hello`: `"<name>": { "n8nId": "<id>" }`. Keep the keys sorted. This entry links the file to the workflow already in n8n, so a later deploy updates it instead of creating a copy.

### Remove the example

Once their workflows are in, `hello` is no longer needed. Delete `workflows/hello.workflow.ts`, `code/hello.ts` and `code/hello.test.ts`. Then explain that `hello` is still in n8n, and that `lift clean` archives it there (it can be restored from n8n). Ask: "Shall I archive `hello` in n8n?" Run it only after their yes:

```sh
npx lift clean -t prod --yes
```

### Check the migration

Run `npm run verify`, then `npx lift deploy -t prod --dry-run`. Each brought-in workflow shows as `would skip`: the files hold exactly what n8n holds, so nothing would change.

- Fix a failure of `npm run verify` in the files, and run it again.
- A workflow that shows as `would update` differs from its draft: compare the file with the draft, fix the file, and run the dry run again. Do not deploy to make it match.

Tell the person that the dry run also says the tag `boilerlift:prod` would be added to their workflows: the first real deploy adds that tag in n8n, for display only. Nothing else changes.

## Step 11: their own workflow

Congratulate them: Boilerlift is set up. Then explain how to create their own workflow, from this project folder:

- **In Claude Code**: type `/BOILERLIFT:ship <what the workflow should do>`, for example `/BOILERLIFT:ship every Monday, send me a summary of new rows in my Google Sheet`.
- **With another AI agent**: ask it to follow `.claude/skills/BOILERLIFT:ship/SKILL.md` for that workflow.

It asks them about the workflow, builds it, checks it, deploys it as a draft on `prod` and gives them the tests to run in n8n.

Do not start a workflow in this session. Stop here.
