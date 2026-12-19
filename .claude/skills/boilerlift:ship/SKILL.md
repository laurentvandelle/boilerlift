---
name: "boilerlift:ship"
description: "One command from a product card in GitHub project 3 to a pull request that a separate session codes. Takes a Ready card, or an untriaged issue, a card not yet Ready or a free-text idea, which it first turns into Ready cards with /boilerlift:create-product-card before shipping one of them. Interviews the user on the card until shared understanding. On a single Ship click it runs scripts/create_pr.py to create the sibling worktree and the GitHub pull request, whose body is the decision summary, or resumes them when an open pull request already exists for the card. It runs npm run debug:setup in the worktree so any lift command runs on the latest code with npm start -- <cmd>, sets the card to In progress and keeps it there against the board's pull request rule until the coding session's first push (the pull request closes it on merge), then starts a fresh auto-mode Claude session in the worktree on /boilerlift:implement-plan-local. Use when the user invokes /boilerlift:ship [issue or idea] in the boilerlift repository, or asks in plain words to ship, start or work on a product card, an issue or an idea there, or to take one to a pull request. For an interview without a pull request, use /boilerlift:interviewing."
allowed-tools: "Bash(${CLAUDE_SKILL_DIR}/scripts/create_pr.py *) Bash(${CLAUDE_SKILL_DIR}/scripts/tab_names.py *) Bash(${CLAUDE_SKILL_DIR}/../boilerlift:create-product-card/scripts/card.py *) mcp__ccd_session_mgmt__set_session_title"
---

Take one product card (an issue of `laurentvandelle/boilerlift` with `Card type` set in project 3) from interview to a pull request being coded in its own session, in the boilerlift repository. An untriaged issue, a card not yet Ready or a free-text idea first goes through `boilerlift:create-product-card` (step 1b), so every pull request still has a card on project 3. Every skill it uses is in this repository's `.claude/skills/`, and it adds one step to the generic ship flow: the worktree's `debug/` project is set up so the user can run any lift command on the latest code of the branch. The user does three things: answer the interview, click **Ship**, and later do the QA in the coding session (plus, from step 1b, the product interview, the split approval and the card choice). Do every other step without asking, because the Ship click already approved them.

Rules that hold for the whole run:

- **Run it from an auto-mode session.** The coding session starts in auto, and a session can't launch one in a higher mode than its own.
- **Ship is the only go-ahead for the pull request.** No branch, worktree, pull request, `debug/` setup or card status change happens before the user clicks Ship. The one earlier write is step 1b's: approving the split of `boilerlift:create-product-card` creates its cards on project 3 right away. With no one to answer (an unattended run), stop after the interview, or before the split approval in step 1b, and list the open questions: a pull request or a card built on guessed decisions costs more than a late one.
- **`card.py` owns project 3.** It is `.claude/skills/boilerlift:create-product-card/scripts/card.py`, called below as `${CLAUDE_SKILL_DIR}/../boilerlift:create-product-card/scripts/card.py`. Exit 3 means the token lacks the `project` scope: say to run `gh auth refresh -s project` and stop.
- **`create_pr.py` owns git and GitHub.** On any non-zero exit, report its one `error:` line and stop. Redoing its steps by hand skips its collision checks and can leave a half-made branch or a second pull request.
- **Env files stay unread.** Report their paths and actions, never their contents, because they hold secrets.

## 1. Read the input

No argument: stop and say `/boilerlift:ship <issue>` is required. Otherwise the argument is:

- **An issue**: a number, `#14`, or an issue URL in `laurentvandelle/boilerlift`.
- **A free-text idea**: any other argument, taken as the user's words. Go to step 1b.

Read an issue with `card.py read --issue <issue>`. Its title and body are the spec; `project_item.type` is the card type, `number` and `title` build the branch. Check in this order:

- Exit 2 or 4 (not an issue of this repository, or not found): stop, and report the `error:` line.
- Issue closed: stop and say so, before any other check. `boilerlift:create-product-card` is never called on a closed issue.
- No `project_item.type` (an untriaged issue), or `project_item.status` `Backlog` or empty (a card not yet Ready): go to step 1b.
- `project_item.status` other than `Ready`: say so in the reply, and continue.
- Body empty: say so, and run the interview from the title and the code alone.
- `open_prs` not empty: a past run already holds the decisions. Ask `Resume (Recommended)` (reuse that pull request and its worktree, skip the interview) or `Stop`. Stop and wait. On Resume, go to step 5 and use its resume command with `open_prs[0].branch`. More than one open pull request: list them and stop.

A Ready card goes on to step 2.

### Name the tabs

Once `card.py read` returns the card that ships, open and not routed to step 1b (a new run and a resume alike, before the Resume question, and after step 1b on the chosen card's read), build both tab names:

```bash
${CLAUDE_SKILL_DIR}/scripts/tab_names.py --id <number> --title "<title>"
```

It prints `{"ship": "Ship #<n> <title>", "code": "Code #<n> <title>"}`, each at most 50 characters. Keep `code` for steps 7 and 8. Then rename this tab to `ship` with `mcp__ccd_session_mgmt__set_session_title` (`session_id: "self"`; load it with ToolSearch first if it is only listed as deferred). Call it yourself, never from a subagent: a subagent can't rename the session it runs in. Call it even when the user already named the tab by hand: the app then asks them to approve.

A decline or any tool error, including a plain-text one such as `Session … not found.`, is not fatal: keep the error for step 8's `Tabs:` line and carry on. No rename and no `tab_names.py` call on a missing argument, an issue that is not a card, or a not-found or closed issue.

## 1b. Make the card

Only for an untriaged issue, a card not yet Ready, or a free-text idea. Call the Skill tool for `boilerlift:create-product-card`, with the issue number or the idea's text as its input. If it doesn't load, read `.claude/skills/boilerlift:create-product-card/SKILL.md` instead. Follow it as written (its product interview, its split approval with AskUserQuestion, its Definition of Ready, its writes), with these changes:

- **Investigation for an open direction.** When a subject's direction is still open after the interview, its card type is `investigation`.
- **Replace its ending.** Do not ask whether to adjust anything once the cards exist. Keep its report (each card's link, title and type, the issues it is blocked by, the parent's link) for step 8, and continue with ship in the same turn.
- **Unattended run.** Its own rule stops it after the interview and writes nothing to GitHub; stop ship there too and list the open questions.

An untriaged issue stays untouched and becomes the parent of the new cards; a card not yet Ready is rewritten in place and goes `Backlog` → `Ready` through `card.py update` (step 6 then sets `In progress`). That is `boilerlift:create-product-card`'s own behaviour: do not redo it.

The created cards are the issues its `card.py create` and `card.py update` calls returned (`created` or `updated`), never the rows of a split the user changed afterwards. A card that waits on the Definition of Ready was not created.

**No card to ship.** Stop before step 2 when no created card can ship: the split was a single `No card` row, every card failed the Definition of Ready, `card.py` exited 5 (an open issue already has that title), the user stopped at the issue's existing sub-issues, or every created card is blocked by an open issue. Do not ask the title collision question of `boilerlift:create-product-card`: report it. Reply with what was created, closed or left waiting, and why nothing ships (step 8 format). A re-run of `/boilerlift:ship` on a created card ships it.

**Card choice.** The candidates are the created cards with no open blocker, in split order. One candidate: ship it. Several: ask with AskUserQuestion, header `Card`, one option per candidate (`#<n> <title>`, its type in the description), the first in split order first with `(Recommended)` added; past four, list the first four and the user can name another through Other. Stop and wait. The cards not chosen stay Ready with no pull request; step 8 names them.

Then read the chosen card with `card.py read --issue <n>` and run step 1's issue checks on it except the step 1b route (its status and `open_prs` included), so its number, type and title drive steps 4–8.

## 2. Map the code (subagent)

Before round 1, have an `Explore` subagent read the code the card touches, so only its summary enters this conversation and the interview stays sharp. Brief it with the card title, the card body and the repository root, and ask for this, under 40 lines:

```text
Files: <path — role in one line>, at most 10
Current behaviour: <what the code does today in the area the card changes>
Decisions the code does not settle: <one line each>
Conventions to follow: <nearest AGENTS.md rules that apply>
```

Without subagents, read the code yourself and keep only those notes.

After step 1b, the product interview's research and summary are already in this conversation. Add them to the brief and ask the subagent to map only what they leave out, not to research the request again.

## 3. Interview

Call the Skill tool twice, for `boilerlift:interviewing` and `boilerlift:domain-modeling`. If one doesn't load, read its `.claude/skills/<name>/SKILL.md` instead. Follow the interviewing rounds with the card and the summary as the subject, and apply domain modeling throughout. Ask only about the decisions the code does not settle.

After step 1b, the card and its product interview already settled the user, the value, the scope and the acceptance criteria: never ask them again. Ask rounds only on the technical decisions still open; when none is, go straight to the Ship question below.

Don't write `GLOSSARY.md` or an ADR during the interview: nothing is written before Ship, and the worktree is cut from `origin/HEAD`, so an edit in this checkout would miss the pull request. Settle each term or ADR with the user as a decision, and step 4 lists it under **Scope** (`Add to GLOSSARY.md: **<Term>**: …`, `Record ADR: <title> — <decision and why>`) for the coding session to write.

Replace its ending: `boilerlift:interviewing` replies with the `boilerlift:plan` summary and waits for approval, which would add a second go-ahead before Ship. Here the Ship click is the approval, and step 4 writes that summary as the pull request body instead of the reply. When no questions are left, end the turn with `wrap_up` (`mcp__ccd_turn__wrap_up`): `ask` is `Ship?` and `actions` are two replies:

- `Ship`: shared understanding reached; create the pull request and start coding.
- `One more round`: the user names what is missing; continue the interview.

Don't ask Ship with `AskUserQuestion`. Its answer stays inside the current turn, and that turn often began with the step 2 subagent's notification. The app refuses `start_session` in a turn started that way, so step 7 would fail and the user would have to confirm a second time. A `wrap_up` button sends the user's own message, which starts a fresh turn where steps 5–7 can run, `start_session` included. Without `wrap_up`, end the message with the same question and wait for the reply.

On `Ship`, run steps 4–8 in that turn without asking anything else.

## 4. Title and body

The title is one Conventional Commits subject, in English and in the imperative, lowercase after the colon, no period. Omit the scope when the area is obvious.

The body is two header lines, then the decision summary that the coding session builds from. Read `.claude/skills/boilerlift:plan/SKILL.md` and write the summary as it says: its template is strict, because `boilerlift:implement-plan-local` reads those headings.

```markdown
Closes #<issue number>

Branch name : {{BRANCH}}

<boilerlift:plan decision summary, starting at ## Decisions>
```

`Closes #N` links the pull request to the card, so the card shows it, a re-run finds it, and the merge closes the card (the board then sets it to `Done`). Keep `{{BRANCH}}` as written: the script doesn't know the branch until it builds it, so it replaces this token.

Example title, for card #14 "Recognise my deployed workflows by their n8n id, recorded in my project":

```text
feat(deploy): recognise workflows by their n8n id in boilerlift.lock.json
```

## 5. Create or resume the pull request

From the repository root, pass the body on stdin with a quoted heredoc so it stays one command. Requires `git`, `gh` and `python3` 3.9+.

```bash
${CLAUDE_SKILL_DIR}/scripts/create_pr.py \
  --title "<title>" \
  --type "<Card type>" --id "<issue number>" --name "<issue title>" \
  --body-file - <<'EOF'
<body>
EOF
```

The script builds the branch (`feature/`, `fix/`, `tech/` or `spike/` from the card type, then the issue number and title slugged and capped at 50 characters), fills `{{BRANCH}}`, creates `../{RepoName}-{lastSegment}` from `origin/HEAD`, trusts it, symlinks untracked `.env*` files, pushes an empty commit and opens the pull request. When the branch, the worktree and exactly one open pull request already exist, it resumes: it reuses them, creates nothing, and leaves the existing title and body as they are (it warns when it ignores yours). Any other collision exits 4.

On Resume (step 1), skip steps 2–4 and resume from the pull request's own branch (`open_prs[0].branch` from step 1), so an edited title can't build a new branch and open a second pull request:

```bash
${CLAUDE_SKILL_DIR}/scripts/create_pr.py --branch "<open_prs[0].branch>" --resume
```

`--resume` never creates anything. Exit 4 there means nothing is resumable (pull request closed, worktree gone or on another branch): report the script's `error:` line and stop.

Stdout is one JSON object: `pr_url`, `branch`, `base`, `worktree`, `resumed`, `trusted`, `env_files` (each with `path` and `action`).

### Set up `debug/`

Right after the script exits 0, on a new pull request and on a resume alike, run the setup with the `worktree` from the JSON as the working directory:

```bash
cd "<worktree>" && npm run debug:setup
```

It installs the root dependencies, builds `dist/`, installs `debug/` dependencies, and links `debug/boilerlift.lock.json` to the main checkout's copy, so every worktree shares one record of the instance. It is safe to run again and never runs lift. On a non-zero exit, keep its last `error:` line for the reply and continue: the pull request does not depend on it, and the user can run it again by hand.

## 6. Update the card

Do this right after the setup above and before step 7. The command depends on `resumed` in the step 5 JSON.

On a new pull request (`resumed` false):

```bash
${CLAUDE_SKILL_DIR}/../boilerlift:create-product-card/scripts/card.py status --issue <issue number> --status "In progress" --only-from "Backlog,Ready,In review" --settle
```

Project 3's "Pull request linked to issue" rule moves the card to `In review` some time after the pull request opens, although nothing is coded yet. `In review` in `--only-from` undoes a move that already happened, and `--settle` reads the Status again and sets `In progress` again each time the rule moves it. The card stays `In progress` until `boilerlift:implement-plan-local` moves it to `In review` after the coding session's first push; the empty commit `create_pr.py` pushed does not count.

On a resume (`resumed` true):

```bash
${CLAUDE_SKILL_DIR}/../boilerlift:create-product-card/scripts/card.py status --issue <issue number> --status "In progress" --only-from "Backlog,Ready"
```

`--only-from` keeps a resumed card that is already `In review` where it is: the JSON then says `skipped`.

On a non-zero exit, including exit 7 when `--settle` saw the Status never stay put, keep its `error:` line for the reply and continue, because the pull request doesn't depend on it.

## 7. Launch the coding session

Start it with `start_session` (`mcp__ccd_session__start_session`; load it with ToolSearch first if it is only listed as deferred):

| Field | Value |
|-------|-------|
| `initiation` | `user_asked` |
| `context` | `fresh` |
| `cwd` | the absolute `worktree` from the JSON |
| `use_worktree` | `false`, because the worktree already exists |
| `permission_mode` | `auto` |
| `title` | the `code` name from step 1 (`Code #<n> <title>`) |
| `prompt` | the two lines below |
| `background` | repository name, branch, pull request URL, card issue URL, and that the PR body holds the decisions taken in the interview |

```text
/boilerlift:implement-plan-local <pull request url>
If that skill did not load, read .claude/skills/boilerlift:implement-plan-local/SKILL.md and follow it for this pull request.
```

If the start is refused because this turn was not started by the user, end the turn with `wrap_up`, `ask` `Start the coding session?` and one reply `Start it`, then call `start_session` on that reply. Reaching this means the Ship step above was not asked through `wrap_up`.

If the start is refused because `auto` is higher than this session's mode, or `start_session` doesn't exist here, say why, print the prompt above, the `worktree` path and the `code` name (`Code #<n> <title>`) so the user can start it and name its tab by hand, and point to `README.md` in this skill's folder. The pull request and the worktree stay either way, and a re-run of `/boilerlift:ship` resumes them.

## 8. Reply

Reply in this order, one line each; omit a line that has nothing to say:

```text
Cards: #14 story Recognise my deployed workflows by their n8n id, #15 story Show workflow diff before deploy (blocked by #14)
Parent: #12
PR: https://github.com/acme/boilerlift/pull/42 (resumed)
Branch: feature/14-recognise-my-deployed-workflows-by-their-n8n-id
Worktree: /Users/me/code/boilerlift-14-recognise-my-deployed-workflows-by-their-n8n-id
Env files: .env linked, apps/api/.env exists
Card: #14 In progress
Not shipped: #15 stays Ready, no pull request
Session: [Code #14 Recognise my deployed workflows by their…](#local_<id>)
Tabs: ship tab kept its default name — Session … not found.
Test: cd /Users/me/code/boilerlift-14-recognise-my-deployed-workflows-by-their-n8n-id && npm start -- <cmd>
```

`Cards:`, `Parent:` and `Not shipped:` come from step 1b's report and appear only after it ran: `Cards:` lists every created card with its link, type and title, and `(blocked by #n)` when it has blockers; `Parent:` is the untriaged issue the cards are sub-issues of; `Not shipped:` lists the created cards not chosen. Add any `unknown` or `-> owner:` question step 1b reported, one line each, after `Cards:`.

When step 1b ends with no card to ship, reply with these lines only and stop:

```text
Cards: none created (<reason>) | <the Cards: line above>
Parent: #12
Waiting: <card title> (<Definition of Ready failure>), or Closed: #12 (<reason>)
Nothing ships: <why>. Re-run /boilerlift:ship #<n> on a created card to ship it.
```

Keep the re-run sentence only when a card was created, and omit a line that has nothing to say.

The `Session:` link text is the `code` name from step 1, never the pull request title. The `Tabs:` line is `Tabs: <ship|coding> tab kept its default name — <error>`, one line per tab whose rename failed or was declined, and is omitted when every rename worked. A coding session started by hand (step 7's refused or missing `start_session`) counts as the coding tab keeping its default name, with the refusal as `<error>`.

The `Test:` line is always `Test: cd <worktree> && npm start -- <cmd>`, with the absolute `worktree` from the JSON and `<cmd>` left as written. Write `(resumed)` only when `resumed` is true, `Env files: none` when the list is empty, `Card: #<n> unchanged (<status>)` when step 6 skipped it, `Card: status update failed — <error>; set In progress on the board` when it failed (a settle failure included), `Setup failed — <error>; run npm run debug:setup in the worktree` under `Test:` when the setup failed, and add `Worktree not trusted: accept the trust dialog when the session opens` when `trusted` is false.
