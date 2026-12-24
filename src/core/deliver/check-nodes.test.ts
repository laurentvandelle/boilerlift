import { describe, expect, test } from 'vitest';
import { fakeLocalWorkflowUsing } from '#src/core/compile/credential.fake';
import { fakeLocalWorkflow, fakeNode } from '#src/core/compile/workflow.fake';
import { LocalWorkflow } from '#src/core/compile/workflow.model';
import { deploy } from '#src/core/deliver/deploy';
import { DeployInput, DeployReport } from '#src/core/deliver/deploy.model';
import { fakeLockWriter, fakeManaged } from '#src/core/lock/lock-file.fake';
import { FakeN8n, fakeCommunityPackage, fakeN8n, httpError } from '#src/core/n8n/n8n.fake';

const LIST_CALL = 'GET /api/v1/community-packages';
const PDF = fakeLocalWorkflow('pdf', { nodes: [fakeNode({ name: 'Make PDF', type: 'n8n-nodes-pdf.pdf' })] });

function run(workflows: LocalWorkflow[], n8n: FakeN8n, options: Partial<DeployInput> = {}): Promise<DeployReport> {
  return deploy({ workflows, target: 'prod', credentials: [], client: n8n.client, managed: fakeManaged(), ...options }, fakeLockWriter().writer);
}

describe('deploy node check', () => {
  test('Should write nothing when a community node is missing on the instance', async () => {
    const n8n = fakeN8n();

    const report = await run([PDF], n8n);

    expect(report).toMatchObject({ results: [], outcome: 'stopped', error: { kind: 'nodes-missing', call: LIST_CALL } });
    expect(n8n.calls.filter((call) => !call.startsWith('GET'))).toEqual([]);
  });

  test('Should deploy when the instance has every community node', async () => {
    const report = await run([PDF], fakeN8n({ communityPackages: [fakeCommunityPackage('n8n-nodes-pdf', { pdf: 1 })] }));

    expect(report).toMatchObject({ outcome: 'completed', results: [{ action: 'created' }], nodeCheck: { status: 'checked', missing: [] } });
  });

  test('Should not read the packages when no workflow uses a community node', async () => {
    const n8n = fakeN8n();

    await run([fakeLocalWorkflow('a')], n8n);

    expect(n8n.calls).not.toContain(LIST_CALL);
  });

  test('Should deploy without reading the packages when the node check is skipped', async () => {
    const n8n = fakeN8n();

    const report = await run([PDF], n8n, { skipNodeCheck: true });

    expect([report.outcome, report.nodeCheck?.status, n8n.calls.includes(LIST_CALL)]).toEqual(['completed', 'skipped', false]);
  });

  test('Should report the missing nodes only when credentials are missing too', async () => {
    const n8n = fakeN8n();

    const report = await run([PDF, fakeLocalWorkflowUsing('mail', ['gmail'])], n8n);

    expect([report.error?.kind, n8n.calls.includes('GET /api/v1/credentials')]).toEqual(['nodes-missing', false]);
  });

  test('Should keep the result of the node check when a missing credential stops the run after it', async () => {
    const n8n = fakeN8n({ failures: [httpError(LIST_CALL, 404)] });

    const report = await run([PDF, fakeLocalWorkflowUsing('mail', ['gmail'])], n8n);

    expect(report).toMatchObject({ error: { kind: 'credentials-missing' }, nodeCheck: { status: 'not-checked' } });
  });

  test('Should stop on the API spec before the packages when the instance cannot save drafts', async () => {
    const n8n = fakeN8n({ spec: '' });

    const report = await run([PDF], n8n);

    expect([report.error?.kind, report.nodeCheck, n8n.calls.includes(LIST_CALL)]).toEqual(['drafts-unsupported', undefined, false]);
  });
});
