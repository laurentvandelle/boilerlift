import { describe, expect, test } from 'vitest';
import { credential } from '#src/core/compile/credential';
import { fakeCredentialEntry, fakeCredentialSlot } from '#src/core/compile/credential.fake';
import { fakeNode } from '#src/core/compile/workflow.fake';
import { fakeN8n, fakeN8nWorkflow, httpError, unreachable } from '#src/core/n8n/n8n.fake';
import { fakeClock } from '#src/core/smoke/smoke.fake';
import { runTemporaryTest } from '#src/core/temporary-test/run-temporary-test';
import { fakeOrders, fakeTemporaryTestPorts, fakeTestTarget } from '#src/core/temporary-test/temporary-test.fake';
import { EXPIRY_MARGIN_MS, testTempName } from '#src/core/temporary-test/temporary-test.rules';

const ORDERS = fakeOrders();
const OPTIONS = { trigger: 'New order', input: [{ id: 1 }] };

/** A workflow whose Get customer node picks the credential `mail` with `credential()`. */
const USES_MAIL = fakeOrders({
  nodes: [
    fakeNode({ name: 'New order' }),
    fakeNode({ name: 'Get customer', type: 'n8n-nodes-base.httpRequest', credentials: fakeCredentialSlot('mail') }),
  ],
  connections: {},
});

describe('runTemporaryTest', () => {
  test('Should give each test the data of its own run and leave nothing when two run in parallel on one workflow', async () => {
    const n8n = fakeN8n();
    const ports = fakeTemporaryTestPorts(n8n.client);

    const runs = await Promise.all([1, 2].map((id) => runTemporaryTest(ORDERS, { ...OPTIONS, input: [{ id }] }, ports)));

    expect([runs.map((run) => run.ok && run.value.nodes.Format?.output), n8n.workflows]).toEqual([[[{ id: 1 }], [{ id: 2 }]], []]);
  });

  test('Should send no email and pass the mock on when the node that sends it has a mock', async () => {
    const n8n = fakeN8n();

    const run = await runTemporaryTest(ORDERS, { ...OPTIONS, mocks: { 'Send mail': [{ sent: true }] } }, fakeTemporaryTestPorts(n8n.client));

    expect([
      run.ok && run.value.nodes.Format?.input,
      n8n.created[0]?.nodes.some((node) => JSON.stringify(node).includes('n8n-nodes-base.gmail')),
    ]).toEqual([[{ sent: true }], false]);
  });

  test('Should return the failure and the data of the nodes that ran before when a node fails', async () => {
    const n8n = fakeN8n({ execution: { errors: { 'Send mail': 'no address' } } });

    const run = await runTemporaryTest(ORDERS, OPTIONS, fakeTemporaryTestPorts(n8n.client));

    expect(run).toEqual({
      ok: true,
      value: {
        status: 'failed',
        executionId: '1',
        error: { message: 'no address', node: 'Send mail' },
        nodes: {
          'New order': { input: [], output: [{ id: 1 }] },
          'Get customer': { input: [{ id: 1 }], output: [{ id: 1 }] },
          'Send mail': { input: [{ id: 1 }], output: [] },
        },
      },
    });
  });

  test('Should remove the temporary workflow when the run failed', async () => {
    const n8n = fakeN8n({ execution: { errors: { 'Send mail': 'no address' } } });

    await runTemporaryTest(ORDERS, OPTIONS, fakeTemporaryTestPorts(n8n.client));

    expect([n8n.created.length, n8n.workflows]).toEqual([1, []]);
  });

  test('Should name the instance URL when n8n is unreachable', async () => {
    const n8n = fakeN8n({ failures: [unreachable('GET /api/v1/workflows', 'connection refused')] });

    const run = await runTemporaryTest(ORDERS, OPTIONS, fakeTemporaryTestPorts(n8n.client));

    expect(run).toEqual({
      ok: false,
      error: { kind: 'unreachable', message: 'n8n at https://n8n.example.com (target dev): GET /api/v1/workflows: unreachable: connection refused' },
    });
  });

  test('Should give key-rejected when the instance rejects the API key', async () => {
    const n8n = fakeN8n({ failures: [httpError('GET /api/v1/workflows', 401, 'unauthorized')] });

    const run = await runTemporaryTest(ORDERS, OPTIONS, fakeTemporaryTestPorts(n8n.client));

    expect(run).toMatchObject({ ok: false, error: { kind: 'key-rejected' } });
  });

  test('Should time out and remove the temporary workflow when the run is longer than its maximum wait', async () => {
    const n8n = fakeN8n({ execution: { running: true } });

    const run = await runTemporaryTest(ORDERS, { ...OPTIONS, timeout: 5 }, fakeTemporaryTestPorts(n8n.client));

    expect(run).toEqual({
      ok: false,
      error: { kind: 'timed-out', message: `The run of workflow "Orders" on target dev (execution 1) did not end within 5 s: a longer timeout, in seconds, waits longer` },
    });
    expect([n8n.created.length, n8n.workflows]).toEqual([1, []]);
  });

  test('Should time out when the webhook is still not ready at the end of the maximum wait', async () => {
    const n8n = fakeN8n({ webhookWarmup: 100 });

    const run = await runTemporaryTest(ORDERS, { ...OPTIONS, timeout: 2 }, fakeTemporaryTestPorts(n8n.client));

    expect(run).toMatchObject({ ok: false, error: { kind: 'timed-out' } });
  });

  test('Should give call-failed when the webhook is never ready within the maximum wait', async () => {
    const n8n = fakeN8n({ webhookWarmup: 100 });

    const run = await runTemporaryTest(ORDERS, OPTIONS, fakeTemporaryTestPorts(n8n.client));

    expect(run).toMatchObject({ ok: false, error: { kind: 'call-failed' } });
  });

  test('Should remove the temporary workflow and pass the throw on when something unexpected throws after its creation', async () => {
    const n8n = fakeN8n();
    const client = { ...n8n.client, listExecutions: (): Promise<never> => Promise.reject(new Error('bug')) };

    const run = runTemporaryTest(ORDERS, OPTIONS, fakeTemporaryTestPorts(client));

    await expect(run).rejects.toThrow('bug');
    expect([n8n.created.length, n8n.workflows]).toEqual([1, []]);
  });

  test('Should warn with the workflow link and keep the data when the temporary workflow cannot be removed', async () => {
    const n8n = fakeN8n({ failures: [httpError('DELETE /api/v1/workflows/w1', 500)] });
    const ports = fakeTemporaryTestPorts(n8n.client);

    const run = await runTemporaryTest(ORDERS, OPTIONS, ports);

    expect([run.ok && run.value.status, ports.warnings]).toEqual(['success', [expect.stringContaining('https://n8n.example.com/workflow/w1')]]);
  });

  test('Should keep the error of the test when the removal throws too', async () => {
    const n8n = fakeN8n({ execution: { running: true } });
    const ports = fakeTemporaryTestPorts({ ...n8n.client, deleteWorkflow: () => Promise.reject(new Error('bug')) });

    const run = await runTemporaryTest(ORDERS, { ...OPTIONS, timeout: 1 }, ports);

    expect([run.ok ? undefined : run.error.kind, ports.warnings.length]).toEqual(['timed-out', 1]);
  });

  test('Should remove only the expired temporary workflows of tests when it starts', async () => {
    const now = Date.UTC(2026, 11, 24);
    const old = '2020-01-01T00:00:00.000Z';
    const leftover = (id: string, name: string): ReturnType<typeof fakeN8nWorkflow> => fakeN8nWorkflow(fakeOrders({ name }), { id, createdAt: old });
    const n8n = fakeN8n({
      workflows: [
        leftover('expired', testTempName('Orders', 'a', now - 1)),
        leftover('live', testTempName('Orders', 'b', now + 1)),
        leftover('smoke', '[lift smoke] Orders c'),
        leftover('own', 'Orders'),
      ],
    });

    await runTemporaryTest(ORDERS, OPTIONS, fakeTemporaryTestPorts(n8n.client, { clock: fakeClock(now) }));

    expect(n8n.workflows.map(({ id }) => id)).toEqual(['live', 'smoke', 'own']);
  });

  test('Should name the temporary workflow with its maximum wait and the margin as expiry when it creates it', async () => {
    const n8n = fakeN8n();

    await runTemporaryTest(ORDERS, { ...OPTIONS, timeout: 60 }, fakeTemporaryTestPorts(n8n.client));

    expect(n8n.created[0]?.name).toBe(testTempName('Orders', 'run1', 60_000 + EXPIRY_MARGIN_MS));
  });

  test('Should resolve the credential markers from the list of the target when the workflow uses one', async () => {
    const n8n = fakeN8n({ credentials: [{ id: 'c1', name: 'Mail', type: 'httpHeaderAuth' }] });
    const ports = fakeTemporaryTestPorts(n8n.client, {
      loadCredentialsFiles: () => Promise.resolve([{ path: 'credentials/dev.ts', content: [fakeCredentialEntry('mail', { id: 'c1', type: 'httpHeaderAuth' })] }]),
    });

    await runTemporaryTest(USES_MAIL, OPTIONS, ports);

    expect(JSON.stringify(n8n.created[0]?.nodes)).toContain('{"id":"c1","name":"Mail"}');
  });

  test('Should resolve both credentials of one node when the workflow was imported before the credential lists', async () => {
    const entries = [fakeCredentialEntry('gmail-sales', { type: 'smtp' }), fakeCredentialEntry('slack', { type: 'httpHeaderAuth' })];
    const credentials = { ...credential('gmail-sales'), ...credential('slack') };
    const n8n = fakeN8n({ credentials: entries.map(({ id, name, type }) => ({ id, name, type })) });
    const ports = fakeTemporaryTestPorts(n8n.client, { loadCredentialsFiles: () => Promise.resolve([{ path: 'credentials/dev.ts', content: entries }]) });
    const workflow = fakeOrders({ nodes: [fakeNode({ name: 'New order' }), fakeNode({ name: 'Notify', type: 'n8n-nodes-base.httpRequest', credentials })], connections: {} });

    await runTemporaryTest(workflow, OPTIONS, ports);

    expect(JSON.stringify(n8n.created[0]?.nodes)).toContain(
      '"credentials":{"smtp":{"id":"gmail-sales-id","name":"gmail-sales"},"httpHeaderAuth":{"id":"slack-id","name":"slack"}}',
    );
  });

  test('Should create nothing when a credential of the workflow does not resolve', async () => {
    const n8n = fakeN8n();
    const ports = fakeTemporaryTestPorts(n8n.client);

    const run = await runTemporaryTest(USES_MAIL, OPTIONS, ports);

    expect([run.ok ? undefined : run.error.kind, n8n.created]).toEqual(['credentials-missing', []]);
  });

  test('Should run on the target the test names when the config declares several', async () => {
    const urls: string[] = [];
    const n8n = fakeN8n();
    const ports = fakeTemporaryTestPorts(n8n.client, {
      loadProjectConfig: () => Promise.resolve({ kind: 'loaded', content: { targets: { dev: fakeTestTarget(), prod: fakeTestTarget('https://prod.example.com') } } }),
      connect: ({ url }) => {
        urls.push(url.value);
        return n8n.client;
      },
    });

    await runTemporaryTest(ORDERS, { ...OPTIONS, target: 'prod' }, ports);

    expect(urls).toEqual(['https://prod.example.com']);
  });

  test.each([
    ['target-required', 'the test names none of several targets', {}],
    ['unknown-target', 'the config does not declare the target', { target: 'nope' }],
  ])('Should give %s when %s', async (kind, _case, options) => {
    const n8n = fakeN8n();
    const ports = fakeTemporaryTestPorts(n8n.client, {
      loadProjectConfig: () => Promise.resolve({ kind: 'loaded', content: { targets: { dev: fakeTestTarget(), prod: fakeTestTarget() } } }),
    });

    const run = await runTemporaryTest(ORDERS, { ...OPTIONS, ...options }, ports);

    expect([run.ok ? undefined : run.error.kind, n8n.calls]).toEqual([kind, []]);
  });

  test('Should name the folder searched when it holds no config file', async () => {
    const ports = fakeTemporaryTestPorts(fakeN8n().client, { loadProjectConfig: () => Promise.resolve({ kind: 'missing' }) });

    const run = await runTemporaryTest(ORDERS, OPTIONS, ports);

    expect(run).toEqual({
      ok: false,
      error: { kind: 'no-config-file', message: 'No boilerlift.config.ts in /project, the current folder: run the tests from the project root' },
    });
  });

  test.each([
    ['the test passes a path', 'workflows/orders.workflow.ts'],
    ['the workflow has no nodes', { name: 'Orders' }],
  ])('Should give invalid-workflow when %s', async (_case, workflow) => {
    const run = await runTemporaryTest(workflow, OPTIONS, fakeTemporaryTestPorts(fakeN8n().client));

    expect(run).toMatchObject({ ok: false, error: { kind: 'invalid-workflow' } });
  });

  test('Should make no call when a node name of the test is unknown', async () => {
    const n8n = fakeN8n();

    const run = await runTemporaryTest(ORDERS, { ...OPTIONS, mocks: { Nope: [] } }, fakeTemporaryTestPorts(n8n.client));

    expect([run.ok ? undefined : run.error.kind, n8n.calls]).toEqual(['unknown-node', []]);
  });
});
