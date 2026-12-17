# Write a workflow

A workflow file is an n8n export, typed. Export a workflow from n8n (editor → ⋯ → Download), then paste the JSON into `defineWorkflow` in a `.workflow.ts` file under the workflows folder of your target (see [Configure your targets](configuration.md)). Only `.workflow.ts` files are workflow files: any other file in that folder, a `.json` export included, is ignored.

```ts
// workflows/invoice-sync.workflow.ts
import { defineWorkflow } from 'boilerlift';

export default defineWorkflow({
  name: 'Invoice sync',
  nodes: [
    { parameters: {}, name: 'Start', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0] },
    { parameters: {}, name: 'Done', type: 'n8n-nodes-base.noOp', typeVersion: 1, position: [220, 0] },
  ],
  connections: { Start: { main: [[{ node: 'Done', type: 'main', index: 0 }]] } },
});
```

Install Boilerlift as a dev dependency of the project, so the file can import `defineWorkflow`:

```sh
npm install --save-dev boilerlift
```

## What the editor checks

`defineWorkflow` returns the export unchanged. Your editor (TypeScript 5.4 or later) flags:

- a node missing `name`, `type`, `typeVersion`, `position` (two numbers) or `parameters`;
- a connection from or to a node name that is not in `nodes`;
- a node name used twice;
- pin data (`pinData`) on a node name that is not in `nodes`.

Other keys of the export are accepted as they are (see [Your file is the n8n export](#your-file-is-the-n8n-export)). `Workflow`, `WorkflowNode` and `WorkflowConnection` are exported for your own code. The types live in [`src/core/compile/`](../src/core/compile/), and [`src/core/compile/define-workflow.test-d.ts`](../src/core/compile/define-workflow.test-d.ts) shows what each rule accepts and rejects.

`lift deploy` checks every workflow file with the same rules before anything is sent: see [`lift deploy`](commands/deploy.md).

## Your file is the n8n export

The workflow file is the n8n export, unchanged. Boilerlift does not rewrite it, and no node setting is lost between n8n, your repository and the instance. Every node keeps what n8n wrote, including:

- `disabled`, for a deactivated node;
- On Error: `onError`, or the older `continueOnFail`;
- `notes`;
- any node key Boilerlift does not know.

`lift deploy` sends, for each workflow:

- every node exactly as written, except that a `credential()` key becomes the credential of the target (see [Credentials](commands/deploy.md#credentials));
- the workflow `name`, `connections` and `settings`;
- `pinData`, only when the file has it (see [Pin data](commands/deploy.md#pin-data)).

Other top-level keys of the export (for example `meta`, `id`, `versionId`) stay in your file but are not sent.

## Stable name

The file name without `.workflow.ts` is the workflow's **stable name**: 1 to 64 lowercase letters, digits or dashes, unique across all folders. It is how Boilerlift links the file to the workflow on the instance (see [the lock file](commands/deploy.md#the-lock-file)). Renaming the file makes a new workflow.

Workflows are plain TypeScript: lint, typecheck and test them in CI like any other file of your project.
