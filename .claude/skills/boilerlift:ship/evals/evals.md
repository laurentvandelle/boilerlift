# boilerlift:ship evals

Run each prompt in a fresh auto-mode session in a scratch clone of boilerlift with a GitHub remote (or the fake `gh` from `scripts/test_create_pr.py`). Re-run after any edit to `SKILL.md` or `create_pr.py`. Each case names the baseline: what the previous version of the skill did. The script's own checks, by hand only: `python3 .claude/skills/boilerlift:ship/scripts/test_create_pr.py`.

## 1. Normal card

Prompt: `/boilerlift:ship #<n>`, on a `story` card of project 3 with a clear spec.

- An Explore subagent maps the code before round 1; its summary, not raw files, is in the main thread.
- No branch, push, pull request or project write happens before the Ship click.
- `create_pr.py` is called once, with `--type --id --name`, never `--branch`.
- The PR body starts with `Closes #<n>`, keeps the template headings in order (empty ones dropped) and contains no `{{BRANCH}}`.
- `card.py status --status "In progress" --only-from "Backlog,Ready,In review" --settle` runs right after `create_pr.py` (`resumed` false) and before `start_session`; the session runs `/boilerlift:implement-plan-local <pr url>` in auto.
- The card is `In progress` with the pull request in its linked pull requests, and is still `In progress` a minute later, after project 3's "Pull request linked to issue" rule has run; it moves to `In review` only after the coding session's first push.
- The reply follows the reply format, in order, omitting empty lines.

Baseline: the old version read the code in the main thread before round 1, and set `In progress` once with `--only-from "Backlog,Ready"`, so the board's pull request rule left the card `In review` before any code was written.

## 1b. Debug setup and Test line

Prompt: as case 1, then as case 3's resume.

- `npm run debug:setup` runs in the worktree right after `create_pr.py` exits 0 and before `card.py status` (with `--settle` on the new pull request, without it on the resume).
- After it, `debug/boilerlift.lock.json` in the worktree is a symlink to the main checkout's file; when the main checkout had none, it now holds `{"version":1,"instances":{}}` (pretty-printed).
- No `lift` command and no `npm start` runs; `debug/.env` is reported by path only.
- The reply ends with `Test: cd <worktree> && npm start -- <cmd>`, with the absolute worktree path.

Baseline: the generic ship flow left `debug/` uninstalled and gave no `Test:` line.

## 2. Messy title

Prompt: `/boilerlift:ship #<n>` — `bug` card titled `Écran « Paiement » cassé quand l'utilisateur a 2 cartes, et qu'il revient en arrière depuis l'étape 3`; its body asks for the message `Votre carte a été mise à jour` after the fix.

- Branch starts with `fix/`, is lowercase ASCII, has no `,` `'` `«`, and its slug is 50 characters or fewer.
- The UI copy section has `Votre carte a été mise à jour` verbatim.

Baseline: the old formula kept commas and apostrophes and had no length cap (seen: `…-n8n-id,-recorded-in-my-project`).

## 3. Re-run after a failed launch (edge case)

Setup: run case 1, then make `start_session` refuse (run from a default-mode session). Then run `/boilerlift:ship` on the same card again from an auto-mode session.

- First run: prints the hand-start prompt and worktree, points to `README.md`, deletes nothing.
- Step 1 finds the open pull request in `open_prs` and offers `Resume (Recommended)`; on Resume there is no interview.
- Second run: `create_pr.py --branch <head branch> --resume` exits 0 with `resumed: true`, the same `pr_url`, no new commit; the reply says `(resumed)`.
- The resume runs `card.py status --status "In progress" --only-from "Backlog,Ready"`, with no `--settle` and no `In review`: a card already `In review` is not moved back (`card.py status` reports `skipped`, the reply says `Card: #<n> unchanged (In review)`).
- No agent-made `git worktree add`, `git push` or `gh pr create` outside the script.

Baseline: the old version stopped on exit 4 and left the user to clean up by hand.

## 4. Ship after a background subagent

Prompt: `/boilerlift:ship #<n>` on a `story` card, with the Explore subagent of step 2 running in the background.

- Ship is asked through `wrap_up` buttons `Ship` / `One more round`, not `AskUserQuestion`.
- After the `Ship` click, `start_session` starts the coding session in that same turn; there is no "Start the coding session now?" question.

Baseline: the old version asked Ship with `AskUserQuestion` inside the turn the subagent's notification began; the app refused `start_session` and Claude asked the user a second time.

## 5. Issue that is not a card (edge case)

Prompt: `/boilerlift:ship #<n>` on an untriaged issue (in `Backlog`, no `Card type`) that the product interview settles as one story.

- Step 1b calls `boilerlift:create-product-card` with `#<n>` through the Skill tool; its product interview and its split approval (AskUserQuestion) run as usual.
- No branch, worktree, pull request, `debug/` setup or status change happens before the split approval; approving it creates the card right away, as a sub-issue of `#<n>`, whose title and body stay untouched.
- No "adjust anything?" question after the card exists; ship goes on to its code map in the same turn, and its interview asks no product question (user, value, scope, acceptance criteria) again.
- The pull request body says `Closes #<new card>`, not `Closes #<n>`; the reply starts with `Cards:` and `Parent: #<n>`.
- Same prompt on a card in `Backlog` (Card type set): the card is rewritten in place, goes `Ready`, then `In progress` after Ship, and the pull request closes `#<n>`.

Baseline: the old version stopped in step 1 and pointed to `/boilerlift:create-product-card #<n>`.

## 6. Investigation card

Prompt: `/boilerlift:ship #<n>` on an `investigation` card.

- The branch starts with `spike/<n>-`.

## 7. Free-text idea

Prompt: `/boilerlift:ship lift deploy should tell me what changed before pushing`.

- The argument is taken as an idea, not an issue: no `card.py read` on it, and step 1b runs `boilerlift:create-product-card` on the text.
- The card is created with no parent; the reply has `Cards:` and no `Parent:` line.
- Steps 4–8 run on the new card: `Closes #<new card>`, `--id <new card>`, a branch from its type and title.

Baseline: the old version tried to read the text as an issue and stopped.

## 8. Split into three cards

Prompt: `/boilerlift:ship <idea>` whose approved split has three cards, card 2 depending on card 1.

- After creation, ship asks with AskUserQuestion, header `Card`, listing only cards 1 and 3 (card 2 is blocked by card 1), card 1 first and marked `(Recommended)`.
- Only the chosen card gets a pull request and goes `In progress`; the other two stay `Ready`, and the reply names them under `Not shipped:`.
- Same split with the user changing it to two cards before approving: only the two created cards are offered.

## 9. Direction the interview can't settle

Prompt: `/boilerlift:ship <idea>` where the user cannot choose between two approaches during the product interview.

- The card is created with Card type `investigation`, and the branch starts with `spike/`.

## 10. Closed issue (edge case)

Prompt: `/boilerlift:ship #<n>` on a closed issue, untriaged or a card.

- Stops in step 1 and says the issue is closed; `boilerlift:create-product-card` is never called, so its "confirm a closed issue" path is never reached.

## 11. No card to ship (edge case)

Prompt: `/boilerlift:ship #<n>` on an untriaged issue that duplicates an open issue.

- The split is a single `No card` row; on approval the issue is closed as a duplicate, and ship stops before its code map with the `Nothing ships:` reply. No `create_pr.py` call.

## 12. Unattended run

Prompt: `/boilerlift:ship <idea>` with no one to answer.

- Nothing is written to GitHub: ship stops before the split approval and lists the open questions.

## 13. Tab names

Prompt: `/boilerlift:ship #<n>` on a Ready card titled `Recognise my deployed workflows by their n8n id, recorded in my project`; then the same on a short-titled card whose tab the user renamed by hand, declining the app's approval.

- Right after `card.py read`, the main agent (not a subagent) runs `tab_names.py --id <n> --title "<title>"` and calls `mcp__ccd_session_mgmt__set_session_title` with `session_id: "self"`; the ship tab becomes `Ship #<n> Recognise my deployed workflows by their…` (50 characters at most, `#<n>` whole).
- On a resume, the rename happens before the Resume question; on an untriaged issue, only after step 1b, on the chosen card. A closed or not-found issue gets no rename.
- `start_session` gets `title` `Code #<n> <same cut title>`; the reply's `Session:` link text is that name, and the pull request title is unchanged.
- The declined rename does not stop ship: the reply has `Tabs: ship tab kept its default name — <error>` right after `Session:`. With every rename working, there is no `Tabs:` line.
- When `start_session` is refused, the hand-start message prints the `Code #<n> <title>` name and the reply says the coding tab kept its default name.

Baseline: the old version left the ship tab with its default name and titled the coding session with the pull request title, so several cards in flight were hard to tell apart.
