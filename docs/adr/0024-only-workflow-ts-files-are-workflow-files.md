---
status: accepted, supersedes the "`.json` files stay accepted" of ADR-0005
---

# Only `.workflow.ts` files are workflow files

ADR 0005 kept plain `.json` n8n exports accepted next to `.workflow.ts` files. They are dropped: a workflow file is a `.workflow.ts` file whose default export is passed to `defineWorkflow`, and every command ignores a `.json` file in a workflows folder like any other file that is not a workflow file. Every workflow then gets the editor and type checks of `defineWorkflow`, and each command handles one format. A `.json` file left in the folder gets no warning of its own: it is not listed, checked or deployed, and changes no exit code. The lock entry of a workflow that only existed as `.json` is then seen by `lift clean` as a removed workflow.
