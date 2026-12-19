import { describe, expect, test } from 'vitest';
import { fakeStableName } from '#src/core/compile/workflow.fake';
import { fakeWorkflowId } from '#src/core/n8n/n8n.fake';
import { PlannedPublish } from '#src/core/publish/publish.model';
import { decidePublish, decidePublishSmokes, isSmokeBlocking } from '#src/core/publish/publish.rules';
import { SmokeReport, SmokeResult } from '#src/core/smoke/smoke.model';
import { fakeManagedStatus } from '#src/core/status/status.fake';
import { StatusReport } from '#src/core/status/status.model';

/** CRM differs, REPORT is a draft not yet published, WEEKLY is up to date, ARCHIVED is archived, NEW is not deployed. */
const REPORT: StatusReport = {
  workflows: [
    fakeManagedStatus('crm-import', 'differs', 'crm1'),
    fakeManagedStatus('daily-report', 'draft-pending', 'rep1'),
    fakeManagedStatus('invoice-sync', 'missing'),
    fakeManagedStatus('old-sync', 'archived', 'old1'),
    fakeManagedStatus('weekly', 'up-to-date', 'wk1'),
  ],
};

describe('decidePublish', () => {
  test('Should plan the drafts waiting to be published, and report the differing workflows, when no name is given', () => {
    const plan = decidePublish(REPORT, []);

    expect(plan).toEqual({
      kind: 'ready',
      workflows: [
        expect.objectContaining({ stableName: 'crm-import', id: 'crm1', action: 'differs' }),
        expect.objectContaining({ stableName: 'daily-report', id: 'rep1', action: 'to-publish' }),
      ],
    });
  });

  test('Should refuse a differing workflow and skip an up-to-date one when they are named', () => {
    const plan = decidePublish(REPORT, ['weekly', 'crm-import', 'daily-report']);

    expect(plan).toEqual({
      kind: 'ready',
      workflows: [
        expect.objectContaining({ stableName: 'crm-import', action: 'refused' }),
        expect.objectContaining({ stableName: 'daily-report', action: 'to-publish' }),
        expect.objectContaining({ stableName: 'weekly', action: 'already-published' }),
      ],
    });
  });

  test('Should plan a name once when it is given twice', () => {
    const plan = decidePublish(REPORT, ['daily-report', 'daily-report']);

    expect(plan).toEqual({ kind: 'ready', workflows: [expect.objectContaining({ stableName: 'daily-report', action: 'to-publish' })] });
  });

  test('Should report every unknown name with its reason when a name matches no file, no recorded id or an archived workflow', () => {
    const plan = decidePublish(REPORT, ['daily-report', 'nope', 'invoice-sync', 'old-sync']);

    expect(plan).toEqual({
      kind: 'unknown-names',
      unknown: [
        { name: 'invoice-sync', reason: 'not-deployed' },
        { name: 'nope', reason: 'no-file' },
        { name: 'old-sync', reason: 'archived' },
      ],
    });
  });

  test('Should stop with the error of the report when status stopped', () => {
    const error = { kind: 'key-rejected', call: 'GET /api/v1/workflows/rep1', detail: 'HTTP 401' } as const;

    const plan = decidePublish({ workflows: [], error }, []);

    expect(plan).toEqual({ kind: 'stopped', error });
  });
});

/** A workflow of the plan of publish, by its stable name and action. */
function planned(stableName: string, action: PlannedPublish['action']): PlannedPublish {
  return { stableName: fakeStableName(stableName), path: `workflows/${stableName}.workflow.ts`, name: stableName, id: fakeWorkflowId(`${stableName}-id`), action };
}

/** The result of the smoke test of `stableName`. */
function ran(stableName: string, outcome: SmokeResult['outcome']): SmokeResult {
  const workflow = { stableName: fakeStableName(stableName), path: `workflows/${stableName}.workflow.ts`, name: stableName, differs: false, removal: { status: 'removed' as const }, hookError: null };
  switch (outcome) {
  case 'passed':
    return { ...workflow, outcome, executionId: '1' };
  case 'failed':
    return { ...workflow, outcome, executionId: '1', mismatches: [] };
  case 'timed-out':
    return { ...workflow, outcome, executionId: null, timeoutMs: 1_000, timeoutFrom: 'run' };
  }
}

function report(results: SmokeResult[], error?: SmokeReport['error']): SmokeReport {
  return { results, untested: [], leftovers: { removed: [], failed: [] }, ...(error === undefined ? {} : { error }) };
}

describe('decidePublishSmokes', () => {
  const workflows = [planned('a', 'to-publish'), planned('b', 'to-publish'), planned('c', 'to-publish'), planned('d', 'to-publish'), planned('e', 'differs')];
  const names = (...list: string[]): Set<ReturnType<typeof fakeStableName>> => new Set(list.map(fakeStableName));

  test('Should give each draft to publish its outcome, a timeout as failed, and nothing to the others, when the smoke tests ran', () => {
    const smokes = decidePublishSmokes(workflows, names('a', 'b', 'c'), names(), report([ran('a', 'passed'), ran('b', 'timed-out'), ran('c', 'failed')]));

    expect([...smokes].map(([name, smoke]) => [name, smoke.outcome])).toEqual([['a', 'passed'], ['b', 'failed'], ['c', 'failed'], ['d', 'none']]);
  });

  test('Should give not-run to the planned smoke tests that did not run when a stop came first', () => {
    const smokes = decidePublishSmokes(workflows, names('a', 'b'), names(), report([ran('a', 'failed')], { kind: 'unreachable', call: 'POST /webhook/x', detail: 'unreachable' }));

    expect([...smokes].map(([name, smoke]) => [name, smoke.outcome])).toEqual([['a', 'failed'], ['b', 'not-run'], ['c', 'none'], ['d', 'none']]);
  });

  test('Should give skipped to each draft with a smoke file when the smoke tests are skipped', () => {
    const smokes = decidePublishSmokes(workflows, names(), names('a'), undefined);

    expect([...smokes].map(([name, smoke]) => [name, smoke.outcome])).toEqual([['a', 'skipped'], ['b', 'none'], ['c', 'none'], ['d', 'none']]);
  });
});

describe('isSmokeBlocking', () => {
  test.each<[string, SmokeReport[], boolean]>([
    ['every smoke test passed', [report([ran('a', 'passed')]), report([])], false],
    ['one failed', [report([ran('a', 'passed')]), report([ran('b', 'failed')])], true],
    ['one timed out', [report([ran('a', 'timed-out')])], true],
    ['a call stopped them', [report([], { kind: 'key-rejected', call: 'GET /api/v1/workflows', detail: 'HTTP 401' })], true],
  ])('Should block publish or not when %s', (_case, reports, blocking) => {
    expect(isSmokeBlocking(reports)).toBe(blocking);
  });
});
