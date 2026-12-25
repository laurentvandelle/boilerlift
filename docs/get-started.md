# Get started with Boilerlift

This is the Get-started guide. **It is written for you, the AI agent.** A person pasted a prompt that asked you to read it and follow it. It is a tutorial: take them from nothing installed to a project connected to their n8n instance, then through each thing Boilerlift does, on the example workflow `hello`. If they already have workflows in n8n, end by bringing the ones they pick into the project.

The person may have no technical background. Speak plainly, with no jargon. Talk to them in the language they write in, and never translate any file of the project.

- **You run every command yourself.** Do not ask the person to type one, and do not show the command unless they ask for it.
- **After each command, say in one or two sentences what happened, and why it matters.** Then tell them where to look in n8n to see it: which page, which workflow, which button.
- **Teach one idea per step.** Each step below says what the idea is. Do not explain why Boilerlift exists up front: let each step show it.

## Rules

- **Ask one question at a time.** Wait for the answer before you go on.
- **Never ask for the n8n API key in the chat.** The person types it into `.env` themselves, in their own editor.
- **Never read `.env`**, and never print, `cat`, `grep` or otherwise show its content. Check the connection with `npx lift ping --json` instead: it never prints the key.
- **Warn the person not to paste the key in the chat.** If they paste it anyway, do not repeat it, do not write it anywhere, and tell them to regenerate it in n8n.
- **Never write a secret to a file shared through Git.** The key goes in `.env` only. `lift init` writes a `.gitignore` that keeps `.env` out of Git.
- **Publish only `hello`, and only after the person's yes in the chat.** The tests of step 9 also publish temporary workflows for the time of their run, after a yes of their own. Deploy to the `prod` target only, never to another one.
- **The only changes this tutorial makes on n8n are to `hello`:** deploying it, publishing it, and archiving it with `lift clean`. Its tests also create temporary workflows, and remove them after their run. Bringing the person's workflows into the project only reads n8n: never create, update, tag, publish, archive or delete any other workflow, tag or credential, and run `lift api` with `GET` only.
- **Save each step in Git.** At the end of a step that changes the project, run `git add -A`, then `git commit -m "<message>"` with the message its `Commit:` line gives: a short English sentence. Commit silently: do not mention it to the person. A step that changes nothing gets no commit: never make an empty one. This holds on a resumed run too, for each step done in this run. `.env` is never committed: the `.gitignore` of the project keeps it out.
- These rules hold from the first step: the guardrails of the Agent kit exist only once `lift init` has run.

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
| 7. Change and redeploy | `src/workflows/hello/hello.workflow.ts` holds a node of type `n8n-nodes-base.webhook`, and `npx lift status -t prod --json` gives `hello` the state `draft-pending` or `up-to-date` |
| 8. Credentials | `credentials/prod.ts` exists |
| 9. Tests | this step leaves no trace: it is done when step 10 is |
| 10. Publish | `npx lift status -t prod --json` gives `hello` the state `up-to-date` |
| 11. Bring your workflows | ask the person whether they already brought their workflows in, or chose not to |

**A migration already done.** When `src/workflows/hello/` is gone and `src/workflows/` holds other workflow folders whose names `boilerlift.lock.json` records, the person already brought their workflows in. Run checks 1 to 4 only, then resume at [Check the migration](#check-the-migration) in step 11.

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

Tell the person what the folder now holds, in plain words: their workflows will live there as files, one folder per workflow, kept in Git like any other code, so every change is saved and can be undone.

Before the first commit, run `git config user.name` and `git config user.email`. When one of them is empty, ask the person for the name and the email to sign their saves with, one question at a time, and set them in this project only: `git config user.name "<name>"` and `git config user.email "<email>"`, without `--global`.

Commit: `Create the project with lift init`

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

Explain that the project already holds an example workflow, `src/workflows/hello/hello.workflow.ts`: a manual trigger, then a node that says hello. Run:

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

Commit: `Deploy hello to n8n`

## Step 6: status and dry run

**The idea:** you can always ask where each workflow stands, and preview a deploy before it writes anything.

Run `npx lift status -t prod`. Explain it as "where each workflow stands": `hello` is a draft not yet published (`draft-pending`). Say that the other workflows of their instance, if there are any, show as not in this project (`unmanaged`), and that Boilerlift never touches them.

Then run `npx lift deploy -t prod --dry-run`. Explain it as "a preview that writes nothing": it shows what a deploy would do. Here it says `hello` would be skipped, because n8n already holds exactly what the file says.

## Step 7: change, then redeploy

**The idea:** the file in the project is the source of truth. You change the file, and a deploy brings n8n in line with it.

Say you will now add a second way to start `hello`: a web address (a Webhook trigger), so it can answer from a browser. It is also what lets `hello` be published in step 10: n8n refuses to publish a workflow that only has a manual trigger.

Edit `src/workflows/hello/hello.workflow.ts` yourself. The file is built with the n8n Workflow SDK, so you describe the node and link it with the SDK, and leave everything already there as it is:

- Add a second trigger, after the manual one, with a new UUID as its `webhookId`. `responseMode: 'lastNode'` makes the address answer with the output of **Say hello**.

  ```ts
  const webhook = trigger({
    type: 'n8n-nodes-base.webhook',
    version: 2,
    config: {
      name: 'Webhook',
      parameters: { path: 'boilerlift-hello', responseMode: 'lastNode', options: {} },
      webhookId: '<a new UUID>',
    },
  });
  ```

- Link it to **Say hello** too, in the default export: after `.add(start).to(sayHelloNode)`, add `.add(webhook).to(sayHelloNode)`.

Keep the manual trigger: the pin data and the smoke test of `hello` name it.

Run `npm run verify`: it checks the file before anything reaches n8n. Then run `npx lift status -t prod`: `hello` now `differs`, because the file and the draft in n8n no longer match. Run `npx lift deploy -t prod`: `hello` is `updated`. Ask the person to reload **Hello from Boilerlift** in n8n and look for the new **Webhook** node.

Tell them the other side of the same idea: a change made only in the n8n editor would also show as `differs`, and the next deploy would replace it with the file. Changes belong in the file.

Commit: `Add a webhook trigger to hello`

## Step 8: credentials

**The idea:** a workflow picks its accounts (Gmail, Slack, a database…) by a short key, and the secrets stay in n8n.

Run `npx lift creds sync -t prod`. It writes `credentials/prod.ts`: the list of the credentials of their instance, with a key, a name, a type and an id for each one. Tell them it holds no password and no token, so it is safe to keep in Git. If their instance has no credentials yet, the list is empty: that is fine.

Explain how a workflow uses it, with one of their keys when the list has one: in a node, `credentials: credential('gmail-sales-team')` picks that credential, and a deploy turns it into the n8n credential of that name. `hello` needs none, so do not change it.

Commit: `Sync the n8n credentials`

## Step 9: test before you publish

**The idea:** test a workflow on n8n before you publish it. Its tests run it for real, on temporary copies, so a mistake shows before it goes live.

Explain that `hello` comes with two kinds of tests:

- **The smoke test**: the one check that also runs by itself before each publish. It gives `hello` a name, and checks that the greeting comes out.
- **The temporary workflow tests**: they cover the other cases. Here there are two: greeting several names at once, and replacing a node with a made-up answer (a mock), which is how you test a workflow without sending a real email, for example.

Before you run anything, say that temporary workflows will appear on their n8n, one for the smoke test and two for the temporary workflow tests, that they run, then are removed, and that the draft of `hello` does not change. Say in one sentence that their coding tool may ask for permission again for each command, and that this is normal. Then ask once, for both kinds of tests: "Shall I run the tests of `hello` on your n8n?"

**No:** run no test. Say that publishing `hello` runs its smoke test first anyway, then go to step 10. Never publish with `--skip-smoke`.

**Yes:** run the smoke test first, and explain its result:

```sh
npx lift smoke -t prod --yes
```

Once it passes, run the temporary workflow tests:

```sh
npm run test:workflows
```

Tell the person what each test checked. Then ask them to look at the workflow list in n8n: the temporary workflows are gone, and **Hello from Boilerlift** is as they left it.

### When a test fails or cannot run

Explain the cause in plain words, fix it with the person, then run the tests again. Go to step 10 only once they pass. When it is the smoke test of the publish in step 10 that fails, fix it the same way, then publish again. If the fix changes a file of `hello`, run `npm run verify` and `npx lift deploy -t prod` before the tests, then save the fix in Git.

- **HTTP 403**: the API key lacks permissions, even when `npx lift ping` passes, because `ping` only reads the workflows. Ask the person to create a new key in n8n under **Settings → n8n API**, and to tick these permissions, which n8n calls scopes:
  - for the tests: `workflow:list`, `workflow:read`, `workflow:create`, `workflow:activate`, `workflow:deactivate`, `workflow:delete`, `execution:list` and `execution:read`;
  - for the rest of this tutorial, since the new key replaces the old one: `workflow:update`, `credential:list`, `tag:list`, `tag:create`, `workflowTags:update` and `communityPackage:list`.

  n8n shows only the permissions their account can give: if one of the second list is missing, go on without it. They replace the key in `.env` themselves: warn again not to paste it in the chat. Run `npx lift ping --json`, then the tests again.
- **A temporary workflow could not be removed**: the output warns about it, with a link, even when the test passes. Its name starts with `[lift smoke]` or `[lift test]`. Give the person the link, and ask them to delete that workflow in n8n. Do not delete it yourself.

## Step 10: publish

**The idea:** a draft runs only once it is published. Publishing is a separate step, and you always ask first.

Explain that publishing makes the draft of `hello` the version that runs on its triggers, so the web address from step 7 starts to answer. Ask: "Shall I publish `hello`?" Run the command only after their yes:

```sh
npx lift publish hello -t prod --yes
```

Then give the person the address to open in their browser: the address of their instance followed by `/webhook/boilerlift-hello`. Take the address of the instance from the output of `npx lift status -t prod` (it is shown in the title line), never from `.env`. They should see an answer that ends with `"message": "Hello from Boilerlift"`. `npx lift status -t prod` now shows `hello` as `up-to-date`.

## Step 11: bring your workflows

**The idea:** the workflows they already have in n8n can live in the project too, as files, linked to the same workflows in n8n.

Offer this step only once `npx lift ping --json` passes and steps 5 to 10 are done. Ask whether they want to bring workflows they already have in n8n into the project.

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

**None:** go to step 12.

### Name the files

Each workflow gets a stable name: its n8n name in kebab-case, lowercase, with only `a-z`, `0-9` and `-`, cut to 64 characters. When two workflows give the same name, or one gives the name of a folder already in `src/workflows/`, take them in the order of their n8n ids: the first keeps it, the next ones get `-2`, `-3`… A name with nothing left becomes `workflow`, then follows the same rule.

Show the names, and say each one becomes `src/workflows/<name>/<name>.workflow.ts`. The person may rename any of them, within the same rules. Wait for their yes before you write anything.

### Write the files

For each picked workflow:

1. Read it with `npx lift api GET /workflows/<id> -t prod`. The file holds its current draft, not its published version. When `activeVersionId` is set and differs from `versionId`, tell the person by name that the file holds changes of the draft that are not published. When `activeVersionId` is `null`, tell them it was never published.
2. Read `src/workflows/AGENTS.md`, then write the folder `src/workflows/<name>/` as it says: the workflow file `<name>.workflow.ts`, built with the n8n Workflow SDK, with its code, test, smoke and pin-data files. That file holds the rules of each one: do not work from memory. Write the smoke file, but do not run it.

   Carry over everything the draft holds: its `name`, each node with its name, type, version, parameters and other fields (`webhookId`, `disabled`, `onError`, `notes`…), each connection, and all its `settings`. Copy each `webhookId` with care: the check below does not compare it, and a new one can change the address of a form or a chat. Leave out the `id` and `position` of the nodes: the SDK sets them. When its pin data holds real data, write no pin-data file: the pins stay in n8n, and a deploy keeps them.
3. Replace each credential with its key: the `credentials` entry `{ <type>: { id, name } }` of a node becomes `credential('<key>')`, with the key of that id in `credentials/prod.ts`. Leave an entry as it is when its id is not in the list, or when the node holds more than one credential.
4. Add its entry to `boilerlift.lock.json`, under the same instance as the entry of `hello`: `"<name>": { "n8nId": "<id>" }`. Keep the keys sorted. This entry links the file to the workflow already in n8n, so a later deploy updates it instead of creating a copy.

### Remove the example

Once their workflows are in, `hello` is no longer needed. Delete the whole `src/workflows/hello/` folder. Then explain that `hello` is still in n8n, and that `lift clean` archives it there (it can be restored from n8n). Ask: "Shall I archive `hello` in n8n?" Run it only after their yes:

```sh
npx lift clean -t prod --yes
```

### Check the migration

Run `npm run verify`, and fix a failure in the files until it passes. Then run `npx lift diff -t prod`: it compares each file with its draft in n8n, node by node, and writes nothing. It exits 15 when a workflow differs, which is expected here.

Only two differences are accepted:

- the `position` of nodes: the SDK lays the nodes out again;
- the `parameters.jsCode` of the Code nodes whose JavaScript you moved to a function with `code()`. Read both versions, and make sure they do the same thing. `code()` also writes `parameters.mode`: when the draft has none, `"runOnceForAllItems"` shows as added, which is n8n's default and changes nothing.

The line about the published version is not a difference. Any other difference is a mistake in the file: compare it with the draft, fix the file, and run both commands again. A workflow that shows as missing has a wrong entry in `boilerlift.lock.json`. Never deploy to make a difference go away.

Then explain what is left to the person, in plain words: their workflows do the same thing as before, and nothing has changed in n8n. The next deploy of a workflow will move its nodes on the canvas, write the code of its Code nodes in a new form, and add the tag `boilerlift:prod`, for display only.

Commit, once the files are written, `hello` is removed and this check passes: `Bring my n8n workflows into the project`

## Step 12: their own workflow

Congratulate them: Boilerlift is set up. Then explain how to create their own workflow, from this project folder:

- **In Claude Code**: type `/boilerlift-ship <what the workflow should do>`, for example `/boilerlift-ship every Monday, send me a summary of new rows in my Google Sheet`.
- **In Codex, GitHub Copilot, Gemini CLI or opencode**: ask the agent to use the `boilerlift-ship` skill for that workflow.
- **With any other AI agent**: ask it to follow `.agents/skills/boilerlift-ship/SKILL.md` for that workflow.

It asks them about the workflow, builds it, checks it, deploys it as a draft on `prod` and gives them the tests to run in n8n.

When a workflow fails on prod, they type `/boilerlift-debug` in Claude Code, or ask their agent to use the `boilerlift-debug` skill.

Do not start a workflow in this session. Stop here.
