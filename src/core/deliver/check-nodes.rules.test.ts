import { describe, expect, test } from 'vitest';
import { fakeLocalWorkflow, fakeNode } from '#src/core/compile/workflow.fake';
import { WorkflowNode } from '#src/core/compile/workflow.model';
import { Result, err, ok } from '#src/core/common/result';
import { decideMissingNodes, decideNativeNodeCheck, decideNodeCheck, usedNodes } from '#src/core/deliver/check-nodes.rules';
import { MissingNode, NativeNodeCheck, NodeCheck, NodeStop } from '#src/core/deliver/deploy.model';
import { fakeCommunityPackage, httpError, invalidResponse, unreachable } from '#src/core/n8n/n8n.fake';
import { ApiFailure, N8nCommunityPackage } from '#src/core/n8n/n8n.model';
import { fakeNativePackages } from '#src/core/native-nodes/native-nodes.fake';
import { NativeNodesFailure } from '#src/core/native-nodes/native-nodes.model';

const CALL = 'GET /api/v1/community-packages';
const PDF = 'n8n-nodes-pdf.pdf';

/** The community nodes of one workflow `a` with one node per override. */
function community(nodes: Partial<WorkflowNode>[]): ReturnType<typeof usedNodes>['community'] {
  return usedNodes([fakeLocalWorkflow('a', { nodes: nodes.map(fakeNode) })]).community;
}

/** Checks the community nodes of one workflow `a` against the installed `packages` of target `prod`, which has no missing native node. */
function check(nodes: Partial<WorkflowNode>[], packages: N8nCommunityPackage[]): Result<NodeCheck, NodeStop> {
  const checked = decideNodeCheck(community(nodes), ok({ call: CALL, status: 200, body: packages }));
  if (!checked.ok) {
    return checked;
  }
  const decided = decideMissingNodes({ nodeCheck: checked.value, nativeNodeCheck: { status: 'not-needed' } }, 'prod');
  return decided.ok ? ok(decided.value.nodeCheck) : decided;
}

/** Checks one community node when the package list fails with `failure`. */
function checkFailed(failure: ApiFailure): Result<NodeCheck, NodeStop> {
  return decideNodeCheck(community([{ type: PDF }]), err(failure));
}

const SPEC_CALL = 'GET /api/v1/openapi.yml';
const LIST_CALL = 'GET https://cdn.jsdelivr.net/npm/n8n-nodes-base@2.50.20/dist/types/nodes.json';

/** Checks one native node of n8n 2.50.20, whose packages are in `version`, against `known`: full types with their versions. */
function checkNative(node: Partial<WorkflowNode>, known: Record<string, number[]>, version = '2.50.20'): NativeNodeCheck {
  const { native } = usedNodes([fakeLocalWorkflow('a', { nodes: [fakeNode(node)] })]);
  return decideNativeNodeCheck(native, { call: SPEC_CALL, n8nVersion: '2.50.20' }, ok(fakeNativePackages(known, version)));
}

/** The missing nodes of a native check that ran. */
function missingOf(check: NativeNodeCheck): MissingNode[] | undefined {
  return check.status === 'checked' ? check.missing : undefined;
}

describe('usedNodes', () => {
  test.each(['@n8n/mcp-registry.notion', 'CUSTOM.myNode', 'noPackage'])('Should leave out the node when its type is %s', (type) => {
    expect(usedNodes([fakeLocalWorkflow('a', { nodes: [fakeNode({ type })] })])).toEqual({ community: [], native: [] });
  });

  test.each(['n8n-nodes-base.set', '@n8n/n8n-nodes-langchain.agent'])('Should take the node as a native one when its type is %s', (type) => {
    expect(usedNodes([fakeLocalWorkflow('a', { nodes: [fakeNode({ type })] })])).toMatchObject({ community: [], native: [{ type }] });
  });

  test('Should take the package from the type before its last dot when the package is scoped', () => {
    const nodes = community([{ name: 'X', type: '@acme/n8n-nodes-x.node', typeVersion: 2, disabled: true }]);

    expect(nodes).toEqual([{ workflow: 'a', node: 'X', type: '@acme/n8n-nodes-x.node', typeVersion: 2, packageName: '@acme/n8n-nodes-x', disabled: true }]);
  });

  test('Should list the nodes by stable name when several workflows use some', () => {
    const nodes = [fakeNode({ type: PDF })];

    expect(usedNodes([fakeLocalWorkflow('b', { nodes }), fakeLocalWorkflow('a', { nodes })]).community.map(({ workflow }) => workflow)).toEqual(['a', 'b']);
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
    expect(check([{ type: PDF, typeVersion }], [fakeCommunityPackage('n8n-nodes-pdf', { pdf: 2 })])).toEqual(ok({ status: 'checked', call: CALL, missing: [] }));
  });

  test.each(['pdfTool', 'pdfHitlTool'])('Should find the node without its ending when the workflow uses its AI tool variant %s', (name) => {
    expect(check([{ type: `n8n-nodes-pdf.${name}` }], [fakeCommunityPackage('n8n-nodes-pdf', { pdf: 1 })])).toEqual(ok({ status: 'checked', call: CALL, missing: [] }));
  });

  test('Should read the version of the exact type first when the name of a node ends in Tool', () => {
    const checked = check([{ type: 'n8n-nodes-pdf.pdfTool', typeVersion: 2 }], [fakeCommunityPackage('n8n-nodes-pdf', { pdf: 1, pdfTool: 2 })]);

    expect(checked).toEqual(ok({ status: 'checked', call: CALL, missing: [] }));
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

describe('decideNativeNodeCheck', () => {
  test('Should find the type unknown when the n8n version has no such node', () => {
    const checked = checkNative({ name: 'X', type: 'n8n-nodes-base.doesNotExist' }, { 'n8n-nodes-base.set': [1] });

    expect(checked).toEqual({
      status: 'checked',
      call: SPEC_CALL,
      n8nVersion: '2.50.20',
      missing: [{ workflow: 'a', node: 'X', type: 'n8n-nodes-base.doesNotExist', typeVersion: 1, packageName: 'n8n-nodes-base', disabled: false, reason: 'unknown-type', n8nVersion: '2.50.20', listVersion: '2.50.20' }],
    });
  });

  test.each([['too new', 99], ['too old', 1], ['between two known ones', 2.5]])('Should give the versions of the node when its typeVersion is %s', (_case, typeVersion) => {
    const checked = checkNative({ type: 'n8n-nodes-base.set', typeVersion }, { 'n8n-nodes-base.set': [2, 3] });

    expect(missingOf(checked)).toMatchObject([{ reason: 'unknown-version', availableVersions: [2, 3] }]);
  });

  test('Should keep the version of the list when it is another patch than the n8n version', () => {
    const checked = checkNative({ type: 'n8n-nodes-base.nope' }, {}, '2.50.18');

    expect(missingOf(checked)).toMatchObject([{ n8nVersion: '2.50.20', listVersion: '2.50.18' }]);
  });

  test.each(['slackTool', 'slackHitlTool'])('Should find the node without its ending when the workflow uses its AI tool variant %s', (name) => {
    expect(missingOf(checkNative({ type: `n8n-nodes-base.${name}`, typeVersion: 2 }, { 'n8n-nodes-base.slack': [2] }))).toEqual([]);
  });

  test('Should read the versions of the exact type first when the name of a node ends in Tool', () => {
    const known = { '@n8n/n8n-nodes-langchain.agent': [1], '@n8n/n8n-nodes-langchain.agentTool': [3] };

    expect(missingOf(checkNative({ type: '@n8n/n8n-nodes-langchain.agentTool', typeVersion: 3 }, known))).toEqual([]);
  });

  test.each<[string, NativeNodesFailure, string]>([
    ['is unreachable', { kind: 'unreachable', call: LIST_CALL, reason: 'connection refused' }, 'connection refused'],
    ['answers an HTTP error', { kind: 'http-error', call: LIST_CALL, status: 503 }, 'HTTP 503'],
    ['answers another body', { kind: 'invalid-response', call: LIST_CALL, status: 200, detail: 'the body is not JSON' }, 'unexpected answer (HTTP 200): the body is not JSON'],
    ['has no version of the minor', { kind: 'not-published', call: LIST_CALL, packageName: 'n8n-nodes-base', minor: '2.50' }, 'n8n-nodes-base has no published version for n8n 2.50'],
  ])('Should leave the native nodes not checked when their source %s', (_case, failure, detail) => {
    const checked = decideNativeNodeCheck(usedNodes([fakeLocalWorkflow('a')]).native, { call: SPEC_CALL, n8nVersion: '2.50.20' }, err(failure));

    expect(checked).toMatchObject({ status: 'not-checked', n8nVersion: '2.50.20', cause: { call: LIST_CALL, detail } });
  });
});

describe('decideMissingNodes', () => {
  test('Should stop once with the nodes and the hint of each kind when nodes of both kinds are missing', () => {
    const nodeCheck = decideNodeCheck(community([{ type: PDF }]), ok({ call: CALL, status: 200, body: [] }));
    const nativeNodeCheck = checkNative({ type: 'n8n-nodes-base.nope' }, {});

    const decided = nodeCheck.ok ? decideMissingNodes({ nodeCheck: nodeCheck.value, nativeNodeCheck }, 'prod') : nodeCheck;

    expect(decided).toMatchObject({
      ok: false,
      error: {
        error: {
          kind: 'nodes-missing',
          call: `${CALL}, ${SPEC_CALL}`,
          detail: '1 community node missing on target prod, from n8n-nodes-pdf; 1 native node missing on target prod (n8n 2.50.20)',
          hints: [expect.stringContaining('Community nodes'), expect.stringContaining('upgrade n8n')],
          missing: [{ type: PDF }, { type: 'n8n-nodes-base.nope' }],
        },
      },
    });
  });

  test('Should let the deploy go on when the missing native node is disabled', () => {
    const nativeNodeCheck = checkNative({ type: 'n8n-nodes-base.nope', disabled: true }, {});

    expect(decideMissingNodes({ nodeCheck: { status: 'not-needed' }, nativeNodeCheck }, 'prod')).toEqual(ok({ nodeCheck: { status: 'not-needed' }, nativeNodeCheck }));
  });
});
