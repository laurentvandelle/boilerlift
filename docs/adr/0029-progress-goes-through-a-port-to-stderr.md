---
status: accepted
---

# Progress goes through a port and is written to stderr during the run

A command shows what it is doing while it runs. The use cases of `core/` know when each wait starts, but `core/` cannot import the CLI, and a `CliResult` that `bin.ts` writes at the end cannot show a wait. So a use case reports typed progress steps (phase, workflow, count, target) through a port, `Progress` in `core/common/progress.model.ts`. The CLI writes the words (`cli/progress.render.ts`) and draws them on stderr at once (`cli/progress-output.ts`). It is the one output of a command that `bin.ts` does not write; the `CliResult` does not change.

## Considered options

- **Ready-made text from `core/`.** Rejected: it spreads the wording across `core/`, and every use case would have to know about several targets, colour and the width of the terminal.
- **Use cases as async generators that yield their steps.** Rejected: it changes the signature of every use case and of each function between it and the wait.

## Consequences

- While the live line is on screen, the CLI intercepts the writes to `process.stdout` and `process.stderr`, so the output of the author's code does not mix with it, and listens to SIGINT, SIGTERM and the exit to restore the cursor.
- A use case loads the files of all its targets before its first call to n8n, so loading the project is one step.
