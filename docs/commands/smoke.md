# `lift smoke`

Runs a workflow on your n8n instance with the data of its smoke file, and checks the output of the nodes the smoke file names. Run it before `lift deploy` to catch a change that breaks a workflow: an emptied option, a wrong expression. `lift publish` runs the smoke tests of the drafts it publishes on its own.

```sh
lift smoke                    # every workflow that has a smoke file, on the only target or the one named with -t
lift smoke --id 8f2kLq0a      # one workflow, by the n8n id boilerlift.lock.json records for it (lift status shows it)
lift smoke -t prod --yes      # the target named prod, without the question
lift smoke --all --json --yes # every target, as JSON, for CI and release gates
lift smoke --timeout 600      # wait up to 10 minutes for each execution whose smoke file sets no timeout
```

While it runs, it shows what it is doing on stderr (`Smoke testing orders (2/5)`): one live line in a terminal, one line per step in CI or a pipe. With `--json`, it shows none.

`lift help smoke` prints every option and the exit codes. The targets come from `boilerlift.config.ts` (see [Configure your targets](../configuration.md)).

> [!WARNING]
> A smoke test runs for real on the instance. Every node runs, except the nodes with mocks in the smoke file: a node that sends an email, posts a message, writes to a database or calls an API does it. A node that calls a sub-workflow runs the real sub-workflow, with its own side effects. Give a mock to each node you do not want to run, and run smoke tests on a target meant for tests when you can.

## The smoke file

Each workflow has at most one smoke test, in its smoke file next to it: `workflows/orders.workflow.smoke.ts` for `workflows/orders.workflow.ts`. A smoke file with no workflow file next to it is an error.

```ts
import { defineSmoke } from 'boilerlift';

export default defineSmoke({
  // The trigger node the smoke test starts from.
  trigger: 'Every morning',
  // The items that trigger outputs, in the shape the real trigger gives.
  input: [{ timestamp: '2026-12-17T08:00:00.000Z' }],
  // Nodes that do not run: each outputs its mock instead.
  mocks: {
    'Get orders': [{ id: 1, total: 30, customer: { email: 'ada@example.com' } }],
  },
  // The output each named node must give.
  expected: {
    Format: [{ text: 'Order 1: 30 EUR', customer: { email: 'ada@example.com' } }],
  },
  // Optional: the maximum wait of this smoke test, in seconds.
  timeout: 120,
});
```

`timeout`, when set, is a number of seconds above 0: the maximum wait of this smoke test, in `lift smoke` and in [`lift publish`](publish.md#smoke-tests). It wins over `--timeout`, which only sets the wait of the smoke tests whose smoke file sets none.

An item is the `json` of an n8n item. Every key of `trigger`, `mocks` and `expected` is a node name of the workflow: an unknown name, a `trigger` that is not a trigger node, or a mock on the trigger stops smoke before anything runs, with exit 1.

A node of `expected` passes when it output the same number of items (every run of the node, every output, in order) and each field the smoke file lists is equal to the field received. A field the smoke file does not list, such as an id or a date, is ignored, in nested objects too. A list, a text or a number must be equal as a whole. A field whose value cannot be known, such as a random id or the time of the run, takes a matcher of `expect`, imported from `'boilerlift'` with `defineSmoke` and named as in Vitest:

| Matcher | The field passes when it is |
| --- | --- |
| `expect.anything()` | any value but `null`; a missing field fails |
| `expect.any(String)`, `Number`, `Boolean`, `Object`, `Array` | a value of that type (`Object` is not a list) |
| `expect.any(Date)` | a text a date parses from, such as `2026-12-18T09:00:00.000Z`: n8n output is JSON |
| `expect.stringMatching(/^[0-9a-f-]{36}$/)` | a text the pattern matches |
| `expect.stringContaining('Hello')` | a text that holds `Hello` |

```ts
expected: { Hello: [{ message: expect.stringContaining('Hello'), id: expect.stringMatching(/^[0-9a-f-]{36}$/) }] },
```

A field that does not match shows the matcher as expected: `expected expect.any(Number)`.

## Smoke hooks

A smoke file can set two smoke hooks, `before` and `after`: functions that `lift smoke` runs on your machine around the run of the smoke temp workflow. `before` prepares test data and may return the trigger input and a context; `after` checks the real effects of the run and cleans up, whatever the outcome.

> [!WARNING]
> Smoke hooks run your local code, with real side effects: they write to the databases and call the APIs you point them at, with the credentials on your machine.

```ts
import { defineSmoke, expect } from 'boilerlift';

export default defineSmoke({
  trigger: 'New order',
  // Runs before the smoke temp workflow is created.
  before: async () => {
    const order = await createTestOrder();
    return { input: [{ orderId: order.id }], context: { orderId: order.id } };
  },
  expected: { Format: [{ text: expect.stringContaining('Order') }] },
  // Runs once the run is over: context is typed from what before returns.
  after: async ({ outcome, executionId, nodes, context }) => {
    const invoice = await findInvoice(context.orderId);
    if (outcome === 'passed' && invoice === undefined) {
      throw new Error(`no invoice for order ${context.orderId}`);
    }
    await deleteTestOrder(context.orderId);
  },
});
```

- `before()` runs before the smoke temp workflow is built and created. It may return `{ input, context }`: its `input` replaces the static `input`, which you may then leave out, and is checked as a list of items too; its `context` goes to `after`, typed from what `before` returns, with no annotation.
- `after({ outcome, executionId, nodes, context })` runs once `before` succeeded, or when there is no `before`, whatever the outcome. `outcome` is `passed`, `failed` or `timed-out`. `nodes` maps each node that ran to the items it received and output, `{ input, output }`, every run flattened; a trigger's `input` is `[]`. With no execution (the smoke temp workflow could not be created, or the webhook never answered), `executionId` is `null` and `nodes` is `{}`.
- Each hook may take the whole wait of its smoke test (the `timeout` of the smoke file, else `--timeout`), apart from the wait of the execution.

A failed hook is a `hookError` on the result, next to any error of the run, and exits 5:

| Hook | What happens | Outcome |
| --- | --- | --- |
| `before` throws | nothing runs on n8n, `after` does not run | `failed` |
| `before` runs past the wait | nothing runs on n8n, `after` does not run | `timed-out` |
| `before` returns an `input` that is not a list of items | nothing runs on n8n, `after` does not run; the message is `returned invalid input (a list of items)` | `failed` |
| neither `before` nor the smoke file gives an input | nothing runs on n8n, `after` runs; the error names the missing input | `failed` |
| `after` throws | a passed smoke test fails; a failed or timed-out one keeps its outcome and its error | `failed`, or unchanged |
| `after` runs past the wait | a passed smoke test times out; a failed or timed-out one keeps its outcome | `timed-out`, or unchanged |

The draft and the published version are still never changed or run, and the smoke temp workflow is still removed.

## The smoke temp workflow

The draft and the published version of the workflow are never changed, published or run. Each smoke test builds a smoke temp workflow from the local file, so a workflow never deployed, archived, or whose draft differs runs too, and nothing is deployed:

- its `credential()` markers are resolved for the target, as `lift deploy` resolves them;
- the trigger of the smoke file is replaced by a webhook that answers at once, followed by a node of the trigger's name that outputs `input`, so `$json` and `$('Every morning')` work unchanged; the other triggers are removed;
- each node with a mock is replaced by a node of its name that outputs the mock, on its first output;
- a Respond to Webhook node does nothing: the data it receives can be checked, not the response it builds;
- the settings drop the error workflow, so a failed smoke test sends no alert, and save the data of every execution; the pin data of the file is not sent.

It is named `[lift smoke] <workflow name> <run id>`. Smoke creates it, publishes it, calls its webhook (again for a few seconds while n8n answers 404 right after the publish), then reads its execution through the public API until it ends, and never reads the webhook answer. It waits the `timeout` of the smoke file, else `--timeout <seconds>`, else 5 minutes: an execution still running then is a failed smoke test. The smoke temp workflow is then removed, passed or failed.

At the start of a run, smoke removes the `[lift smoke] ` workflows created more than the longest maximum wait of its smoke tests ago: leftovers of an interrupted run. Younger ones are left, since another run may own them. A removal that fails is a warning with the workflow link; the next run removes it, and the exit code does not change.

## The question

Smoke lists what will run on each target and asks on stderr, ending with `[y/N]`: `y` or `yes` runs; Enter, any other answer or a closed stdin runs nothing and exits 1. Without a terminal, or with `--json`, it never asks: unless `-y`, `--yes`, `-f` or `--force` is given, it lists what would run, runs nothing, exits 1, and gives the command to run again with `--yes`. Nothing is asked when no workflow has a smoke file.

## Output

```text
lift smoke · dev (https://n8n.example.com)

✓ orders    passed  workflows/orders.workflow.ts  (execution 1201)
  draft differs from the local file: lift deploy before lift publish
✗ invoices  failed  workflows/invoices.workflow.ts  (execution 1202)
  node Format: [0].email
    expected "ada@example.com"
    received ""
– report    not smoke tested  workflows/report.workflow.ts (no smoke file)

1 passed, 1 failed, 0 timed out, 1 not smoke tested
```

Without `--id`, every workflow with a smoke file runs, and the others are listed as not smoke tested, which is not a failure. With `--id <id>`, only the workflow whose n8n id `boilerlift.lock.json` records for the target runs; a stable name is not an id. An id the lock file records for no workflow of the target exits 1 and lists the workflows of the target with their ids (`not deployed` when it records none); with `--all`, an id missing on one target runs nothing on any. A workflow picked by `--id` with no smoke file exits 1. `--id` given twice, or a workflow name given without `--id`, is a usage error. A failed smoke test shows each node that did not run, gave another number of items, or a field with another value, or the error of the execution (`execution error in node Send: …`), or the call to n8n that failed. A failed smoke hook adds its own line, next to any error of the run: `after hook: no invoice for order 42`. When the local file differs from its draft (`lift status` says `differs`), the result carries `draft differs from the local file: lift deploy before lift publish`; it is not a failure.

## `--json`

`--json` is the interface for CI and release gates. `lift publish` also runs the smoke tests of the drafts it publishes first (see [Smoke tests](publish.md#smoke-tests)). Per target: `instance`, `workflows`, `summary` (`passed`, `failed`, `timedOut`, `notSmokeTested`), `leftovers` (`removed`, the ids removed at the start, and `failed`, with the `url` of each one left), `error` (the call that stopped the target, or `null`) and `exitCode`. Each workflow carries `stableName`, `path`, `name`, `outcome` (`passed`, `failed`, `timed-out`, `not-smoke-tested`), `executionId`, `differs` and its `note`, `mismatches`, `error`, `hookError` and `removal`. Each mismatch carries its `node`, `kind` (`not-run`, `count`, `value`), `path` (`[0].customer.email`, or `null`), and the `expected` and `received` values (item counts for `count`; a field not received is `null`). `error` is `{ kind: 'execution', message, node, status }`, `{ kind: 'call', call, detail }` or `{ kind: 'no-input', message }`. `hookError` is the smoke hook that failed, `{ hook: 'before' | 'after', message }`, or `null`; it never replaces `error`. `removal` is `{ status: 'removed' }`, `{ status: 'not-created' }`, or `{ status: 'failed', id, url, call, detail }`. An unknown `--id` stops the target with `error` `{ kind: 'unknown-workflow', message, id, available }`, each of `available` a workflow of the target as `{ stableName, id }`, `id` `null` when it is not deployed there. With `--all`, `{ targets: [...], exitCode }`.

## Exit codes

0 when every smoke test passed, or none was to run; 5 when at least one failed or timed out, a smoke hook failure included. 1 on a usage error, an invalid `--timeout`, an unknown `--id`, a workflow picked by `--id` with no smoke file, an invalid `boilerlift.config.ts`, `boilerlift.lock.json`, workflow file or smoke file, or no yes; nothing ran then. 3 when the instance cannot be reached or a read fails, 4 when the API key is rejected (on both it tells you to run `lift ping`); 8 and 9 for credentials, as `lift deploy`.

## Calls

Before the question, GET calls only: every page of `GET /api/v1/credentials`, once, when a workflow to run uses `credential()`, then `GET /api/v1/workflows/{id}` for each workflow to run that `boilerlift.lock.json` records, to tell whether its draft differs. Then, on each target: every page of `GET /api/v1/workflows` (the leftovers), and for each smoke test `POST /api/v1/workflows`, `POST /api/v1/workflows/{id}/activate`, `POST /webhook/<path>`, `GET /api/v1/executions?workflowId={id}` until it ends, `GET /api/v1/executions/{id}?includeData=true`, then `POST /api/v1/workflows/{id}/deactivate`, `POST /api/v1/workflows/{id}/archive` and `DELETE /api/v1/workflows/{id}`. The API key needs the scopes of these calls, `workflow:delete` and `execution:read` included.
