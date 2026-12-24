import { describe, expect, test } from 'vitest';
import { fakeLocalWorkflow, fakeNode } from '#src/core/compile/workflow.fake';
import { WorkflowNode } from '#src/core/compile/workflow.model';
import { Result, err, ok } from '#src/core/common/result';
import { communityNodes, decideNodeCheck } from '#src/core/deliver/check-nodes.rules';
import { NodeCheck, NodeStop } from '#src/core/deliver/deploy.model';
import { fakeCommunityPackage, httpError, invalidResponse, unreachable } from '#src/core/n8n/n8n.fake';
import { ApiFailure, N8nCommunityPackage } from '#src/core/n8n/n8n.model';

const CALL = 'GET /api/v1/community-packages';
const PDF = 'n8n-nodes-pdf.pdf';

/** Checks one workflow `a` with one node per override against the installed `packages` of target `prod`. */
function check(nodes: Partial<WorkflowNode>[], packages: N8nCommunityPackage[]): Result<NodeCheck, NodeStop> {
  return decideNodeCheck(communityNodes([fakeLocalWorkflow('a', { nodes: nodes.map(fakeNode) })]), ok({ call: CALL, status: 200, body: packages }), 'prod');
}

/** Checks one community node when the package list fails with `failure`. */
function checkFailed(failure: ApiFailure): Result<NodeCheck, NodeStop> {
  return decideNodeCheck(communityNodes([fakeLocalWorkflow('a', { nodes: [fakeNode({ type: PDF })] })]), err(failure), 'prod');
}

describe('communityNodes', () => {
  test.each(['n8n-nodes-base.set', '@n8n/n8n-nodes-langchain.agent', '@n8n/mcp-registry.notion', 'CUSTOM.myNode', 'noPackage'])(
    'Should leave out the node when its type is %s',
    (type) => {
      expect(communityNodes([fakeLocalWorkflow('a', { nodes: [fakeNode({ type })] })])).toEqual([]);
    },
  );

  test('Should take the package from the type before its last dot when the package is scoped', () => {
    const nodes = communityNodes([fakeLocalWorkflow('a', { nodes: [fakeNode({ name: 'X', type: '@acme/n8n-nodes-x.node', typeVersion: 2, disabled: true })] })]);

    expect(nodes).toEqual([{ workflow: 'a', node: 'X', type: '@acme/n8n-nodes-x.node', typeVersion: 2, packageName: '@acme/n8n-nodes-x', disabled: true }]);
  });

  test('Should list the nodes by stable name when several workflows use some', () => {
    const nodes = [fakeNode({ type: PDF })];

    expect(communityNodes([fakeLocalWorkflow('b', { nodes }), fakeLocalWorkflow('a', { nodes })]).map(({ workflow }) => workflow)).toEqual(['a', 'b']);
  });
});

describe('decideNodeCheck', () => {
  test.each<[string, N8nCommunityPackage[], object]>([
    ['its package is not installed', [], { reason: 'package-not-installed' }],
    ['its package failed to load', [fakeCommunityPackage('n8n-nodes-pdf', { pdf: 2 }, { failedLoading: true })], { reason: 'package-not-loaded' }],
    ['its package does not have it', [fakeCommunityPackage('n8n-nodes-pdf', { other: 2 })], { reason: 'not-in-package' }],
    ['its typeVersion is newer than the latest one', [fakeCommunityPackage('n8n-nodes-pdf', { pdf: 1.1 })], { reason: 'version-too-new', latestVersion: 1.1 }],
  ])('Should stop with the reason of the node when %s', (_case, packages, reason) => {
    const checked = check([{ name: 'Make PDF', type: PDF, typeVersion: 2 }], packages);

    const missing = [{ workflow: 'a', node: 'Make PDF', type: PDF, typeVersion: 2, packageName: 'n8n-nodes-pdf', disabled: false, ...reason }];
    expect(checked).toMatchObject({
      ok: false,
      error: { nodeCheck: { status: 'checked', missing }, error: { kind: 'nodes-missing', detail: '1 community node missing on target prod, from n8n-nodes-pdf', missing } },
    });
  });

  test.each([1, 2])('Should let the deploy go on when the latest version is 2 and the node has typeVersion %s', (typeVersion) => {
    expect(check([{ type: PDF, typeVersion }], [fakeCommunityPackage('n8n-nodes-pdf', { pdf: 2 })])).toEqual(ok({ status: 'checked', missing: [] }));
  });

  test.each(['pdfTool', 'pdfHitlTool'])('Should find the node without its ending when the workflow uses its AI tool variant %s', (name) => {
    expect(check([{ type: `n8n-nodes-pdf.${name}` }], [fakeCommunityPackage('n8n-nodes-pdf', { pdf: 1 })])).toEqual(ok({ status: 'checked', missing: [] }));
  });

  test('Should read the version of the exact type first when the name of a node ends in Tool', () => {
    const checked = check([{ type: 'n8n-nodes-pdf.pdfTool', typeVersion: 2 }], [fakeCommunityPackage('n8n-nodes-pdf', { pdf: 1, pdfTool: 2 })]);

    expect(checked).toEqual(ok({ status: 'checked', missing: [] }));
  });

  test('Should let the deploy go on and keep the missing node when it is disabled', () => {
    expect(check([{ type: PDF, disabled: true }], [])).toMatchObject({ ok: true, value: { status: 'checked', missing: [{ type: PDF, disabled: true }] } });
  });

  test('Should keep the disabled node out of the error when another node stops the target', () => {
    const checked = check([{ name: 'On', type: PDF }, { name: 'Off', type: PDF, disabled: true }], []);

    expect(checked).toMatchObject({ ok: false, error: { nodeCheck: { missing: [{ node: 'On' }, { node: 'Off' }] }, error: { missing: [{ node: 'On' }] } } });
  });

  test.each<[string, ApiFailure]>([
    ['key-rejected', httpError(CALL, 401, 'unauthorized')],
    ['unreachable', unreachable(CALL, 'connection refused')],
  ])('Should stop as %s when the package list fails that way', (kind, failure) => {
    expect(checkFailed(failure)).toMatchObject({ ok: false, error: { error: { kind, call: CALL } } });
  });

  test.each<[string, ApiFailure, string]>([
    ['403', httpError(CALL, 403), 'HTTP 403: the API key lacks the communityPackage:list scope'],
    ['404', httpError(CALL, 404, 'not found'), 'HTTP 404: not found'],
    ['500', httpError(CALL, 500, 'boom'), 'HTTP 500: boom'],
    ['an unreadable body', invalidResponse(CALL), 'unexpected answer (HTTP 200): the body is not JSON'],
  ])('Should let the deploy go on with the nodes not checked when the package list answers %s', (_case, failure, detail) => {
    expect(checkFailed(failure)).toMatchObject({ ok: true, value: { status: 'not-checked', nodes: [{ type: PDF }], cause: { call: CALL, detail } } });
  });
});
