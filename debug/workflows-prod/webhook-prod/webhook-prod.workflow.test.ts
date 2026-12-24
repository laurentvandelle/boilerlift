// Tests of webhook-prod.workflow.ts with runTemporaryWorkflow, as a user of boilerlift writes them. `npm test` in debug/
// runs them for real on the instance of debug/.env: each call creates a `[lift test]` workflow, runs it, then removes it.
// Run `npm run build` at the repository root first (the function comes from dist/), and
// `npm start -- creds sync --target prod` for the credential of the webhook.
// The import ends in `.js` only here, since dist/ has no package.json: a project that installs boilerlift imports
// 'boilerlift/testing'.
import { runTemporaryWorkflow } from 'boilerlift/testing.js';
import { expect, test } from 'vitest';
import webhookProd from './webhook-prod.workflow.ts';

// The maximum wait for the run is in seconds, the timeout of a Vitest test in milliseconds.
const RUN_TIMEOUT_S = 60;
const TEST_TIMEOUT_MS = 120_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test('says hello with a random id when the webhook is called', { timeout: TEST_TIMEOUT_MS }, async () => {
  const run = await runTemporaryWorkflow(webhookProd, {
    target: 'prod',
    trigger: 'Webhook',
    input: [{ body: { source: 'vitest' } }],
    timeout: RUN_TIMEOUT_S,
  });

  expect(run.error).toBeUndefined();
  expect(run.nodes['Hello']?.input).toEqual([{ body: { source: 'vitest' } }]);
  expect(run.nodes['Hello']?.output).toEqual([{ message: 'Hello from the prod target', id: expect.stringMatching(UUID) }]);
});

test('outputs the mock instead of running the node', { timeout: TEST_TIMEOUT_MS }, async () => {
  const run = await runTemporaryWorkflow(webhookProd, {
    target: 'prod',
    trigger: 'Webhook',
    input: [{ body: { source: 'vitest' } }],
    mocks: { Hello: [{ message: 'Hello from the mock' }] },
    timeout: RUN_TIMEOUT_S,
  });

  expect(run.error).toBeUndefined();
  expect(run.nodes['Hello']?.output).toEqual([{ message: 'Hello from the mock' }]);
});
