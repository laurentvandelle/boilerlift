import { describe, expect, test } from 'vitest';
import { CredentialsFile } from '#src/core/compile/credential.model';
import { fakeSmokeFile, fakeSmokeLoader } from '#src/core/compile/smoke.fake';
import { SmokeDefinition } from '#src/core/compile/smoke.model';
import { fakeLocalWorkflow, fakeNode, fakeWorkflowFile, fakeWorkflowLoader } from '#src/core/compile/workflow.fake';
import { isRecord } from '#src/core/common/is-record';
import { fakeLockStore, fakeLockText } from '#src/core/lock/lock-file.fake';
import { FakeN8n, FakeN8nOptions, fakeConnectedTarget, fakeN8n, fakeN8nWorkflow, httpError } from '#src/core/n8n/n8n.fake';
import { fakeClock } from '#src/core/smoke/smoke.fake';
import { SmokePlan, SmokeReport } from '#src/core/smoke/smoke.model';
import { planSmokeTargets, runSmokeTargets } from '#src/core/smoke/smoke-targets';

const NO_LISTS = (): Promise<CredentialsFile[]> => Promise.resolve([]);

const ORDERS = fakeLocalWorkflow('orders', {
  name: 'Orders',
  nodes: [
    fakeNode({ id: 'a', name: 'Every morning', type: 'n8n-nodes-base.scheduleTrigger' }),
    fakeNode({ id: 'b', name: 'Get mail', type: 'n8n-nodes-base.gmail', position: [200, 0] }),
    fakeNode({ id: 'c', name: 'Format', type: 'n8n-nodes-base.set', position: [400, 0] }),
  ],
  connections: {
    'Every morning': { main: [[{ node: 'Get mail', type: 'main', index: 0 }]] },
    'Get mail': { main: [[{ node: 'Format', type: 'main', index: 0 }]] },
  },
});
const REPORT = fakeLocalWorkflow('report', { name: 'Report' });

const SMOKE: SmokeDefinition = {
  trigger: 'Every morning',
  input: [{}],
  samples: { 'Get mail': [{ subject: 'Order 1' }] },
  expected: { Format: [{ subject: 'Order 1' }] },
};

const TIMEOUT_MS = 300_000;

interface Setup {
  smoke?: SmokeDefinition | Record<string, unknown>;
  lock?: Record<string, string>;
  name?: string;
}

/** Plans `ORDERS` (with its smoke file) and `REPORT` (without one) on target dev of `n8n`. */
function plan(n8n: FakeN8n, { smoke = SMOKE, lock = {}, name }: Setup = {}): Promise<SmokePlan> {
  return planSmokeTargets(
    { targets: [fakeConnectedTarget('dev', n8n.client)], ...(name === undefined ? {} : { name }) },
    {
      loadCredentialsFiles: NO_LISTS,
      loadWorkflowFiles: fakeWorkflowLoader({ './workflows': [ORDERS, REPORT].map(fakeWorkflowFile) }),
      loadSmokeFiles: fakeSmokeLoader({ './workflows': [fakeSmokeFile(ORDERS.path, smoke)] }),
      lock: fakeLockStore({ text: Object.keys(lock).length === 0 ? undefined : fakeLockText(lock) }).store,
    },
  );
}

/** Plans, then runs every smoke test of target dev of `n8n`, with a clock that starts at `now`. */
async function smokeRun(n8n: FakeN8n, setup: Setup = {}, now = 0): Promise<{ report: SmokeReport | undefined; sleeps: number[] }> {
  const planned = await plan(n8n, setup);
  if (planned.kind !== 'needs-confirmation') {
    throw new Error(`expected smoke tests to run, got ${planned.kind}`);
  }
  const clock = fakeClock(now);
  const [run] = await runSmokeTargets(planned.plans, { timeoutMs: TIMEOUT_MS, clock, runId: () => 'run1' });
  return { report: run?.report, sleeps: clock.sleeps };
}

function instance(options: FakeN8nOptions = {}): FakeN8n {
  return fakeN8n(options);
}

describe('planSmokeTargets', () => {
  test('Should plan the workflows that have a smoke file and list the others as untested when no name is given', async () => {
    const planned = await plan(instance());

    expect(planned.kind === 'needs-confirmation' && planned.plans.map((target) => [target.smokes.map(({ workflow }) => workflow.stableName), target.untested])).toEqual([
      [['orders'], [{ stableName: 'report', path: REPORT.path, name: 'Report' }]],
    ]);
  });

  test('Should hold every target back when a smoke file names a node the workflow does not have', async () => {
    const planned = await plan(instance(), { smoke: { ...SMOKE, expected: { Nope: [] } } });

    expect(planned.kind === 'held-back' && planned.plans.map((target) => target.kind)).toEqual(['invalid-smoke-files']);
  });

  test('Should stop with no-smoke-file when the workflow named has no smoke file', async () => {
    const planned = await plan(instance(), { name: 'report' });

    expect(planned.kind === 'held-back' && planned.plans[0]?.kind).toBe('no-smoke-file');
  });

  test('Should mark the smoke test when the n8n draft differs from the local file', async () => {
    const n8n = instance({ workflows: [fakeN8nWorkflow(ORDERS, { id: 'ord1', nodes: [fakeNode({ name: 'Every morning', type: 'n8n-nodes-base.scheduleTrigger' })] })] });

    const planned = await plan(n8n, { lock: { orders: 'ord1' } });

    expect(planned.kind === 'needs-confirmation' && planned.plans[0]?.smokes[0]?.differs).toBe(true);
  });

  test('Should make no call to the instance when no workflow has a smoke file', async () => {
    const n8n = instance();

    const planned = await planSmokeTargets(
      { targets: [fakeConnectedTarget('dev', n8n.client)] },
      { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles: fakeWorkflowLoader({ './workflows': [fakeWorkflowFile(REPORT)] }), loadSmokeFiles: fakeSmokeLoader({}), lock: fakeLockStore().store },
    );

    expect([planned.kind, n8n.calls]).toEqual(['nothing-to-run', []]);
  });
});

describe('runSmokeTargets', () => {
  test('Should pass and leave no smoke temp workflow on the instance when the output matches the smoke file', async () => {
    const n8n = instance();

    const { report } = await smokeRun(n8n);

    expect([report?.results.map(({ outcome, removal }) => [outcome, removal.status]), n8n.workflows]).toEqual([[['passed', 'removed']], []]);
  });

  test('Should fail with the expected and received values when a node outputs another value', async () => {
    const n8n = instance({ execution: { outputs: { Format: [{ subject: '' }] } } });

    const { report } = await smokeRun(n8n);

    expect(report?.results[0]).toEqual(expect.objectContaining({
      outcome: 'failed',
      executionId: '1',
      mismatches: [{ node: 'Format', kind: 'value', path: '[0].subject', expected: 'Order 1', received: '' }],
      removal: { status: 'removed' },
    }));
  });

  test('Should never run a node with a sample, and pass its sample to the next node, when the smoke file gives one', async () => {
    const n8n = instance();

    await smokeRun(n8n);

    const sent = n8n.created[0]?.nodes.find((node) => isRecord(node) && node.name === 'Get mail');
    expect([isRecord(sent) ? sent.type : undefined, n8n.executions[0]?.runs['Format']]).toEqual(['n8n-nodes-base.code', [{ items: [{ subject: 'Order 1' }] }]]);
  });

  test('Should leave the draft and the published version unchanged when the workflow is deployed', async () => {
    const deployed = fakeN8nWorkflow(ORDERS, { id: 'ord1' });
    const n8n = instance({ workflows: [deployed] });

    await smokeRun(n8n, { lock: { orders: 'ord1' } });

    expect([n8n.workflows, n8n.calls.filter((call) => call.includes('ord1') && !call.startsWith('GET '))]).toEqual([[deployed], []]);
  });

  test('Should run from the local file and deploy nothing when the workflow was never deployed', async () => {
    const n8n = instance();

    const { report } = await smokeRun(n8n);

    expect([report?.results[0]?.outcome, n8n.created.map(({ name }) => name), n8n.workflows]).toEqual(['passed', ['[lift smoke] Orders run1'], []]);
  });

  test('Should fail with the error of the execution when a node fails', async () => {
    const n8n = instance({ execution: { errors: { Format: 'Bad request' } } });

    const { report } = await smokeRun(n8n);

    expect(report?.results[0]).toEqual(expect.objectContaining({ outcome: 'failed', mismatches: [], error: { kind: 'execution', message: 'Bad request', node: 'Format', status: 'error' } }));
  });

  test('Should time out at the maximum wait, then remove the smoke temp workflow, when the execution never ends', async () => {
    const n8n = instance({ execution: { running: true } });

    const { report, sleeps } = await smokeRun(n8n);

    expect([report?.results[0]?.outcome, report?.results[0]?.removal, sleeps.reduce((total, ms) => total + ms, 0), n8n.workflows]).toEqual([
      'timed-out',
      { status: 'removed' },
      TIMEOUT_MS,
      [],
    ]);
  });

  test('Should wait the timeout of the smoke file, not the default, when the smoke file sets one', async () => {
    const n8n = instance({ execution: { running: true } });

    const { report, sleeps } = await smokeRun(n8n, { smoke: { ...SMOKE, timeout: 5 } });

    expect([report?.results[0], sleeps.reduce((total, ms) => total + ms, 0)]).toEqual([
      expect.objectContaining({ outcome: 'timed-out', timeoutMs: 5_000, timeoutFrom: 'smoke-file' }),
      5_000,
    ]);
  });

  test('Should keep the leftovers younger than the longest timeout of the run when a smoke file waits longer than the default', async () => {
    const leftover = fakeN8nWorkflow({ ...REPORT, stableName: 'old', name: '[lift smoke] Orders old1' }, { id: 'old1', createdAt: '1970-01-01T00:00:00.000Z' });
    const n8n = instance({ workflows: [leftover] });

    const { report } = await smokeRun(n8n, { smoke: { ...SMOKE, timeout: 600 } }, 360_000);

    expect([report?.leftovers, n8n.workflows.map(({ id }) => id)]).toEqual([{ removed: [], failed: [] }, ['old1']]);
  });

  test('Should call the webhook again when n8n answers 404 right after the publish', async () => {
    const n8n = instance({ webhookWarmup: 2 });

    const { report, sleeps } = await smokeRun(n8n);

    expect([report?.results[0]?.outcome, sleeps]).toEqual(['passed', [1_000, 1_000]]);
  });

  test('Should keep the outcome and report the workflow when the removal of the smoke temp workflow fails', async () => {
    const n8n = instance({ failures: [httpError('DELETE /api/v1/workflows/w1', 500, 'boom')] });

    const { report } = await smokeRun(n8n);

    expect(report?.results[0]).toEqual(expect.objectContaining({
      outcome: 'passed',
      removal: { status: 'failed', id: 'w1', call: 'DELETE /api/v1/workflows/w1', detail: 'HTTP 500: boom' },
    }));
  });

  test('Should remove the leftovers older than the maximum wait and keep the younger ones when a run starts', async () => {
    const old = fakeN8nWorkflow({ ...REPORT, stableName: 'old', name: '[lift smoke] Orders old1' }, { id: 'old1', createdAt: '1970-01-01T00:00:00.000Z' });
    const young = fakeN8nWorkflow({ ...REPORT, stableName: 'young', name: '[lift smoke] Orders young1' }, { id: 'young1', createdAt: '1970-01-01T00:04:00.000Z' });
    const n8n = instance({ workflows: [old, young] });

    const { report } = await smokeRun(n8n, {}, 360_000);

    expect([report?.leftovers, n8n.workflows.map(({ id }) => id)]).toEqual([{ removed: ['old1'], failed: [] }, ['young1']]);
  });

  test('Should stop the target and keep the result when the instance becomes unreachable', async () => {
    const n8n = instance({ failures: [{ kind: 'unreachable', call: 'POST /webhook/lift-smoke-run1', reason: 'connection refused' }] });

    const { report } = await smokeRun(n8n);

    expect([report?.results[0]?.outcome, report?.error]).toEqual(['failed', { kind: 'unreachable', call: 'POST /webhook/lift-smoke-run1', detail: 'unreachable: connection refused' }]);
  });

  test('Should stop the run, with no smoke test on the next target, when a smoke temp workflow cannot be created and the run halts on a stop', async () => {
    const dev = instance({ failures: [httpError('POST /api/v1/workflows', 400, 'bad node')] });
    const prod = instance();
    const ports = {
      loadCredentialsFiles: NO_LISTS,
      loadWorkflowFiles: fakeWorkflowLoader({ './workflows': [fakeWorkflowFile(ORDERS)] }),
      loadSmokeFiles: fakeSmokeLoader({ './workflows': [fakeSmokeFile(ORDERS.path, SMOKE)] }),
      lock: fakeLockStore().store,
    };
    const targets = [fakeConnectedTarget('dev', dev.client, { url: 'https://dev.example.com' }), fakeConnectedTarget('prod', prod.client, { url: 'https://prod.example.com' })];
    const planned = await planSmokeTargets({ targets }, ports);

    const reports = await runSmokeTargets(planned.kind === 'needs-confirmation' ? planned.plans : [], { timeoutMs: TIMEOUT_MS, clock: fakeClock(), runId: () => 'run1', haltOnStop: true });

    expect([reports.map(({ target, report }) => [target.name, report.error]), prod.created]).toEqual([
      [['dev', { kind: 'read-failed', call: 'POST /api/v1/workflows', detail: 'HTTP 400: bad node' }]],
      [],
    ]);
  });
});
