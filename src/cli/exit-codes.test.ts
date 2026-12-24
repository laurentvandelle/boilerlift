import { describe, expect, test } from 'vitest';
import { apiCallExitCode, checkFailureExitCode, connectionExitCode, deployErrorExitCode, diffExitCode, outcomeExitCode, publishSmokeExitCode, readErrorExitCode, runEndExitCode, smokeExitCode, statusExitCode, syncErrorExitCode, syncExitCode, templateFetchExitCode } from '#src/cli/exit-codes';
import { ApiCallOutcome } from '#src/core/api/api-call.model';
import { TemplateFetchError } from '#src/core/config/config.model';
import { SyncError, SyncReport } from '#src/core/credentials/credentials.model';
import { Check, CheckFailure } from '#src/core/connection/connection.model';
import { DeployError, DeployErrorKind } from '#src/core/deliver/deploy.model';
import { WorkflowDiff } from '#src/core/diff/diff.model';
import { SmokeResult } from '#src/core/smoke/smoke.model';
import { fakeStableName } from '#src/core/compile/workflow.fake';
import { fakeConnectedTarget, fakeN8n, fakeWorkflowId } from '#src/core/n8n/n8n.fake';
import { TargetSmokeBlocked } from '#src/core/publish/publish.model';

function deployError(kind: Exclude<DeployErrorKind, 'credentials-missing' | 'nodes-missing'>): DeployError {
  return { kind, call: 'GET /api/v1/workflows', detail: 'boom', hint: 'fix it' };
}

describe('deployErrorExitCode', () => {
  test.each<[DeployErrorKind, number]>([
    ['unreachable', 3],
    ['key-rejected', 4],
    ['workflow-failed', 5],
    ['drafts-unsupported', 6],
    ['lock-write-failed', 7],
    ['credentials-missing', 8],
    ['credential-scope-missing', 9],
    ['nodes-missing', 16],
  ])('Should exit %s with %s when deploy stops on that error', (kind, exitCode) => {
    expect(deployErrorExitCode(kind)).toBe(exitCode);
  });
});

describe('runEndExitCode', () => {
  test('Should exit 0 when the run completed', () => {
    expect(runEndExitCode({ outcome: 'completed' })).toBe(0);
  });

  test('Should exit 5 when a workflow failed and the run went to the end', () => {
    expect(runEndExitCode({ outcome: 'partial' })).toBe(5);
  });

  test('Should exit with the code of its error when the run stopped', () => {
    expect(runEndExitCode({ outcome: 'stopped', error: deployError('lock-write-failed') })).toBe(7);
  });
});

describe('checkFailureExitCode', () => {
  test.each<[CheckFailure, number]>([
    ['node-too-old', 2],
    ['unreachable', 3],
    ['key-rejected', 4],
  ])('Should exit %s with %s when a ping check fails that way', (failure, exitCode) => {
    expect(checkFailureExitCode(failure)).toBe(exitCode);
  });
});

describe('connectionExitCode', () => {
  test('Should exit 0 when every check passed', () => {
    expect(connectionExitCode({ checks: [{ name: 'node', status: 'ok', detail: '24.1.0' }], warnings: [] })).toBe(0);
  });

  test('Should exit with the code of the failed check when one check failed', () => {
    const checks: Check[] = [
      { name: 'node', status: 'ok', detail: '24.1.0' },
      { name: 'url', status: 'ok', detail: 'reachable' },
      { name: 'apiKey', status: 'failed', detail: 'rejected', hint: 'fix it', failure: 'key-rejected' },
    ];

    expect(connectionExitCode({ checks, warnings: [] })).toBe(4);
  });
});

describe('outcomeExitCode', () => {
  test.each<['completed' | 'partial', number]>([
    ['completed', 0],
    ['partial', 5],
  ])('Should exit %s with %s when the writes went to the end', (outcome, exitCode) => {
    expect(outcomeExitCode(outcome)).toBe(exitCode);
  });
});

describe('readErrorExitCode', () => {
  test.each<['unreachable' | 'key-rejected' | 'read-failed', number]>([
    ['unreachable', 3],
    ['key-rejected', 4],
    ['read-failed', 3],
  ])('Should exit %s with %s when a read stops the command', (kind, exitCode) => {
    expect(readErrorExitCode(kind)).toBe(exitCode);
  });
});

describe('diffExitCode', () => {
  const local = { stableName: fakeStableName('crm'), path: 'workflows/crm.workflow.ts', name: 'CRM' };
  const id = fakeWorkflowId('w1');

  test.each<[string, WorkflowDiff, number]>([
    ['identical', { ...local, state: 'identical', id, published: true }, 0],
    ['differs', { ...local, state: 'differs', id, archived: false, published: false, changes: [] }, 15],
    ['missing', { ...local, state: 'missing' }, 15],
  ])('Should exit with the code of a %s workflow when diff read every workflow', (_state, diff, exitCode) => {
    expect(diffExitCode({ workflows: [diff] })).toBe(exitCode);
  });

  test('Should exit with the code of status when a read stopped the diff', () => {
    expect(diffExitCode({ workflows: [], error: { kind: 'unreachable', call: 'GET /api/v1/workflows/w1', detail: 'unreachable: boom' } })).toBe(3);
  });
});

describe('smokeExitCode', () => {
  const local = { stableName: fakeStableName('crm'), path: 'workflows/crm.workflow.ts', name: 'CRM', differs: false, removal: { status: 'removed' as const }, hookError: null };
  const leftovers = { removed: [], failed: [] };

  test.each<[string, SmokeResult, number]>([
    ['passed', { ...local, outcome: 'passed', executionId: '1' }, 0],
    ['failed', { ...local, outcome: 'failed', executionId: '1', mismatches: [] }, 5],
    ['timed-out', { ...local, outcome: 'timed-out', executionId: null, timeoutMs: 1_000, timeoutFrom: 'run' }, 5],
  ])('Should exit with the code of a %s smoke test when every smoke test ran', (_outcome, result, exitCode) => {
    expect(smokeExitCode({ results: [result], untested: [], leftovers })).toBe(exitCode);
  });

  test('Should exit with the code of the read when a call stopped the target', () => {
    expect(smokeExitCode({ results: [], untested: [], leftovers, error: { kind: 'key-rejected', call: 'GET /api/v1/workflows', detail: 'HTTP 401' } })).toBe(4);
  });
});

describe('publishSmokeExitCode', () => {
  const blocked = (error?: TargetSmokeBlocked['smoke']['error']): TargetSmokeBlocked => ({
    target: fakeConnectedTarget('dev', fakeN8n().client),
    workflows: [],
    smoke: { leftovers: { removed: [], failed: [] }, ...(error === undefined ? {} : { error }) },
  });

  test.each<[string, TargetSmokeBlocked['smoke']['error'], number]>([
    ['a failed smoke test', undefined, 5],
    ['an unreachable instance', { kind: 'unreachable', call: 'POST /api/v1/workflows', detail: 'unreachable: refused' }, 3],
    ['a rejected API key', { kind: 'key-rejected', call: 'POST /api/v1/workflows', detail: 'HTTP 401' }, 4],
    ['a smoke temp workflow not created', { kind: 'read-failed', call: 'POST /api/v1/workflows', detail: 'HTTP 400' }, 3],
  ])('Should exit with the code of %s when the smoke tests blocked publish', (_case, error, exitCode) => {
    expect(publishSmokeExitCode([blocked(), blocked(error)])).toBe(exitCode);
  });
});

describe('statusExitCode', () => {
  test('Should exit 0 when status read everything', () => {
    expect(statusExitCode({ workflows: [] })).toBe(0);
  });

  test('Should exit 4 when a read stopped status on a rejected API key', () => {
    expect(statusExitCode({ workflows: [], error: { kind: 'key-rejected', call: 'GET /api/v1/workflows', detail: 'HTTP 401' } })).toBe(4);
  });
});

describe('syncErrorExitCode', () => {
  test.each<[SyncError['kind'], number]>([
    ['unreachable', 3],
    ['key-rejected', 4],
    ['scope-missing', 9],
    ['write-failed', 10],
  ])('Should exit %s with %s when creds sync fails that way', (kind, exitCode) => {
    expect(syncErrorExitCode(kind)).toBe(exitCode);
  });
});

describe('syncExitCode', () => {
  test('Should exit 0 when the list is written and no key is missing', () => {
    expect(syncExitCode({ status: 'synced', file: 'credentials/dev.ts', credentials: [], missing: [] })).toBe(0);
  });

  test('Should exit 8 when the list is written but workflows use a missing key', () => {
    const report: SyncReport = { status: 'synced', file: 'credentials/dev.ts', credentials: [], missing: [{ key: 'slack', type: 'slackApi', workflows: ['a'] }] };

    expect(syncExitCode(report)).toBe(8);
  });

  test('Should exit with the code of its error when the sync failed', () => {
    const report: SyncReport = { status: 'failed', error: { kind: 'write-failed', path: 'credentials/dev.ts', detail: 'EACCES', hint: 'fix it' } };

    expect(syncExitCode(report)).toBe(10);
  });
});

describe('templateFetchExitCode', () => {
  const url = 'https://github.com/laurentvandelle/boilerlift-template.git';

  test.each<[TemplateFetchError['kind'], TemplateFetchError]>([
    ['git-not-found', { kind: 'git-not-found', url }],
    ['tag-not-found', { kind: 'tag-not-found', url, tag: 'v1.4.2' }],
    ['fetch-failed', { kind: 'fetch-failed', url, tag: 'v1.4.2', reason: 'Could not resolve host: github.com' }],
  ])('Should exit 13 when init cannot fetch the Project template on %s', (_kind, error) => {
    expect(templateFetchExitCode(error)).toBe(13);
  });
});

describe('apiCallExitCode', () => {
  test.each<[ApiCallOutcome, number]>([
    [{ kind: 'answered', call: 'GET /api/v1/tags', status: 200, body: '' }, 0],
    [{ kind: 'unreachable', call: 'GET /api/v1/tags', reason: 'connection refused' }, 3],
    [{ kind: 'key-rejected', call: 'GET /api/v1/tags', status: 401, body: '' }, 4],
    [{ kind: 'http-error', call: 'GET /api/v1/tags', status: 403, body: '' }, 14],
  ])('Should exit with the code of the outcome when an API call ends as %o', (outcome, exitCode) => {
    expect(apiCallExitCode(outcome)).toBe(exitCode);
  });
});
