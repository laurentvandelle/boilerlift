import { describe, expect, test } from 'vitest';
import { LocalSmoke, SmokeItem } from '#src/core/compile/smoke.model';
import { fakeLocalWorkflow, fakeNode, fakeStableName } from '#src/core/compile/workflow.fake';
import { isRecord } from '#src/core/common/is-record';
import { err, ok } from '#src/core/common/result';
import { fakeWorkflowId } from '#src/core/n8n/n8n.fake';
import { expect as smokeExpect } from '#src/core/compile/smoke-matchers';
import { buildSmokeTemp, compareOutput, isLeftover, isSmokeConfirmed, isTriggerNode, nodeItems, pairSmokes, readSetup, smokeTempName } from '#src/core/smoke/smoke.rules';

const ORDERS = fakeLocalWorkflow('orders', {
  name: 'Orders',
  nodes: [
    fakeNode({ id: 'a', name: 'Every morning', type: 'n8n-nodes-base.scheduleTrigger', position: [0, 0] }),
    fakeNode({ id: 'b', name: 'On call', type: 'n8n-nodes-base.webhook', position: [0, 200] }),
    fakeNode({ id: 'c', name: 'Get orders', type: 'n8n-nodes-base.httpRequest', position: [200, 0], credentials: { httpHeaderAuth: { id: '1', name: 'Shop' } } }),
    fakeNode({ id: 'd', name: 'Format', type: 'n8n-nodes-base.set', position: [400, 0] }),
    fakeNode({ id: 'e', name: 'Answer', type: 'n8n-nodes-base.respondToWebhook', position: [600, 0] }),
  ],
  connections: {
    'Every morning': { main: [[{ node: 'Get orders', type: 'main', index: 0 }]] },
    'On call': { main: [[{ node: 'Get orders', type: 'main', index: 0 }]] },
    'Get orders': { main: [[{ node: 'Format', type: 'main', index: 0 }]] },
    Format: { main: [[{ node: 'Answer', type: 'main', index: 0 }]] },
  },
  settings: { executionOrder: 'v1', errorWorkflow: 'alerts1', timezone: 'Europe/Paris' },
  pinData: { 'Get orders': [{ json: { id: 9 } }] },
});

function smokeOf(overrides: Partial<LocalSmoke> = {}): LocalSmoke & { input: SmokeItem[] } {
  return {
    stableName: fakeStableName('orders'),
    path: 'workflows/orders.workflow.smoke.ts',
    workflowPath: 'workflows/orders.workflow.ts',
    trigger: 'Every morning',
    input: [{ day: 'monday' }],
    mocks: { 'Get orders': [{ id: 1, total: 30 }] },
    expected: { Format: [{ text: 'Order 1' }] },
    ...overrides,
  };
}

describe('isTriggerNode', () => {
  test('Should take a node as a trigger when its type ends in Trigger, or is a webhook or a cron', () => {
    const types = ['n8n-nodes-base.scheduleTrigger', 'n8n-nodes-base.gmailTrigger', 'n8n-nodes-base.webhook', 'n8n-nodes-base.cron', 'n8n-nodes-base.set'];

    const triggers = types.map((type) => isTriggerNode(fakeNode({ type })));

    expect(triggers).toEqual([true, true, true, true, false]);
  });
});

describe('pairSmokes', () => {
  test('Should pair a smoke file with the workflow file next to it when every node name it uses exists', () => {
    const paired = pairSmokes([ORDERS], [smokeOf()]);

    expect(paired.ok && [...paired.value.keys()]).toEqual(['orders']);
  });

  test('Should report the smoke file when no workflow file is next to it', () => {
    const paired = pairSmokes([ORDERS], [smokeOf({ path: 'workflows/crm/orders.workflow.smoke.ts', workflowPath: 'workflows/crm/orders.workflow.ts' })]);

    expect(paired).toEqual(
      err([
        {
          kind: 'invalid-shape',
          path: 'workflows/crm/orders.workflow.smoke.ts',
          detail: 'no workflow file workflows/crm/orders.workflow.ts next to it; rename or remove the smoke file',
        },
      ]),
    );
  });

  test('Should report every unknown node name and a trigger that is not a trigger node when the smoke file names them', () => {
    const paired = pairSmokes([ORDERS], [smokeOf({ trigger: 'Format', mocks: { Nope: [] }, expected: { Gone: [] } })]);

    expect(paired).toEqual(
      err([
        {
          kind: 'invalid-shape',
          path: 'workflows/orders.workflow.smoke.ts',
          detail:
            'trigger "Format" is not a trigger node (n8n-nodes-base.set); mocks on "Nope": no node named "Nope" in workflows/orders.workflow.ts; expected on "Gone": no node named "Gone" in workflows/orders.workflow.ts',
        },
      ]),
    );
  });

  test('Should report mocks on the trigger when the smoke file gives some', () => {
    const paired = pairSmokes([ORDERS], [smokeOf({ mocks: { 'Every morning': [] } })]);

    expect(!paired.ok && paired.error[0]?.detail).toBe('mocks on "Every morning": it is the trigger, whose output is the input of the smoke file');
  });
});

describe('buildSmokeTemp', () => {
  const temp = buildSmokeTemp(ORDERS, smokeOf(), 'ab12cd34');

  test('Should name the smoke temp workflow after the workflow and the run id when it builds it', () => {
    expect(temp.body.name).toBe('[lift smoke] Orders ab12cd34');
  });

  test('Should start the trigger from a webhook that answers at once when it builds the smoke temp workflow', () => {
    expect([temp.webhookPath, temp.body.nodes[0], temp.body.connections['[lift smoke] webhook']]).toEqual([
      'lift-smoke-ab12cd34',
      {
        name: '[lift smoke] webhook',
        type: 'n8n-nodes-base.webhook',
        typeVersion: 2,
        position: [-220, 0],
        webhookId: 'lift-smoke-ab12cd34',
        parameters: { httpMethod: 'POST', path: 'lift-smoke-ab12cd34', responseMode: 'onReceived', options: {} },
      },
      { main: [[{ node: 'Every morning', type: 'main', index: 0 }]] },
    ]);
  });

  test('Should replace the trigger and the mocked nodes by nodes of the same name that output them when it builds the smoke temp workflow', () => {
    const outputs = temp.body.nodes.filter((node) => isRecord(node) && node.type === 'n8n-nodes-base.code');

    expect(outputs).toEqual([
      { id: 'a', name: 'Every morning', type: 'n8n-nodes-base.code', typeVersion: 2, position: [0, 0], parameters: { mode: 'runOnceForAllItems', jsCode: 'return [{"json":{"day":"monday"}}];' } },
      { id: 'c', name: 'Get orders', type: 'n8n-nodes-base.code', typeVersion: 2, position: [200, 0], parameters: { mode: 'runOnceForAllItems', jsCode: 'return [{"json":{"id":1,"total":30}}];' } },
    ]);
  });

  test('Should remove the other triggers with their connections when it builds the smoke temp workflow', () => {
    expect([temp.body.nodes.map((node) => (isRecord(node) ? node.name : null)), Object.keys(temp.body.connections)]).toEqual([
      ['[lift smoke] webhook', 'Every morning', 'Get orders', 'Format', 'Answer'],
      ['[lift smoke] webhook', 'Every morning', 'Get orders', 'Format'],
    ]);
  });

  test('Should turn a Respond to Webhook node into a node that passes its input on when it builds the smoke temp workflow', () => {
    expect(temp.body.nodes[4]).toEqual({ id: 'e', name: 'Answer', type: 'n8n-nodes-base.noOp', typeVersion: 1, position: [600, 0], parameters: {} });
  });

  test('Should drop the error workflow, save every execution and send no pin data when it builds the settings', () => {
    expect([temp.body.settings, 'pinData' in temp.body]).toEqual([
      { executionOrder: 'v1', timezone: 'Europe/Paris', saveDataSuccessExecution: 'all', saveDataErrorExecution: 'all' },
      false,
    ]);
  });

  test('Should keep the other nodes as the local file has them when it builds the smoke temp workflow', () => {
    expect(temp.body.nodes[3]).toEqual(ORDERS.nodes[3]);
  });
});

describe('compareOutput', () => {
  test('Should find no mismatch when a matcher field matches what the node output', () => {
    const mismatches = compareOutput({ Hello: [{ id: smokeExpect.stringMatching(/^[0-9a-f-]{36}$/) }] }, { Hello: [{ outputs: [[{ id: '5f0c2a1e-9d3b-4c6a-8e7f-1a2b3c4d5e6f' }]], source: [] }] });

    expect(mismatches).toEqual([]);
  });

  test('Should report a matcher field when the node did not output it', () => {
    const mismatches = compareOutput({ Hello: [{ id: smokeExpect.anything() }] }, { Hello: [{ outputs: [[{ message: 'Hello' }]], source: [] }] });

    expect(mismatches).toEqual([{ node: 'Hello', kind: 'value', path: '[0].id', expected: smokeExpect.anything(), received: undefined }]);
  });

  test('Should report a matcher field when the value has another type', () => {
    const mismatches = compareOutput({ Hello: [{ count: smokeExpect.any(Number) }] }, { Hello: [{ outputs: [[{ count: '3' }]], source: [] }] });

    expect(mismatches).toEqual([{ node: 'Hello', kind: 'value', path: '[0].count', expected: smokeExpect.any(Number), received: '3' }]);
  });

  test('Should find no mismatch when every listed field is equal, whatever the other fields', () => {
    const mismatches = compareOutput({ Format: [{ text: 'Order 1', customer: { email: 'a@b.c' } }] }, {
      Format: [{ outputs: [[{ text: 'Order 1', at: '2026-12-17', customer: { email: 'a@b.c', id: 4 } }]], source: [] }],
    });

    expect(mismatches).toEqual([]);
  });

  test('Should report the node when it did not run', () => {
    const mismatches = compareOutput({ Format: [{}] }, {});

    expect(mismatches).toEqual([{ node: 'Format', kind: 'not-run' }]);
  });

  test('Should report the item counts when the node output another number of items over its runs', () => {
    const mismatches = compareOutput({ Format: [{}] }, { Format: [{ outputs: [[{}]], source: [] }, { outputs: [[{}]], source: [] }] });

    expect(mismatches).toEqual([{ node: 'Format', kind: 'count', expected: 1, received: 2 }]);
  });

  test('Should report each listed field at its path, a missing one received as undefined, when it differs', () => {
    const mismatches = compareOutput({ Format: [{ text: 'Order 1', customer: { email: 'a@b.c' }, 'first name': 'Ada' }] }, {
      Format: [{ outputs: [[{ text: '', customer: {} }]], source: [] }],
    });

    expect(mismatches).toEqual([
      { node: 'Format', kind: 'value', path: '[0].text', expected: 'Order 1', received: '' },
      { node: 'Format', kind: 'value', path: '[0].customer.email', expected: 'a@b.c', received: undefined },
      { node: 'Format', kind: 'value', path: '[0]["first name"]', expected: 'Ada', received: undefined },
    ]);
  });

  test('Should compare a list as a whole when the smoke file lists one', () => {
    const mismatches = compareOutput({ Format: [{ tags: ['a', 'b'] }] }, { Format: [{ outputs: [[{ tags: ['a', 'b', 'c'] }]], source: [] }] });

    expect(mismatches).toEqual([{ node: 'Format', kind: 'value', path: '[0].tags', expected: ['a', 'b'], received: ['a', 'b', 'c'] }]);
  });
});

describe('isLeftover', () => {
  const listed = { id: fakeWorkflowId('w9'), tags: [], isArchived: false, versionId: null, activeVersionId: null };
  const created = Date.parse('2026-12-17T10:00:00.000Z');

  test('Should take a smoke temp workflow as a leftover when it is older than the maximum wait', () => {
    const leftover = isLeftover({ ...listed, name: smokeTempName('Orders', 'old'), createdAt: '2026-12-17T10:00:00.000Z' }, created + 301_000, 300_000);

    expect(leftover).toBe(true);
  });

  test('Should leave a smoke temp workflow when it is younger than the maximum wait, as another run may own it', () => {
    const leftover = isLeftover({ ...listed, name: smokeTempName('Orders', 'new'), createdAt: '2026-12-17T10:00:00.000Z' }, created + 60_000, 300_000);

    expect(leftover).toBe(false);
  });

  test('Should leave a workflow when its name does not start with the smoke prefix', () => {
    const leftover = isLeftover({ ...listed, name: 'Orders', createdAt: '2020-01-01T00:00:00.000Z' }, created, 300_000);

    expect(leftover).toBe(false);
  });

  test('Should leave the temporary workflow of a test when it is older than the maximum wait', () => {
    const leftover = isLeftover({ ...listed, name: '[lift test] Orders old expires 2020-01-01T00:00:00.000Z', createdAt: '2020-01-01T00:00:00.000Z' }, created, 300_000);

    expect(leftover).toBe(false);
  });
});

describe('isSmokeConfirmed', () => {
  test('Should run only on y or yes when the person answers', () => {
    const answers = ['y', ' YES ', '', 'n', 'sure', undefined].map(isSmokeConfirmed);

    expect(answers).toEqual([true, true, false, false, false, false]);
  });
});

describe('nodeItems', () => {
  test('Should give each node the output of the run its source names as input, and every output flattened, when it read an execution', () => {
    const nodes = nodeItems({
      Start: [{ outputs: [[{ go: true }]], source: [] }],
      'Is big': [{ outputs: [[{ total: 50 }], [{ total: 5 }]], source: [{ node: 'Start', output: 0, run: 0 }] }],
      Small: [{ outputs: [[{ total: 5, small: true }]], source: [{ node: 'Is big', output: 1, run: 0 }] }],
    });

    expect(nodes).toEqual({
      Start: { input: [], output: [{ go: true }] },
      'Is big': { input: [{ go: true }], output: [{ total: 50 }, { total: 5 }] },
      Small: { input: [{ total: 5 }], output: [{ total: 5, small: true }] },
    });
  });

  test('Should read the input of each run from the run its source names when a node ran twice', () => {
    const nodes = nodeItems({
      Loop: [
        { outputs: [[{ n: 1 }]], source: [] },
        { outputs: [[{ n: 2 }]], source: [] },
      ],
      Log: [
        { outputs: [[{ n: 1 }]], source: [{ node: 'Loop', output: 0, run: 0 }] },
        { outputs: [[{ n: 2 }]], source: [{ node: 'Loop', output: 0, run: 1 }] },
      ],
    });

    expect(nodes['Log']?.input).toEqual([{ n: 1 }, { n: 2 }]);
  });
});

describe('readSetup', () => {
  test('Should give the input and the context when before returns both', () => {
    expect(readSetup({ input: [{ id: 1 }], context: { orderId: 'o-1' } })).toEqual(ok({ input: [{ id: 1 }], context: { orderId: 'o-1' } }));
  });

  test('Should give no input and no context when before returns nothing', () => {
    expect(readSetup(undefined)).toEqual(ok({ context: undefined }));
  });

  test('Should refuse the input when before returns one that is not a list of items', () => {
    expect(readSetup({ input: [1, 2] })).toEqual(err({ kind: 'invalid-input' }));
  });
});
