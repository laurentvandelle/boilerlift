# Test a workflow from your own tests

`runTemporaryWorkflow` runs a workflow of your project on your n8n instance from a test and returns the data of the run. Your test then checks that data with its own assertions, so one workflow can have as many cases as you need, the ones that must fail included. It works in Vitest and `node:test`, and depends on no test runner.

Use it next to [`lift smoke`](commands/smoke.md): a smoke file holds the one check that runs before a publish, and a temporary workflow test covers the other cases.

> [!WARNING]
> The run is real. Every node without a mock runs on the instance: a node that sends an email, posts a message, writes to a database or calls an API does it, and a node that calls a sub-workflow runs the real one. Nothing is asked first: calling the function is the consent. Give a mock to each node you do not want to run, and use a target meant for tests when you can.

## Example with Vitest

```ts
// tests/orders.test.ts
import { expect, test } from 'vitest';
import { runTemporaryWorkflow } from 'boilerlift/testing';
import orders from '../workflows/orders.workflow.ts';

// The test runner waits in milliseconds, runTemporaryWorkflow in seconds.
const TEST_TIMEOUT_MS = 120_000;

test('formats the order', { timeout: TEST_TIMEOUT_MS }, async () => {
  const run = await runTemporaryWorkflow(orders, {
    trigger: 'New order',
    input: [{ orderId: 42, email: 'ada@example.com' }],
    mocks: { 'Send mail': [{ sent: true }] },
    timeout: 60,
  });

  expect(run.status).toBe('success');
  expect(run.nodes['Format']?.output).toEqual([{ text: 'Order 42' }]);
});

test('fails on an order without an email', { timeout: TEST_TIMEOUT_MS }, async () => {
  const run = await runTemporaryWorkflow(orders, {
    trigger: 'New order',
    input: [{ orderId: 42 }],
    mocks: { 'Send mail': [{ sent: true }] },
    timeout: 60,
  });

  expect(run.status).toBe('failed');
  expect(run.error?.node).toBe('Check email');
});
```

The test imports the workflow file, so it can be in any folder: next to the workflow, or in a `tests/` folder of its own.

To import it the same way from any folder, without `../` and `.ts`, add an alias to the `package.json` of your project. Node.js, TypeScript and Vitest read it without a plugin:

```json
"imports": { "#workflows/*": "./workflows/*.ts" }
```

```ts
import orders from '#workflows/orders.workflow';
```

In a project created by [`lift init`](commands/init.md), the folder is `./src/workflows/*.ts`, and the alias goes next to `#common/*`.

Run the tests from the project root: `boilerlift.config.ts`, `.env` and `credentials/` are read in the current folder, as `lift` does.

## Raise the timeout of the test runner

A run takes seconds, and most test runners stop a test much sooner than n8n answers: 5 seconds by default in Vitest. Set the timeout of the test well above the `timeout` of the run, and mind the units:

| Setting | Unit | For a run of up to 1 minute |
| --- | --- | --- |
| `timeout` of `runTemporaryWorkflow` | seconds | `60` |
| `timeout` of a Vitest test, or `testTimeout` in its config | milliseconds | `120_000` |

Without `timeout`, a run may take 300 seconds, so the test needs more than `300_000` milliseconds. The difference leaves time to create and remove the temporary workflow. When the test runner stops first, the temporary workflow can stay on the instance until a later test removes it.

## Options

The first argument is the workflow: the default export of its `.workflow.ts` file.

| Option | What it is |
| --- | --- |
| `trigger` | The name of the trigger node the run starts from |
| `input` | The items that trigger outputs, each the `json` of an n8n item |
| `mocks` | Optional. Node name → the items it outputs instead of running |
| `target` | Optional when `boilerlift.config.ts` declares one target. The name of the target to run on |
| `timeout` | Optional. The maximum wait for the run, in seconds: 300 by default |

## The returned data

| Field | What it is |
| --- | --- |
| `status` | `success`, or `failed` when the execution ended in error, crashed or was canceled |
| `executionId` | The id of the execution on the instance |
| `error` | Only when `failed`: the `message`, and the `node` that failed when n8n names one |
| `nodes` | Node name → the `input` and `output` items of each node that ran |

`input` and `output` merge every run and every output of the node, in order: they do not say which branch or which loop an item came from. The `input` of the trigger is empty. The sub-nodes of an AI node (models, tools, memory) show an empty `output`.

A run that failed is returned, not thrown, with the data of the nodes that ran before the failure.

## Errors

With no finished run, the call throws a `TemporaryWorkflowError`. Its `kind` tells the cases apart:

| `kind` | Why |
| --- | --- |
| `invalid-options` | An option is missing, has the wrong shape, or does not exist |
| `no-config-file`, `invalid-config`, `missing-api-key` | `boilerlift.config.ts` is not in the current folder, is not valid, or has no API key for the target |
| `target-required`, `unknown-target` | The config declares several targets and the test names none, or names one that does not exist |
| `invalid-workflow` | The first argument is not a valid workflow: a path, or an export with a missing field |
| `unknown-node`, `not-a-trigger`, `mocked-trigger` | A name in `trigger` or `mocks` is not a node, `trigger` is not a trigger node, or `mocks` has the trigger |
| `credentials-missing`, `credential-scope-missing` | A `credential()` does not resolve on the target (see [`lift creds sync`](commands/creds.md)) |
| `unreachable`, `key-rejected`, `call-failed` | The instance cannot be reached, rejects the API key, or fails another call. The message names its URL |
| `timed-out` | The run did not end within its maximum wait. Its execution may still finish on n8n |

A workflow file that cannot be imported fails the `import` of the test, before any call.

```ts
import { TemporaryWorkflowError } from 'boilerlift/testing';

await expect(run).rejects.toMatchObject({ kind: 'timed-out' });
await expect(run).rejects.toBeInstanceOf(TemporaryWorkflowError);
```

## The temporary workflow

Each call builds a temporary workflow from the local file, the way [`lift smoke`](commands/smoke.md#the-smoke-temp-workflow) does, runs it, then removes it, passed or failed. Nothing is deployed: the draft and the published version are never changed or run. The API key needs the same scopes as `lift smoke`.

It is named `[lift test] <workflow name> <run id> expires <time>`. The expiry is the maximum wait plus 10 minutes. Each call first removes the `[lift test]` workflows whose expiry has passed, left by a test that was interrupted, and no other, so tests can run in parallel, on one workflow too. A temporary workflow that cannot be removed gives a warning on the console with its link, and does not change the result of the test.

## Code nodes and the test runner

[`code()`](workflows.md#code-nodes) sends the source text of its function. A test runner that transforms the files it imports, as Vitest does, changes that text: the layout and the quotes can differ from what `lift deploy` sends, and the function does the same. A coverage tool that adds its counters to the source, such as Istanbul, breaks the function on n8n: leave the workflow files and their functions out of its coverage.

## Edited workflow files

In watch mode, Vitest runs a test again when the workflow file it imports changes. Node.js imports a file once per process, so a runner that keeps one process must restart to read an edit.
