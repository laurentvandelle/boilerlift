---
name: "boilerlift:product-interviewing"
description: "Runs a product interview about a boilerlift request: who it is for, what it does, how we know it works. Researches first (past product cards with card.py search, then the docs and GLOSSARY.md, then the code only for what a user sees today), asks short rounds of multiple-choice questions about the user, the value, scope in and out, rules, user-visible output and acceptance criteria, and never asks about files, modules, libraries or architecture. Ends with a product summary by topic. Use when the user invokes /boilerlift:product-interviewing, or when /boilerlift:create-product-card needs its interview. For the technical interview that turns a card into a plan, use /boilerlift:interviewing (run by /boilerlift:ship)."
allowed-tools: "Bash(${CLAUDE_SKILL_DIR}/../boilerlift:create-product-card/scripts/card.py search *)"
---

# Product interview

Settle what a request does and why, before any card exists: who it is for, what it does, and how we know it works. The how (files, modules, libraries, data structures, architecture) belongs to the ship interview, `/boilerlift:interviewing`, run later by `/boilerlift:ship`. A product interview that settles the how takes that decision away from the plan.

## 1. Research before round 1

Facts are your job, never the user's. Read, in this order, and keep short notes:

1. **Past cards.** Run `${CLAUDE_SKILL_DIR}/../boilerlift:create-product-card/scripts/card.py search --query "<2-4 key words of the request>"`, and again with other words when the first search finds nothing related. It returns product cards only, open and closed, newest first. Never run `gh issue list` or any other `gh` call yourself: `card.py` is the only GitHub caller for cards.
   - A card closed with `close_reason` `completed` is **settled**: its rules are the product's rules. Do not ask them again; state them as given in the round that depends on them.
   - A card closed as `not planned` or `duplicate` is context only: its rules may be asked again.
   - An open card on the same topic may be a duplicate or a dependency: note it for the caller.
2. **The docs.** `README.md`, `docs/`, and `GLOSSARY.md` for the words to use.
3. **The code, only for what a user sees today**: the commands, flags, output, files in the user's project, exit codes and error messages in this area. Never read it to design a solution, and never bring a file, module or function name into a question.

With subagents, an `Explore` subagent can do step 3: ask it for the current user-visible behaviour only, under 20 lines, with no file paths.

## 2. Topics

Ask only about these topics, and only what the request and the research leave open:

- **User**: who meets this (a workflow author running `lift`, a CI pipeline, a library user).
- **Value**: what they can do after that they cannot do now, or what stops hurting.
- **Scope in and out**: what is included, and what is explicitly left out.
- **Rules**: validation, flags, defaults, exit codes, error messages, what happens on a conflict.
- **User-visible output**: what the user reads or gets: terminal text, `--json` fields, files written in their project.
- **Acceptance criteria**: for each expected behaviour, the context, the action and the observable result, plus at least one edge case (error, missing input, n8n unreachable). A criterion that no test or observation could check is reworded with the user.

For a **tech story**, ask what is touched, what stays untouched and what must not break as user-visible areas: commands, flags, files in the user's project, output. Never as `src` modules.

## 3. Never ask about the how

No question names a file, module, library, data structure or architecture choice, and no option proposes one. A request that names an implementation ("add a flag in the deploy module", "cache it in a JSON file") is asked about the behaviour the user wants: what they run, what they see, what must stay true. The implementation they named can appear only as context, never as a decision to take.

## 4. Rounds

Each round is one AskUserQuestion call with **at most 4 questions**, then stop and wait for the answers. Do not list options in chat markdown. Each question:

- is multiple-choice with 2–4 options, each with a short label and a one-line description;
- has a header of at most 12 characters;
- is written in the user's language (the caller may fix the language, as `/boilerlift:create-product-card` does with English);
- for a **decision** (scope, rule, output), puts the recommended option first, with `(Recommended)` at the end of its label;
- for a **fact** only the user holds (version, error output, frequency), recommends nothing, because a recommended fact is an invented one: offer plausible values plus `Don't know`.

AskUserQuestion always offers Other: do not add it. If the user picks Other, wait for their text. Without AskUserQuestion, ask the same questions in chat as numbered options with the same rules.

Order the rounds by topic: user and value first, then scope, then rules and output, then acceptance criteria, because the later topics depend on the earlier ones. A question that depends on another one still open in this round waits for the next round.

The interview is done when every topic has an answer, a settled rule from a past card, or an explicit `unknown`.

## 5. Product summary

Called alone, end with this summary in the chat, and stop:

```markdown
## Product summary: <request in a few words>

- **User**: ...
- **Value**: ...
- **Scope in**: ...
- **Scope out**: ...
- **Rules**: ... (a rule settled by a past card names it: `#42`)
- **User-visible output**: ...
- **Acceptance criteria**:
  - Given ..., when ..., then ...
- **Unknowns**: ... or None
- **Related cards**: #N (open, same topic) or None
```

Called by another skill, that skill says what to do with the summary.
