import { CredentialsFile } from '#src/core/compile/credential.model';
import { describe, expect, test } from 'vitest';
import { fakeProgress } from '#src/core/common/progress.fake';
import { fakeLocalWorkflow, fakeWorkflowFile, fakeWorkflowLoader } from '#src/core/compile/workflow.fake';
import { fakeLockStore, fakeLockText } from '#src/core/lock/lock-file.fake';
import { FakeN8n, fakeConnectedTarget, fakeN8n, fakeN8nWorkflow, httpError } from '#src/core/n8n/n8n.fake';
import { fakeSmokeFile, fakeSmokeLoader } from '#src/core/compile/smoke.fake';
import { SmokeDefinition } from '#src/core/compile/smoke.model';
import { applyPublishTargets, isPublishConfirmed, planPublishTargets } from '#src/core/publish/publish-targets';
import { PublishPorts, PublishRun } from '#src/core/publish/publish.model';
import { DEFAULT_TIMEOUT_MS } from '#src/core/smoke/smoke-targets';
import { fakeClock } from '#src/core/smoke/smoke.fake';

/** A project with no credential list. */
const NO_LISTS = (): Promise<CredentialsFile[]> => Promise.resolve([]);

/** A project with no smoke file. */
const NO_SMOKES = fakeSmokeLoader({});

/** The run options of the smoke tests: the default timeout, a clock that takes no real time. */
const OPTIONS = { timeoutMs: DEFAULT_TIMEOUT_MS, clock: fakeClock(), runId: (): string => 'run1', progress: fakeProgress().progress };

const DEV_URL = 'https://dev.example.com';
const PROD_URL = 'https://prod.example.com';
const REPORT = fakeLocalWorkflow('daily-report', { path: 'workflows/daily-report.workflow.ts' });
const FILES = fakeWorkflowLoader({ './workflows': [fakeWorkflowFile(REPORT)] });

/** An instance where REPORT, recorded as `id`, has a draft waiting to be published. */
function pending(id: string): FakeN8n {
  return fakeN8n({ workflows: [fakeN8nWorkflow(REPORT, { id, versionId: 'v2', activeVersionId: 'v1' })] });
}

/** A lock file that records REPORT as rep1 on dev and rep2 on prod. */
function twoInstanceLock(): string {
  return `${JSON.stringify({ version: 1, instances: { [DEV_URL]: { 'daily-report': { n8nId: 'rep1' } }, [PROD_URL]: { 'daily-report': { n8nId: 'rep2' } } } })}\n`;
}

describe('planPublishTargets', () => {
  test('Should ask for a confirmation when a draft is waiting on a target', async () => {
    const target = fakeConnectedTarget('dev', pending('rep1').client);

    const run = await planPublishTargets({ targets: [target], names: [], skipSmoke: false }, { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles: FILES, loadSmokeFiles: NO_SMOKES, lock: fakeLockStore({ text: fakeLockText({ 'daily-report': 'rep1' }) }).store, progress: fakeProgress().progress });

    expect(run.kind).toBe('needs-confirmation');
  });

  test('Should not ask when no draft is waiting on any target', async () => {
    const target = fakeConnectedTarget('dev', fakeN8n({ workflows: [fakeN8nWorkflow(REPORT, { id: 'rep1' })] }).client);

    const run = await planPublishTargets({ targets: [target], names: [], skipSmoke: false }, { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles: FILES, loadSmokeFiles: NO_SMOKES, lock: fakeLockStore({ text: fakeLockText({ 'daily-report': 'rep1' }) }).store, progress: fakeProgress().progress });

    expect(run.kind).toBe('ready');
  });

  test('Should hold back every target and publish nothing when a name is unknown on one of them', async () => {
    const dev = pending('rep1');
    const targets = [fakeConnectedTarget('dev', dev.client, { url: DEV_URL }), fakeConnectedTarget('prod', fakeN8n().client, { url: PROD_URL })];

    const run = await planPublishTargets({ targets, names: ['daily-report'], skipSmoke: false }, { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles: FILES, loadSmokeFiles: NO_SMOKES, lock: fakeLockStore({ text: twoInstanceLock() }).store, progress: fakeProgress().progress });

    expect([run.kind === 'held-back' ? run.plans.map(({ kind }) => kind) : run.kind, dev.calls.filter((call) => call.endsWith('/activate'))]).toEqual([
      ['ready', 'not-ready'],
      [],
    ]);
  });

  test('Should hold the target back with the lock file error when the lock file is invalid', async () => {
    const target = fakeConnectedTarget('dev', pending('rep1').client);

    const run = await planPublishTargets({ targets: [target], names: [], skipSmoke: false }, { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles: FILES, loadSmokeFiles: NO_SMOKES, lock: fakeLockStore({ text: '{ not json' }).store, progress: fakeProgress().progress });

    expect(run.kind === 'held-back' ? run.plans.map(({ kind }) => kind) : run.kind).toEqual(['invalid-lock-file']);
  });

  test('Should hold the target back with its problems when a workflow file does not load', async () => {
    const target = fakeConnectedTarget('dev', pending('rep1').client);
    const loadWorkflowFiles = fakeWorkflowLoader({ './workflows': [{ path: 'workflows/broken.workflow.ts', error: 'unexpected token' }] });

    const run = await planPublishTargets({ targets: [target], names: [], skipSmoke: false }, { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles, loadSmokeFiles: NO_SMOKES, lock: fakeLockStore().store, progress: fakeProgress().progress });

    expect(run.kind === 'held-back' ? run.plans.map(({ kind }) => kind) : run.kind).toEqual(['invalid-files']);
  });
});

describe('applyPublishTargets', () => {
  test('Should publish the waiting draft on each target, in order, when every target is ready', async () => {
    const dev = pending('rep1');
    const prod = pending('rep2');
    const targets = [fakeConnectedTarget('dev', dev.client, { url: DEV_URL }), fakeConnectedTarget('prod', prod.client, { url: PROD_URL })];
    const run = await planPublishTargets({ targets, names: [], skipSmoke: false }, { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles: FILES, loadSmokeFiles: NO_SMOKES, lock: fakeLockStore({ text: twoInstanceLock() }).store, progress: fakeProgress().progress });

    const applied = await applyPublishTargets(run.kind === 'held-back' ? [] : run.ready, OPTIONS);

    expect(applied.kind === 'published' && applied.targets.map(({ target, report }) => [target.name, report.results.map(({ action }) => action)])).toEqual([
      ['dev', ['published']],
      ['prod', ['published']],
    ]);
  });
});

/** The smoke file of REPORT: its trigger Start outputs `input`, and Start must output `expected`. */
function smokeOf(expected: string): SmokeDefinition {
  return { trigger: 'Start', input: [{ day: 'monday' }], expected: { Start: [{ day: expected }] } };
}

/** The ports of a project where REPORT has the smoke file `smoke`, on dev and prod. */
function smokePorts(smoke: SmokeDefinition | Record<string, unknown>): PublishPorts {
  return {
    loadCredentialsFiles: NO_LISTS,
    loadWorkflowFiles: FILES,
    loadSmokeFiles: fakeSmokeLoader({ './workflows': [fakeSmokeFile(REPORT.path, smoke)] }),
    lock: fakeLockStore({ text: twoInstanceLock() }).store,
    progress: fakeProgress().progress,
  };
}

/** Plans publish on dev then prod, where REPORT waits to be published, with `smoke` as its smoke file. */
async function planBoth(dev: FakeN8n, prod: FakeN8n, smoke: SmokeDefinition | Record<string, unknown>, skipSmoke = false): Promise<PublishRun> {
  const targets = [fakeConnectedTarget('dev', dev.client, { url: DEV_URL }), fakeConnectedTarget('prod', prod.client, { url: PROD_URL })];
  return planPublishTargets({ targets, names: [], skipSmoke }, smokePorts(smoke));
}

/** The publish calls of REPORT, recorded as rep1 or rep2: never those of a smoke temp workflow. */
function activations(n8n: FakeN8n): string[] {
  return n8n.calls.filter((call) => /\/rep\d\/activate$/.test(call));
}

describe('publish smoke tests', () => {
  test('Should smoke test the draft on each target, then publish it with its passed smoke test, when every smoke test passes', async () => {
    const dev = pending('rep1');
    const prod = pending('rep2');
    const run = await planBoth(dev, prod, smokeOf('monday'));

    const applied = await applyPublishTargets(run.kind === 'held-back' ? [] : run.ready, OPTIONS);

    expect([
      applied.kind === 'published' && applied.targets.map(({ report }) => report.results.map(({ action, smoke }) => [action, smoke?.outcome])),
      [...activations(dev), ...activations(prod)],
    ]).toEqual([
      [[['published', 'passed']], [['published', 'passed']]],
      ['POST /api/v1/workflows/rep1/activate', 'POST /api/v1/workflows/rep2/activate'],
    ]);
  });

  test('Should run every smoke test, then publish nothing on any target, when one fails', async () => {
    const dev = fakeN8n({ workflows: [fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' })], execution: { outputs: { Start: [{ day: 'sunday' }] } } });
    const prod = pending('rep2');
    const run = await planBoth(dev, prod, smokeOf('monday'));

    const applied = await applyPublishTargets(run.kind === 'held-back' ? [] : run.ready, OPTIONS);

    expect([
      applied.kind === 'smoke-blocked' && applied.targets.map(({ workflows }) => workflows.map(({ smoke }) => smoke?.outcome)),
      [...activations(dev), ...activations(prod)],
      prod.created.length,
    ]).toEqual([[['failed'], ['passed']], [], 1]);
  });

  test('Should fail the smoke test with its timeout, and publish nothing, when the execution does not end within the timeout of the smoke file', async () => {
    const dev = fakeN8n({ workflows: [fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' })], execution: { running: true } });
    const run = await planBoth(dev, pending('rep2'), { ...smokeOf('monday'), timeout: 2 });

    const applied = await applyPublishTargets(run.kind === 'held-back' ? [] : run.ready, { ...OPTIONS, clock: fakeClock() });

    const [first] = applied.kind === 'smoke-blocked' ? applied.targets : [];
    const smoke = first?.workflows[0]?.smoke;
    expect(smoke?.outcome === 'failed' && smoke.result).toMatchObject({ outcome: 'timed-out', timeoutMs: 2_000, timeoutFrom: 'smoke-file' });
  });

  test('Should stop at once, run no smoke test on the next target and publish nothing, when a smoke temp workflow cannot be created', async () => {
    const dev = fakeN8n({ workflows: [fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' })], failures: [httpError('POST /api/v1/workflows', 400, 'bad node')] });
    const prod = pending('rep2');
    const run = await planBoth(dev, prod, smokeOf('monday'));

    const applied = await applyPublishTargets(run.kind === 'held-back' ? [] : run.ready, OPTIONS);

    expect([
      applied.kind === 'smoke-blocked' && applied.targets.map(({ workflows, smoke }) => [workflows.map(({ smoke: entry }) => entry?.outcome), smoke.error?.kind]),
      prod.created.length,
      activations(prod),
    ]).toEqual([[[['failed'], 'read-failed'], [['not-run'], undefined]], 0, []]);
  });

  test('Should publish without any smoke test, each draft with a smoke file marked skipped, when the smoke tests are skipped', async () => {
    const dev = pending('rep1');
    const prod = pending('rep2');
    const run = await planBoth(dev, prod, { broken: true }, true);

    const applied = await applyPublishTargets(run.kind === 'held-back' ? [] : run.ready, OPTIONS);

    expect([
      applied.kind === 'published' && applied.targets.map(({ report }) => report.results.map(({ action, smoke }) => [action, smoke?.outcome])),
      dev.created.length + prod.created.length,
    ]).toEqual([[[['published', 'skipped']], [['published', 'skipped']]], 0]);
  });

  test('Should hold every target back with the problem when a smoke file does not load and the smoke tests run', async () => {
    const run = await planBoth(pending('rep1'), pending('rep2'), { broken: true });

    expect(run.kind === 'held-back' && run.plans.map(({ kind }) => kind)).toEqual(['invalid-smoke-files', 'invalid-smoke-files']);
  });

  test('Should publish the draft as before, its smoke outcome none, when it has no smoke file', async () => {
    const dev = pending('rep1');
    const run = await planPublishTargets(
      { targets: [fakeConnectedTarget('dev', dev.client)], names: [], skipSmoke: false },
      { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles: FILES, loadSmokeFiles: NO_SMOKES, lock: fakeLockStore({ text: fakeLockText({ 'daily-report': 'rep1' }) }).store, progress: fakeProgress().progress },
    );

    const applied = await applyPublishTargets(run.kind === 'held-back' ? [] : run.ready, OPTIONS);

    expect([applied.kind === 'published' && applied.targets[0]?.report.results.map(({ smoke }) => smoke), dev.created]).toEqual([[{ outcome: 'none' }], []]);
  });

  test('Should still publish, with the leftover reported, when a smoke test passes but its smoke temp workflow cannot be removed', async () => {
    const dev = fakeN8n({ workflows: [fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' })], failures: [httpError('DELETE /api/v1/workflows/w1', 500, 'boom')] });
    const run = await planBoth(dev, pending('rep2'), smokeOf('monday'));

    const applied = await applyPublishTargets(run.kind === 'held-back' ? [] : run.ready, OPTIONS);

    const [first] = applied.kind === 'published' ? applied.targets : [];
    const [result] = first?.report.results ?? [];
    expect([result?.action, result?.smoke?.outcome === 'passed' && result.smoke.result.removal.status]).toEqual(['published', 'failed']);
  });
});

describe('isPublishConfirmed', () => {
  test('Should publish when the answer is empty (Enter), y or yes in any case', () => {
    const answers = ['', '  ', 'y', 'Y', 'yes', 'YES '];

    const confirmed = answers.map(isPublishConfirmed);

    expect(confirmed).toEqual([true, true, true, true, true, true]);
  });

  test('Should publish nothing when the answer is another word or stdin closed', () => {
    const answers = ['n', 'no', 'sure', undefined];

    const confirmed = answers.map(isPublishConfirmed);

    expect(confirmed).toEqual([false, false, false, false]);
  });
});
