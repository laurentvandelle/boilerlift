import { describe, expect, test } from 'vitest';
import { fakeProgress } from '#src/core/common/progress.fake';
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
  mocks: { 'Get mail': [{ subject: 'Order 1' }] },
  expected: { Format: [{ subject: 'Order 1' }] },
};

const TIMEOUT_MS = 300_000;

interface Setup {
  smoke?: SmokeDefinition | Record<string, unknown>;
  lock?: Record<string, string>;
  id?: string;
}

/** Plans `ORDERS` (with its smoke file) and `REPORT` (without one) on target dev of `n8n`. */
function plan(n8n: FakeN8n, { smoke = SMOKE, lock = {}, id }: Setup = {}): Promise<SmokePlan> {
  return planSmokeTargets(
    { targets: [fakeConnectedTarget('dev', n8n.client)], ...(id === undefined ? {} : { id }) },
    {
      loadCredentialsFiles: NO_LISTS,
      loadWorkflowFiles: fakeWorkflowLoader({ './workflows': [ORDERS, REPORT].map(fakeWorkflowFile) }),
      loadSmokeFiles: fakeSmokeLoader({ './workflows': [fakeSmokeFile(ORDERS.path, smoke)] }),
      lock: fakeLockStore({ text: Object.keys(lock).length === 0 ? undefined : fakeLockText(lock) }).store,
      progress: fakeProgress().progress,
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
  const [run] = await runSmokeTargets(planned.plans, { timeoutMs: TIMEOUT_MS, clock, runId: () => 'run1', progress: fakeProgress().progress });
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

  test('Should stop with no-smoke-file when the workflow picked by its id has no smoke file', async () => {
    const planned = await plan(instance(), { lock: { report: 'rep1' }, id: 'rep1' });

    expect(planned.kind === 'held-back' && planned.plans[0]?.kind).toBe('no-smoke-file');
  });

  test('Should plan only the workflow the lock file records under the id when an id is given', async () => {
    const planned = await plan(instance(), { lock: { orders: 'ord1', report: 'rep1' }, id: 'ord1' });

    expect(planned.kind === 'needs-confirmation' && planned.plans.map((target) => [target.smokes.map(({ workflow }) => workflow.stableName), target.untested])).toEqual([[['orders'], []]]);
  });

  test('Should hold every target back with unknown-id and the recorded ids when no workflow of the target has the id', async () => {
    const planned = await plan(instance(), { lock: { orders: 'ord1' }, id: 'orders' });

    expect(planned.kind === 'held-back' && planned.plans[0]).toEqual(
      expect.objectContaining({ kind: 'unknown-id', id: 'orders', available: [{ stableName: 'orders', id: 'ord1' }, { stableName: 'report' }] }),
    );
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
      { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles: fakeWorkflowLoader({ './workflows': [fakeWorkflowFile(REPORT)] }), loadSmokeFiles: fakeSmokeLoader({}), lock: fakeLockStore().store, progress: fakeProgress().progress },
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

  test('Should never run a node with a mock, and pass its mock to the next node, when the smoke file gives one', async () => {
    const n8n = instance();

    await smokeRun(n8n);

    const sent = n8n.created[0]?.nodes.find((node) => isRecord(node) && node.name === 'Get mail');
    expect([isRecord(sent) ? sent.type : undefined, n8n.executions[0]?.runs['Format']]).toEqual(['n8n-nodes-base.code', [{ outputs: [[{ subject: 'Order 1' }]], source: [{ node: 'Get mail', output: 0, run: 0 }] }]]);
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
      progress: fakeProgress().progress,
    };
    const targets = [fakeConnectedTarget('dev', dev.client, { url: 'https://dev.example.com' }), fakeConnectedTarget('prod', prod.client, { url: 'https://prod.example.com' })];
    const planned = await planSmokeTargets({ targets }, ports);

    const reports = await runSmokeTargets(planned.kind === 'needs-confirmation' ? planned.plans : [], { timeoutMs: TIMEOUT_MS, clock: fakeClock(), runId: () => 'run1', haltOnStop: true, progress: fakeProgress().progress });

    expect([reports.map(({ target, report }) => [target.name, report.error]), prod.created]).toEqual([
      [['dev', { kind: 'read-failed', call: 'POST /api/v1/workflows', detail: 'HTTP 400: bad node' }]],
      [],
    ]);
  });
});

describe('runSmokeTargets with smoke hooks', () => {
  const never = (): Promise<never> => new Promise(() => undefined);

  test('Should run before, then the smoke temp workflow, then after with the outcome, the nodes and the context, when both hooks are set', async () => {
    const n8n = instance();
    const steps: string[] = [];
    let received: unknown;
    const smoke = {
      ...SMOKE,
      before: (): { context: { orderId: string } } => {
        steps.push(`before (${n8n.created.length} created)`);
        return { context: { orderId: 'o-1' } };
      },
      after: (run: unknown): void => {
        steps.push('after');
        received = run;
      },
    };

    const { report } = await smokeRun(n8n, { smoke });

    expect([steps, report?.results[0]?.outcome, report?.results[0]?.hookError, received]).toEqual([
      ['before (0 created)', 'after'],
      'passed',
      null,
      {
        outcome: 'passed',
        executionId: '1',
        nodes: {
          'Every morning': { input: [], output: [{}] },
          'Get mail': { input: [{}], output: [{ subject: 'Order 1' }] },
          Format: { input: [{ subject: 'Order 1' }], output: [{ subject: 'Order 1' }] },
        },
        context: { orderId: 'o-1' },
      },
    ]);
  });

  test('Should run the workflow with the input before returns, in place of the static input, when before returns one', async () => {
    const n8n = instance();
    const { input: _input, ...withoutInput } = SMOKE;

    const { report } = await smokeRun(n8n, { smoke: { ...withoutInput, before: () => Promise.resolve({ input: [{ day: 'friday' }] }) } });

    expect([report?.results[0]?.outcome, n8n.executions[0]?.runs['Every morning']?.[0]?.outputs]).toEqual(['passed', [[{ day: 'friday' }]]]);
  });

  test('Should fail with the before hook error, trigger nothing and skip after, when before throws', async () => {
    const n8n = instance();
    let afterRan = false;
    const smoke = {
      ...SMOKE,
      before: (): never => {
        throw new Error('no test customer');
      },
      after: (): void => {
        afterRan = true;
      },
    };

    const { report } = await smokeRun(n8n, { smoke });

    expect([report?.results[0], n8n.created, afterRan]).toEqual([
      expect.objectContaining({ outcome: 'failed', executionId: null, mismatches: [], removal: { status: 'not-created' }, hookError: { hook: 'before', message: 'no test customer' } }),
      [],
      false,
    ]);
  });

  test('Should time out with the before hook error, trigger nothing and skip after, when before never ends', async () => {
    const n8n = instance();
    let afterRan = false;
    const smoke = { ...SMOKE, before: never, after: (): void => void (afterRan = true) };

    const { report } = await smokeRun(n8n, { smoke });

    expect([report?.results[0], n8n.created, afterRan]).toEqual([
      expect.objectContaining({
        outcome: 'timed-out',
        executionId: null,
        removal: { status: 'not-created' },
        hookError: { hook: 'before', message: 'did not end within 300 s; --timeout <seconds> waits longer' },
      }),
      [],
      false,
    ]);
  });

  test('Should time out after the timeout of the smoke file and name it when before never ends and the smoke file sets a timeout', async () => {
    const n8n = instance();
    const smoke = { ...SMOKE, before: never, timeout: 2 };

    const { report } = await smokeRun(n8n, { smoke });

    expect(report?.results[0]).toEqual(
      expect.objectContaining({
        outcome: 'timed-out',
        timeoutMs: 2_000,
        timeoutFrom: 'smoke-file',
        hookError: { hook: 'before', message: 'did not end within 2 s; a longer timeout in its smoke file waits longer' },
      }),
    );
  });

  test('Should fail with the before hook error and trigger nothing when before returns an input that is not a list of items', async () => {
    const n8n = instance();

    const { report } = await smokeRun(n8n, { smoke: { ...SMOKE, before: () => ({ input: 'friday' }) } });

    expect([report?.results[0]?.outcome, report?.results[0]?.hookError, n8n.created]).toEqual(['failed', { hook: 'before', message: 'returned invalid input (a list of items)' }, []]);
  });

  test('Should fail naming the missing input, and still run after, when neither before nor the smoke file gives an input', async () => {
    const n8n = instance();
    const { input: _input, ...withoutInput } = SMOKE;
    let received: unknown;

    const { report } = await smokeRun(n8n, { smoke: { ...withoutInput, before: () => undefined, after: (run: unknown) => void (received = run) } });

    expect([report?.results[0], n8n.created, received]).toEqual([
      expect.objectContaining({
        outcome: 'failed',
        executionId: null,
        error: { kind: 'no-input', message: 'no input to run with: before returned no input, and the smoke file sets none' },
        hookError: null,
        removal: { status: 'not-created' },
      }),
      [],
      { outcome: 'failed', executionId: null, nodes: {}, context: undefined },
    ]);
  });

  test('Should fail a passed smoke test with the after hook error when after throws', async () => {
    const n8n = instance();

    const { report } = await smokeRun(n8n, { smoke: { ...SMOKE, after: () => Promise.reject(new Error('no row written')) } });

    expect(report?.results[0]).toEqual(
      expect.objectContaining({ outcome: 'failed', executionId: '1', mismatches: [], hookError: { hook: 'after', message: 'no row written' }, removal: { status: 'removed' } }),
    );
  });

  test('Should keep the outcome and the run error, and add the after hook error, when after throws after a failed run', async () => {
    const n8n = instance({ execution: { errors: { Format: 'Bad request' } } });

    const { report } = await smokeRun(n8n, { smoke: { ...SMOKE, after: () => Promise.reject(new Error('cleanup failed')) } });

    expect(report?.results[0]).toEqual(
      expect.objectContaining({
        outcome: 'failed',
        error: { kind: 'execution', message: 'Bad request', node: 'Format', status: 'error' },
        hookError: { hook: 'after', message: 'cleanup failed' },
      }),
    );
  });

  test('Should time a passed smoke test out with the after hook error when after never ends', async () => {
    const n8n = instance();

    const { report } = await smokeRun(n8n, { smoke: { ...SMOKE, after: never } });

    expect([report?.results[0]?.outcome, report?.results[0]?.hookError]).toEqual(['timed-out', { hook: 'after', message: 'did not end within 300 s; --timeout <seconds> waits longer' }]);
  });

  test('Should run after with no execution and no nodes when the smoke temp workflow cannot be created', async () => {
    const n8n = instance({ failures: [httpError('POST /api/v1/workflows', 400, 'bad workflow')] });
    let received: unknown;

    const { report } = await smokeRun(n8n, { smoke: { ...SMOKE, after: (run: unknown) => void (received = run) } });

    expect([report?.results[0]?.outcome, received]).toEqual(['failed', { outcome: 'failed', executionId: null, nodes: {}, context: undefined }]);
  });
});
