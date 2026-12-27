# Get started with Boilerlift

This is the Get-started guide. **It is written for you, the AI agent.** A person pasted a prompt that asked you to read it and follow it. It is a tutorial: take them from nothing installed to a project connected to their n8n instance, then through each thing Boilerlift does, on the example workflow `lead-intake`. If they already have workflows in n8n, end by bringing the ones they pick into the project.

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
- **Publish only `lead-intake`, and only after the person's yes in the chat.** The tests of step 9 also publish temporary workflows for the time of their run, after a yes of their own. Deploy to the `prod` target only, never to another one.
- **The only changes this tutorial makes on n8n are to `lead-intake`:** deploying it, publishing it, and archiving it with `lift clean`. Its tests also create temporary workflows, and remove them after their run. Bringing the person's workflows into the project only reads n8n: never create, update, tag, publish, archive or delete any other workflow, tag or credential, and run `lift api` with `GET` only.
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
| 5. First deploy | `npx lift status -t prod --json` gives `lead-intake` a state other than `missing` |
| 6. Status and dry run | this step leaves no trace: it is done when step 7 is |
| 7. Change and redeploy | `SALES_BUDGET` is `3000` in `src/workflows/lead-intake/lead-intake.code.ts`, and `npx lift status -t prod --json` gives `lead-intake` the state `draft-pending` or `up-to-date` |
| 8. Credentials | `credentials/prod.ts` exists |
| 9. Tests | this step leaves no trace: it is done when step 10 is |
| 10. Publish | `npx lift status -t prod --json` gives `lead-intake` the state `up-to-date` |
| 11. Bring your workflows | ask the person whether they already brought their workflows in, or chose not to |

**A migration already done.** When `src/workflows/lead-intake/` is gone and `src/workflows/` holds other workflow folders whose names `boilerlift.lock.json` records, the person already brought their workflows in. Run checks 1 to 4 only, then resume at [Check the migration](#check-the-migration) in step 11.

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

Explain that the project already holds an example workflow, `src/workflows/lead-intake/lead-intake.workflow.ts`: a contact form that sorts the people who fill it in, called leads. It checks that the domain of their email can receive mail, reads their budget, then picks a route, and each route shows its own ending page:

- `sales`: the budget is 5,000 or more;
- `nurture`: the budget is lower, or cannot be read;
- `spam`: the domain of the email cannot receive mail.

It needs no account and no key. To check the email, it asks Google's public DNS, a free public directory of domains. Say that only the domain is sent there (`gmail.com`, for example), never the full address.

Run:

```sh
npx lift deploy -t prod
```

It creates the workflow `lead-intake`, shown as **Lead intake** in n8n. If it fails, read the message and its next step, explain it, fix the cause with the person, and run it again.

Tell them that Boilerlift wrote down the n8n id of `lead-intake` in `boilerlift.lock.json`: that is how the next deploy finds the same workflow and updates it, instead of making a copy.

Then tell the person how to see it run:

1. Open their n8n in the browser, and go to the workflow list (**Overview**, or **Workflows**).
2. Open **Lead intake**.
3. Click **Execute workflow** at the bottom of the canvas. Nobody has to fill in the form: the workflow runs on a made-up lead, Ada Example, that the project pinned on the **Contact form** node.
4. Click the **Qualify lead** node to see its output: `emailCheck` is `valid` and `route` is `sales`, because Ada has a budget of 10k.

The run then reaches **Sales ending**, which shows a page to the person who filled in the form. n8n may open that page in a new window: they can read it, then close it. If the browser blocks the window, the run stays waiting on **Sales ending**. Both are normal: **Qualify lead** has already run.

Never ask them to unpin **Contact form**: it would change the draft, and step 6 would no longer show what it says.

Ask whether they can see it. If not, help them find it before you go on.

Commit: `Deploy lead-intake to n8n`

## Step 6: status and dry run

**The idea:** you can always ask where each workflow stands, and preview a deploy before it writes anything.

Run `npx lift status -t prod`. Explain it as "where each workflow stands": `lead-intake` is a draft not yet published (`draft-pending`). Say that the other workflows of their instance, if there are any, show as not in this project (`unmanaged`), and that Boilerlift never touches them.

Then run `npx lift deploy -t prod --dry-run`. Explain it as "a preview that writes nothing": it shows what a deploy would do. Here it says `lead-intake` would be skipped, because n8n already holds exactly what the file says.

## Step 7: change, then redeploy

**The idea:** the file in the project is the source of truth. You change the file, and a deploy brings n8n in line with it.

Say you will now change a rule of `lead-intake`: a lead goes to `sales` from a budget of 3,000, instead of 5,000.

1. In `src/workflows/lead-intake/lead-intake.code.ts`, change `SALES_BUDGET` from `5000` to `3000` yourself. Change nothing else.
2. Run `npm run verify`: it checks the project before anything reaches n8n. **It fails, and that is expected.** Show the person the test that fails, `should send the lead to nurture when the budget is 4,000`, and say why: the test still describes the old rule, where 4,000 was not enough for `sales`. That is what a test is for: when a rule changes, by choice or by mistake, it says so before n8n is touched.
3. Here the change is wanted, so the test must describe the new rule. In `src/workflows/lead-intake/lead-intake.code.test.ts`, update that test only: its title becomes `should send the lead to sales when the budget is 4,000`, and the `route` it expects becomes `'sales'`.
4. Run `npm run verify` again: it passes. If another test fails, the edit is wrong: fix it before you go on.
5. Run `npx lift status -t prod`: `lead-intake` now `differs`, because the file and the draft in n8n no longer match.
6. Run `npx lift deploy -t prod`: `lead-intake` is `updated`.

Ask the person to reload **Lead intake** in n8n, open the **Qualify lead** node and find `SALES_BUDGET = 3000` in its code.

Tell them the other side of the same idea: a change made only in the n8n editor would also show as `differs`, and the next deploy would replace it with the file. Changes belong in the file.

Commit: `Send leads to sales from a budget of 3,000`

## Step 8: credentials

**The idea:** a workflow picks its accounts (Gmail, Slack, a database…) by a short key, and the secrets stay in n8n.

Run `npx lift creds sync -t prod`. It writes `credentials/prod.ts`: the list of the credentials of their instance, with a key, a name, a type and an id for each one. Tell them it holds no password and no token, so it is safe to keep in Git. If their instance has no credentials yet, the list is empty: that is fine.

Explain how a workflow uses it, with one of their keys when the list has one: in a node, `credentials: credential('gmail-sales-team')` picks that credential, and a deploy turns it into the n8n credential of that name. `lead-intake` needs none, so do not change it. As an idea for later, once this tutorial is done, suggest a notification: a Slack message or an email to the team for each `sales` lead, with one of these credentials.

Commit: `Sync the n8n credentials`

## Step 9: test before you publish

**The idea:** test a workflow on n8n before you publish it. Its tests run it for real, on temporary copies, so a mistake shows before it goes live.

Explain that `lead-intake` comes with two kinds of tests:

- **The smoke test**: the one check that also runs by itself before each publish. It sends one lead with a budget of 10k, really asks Google's public DNS about its email domain, and checks that the lead goes to `sales`.
- **The temporary workflow tests**: they cover the other cases. Here there are five: a valid domain with a high budget, a valid domain with a low budget, a domain that does not exist, a lookup that fails, and an empty form. The **Check email domain** node never runs for real in them: a made-up answer (a mock) or a made-up failure replaces it. With a mock, you can test a case you cannot cause on demand, such as a lookup that fails, or test a workflow without sending a real email.

Say that the ending pages are mocked in both kinds of tests, because they only exist once a person has sent the real form: they will see the real ones in step 10.

Before you run anything, say that temporary workflows will appear on their n8n, one for the smoke test and five for the temporary workflow tests, that they run, then are removed, and that the draft of `lead-intake` does not change. Say in one sentence that their coding tool may ask for permission again for each command, and that this is normal. Then ask once, for both kinds of tests: "Shall I run the tests of `lead-intake` on your n8n?"

**No:** run no test. Say that publishing `lead-intake` runs its smoke test first anyway, then go to step 10. Never publish with `--skip-smoke`.

**Yes:** run the smoke test first, and explain its result:

```sh
npx lift smoke -t prod --yes
```

Once it passes, run the temporary workflow tests:

```sh
npm run test:workflows
```

Tell the person what each test checked: with a valid domain, a high budget sends the lead to `sales` and a low one to `nurture`; a domain that does not exist sends it to `spam`; a failed lookup does not lose the lead, which goes to `sales` on its budget with `emailCheck` at `unknown`; and an empty form goes to `nurture`. Then ask them to look at the workflow list in n8n: the temporary workflows are gone, and **Lead intake** is as they left it.

### When a test fails or cannot run

Explain the cause in plain words, fix it with the person, then run the tests again. Go to step 10 only once they pass. When it is the smoke test of the publish in step 10 that fails, fix it the same way, then publish again. If the fix changes a file of `lead-intake`, run `npm run verify` and `npx lift deploy -t prod` before the tests, then save the fix in Git.

- **HTTP 403**: the API key lacks permissions, even when `npx lift ping` passes, because `ping` only reads the workflows. Ask the person to create a new key in n8n under **Settings → n8n API**, and to tick these permissions, which n8n calls scopes:
  - for the tests: `workflow:list`, `workflow:read`, `workflow:create`, `workflow:activate`, `workflow:deactivate`, `workflow:delete`, `execution:list` and `execution:read`;
  - for the rest of this tutorial, since the new key replaces the old one: `workflow:update`, `credential:list`, `tag:list`, `tag:create`, `workflowTags:update` and `communityPackage:list`.

  n8n shows only the permissions their account can give: if one of the second list is missing, go on without it. They replace the key in `.env` themselves: warn again not to paste it in the chat. Run `npx lift ping --json`, then the tests again.
- **The smoke test gets `unknown` as the `emailCheck` of Qualify lead, instead of `valid`**: their n8n instance could not reach `https://dns.google`, or got no answer within 5 seconds. The temporary workflow tests can still pass, since they mock that node. Run the smoke test once more, in case the problem was short. If it fails the same way, explain that the network of their n8n blocks that address, and ask the person, or whoever runs their n8n, to allow outgoing HTTPS calls to `dns.google`. Do not change the test to make it pass.
- **A temporary workflow could not be removed**: the output warns about it, with a link, even when the test passes. Its name starts with `[lift smoke]` or `[lift test]`. Give the person the link, and ask them to delete that workflow in n8n. Do not delete it yourself.

## Step 10: publish

**The idea:** a draft runs only once it is published. Publishing is a separate step, and you always ask first.

Explain that publishing makes the draft of `lead-intake` the version that runs on its triggers, so its contact form gets a web address that answers. Ask: "Shall I publish `lead-intake`?" Run the command only after their yes:

```sh
npx lift publish lead-intake -t prod --yes
```

Then give the person the address of the form, to open in their browser: the address of their instance followed by `/form/f856c739-edf8-4ca0-9b62-a2df70ab9f52`. Take the address of the instance from the output of `npx lift status -t prod` (it is shown in the title line), never from `.env`.

Ask them to submit the form three times, once per route, opening the address again each time. They fill in the form themselves:

| Email | Budget | Route | Ending they see |
| --- | --- | --- | --- |
| their own | `4,000` | `sales` | **Thank you, let's talk** |
| their own | `1,000` | `nurture` | **Thank you for your message** |
| `someone@example.com` | any | `spam` | **We could not verify your email** |

Say what each one shows: 4,000 goes to `sales` because of the change of step 7, 1,000 is still too low, and `example.com` is a domain that receives no mail. Remind them that only the domain of their email is sent to Google's public DNS, never the full address. In n8n, the **Executions** tab of **Lead intake** lists the three runs.

`npx lift status -t prod` now shows `lead-intake` as `up-to-date`.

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
- Leave out the archived workflows (`isArchived: true`) and `lead-intake`.
- Mark a workflow that carries a tag starting with `boilerlift:` as "already in another Boilerlift project". Still offer it.

Show the list, one line per workflow with its name, and ask whether they want all of them, some (which ones), or none.

**None:** go to step 12.

### Name the files

Each workflow gets a stable name: its n8n name in kebab-case, lowercase, with only `a-z`, `0-9` and `-`, cut to 64 characters. When two workflows give the same name, or one gives the name of a folder already in `src/workflows/`, take them in the order of their n8n ids: the first keeps it, the next ones get `-2`, `-3`… A name with nothing left becomes `workflow`, then follows the same rule.

Show the names, and say each one becomes `src/workflows/<name>/<name>.workflow.ts`. The person may rename any of them, within the same rules. Wait for their yes before you write anything.

### Write the files

For each picked workflow:

1. Read it with `npx lift api GET /workflows/<id> -t prod`. The file holds its current draft, not its published version. When `activeVersionId` is set and differs from `versionId`, tell the person by name that the file holds changes of the draft that are not published. When `activeVersionId` is `null`, tell them it was never published.
2. Read `src/workflows/AGENTS.md`, then write the folder `src/workflows/<name>/` as it says: the workflow file `<name>.workflow.ts`, built with the n8n Workflow SDK, with its code, code test, notes, smoke, workflow test and pin-data files. That file holds the rules of each one: do not work from memory. Write the smoke file and the workflow test file, but do not run them. The text of the sticky notes made by hand in n8n moves to the notes file.

   Carry over everything the draft holds: its `name`, each node with its name, type, version, parameters and other fields (`webhookId`, `disabled`, `onError`, `notes`…), each connection, and all its `settings`. Copy each `webhookId` with care: the check below does not compare it, and a new one can change the address of a form or a chat. Leave out the `id` and `position` of the nodes: the SDK sets them. When its pin data holds real data, write no pin-data file: the pins stay in n8n, and a deploy keeps them.
3. Replace each credential with its key: the `credentials` entry `{ <type>: { id, name } }` of a node becomes `credential('<key>')`, with the key of that id in `credentials/prod.ts`. Leave an entry as it is when its id is not in the list, or when the node holds more than one credential.
4. Add its entry to `boilerlift.lock.json`, under the same instance as the entry of `lead-intake`: `"<name>": { "n8nId": "<id>" }`. Keep the keys sorted. This entry links the file to the workflow already in n8n, so a later deploy updates it instead of creating a copy.

### Remove the example

Once their workflows are in, `lead-intake` is no longer needed. Delete the whole `src/workflows/lead-intake/` folder. Then explain that `lead-intake` is still in n8n, and that `lift clean` archives it there (it can be restored from n8n). Ask: "Shall I archive `lead-intake` in n8n?" Run it only after their yes:

```sh
npx lift clean -t prod --yes
```

### Check the migration

Run `npm run verify`, and fix a failure in the files until it passes. Then run `npx lift diff -t prod`: it compares each file with its draft in n8n, node by node, and writes nothing. It exits 15 when a workflow differs, which is expected here.

Only three differences are accepted:

- the `position` of nodes: the SDK lays the nodes out again;
- the `parameters.jsCode` of the Code nodes whose JavaScript you moved to a function with `code()`. Read both versions, and make sure they do the same thing. `code()` also writes `parameters.mode`: when the draft has none, `"runOnceForAllItems"` shows as added, which is n8n's default and changes nothing;
- the sticky notes: the ones of the notes file (`Note: overview`, `Note: section 1`…) show as added, and the ones made by hand, whose text you moved to the notes file, show as removed.

The line about the published version is not a difference. Any other difference is a mistake in the file: compare it with the draft, fix the file, and run both commands again. A workflow that shows as missing has a wrong entry in `boilerlift.lock.json`. Never deploy to make a difference go away.

Then explain what is left to the person, in plain words: their workflows do the same thing as before, and nothing has changed in n8n. The next deploy of a workflow will move its nodes on the canvas, write the code of its Code nodes in a new form, replace its sticky notes with the ones of its notes file, and add the tag `boilerlift:prod`, for display only.

Commit, once the files are written, `lead-intake` is removed and this check passes: `Bring my n8n workflows into the project`

## Step 12: their own workflow

Congratulate them: Boilerlift is set up. Then explain how to create their own workflow, from this project folder:

- **In Claude Code**: type `/boilerlift-ship <what the workflow should do>`, for example `/boilerlift-ship every Monday, send me a summary of new rows in my Google Sheet`.
- **In Codex, GitHub Copilot, Gemini CLI or opencode**: ask the agent to use the `boilerlift-ship` skill for that workflow.
- **With any other AI agent**: ask it to follow `.agents/skills/boilerlift-ship/SKILL.md` for that workflow.

It asks them about the workflow, and builds it once they give the go-ahead. It checks it, puts a draft on `prod`, then reports in plain words what the workflow does, with the link to the draft. They then choose: go live, save without going live, ask for a correction, or cancel everything.

When a workflow fails on prod, they type `/boilerlift-debug` in Claude Code, or ask their agent to use the `boilerlift-debug` skill.

When a new version of Boilerlift is out, they type `/boilerlift-upgrade` in Claude Code, or ask their agent to use the `boilerlift-upgrade` skill: it brings the project to that version, and never touches what is live.

Do not start a workflow in this session. Stop here.
