import { describe, expect, test } from 'vitest';
import { isSmokeFilePath, loadSmokes } from '#src/core/compile/load-smokes';
import { isWorkflowFilePath } from '#src/core/compile/load-workflows';
import { err, ok } from '#src/core/common/result';

const SMOKE = { trigger: 'Start', input: [{ day: 'monday' }], expected: { Format: [{ text: 'ok' }] } };

describe('isSmokeFilePath', () => {
  test('Should take the path as a smoke file, never as a workflow file, when it ends in .workflow.smoke.ts', () => {
    const path = 'workflows/orders.workflow.smoke.ts';

    expect([isSmokeFilePath(path), isWorkflowFilePath(path), isSmokeFilePath('workflows/orders.workflow.ts')]).toEqual([true, false, false]);
  });
});

describe('loadSmokes', () => {
  test('Should load the smoke test and pair it with the workflow file next to it when the file is valid', () => {
    const loaded = loadSmokes([{ path: 'workflows/crm/orders.workflow.smoke.ts', content: SMOKE }]);

    expect(loaded).toEqual(
      ok([
        {
          stableName: 'orders',
          path: 'workflows/crm/orders.workflow.smoke.ts',
          workflowPath: 'workflows/crm/orders.workflow.ts',
          trigger: 'Start',
          input: [{ day: 'monday' }],
          samples: {},
          expected: { Format: [{ text: 'ok' }] },
        },
      ]),
    );
  });

  test('Should report every missing or invalid field when the default export is not a smoke test', () => {
    const loaded = loadSmokes([{ path: 'workflows/orders.workflow.smoke.ts', content: { trigger: '', input: [1], samples: [], expected: { Format: 'ok' } } }]);

    expect(loaded).toEqual(
      err([
        {
          kind: 'invalid-shape',
          path: 'workflows/orders.workflow.smoke.ts',
          detail: 'missing or invalid trigger (a node name), input (a list of items), samples (node names to lists of items, when set), expected (node names to lists of items)',
        },
      ]),
    );
  });

  test('Should keep the timeout of the smoke file in ms when it sets one', () => {
    const loaded = loadSmokes([{ path: 'workflows/orders.workflow.smoke.ts', content: { ...SMOKE, timeout: 1.5 } }]);

    expect(loaded.ok && loaded.value.map(({ timeoutMs }) => timeoutMs)).toEqual([1_500]);
  });

  test.each([0, -3, 'ten', Number.POSITIVE_INFINITY])('Should report the timeout when it is %s, not a number of seconds above 0', (timeout) => {
    const loaded = loadSmokes([{ path: 'workflows/orders.workflow.smoke.ts', content: { ...SMOKE, timeout } }]);

    expect(loaded).toEqual(
      err([{ kind: 'invalid-shape', path: 'workflows/orders.workflow.smoke.ts', detail: 'missing or invalid timeout (a number of seconds above 0, when set)' }]),
    );
  });

  test('Should report the file when it cannot be imported or breaks the stable-name rule', () => {
    const loaded = loadSmokes([
      { path: 'workflows/orders.workflow.smoke.ts', error: 'SyntaxError: boom' },
      { path: 'workflows/Orders.workflow.smoke.ts', content: SMOKE },
    ]);

    expect(!loaded.ok && loaded.error.map(({ kind }) => kind)).toEqual(['unreadable', 'invalid-name']);
  });
});
