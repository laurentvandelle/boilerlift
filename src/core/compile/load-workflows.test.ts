import { describe, expect, test } from 'vitest';
import { baseNameOf, isWorkflowFilePath, loadWorkflows } from '#src/core/compile/load-workflows';
import { fakeLocalWorkflow, fakeNode, fakeWorkflowFile } from '#src/core/compile/workflow.fake';
import { WorkflowFile } from '#src/core/compile/workflow.model';

describe('loadWorkflows', () => {
  test('Should return the workflows sorted by stable name when every file is valid', () => {
    const zeta = fakeLocalWorkflow('zeta', { path: 'workflows/a/zeta.workflow.ts' });
    const alpha = fakeLocalWorkflow('alpha', { path: 'workflows/b/alpha.workflow.ts' });

    const result = loadWorkflows([fakeWorkflowFile(zeta), fakeWorkflowFile(alpha)]);

    expect(result).toEqual({ ok: true, value: [alpha, zeta] });
  });

  test('Should default settings to {} when the export has none', () => {
    const files: WorkflowFile[] = [{ path: 'workflows/plain.workflow.ts', content: { name: 'Plain', nodes: [], connections: {} } }];

    const result = loadWorkflows(files);

    expect(result).toMatchObject({ ok: true, value: [{ stableName: 'plain', settings: {} }] });
  });

  test('Should take the stable name from the base name when the path uses backslashes', () => {
    const workflow = fakeLocalWorkflow('daily', { path: 'workflows\\win\\daily.workflow.ts' });

    const result = loadWorkflows([fakeWorkflowFile(workflow)]);

    expect(result).toEqual({ ok: true, value: [workflow] });
  });

  test('Should accept the file when its stable name is 64 characters long', () => {
    const workflow = fakeLocalWorkflow('a'.repeat(64));

    const result = loadWorkflows([fakeWorkflowFile(workflow)]);

    expect(result).toEqual({ ok: true, value: [workflow] });
  });

  test.each(['Invoice', 'with_underscore', 'a'.repeat(65)])('Should reject the file when its stable name is %s', (name) => {
    const files = [fakeWorkflowFile(fakeLocalWorkflow('valid', { path: `workflows/${name}.workflow.ts` }))];

    const result = loadWorkflows(files);

    expect(result).toMatchObject({ ok: false, error: [{ kind: 'invalid-name', path: `workflows/${name}.workflow.ts` }] });
  });

  test('Should reject the second file and name the first when two files share a stable name across folders and extensions', () => {
    const files = [
      fakeWorkflowFile(fakeLocalWorkflow('sync', { path: 'workflows/crm/sync.workflow.ts' })),
      fakeWorkflowFile(fakeLocalWorkflow('sync', { path: 'workflows/sync.workflow.ts' })),
    ];

    const result = loadWorkflows(files);

    expect(result).toEqual({
      ok: false,
      error: [
        {
          kind: 'duplicate-name',
          path: 'workflows/sync.workflow.ts',
          detail: 'stable name "sync" is also used by workflows/crm/sync.workflow.ts; rename one of the two files',
        },
      ],
    });
  });

  test('Should report the read error when a file cannot be read', () => {
    const files: WorkflowFile[] = [{ path: 'workflows/broken.workflow.ts', error: 'Unexpected token } in JSON' }];

    const result = loadWorkflows(files);

    expect(result).toEqual({
      ok: false,
      error: [{ kind: 'unreadable', path: 'workflows/broken.workflow.ts', detail: 'cannot be read: Unexpected token } in JSON' }],
    });
  });

  test('Should name every missing field when the export lacks them', () => {
    const files: WorkflowFile[] = [{ path: 'workflows/empty.workflow.ts', content: { nodes: {} } }];

    const result = loadWorkflows(files);

    expect(result).toEqual({
      ok: false,
      error: [
        {
          kind: 'invalid-shape',
          path: 'workflows/empty.workflow.ts',
          detail: 'missing or invalid name (a string), nodes (an array), connections (an object)',
        },
      ],
    });
  });

  test('Should reject a .workflow.ts module when it has no default export', () => {
    const files: WorkflowFile[] = [{ path: 'workflows/nothing.workflow.ts', content: undefined }];

    const result = loadWorkflows(files);

    expect(result).toMatchObject({ ok: false, error: [{ kind: 'invalid-shape' }] });
  });

  test('Should keep the nodes and connections as they are when a full n8n export has unknown keys', () => {
    const nodes = [fakeNode(), fakeNode({ id: 'n2', name: 'Done', type: 'n8n-nodes-base.noOp', position: [220, 0], disabled: true })];
    const connections = { Start: { main: [[{ node: 'Done', type: 'main', index: 0 }], null] } };
    const content = { name: 'Full', nodes, connections, id: 'wf1', meta: { instanceId: 'x' }, pinData: {}, versionId: 'v1' };
    const files: WorkflowFile[] = [{ path: 'workflows/full.workflow.ts', content }];

    const result = loadWorkflows(files);

    expect(result).toEqual({
      ok: true,
      value: [{ stableName: 'full', path: 'workflows/full.workflow.ts', name: 'Full', nodes, connections, settings: {}, pinData: {} }],
    });
  });

  test('Should keep the pin data as it is when the export pins items on its nodes', () => {
    const pinData = { Start: [{ json: { id: 1 } }, 'any item'] };
    const files = [fakeWorkflowFile(fakeLocalWorkflow('pinned', { pinData }))];

    const result = loadWorkflows(files);

    expect(result).toMatchObject({ ok: true, value: [{ stableName: 'pinned', pinData }] });
  });

  test('Should leave the pin data out when the export has no pinData key', () => {
    const files = [fakeWorkflowFile(fakeLocalWorkflow('plain'))];

    const result = loadWorkflows(files);

    expect(result.ok && 'pinData' in (result.value[0] ?? {})).toBe(false);
  });

  test('Should reject the file when pinData is not an object', () => {
    const files: WorkflowFile[] = [{ path: 'workflows/pins.workflow.ts', content: { name: 'Pins', nodes: [fakeNode()], connections: {}, pinData: [] } }];

    const result = loadWorkflows(files);

    expect(result).toEqual({
      ok: false,
      error: [{ kind: 'invalid-shape', path: 'workflows/pins.workflow.ts', detail: 'pinData must be an object that maps node names to lists of items' }],
    });
  });

  test('Should name the node when pin data is on a node that does not exist or is not a list', () => {
    const pinData = { Missing: [], Start: { json: {} } };
    const files: WorkflowFile[] = [{ path: 'workflows/pins.workflow.ts', content: { name: 'Pins', nodes: [fakeNode()], connections: {}, pinData } }];

    const result = loadWorkflows(files);

    expect(result).toEqual({
      ok: false,
      error: [
        {
          kind: 'invalid-shape',
          path: 'workflows/pins.workflow.ts',
          detail: 'pin data on "Missing": no node named "Missing"; pin data on "Start" must be a list of items',
        },
      ],
    });
  });

  test('Should name each invalid node by name, or else by index, when nodes lack fields', () => {
    const nodes = [{ ...fakeNode(), typeVersion: undefined, position: [0] }, { ...fakeNode({ type: 'n8n-nodes-base.noOp' }), name: undefined }, 'not a node'];
    const files: WorkflowFile[] = [{ path: 'workflows/nodes.workflow.ts', content: { name: 'Nodes', nodes, connections: {} } }];

    const result = loadWorkflows(files);

    expect(result).toEqual({
      ok: false,
      error: [
        {
          kind: 'invalid-shape',
          path: 'workflows/nodes.workflow.ts',
          detail:
            'node "Start" has a missing or invalid typeVersion (a number), position (two numbers); ' +
            'node at index 1 has a missing or invalid name (a non-empty string); ' +
            'node at index 2 must be an object',
        },
      ],
    });
  });

  test('Should report a duplicate node name once when three nodes share it', () => {
    const files = [fakeWorkflowFile(fakeLocalWorkflow('twice', { nodes: [fakeNode(), fakeNode(), fakeNode()] }))];

    const result = loadWorkflows(files);

    expect(result).toEqual({
      ok: false,
      error: [{ kind: 'invalid-shape', path: 'workflows/twice.workflow.ts', detail: 'node name "Start" is used twice' }],
    });
  });

  test('Should name every bad connection when edges point to missing nodes or are malformed', () => {
    const connections = {
      Start: { main: [[{ node: 'Missing', type: 'main', index: 0 }]] },
      Ghost: { main: [[{ node: 'Start', type: 'main', index: 0 }]] },
      Broken: 'nope',
    };
    const files = [fakeWorkflowFile(fakeLocalWorkflow('edges', { path: 'workflows/edges.workflow.ts', connections }))];

    const result = loadWorkflows(files);

    expect(result).toEqual({
      ok: false,
      error: [
        {
          kind: 'invalid-shape',
          path: 'workflows/edges.workflow.ts',
          detail:
            'connection from "Start" to "Missing": no node named "Missing"; ' +
            'connection from "Ghost": no node named "Ghost"; ' +
            'connection from "Broken": no node named "Broken"; ' +
            'connection from "Broken" must map each output type to lists of { node, type, index }',
        },
      ],
    });
  });
});

describe('isWorkflowFilePath', () => {
  test.each([
    [true, 'workflows/orders.workflow.ts'],
    [false, 'workflows/orders.json'],
    [false, 'workflows/helper.ts'],
    [false, 'workflows/notes.md'],
  ])('Should return %s when the path is %s', (expected, path) => {
    expect(isWorkflowFilePath(path)).toBe(expected);
  });
});

describe('baseNameOf', () => {
  test('Should drop .workflow.ts and the folders when the path names a workflow file', () => {
    expect(baseNameOf('workflows/crm/orders.workflow.ts')).toBe('orders');
  });
});
