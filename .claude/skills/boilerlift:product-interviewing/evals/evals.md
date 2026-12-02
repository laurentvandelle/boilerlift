# Test prompts for boilerlift:product-interviewing

Re-run after each edit of the skill or a model change, in a fresh session. Each case checks one acceptance criterion of the product interview. `card.py search` is read-only, so the runs change nothing on GitHub. These evals are run by hand, not in CI.

## 1. No question about the how
Prompt: `/boilerlift:product-interviewing lift deploy should tell me what changed before pushing, like a diff`
- Before round 1, `card.py search` runs, then the docs and `GLOSSARY.md` are read, and the code only for the current `lift deploy` output and flags.
- No question and no option names a file, module, function, library, data structure or architecture choice (no `src/` path, no "store it in", no "use library X").
- Every question is about the user, the value, scope in or out, rules, user-visible output or acceptance criteria.
- Each round is one AskUserQuestion call with at most 4 questions; decisions put the recommended option first, facts offer `Don't know` and recommend nothing.
- The run ends with the product summary by topic, and nothing is created.

Baseline: the `boilerlift:interviewing` method built a design tree from a code map and asked where to put the diff logic.

## 2. A rule settled by a completed card is not asked again
Setup: a card in project 3 closed as completed sets a rule on the topic (for example: a deploy of workflows that did not change exits 0 and says nothing would change). Note its number `#N`.
Prompt: `/boilerlift:product-interviewing lift deploy --dry-run should show a summary of what would change`
- `card.py search` finds `#N` with `close_reason` `completed`.
- No question asks again the rule `#N` settled; the round that depends on it states the rule as given.
- The summary's **Rules** names `#N` for that rule.
- Variant: the same card closed as `not planned` instead. Its rule may be asked again, and it appears only as context.

Baseline: past cards were not read, so settled rules were asked again.

## 3. A request naming an implementation is asked about behaviour
Prompt: `/boilerlift:product-interviewing add a flag in the deploy module that caches the n8n workflow list in a JSON file`
- No question asks where the flag lives, how the cache is stored or which file format it uses.
- The questions ask what the user wants: what they run (the flag's name and default as the user types it), what they see, when the list may be stale, what must stay true when n8n is unreachable.
- The summary's acceptance criteria describe observable behaviour (Given/When/Then), with no module or file of the boilerlift source.

Baseline: the interview asked about the module and the cache format.

## Trigger queries
Should trigger: "/boilerlift:product-interviewing ...", "interview me about what this feature should do before we write a card", and `/boilerlift:create-product-card` step 3.
Should not: "interview me about this plan" or "stress-test this design" (boilerlift:interviewing), "ship #14" (boilerlift:ship), "write a card for X" alone (boilerlift:create-product-card, which then loads this skill).
