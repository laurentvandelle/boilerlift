import { describe, expect, test } from 'vitest';
import { NO_PROGRESS } from '#src/core/common/progress';
import { fakeLocalWorkflowUsing } from '#src/core/compile/credential.fake';
import { fakeLocalWorkflow, fakeNode } from '#src/core/compile/workflow.fake';
import { LocalWorkflow } from '#src/core/compile/workflow.model';
import { deploy } from '#src/core/deliver/deploy';
import { DeployInput, DeployReport } from '#src/core/deliver/deploy.model';
import { fakeLockWriter, fakeManaged } from '#src/core/lock/lock-file.fake';
import { FakeN8n, fakeCommunityPackage, fakeN8n, httpError } from '#src/core/n8n/n8n.fake';
import { fakeNativeNodes } from '#src/core/native-nodes/native-nodes.fake';

const LIST_CALL = 'GET /api/v1/community-packages';
const NO_SUCH_NODE = fakeLocalWorkflow('typo', { nodes: [fakeNode({ name: 'Typo', type: 'n8n-nodes-base.doesNotExist' })] });
const PDF = fakeLocalWorkflow('pdf', { nodes: [fakeNode({ name: 'Make PDF', type: 'n8n-nodes-pdf.pdf' })] });

function run(workflows: LocalWorkflow[], n8n: FakeN8n, options: Partial<DeployInput> = {}): Promise<DeployReport> {
  return deploy({ workflows, target: 'prod', credentials: [], client: n8n.client, nativeNodes: fakeNativeNodes().source, managed: fakeManaged(), progress: NO_PROGRESS, ...options }, fakeLockWriter().writer);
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

  test('Should write nothing when the n8n version of the instance lacks a native node', async () => {
    const n8n = fakeN8n();

    const report = await run([NO_SUCH_NODE], n8n);

    expect(report).toMatchObject({ results: [], outcome: 'stopped', error: { kind: 'nodes-missing', missing: [{ node: 'Typo', reason: 'unknown-type' }] } });
    expect(n8n.calls.filter((call) => !call.startsWith('GET'))).toEqual([]);
  });

  test('Should report the missing nodes of both kinds when a community and a native node are missing', async () => {
    const report = await run([PDF, NO_SUCH_NODE], fakeN8n());

    expect(report.error).toMatchObject({ kind: 'nodes-missing', missing: [{ node: 'Make PDF' }, { node: 'Typo' }] });
  });

  test('Should read the native nodes of the n8n version the API spec gives when a workflow uses one', async () => {
    const native = fakeNativeNodes();

    await run([fakeLocalWorkflow('a')], fakeN8n({ spec: 'x-n8n-version: 3.4.4\npublishIfActive' }), { nativeNodes: native.source });

    expect(native.reads).toEqual(['3.4.4']);
  });

  test('Should deploy with the native nodes not checked when the API spec gives no n8n version', async () => {
    const native = fakeNativeNodes();

    const report = await run([NO_SUCH_NODE], fakeN8n({ spec: 'publishIfActive' }), { nativeNodes: native.source });

    expect(report).toMatchObject({ outcome: 'completed', nativeNodeCheck: { status: 'not-checked', cause: { detail: 'the API spec does not give the n8n version' } } });
    expect(native.reads).toEqual([]);
  });

  test('Should deploy when the native nodes cannot be read', async () => {
    const native = fakeNativeNodes({ failure: { kind: 'unreachable', call: 'GET https://cdn.jsdelivr.net/x', reason: 'connection refused' } });

    const report = await run([NO_SUCH_NODE], fakeN8n(), { nativeNodes: native.source });

    expect(report).toMatchObject({ outcome: 'completed', nativeNodeCheck: { status: 'not-checked' } });
  });

  test('Should still stop on a missing community node when the native nodes cannot be read', async () => {
    const native = fakeNativeNodes({ failure: { kind: 'http-error', call: 'GET https://cdn.jsdelivr.net/x', status: 503 } });

    const report = await run([PDF, fakeLocalWorkflow('a')], fakeN8n(), { nativeNodes: native.source });

    expect(report).toMatchObject({ error: { kind: 'nodes-missing' }, nativeNodeCheck: { status: 'not-checked' } });
  });

  test('Should not read the native nodes when the node check is skipped', async () => {
    const native = fakeNativeNodes();

    const report = await run([NO_SUCH_NODE], fakeN8n(), { nativeNodes: native.source, skipNodeCheck: true });

    expect([report.outcome, report.nativeNodeCheck?.status, native.reads]).toEqual(['completed', 'skipped', []]);
  });
});
