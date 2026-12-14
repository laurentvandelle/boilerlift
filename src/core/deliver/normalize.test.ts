import { describe, expect, test } from 'vitest';
import { fakeLocalWorkflow, fakeNode } from '#src/core/compile/workflow.fake';
import { isSameContent, workflowChanges } from '#src/core/deliver/normalize';
import { fakeN8nWorkflow } from '#src/core/n8n/n8n.fake';
import { N8nWorkflow } from '#src/core/n8n/n8n.model';

const LOCAL = fakeLocalWorkflow('crm', {
  name: 'CRM',
  nodes: [
    fakeNode({ id: 'l2', name: 'Slack', type: 'slack', credentials: { slackApi: { id: 'dev-1', name: 'Slack bot' } } }),
    fakeNode({ id: 'l1', name: 'Hook', type: 'webhook', webhookId: 'local-hook' }),
  ],
  connections: { Hook: { main: [[{ node: 'Slack', type: 'main', index: 0 }]] } },
});

/** The instance's current draft of LOCAL: other node ids, nodes and keys in another order, and server-only settings. */
function draftOfLocal(overrides: Partial<N8nWorkflow> = {}): N8nWorkflow {
  return fakeN8nWorkflow(LOCAL, {
    nodes: [
      { parameters: {}, webhookId: 'server-hook', type: 'webhook', name: 'Hook', id: 's1', typeVersion: 1, position: [0, 0] },
      {
        name: 'Slack',
        position: [0, 0],
        type: 'slack',
        id: 's2',
        typeVersion: 1,
        parameters: {},
        credentials: { slackApi: { name: 'Slack bot', id: 'dev-1' } },
      },
    ],
    connections: { Hook: { main: [[{ index: 0, type: 'main', node: 'Slack' }]] } },
    settings: { executionOrder: 'v1', redactionPolicy: 'none', saveManualExecutions: true },
    ...overrides,
  });
}

describe('isSameContent', () => {
  test('Should find the same content when the draft differs only in node ids, node and key order and server-only settings', () => {
    const draft = draftOfLocal();

    const same = isSameContent(LOCAL, draft);

    expect(same).toBe(true);
  });

  test.each<[string, Partial<N8nWorkflow>]>([
    ['the name', { name: 'CRM renamed' }],
    ['a setting the file sets', { settings: { executionOrder: 'v0' } }],
    ['the connections', { connections: {} }],
    ['a credential name', { nodes: [{ name: 'Hook', type: 'webhook' }, { name: 'Slack', type: 'slack', credentials: { slackApi: { name: 'Other' } } }] }],
    [
      'a credential id under the same name',
      {
        nodes: [
          { parameters: {}, type: 'webhook', name: 'Hook', typeVersion: 1, position: [0, 0] },
          { parameters: {}, type: 'slack', name: 'Slack', typeVersion: 1, position: [0, 0], credentials: { slackApi: { id: 'new-1', name: 'Slack bot' } } },
        ],
      },
    ],
  ])('Should see a change when the draft differs in %s', (_difference, overrides) => {
    const draft = draftOfLocal(overrides);

    const same = isSameContent(LOCAL, draft);

    expect(same).toBe(false);
  });
});

describe('workflowChanges', () => {
  test('Should find no change when the draft differs only in node ids, node and key order and server-only settings', () => {
    const draft = draftOfLocal();

    const changes = workflowChanges(LOCAL, draft);

    expect(changes).toEqual([]);
  });

  test('Should give one change per changed leaf of a node, by JSON path, with the draft and file values when a parameter changed', () => {
    const local = fakeLocalWorkflow('crm', { nodes: [fakeNode({ name: 'Fetch', parameters: { options: { url: 'https://a', timeout: 5 } } })] });
    const draft = fakeN8nWorkflow(local, { nodes: [fakeNode({ name: 'Fetch', parameters: { options: { url: 'https://b', timeout: 5 } } })] });

    const changes = workflowChanges(local, draft);

    expect(changes).toEqual([{ kind: 'node', node: 'Fetch', path: 'parameters.options.url', change: 'changed', draft: 'https://b', file: 'https://a' }]);
  });

  test('Should show a removed node and an added node when a node was renamed in the editor', () => {
    const local = fakeLocalWorkflow('crm', { nodes: [fakeNode({ name: 'Start' })] });
    const draft = fakeN8nWorkflow(local, { nodes: [fakeNode({ name: 'Begin' })] });

    const changes = workflowChanges(local, draft);

    expect(changes.map(({ node, change, path }) => [node, change, path])).toEqual([
      ['Begin', 'removed', ''],
      ['Start', 'added', ''],
    ]);
  });

  test('Should compare an array index by index when its length is the same', () => {
    const local = fakeLocalWorkflow('crm', { nodes: [fakeNode({ position: [10, 20] })] });
    const draft = fakeN8nWorkflow(local, { nodes: [fakeNode({ position: [10, 30] })] });

    const changes = workflowChanges(local, draft);

    expect(changes).toEqual([{ kind: 'node', node: 'Start', path: 'position.1', change: 'changed', draft: 30, file: 20 }]);
  });

  test('Should show an array whole when its length changed', () => {
    const local = fakeLocalWorkflow('crm', { nodes: [fakeNode({ parameters: { tags: ['a', 'b'] } })] });
    const draft = fakeN8nWorkflow(local, { nodes: [fakeNode({ parameters: { tags: ['a'] } })] });

    const changes = workflowChanges(local, draft);

    expect(changes).toEqual([{ kind: 'node', node: 'Start', path: 'parameters.tags', change: 'changed', draft: ['a'], file: ['a', 'b'] }]);
  });

  test('Should give a credential change by type when a node picks another credential', () => {
    const local = fakeLocalWorkflow('crm', { nodes: [fakeNode({ credentials: { slackApi: { id: 'c1', name: 'Bot' } } })] });
    const draft = fakeN8nWorkflow(local, { nodes: [fakeNode({ credentials: { slackApi: { id: 'c2', name: 'Other' } } })] });

    const changes = workflowChanges(local, draft);

    expect(changes).toEqual([
      { kind: 'credential', node: 'Start', path: 'credentials.slackApi', change: 'changed', draft: { id: 'c2', name: 'Other' }, file: { id: 'c1', name: 'Bot' } },
    ]);
  });

  test('Should give the source node of a connection change when the connections differ', () => {
    const draft = draftOfLocal({ connections: { Hook: { main: [[{ node: 'Other', type: 'main', index: 0 }]] } } });

    const changes = workflowChanges(LOCAL, draft);

    expect(changes).toEqual([{ kind: 'connection', node: 'Hook', path: 'Hook.main.0.0.node', change: 'changed', draft: 'Other', file: 'Slack' }]);
  });

  test('Should compare only the settings the file sets when the draft has server defaults', () => {
    const local = fakeLocalWorkflow('crm', { settings: { executionOrder: 'v1' } });
    const draft = fakeN8nWorkflow(local, { settings: { executionOrder: 'v0', saveManualExecutions: true } });

    const changes = workflowChanges(local, draft);

    expect(changes).toEqual([{ kind: 'settings', node: null, path: 'executionOrder', change: 'changed', draft: 'v0', file: 'v1' }]);
  });

  test('Should show no pin data change when the file has no pinData key', () => {
    const local = fakeLocalWorkflow('crm');
    const draft = fakeN8nWorkflow(local, { pinData: { Start: [{ json: { a: 1 } }] } });

    const changes = workflowChanges(local, draft);

    expect(changes).toEqual([]);
  });

  test('Should see an empty pinData and a draft with no pins as the same when the file has pinData {}', () => {
    const local = fakeLocalWorkflow('crm', { pinData: {} });
    const draft = fakeN8nWorkflow(fakeLocalWorkflow('crm'));

    const changes = workflowChanges(local, draft);

    expect(changes).toEqual([]);
  });

  test('Should show the pins of a node as changed when the file pins other items', () => {
    const local = fakeLocalWorkflow('crm', { pinData: { Start: [{ json: { a: 2 } }] } });
    const draft = fakeN8nWorkflow(local, { pinData: { Start: [{ json: { a: 1 } }] } });

    const changes = workflowChanges(local, draft);

    expect(changes).toEqual([{ kind: 'pinData', node: 'Start', path: 'Start.0.json.a', change: 'changed', draft: 1, file: 2 }]);
  });

  test('Should order the changes name, nodes by name, connections, then settings when several parts differ', () => {
    const local = fakeLocalWorkflow('crm', { name: 'New', nodes: [fakeNode({ name: 'B', typeVersion: 2 }), fakeNode({ name: 'A', typeVersion: 2 })], settings: { timezone: 'UTC' } });
    const draft = fakeN8nWorkflow(local, {
      name: 'Old',
      nodes: [fakeNode({ name: 'A', typeVersion: 1 }), fakeNode({ name: 'B', typeVersion: 1 })],
      connections: { A: { main: [] } },
      settings: { timezone: 'Europe/Paris' },
    });

    const changes = workflowChanges(local, draft);

    expect(changes.map(({ kind, node }) => [kind, node])).toEqual([
      ['name', null],
      ['node', 'A'],
      ['node', 'B'],
      ['connection', 'A'],
      ['settings', null],
    ]);
  });
});
