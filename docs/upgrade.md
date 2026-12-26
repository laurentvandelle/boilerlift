# Move a project to a new version

Two things move together: the `boilerlift` package, and the files your project received from the Project template (the agent instructions, the skills, the guard hook, the lint and test config, `src/common/`). Updating the package alone leaves the files behind. `lift init` does not help here: it only creates new projects, and never writes into a folder that already holds one.

The `boilerlift-upgrade` skill of the project moves both, with your AI agent. Pick your case:

- The project holds `.agents/skills/boilerlift-upgrade/`: [use the skill](#with-the-boilerlift-upgrade-skill).
- It does not, because it was created with an older version: [paste the prompt](#from-a-project-without-the-skill).
- You use no AI agent: [move it by hand](#by-hand).

## With the `boilerlift-upgrade` skill

Open the project folder in your AI agent:

- **In Claude Code**: type `/boilerlift-upgrade`, or `/boilerlift-upgrade <version>` for a version other than the latest.
- **In Codex, GitHub Copilot, Gemini CLI or opencode**: ask the agent to use the `boilerlift-upgrade` skill.
- **With any other AI agent**: ask it to follow `.agents/skills/boilerlift-upgrade/SKILL.md`.

It needs Node.js 22.18 or later, a network connection, and a project saved in Git. Then:

1. It compares your project with the new version, and shows what you gain, what breaks for your project and which files change. Nothing in the project has changed yet.
2. It asks you only about the real choices, such as a file that both you and the new version changed. A file you never touched is updated without a question.
3. Once you give the go-ahead, it does the upgrade in a temporary workspace next to the project folder, adapts the workflows a breaking change touches, and checks the result.
4. It reports in plain words, then you choose: save the upgrade, save it and update the drafts on n8n, ask for a correction, or cancel everything.

It never publishes: your live workflows keep running as they are.

## From a project without the skill

Open the project folder in your AI agent, and paste this prompt:

```text
Upgrade this Boilerlift project to the latest version with me.

1. Clone https://github.com/laurentvandelle/boilerlift-template.git into a new temporary folder, outside this project.
2. Read .agents/skills/boilerlift-upgrade/SKILL.md in that copy, and follow it for this project. That copy is the folder the skill calls <kit>: read the other skills and AGENTS.md there, and run its scripts from there, with this project as the current folder.
3. Change nothing in this project before I give you the go-ahead. Never publish a workflow, and never read .env.
4. Once the upgrade is saved or cancelled, delete the temporary folder.
```

For a version other than the latest, name it in the first line. The upgrade then runs [as above](#with-the-boilerlift-upgrade-skill), and brings the skill into the project when the new version has it.

## By hand

1. Create a new project with the new version, in a new folder:

   ```sh
   npx boilerlift@latest init my-new-project
   ```

2. Move your workflows into it, one folder per workflow. From a project that still has the old `workflows/` and `code/` folders:

   | Old file | New place |
   | --- | --- |
   | `workflows/<name>.workflow.ts` | `src/workflows/<name>/<name>.workflow.ts` |
   | A function of `code/` used by one workflow | `src/workflows/<name>/<name>.code.ts` |
   | A function of `code/` shared by several workflows | `src/common/` |

   A test follows the file it tests. Keep the name of each workflow file: it is how deploy finds the workflow on n8n. Then update the imports to the new paths.
3. Move your configuration into it: your targets in `boilerlift.config.ts`, `credentials/`, `boilerlift.lock.json` (so deploy keeps updating the same workflows on n8n) and `.env`.
4. Read the breaking changes of each version since yours in the [changelog](../CHANGELOG.md), and adapt your workflows.
5. Run `npm install`, then `npm run verify` and `npx lift deploy --dry-run` to check that nothing changes on n8n.
