import { describe, expect, test } from 'vitest';
import { N8nExecution } from '#src/core/n8n/n8n.model';
import { fakeOrders } from '#src/core/temporary-test/temporary-test.fake';
import { checkNodes, isExpired, parseOptions, readRun, testTempName } from '#src/core/temporary-test/temporary-test.rules';

const OPTIONS = { trigger: 'New order', input: [{ id: 1 }] };

describe('parseOptions', () => {
  test('Should wait 300 s and mock nothing when only the trigger and input are given', () => {
    const parsed = parseOptions(OPTIONS);

    expect(parsed).toEqual({ ok: true, value: { ...OPTIONS, mocks: {}, timeoutMs: 300_000 } });
  });

  test('Should read the timeout in seconds when one is given', () => {
    const parsed = parseOptions({ ...OPTIONS, timeout: 2.5 });

    expect(parsed.ok && parsed.value.timeoutMs).toBe(2_500);
  });

  test.each([
    ['the options are missing', undefined, 'the second argument must be an object'],
    ['an option is unknown', { ...OPTIONS, mock: {} }, 'unknown option "mock"'],
    ['trigger is missing', { input: [] }, 'trigger must be a node name'],
    ['input is not a list of objects', { ...OPTIONS, input: ['a'] }, 'input must be a list of items'],
    ['a mock is not a list', { ...OPTIONS, mocks: { Format: {} } }, 'mocks must map node names to lists of items'],
    ['target is not a text', { ...OPTIONS, target: 1 }, 'target must be a target name'],
    ['timeout is 0', { ...OPTIONS, timeout: 0 }, 'timeout must be a number of seconds above 0'],
  ])('Should reject the options when %s', (_case, options, problem) => {
    const parsed = parseOptions(options);

    expect(parsed.ok ? undefined : parsed.error.message).toContain(problem);
  });
});

describe('checkNodes', () => {
  test.each([
    ['unknown-node', 'trigger is not a node', { trigger: 'Nope', mocks: {} }],
    ['not-a-trigger', 'trigger is another kind of node', { trigger: 'Format', mocks: {} }],
    ['unknown-node', 'a mock is on no node', { trigger: 'New order', mocks: { Nope: [] } }],
    ['mocked-trigger', 'a mock is on the trigger', { trigger: 'New order', mocks: { 'New order': [] } }],
  ])('Should give %s when %s', (kind, _case, names) => {
    const checked = checkNodes(fakeOrders(), names);

    expect(checked).toMatchObject({ ok: false, error: { kind } });
  });
});

describe('testTempName', () => {
  test('Should carry the prefix, the run id and the expiry when it names a temporary workflow', () => {
    const name = testTempName('Orders', 'run1', Date.UTC(2026, 11, 24, 15, 30));

    expect(name).toBe('[lift test] Orders run1 expires 2026-12-24T15:30:00.000Z');
  });

  test('Should cut the workflow name and keep the expiry when the name would pass the 128 characters of n8n', () => {
    const name = testTempName('x'.repeat(200), 'run1', 0);

    expect([name.length, name.endsWith('x run1 expires 1970-01-01T00:00:00.000Z')]).toEqual([128, true]);
  });
});

describe('isExpired', () => {
  test.each([
    ['its expiry has passed', testTempName('Orders', 'run1', 999), true],
    ['its expiry has not passed', testTempName('Orders', 'run1', 1_001), false],
    ['its name has no expiry', '[lift test] Orders', false],
    ['it is a smoke temp workflow', '[lift smoke] Orders run1 expires 1970-01-01T00:00:00.000Z', false],
  ])('Should tell whether to remove a workflow when %s', (_case, name, expected) => {
    const expired = isExpired({ name }, 1_000);

    expect(expired).toBe(expected);
  });
});

/** An execution of webhook → Start → Send, where Send failed. */
function failedExecution(overrides: Partial<N8nExecution>): N8nExecution {
  return {
    id: '7',
    workflowId: 'w1',
    status: 'error',
    runs: {
      hook: [{ outputs: [[{ body: {} }]], source: [] }],
      Start: [{ outputs: [[{ id: 1 }]], source: [{ node: 'hook', output: 0, run: 0 }] }],
      Send: [{ outputs: [], source: [{ node: 'Start', output: 0, run: 0 }], error: 'no address' }],
    },
    ...overrides,
  };
}

describe('readRun', () => {
  test('Should merge the items of every run and output of a node when it ran several times', () => {
    const run = readRun(
      {
        id: '7',
        workflowId: 'w1',
        status: 'success',
        runs: {
          Start: [{ outputs: [[{ n: 1 }], [{ n: 2 }]], source: [] }],
          Loop: [
            { outputs: [[{ n: 10 }], [{ n: 11 }]], source: [{ node: 'Start', output: 0, run: 0 }] },
            { outputs: [[{ n: 20 }]], source: [{ node: 'Start', output: 1, run: 0 }] },
          ],
        },
      },
      'hook',
    );

    expect(run.nodes.Loop).toEqual({ input: [{ n: 1 }, { n: 2 }], output: [{ n: 10 }, { n: 11 }, { n: 20 }] });
  });

  test('Should leave out the added webhook and give the trigger no input when the run ended', () => {
    const run = readRun(failedExecution({}), 'hook');

    expect(run.nodes).toEqual({ Start: { input: [], output: [{ id: 1 }] }, Send: { input: [{ id: 1 }], output: [] } });
  });

  test('Should name the node of the main error when n8n names one', () => {
    const run = readRun(failedExecution({ error: { message: 'boom', node: 'Start' } }), 'hook');

    expect(run.error).toEqual({ message: 'boom', node: 'Start' });
  });

  test('Should name the node whose last run holds an error when the main error names none', () => {
    const run = readRun(failedExecution({ error: { message: 'boom' } }), 'hook');

    expect(run.error).toEqual({ message: 'boom', node: 'Send' });
  });

  test('Should return a failed run without a node when the execution was canceled and no node holds an error', () => {
    const run = readRun(failedExecution({ status: 'canceled', runs: {} }), 'hook');

    expect(run).toEqual({ status: 'failed', executionId: '7', nodes: {}, error: { message: 'the execution ended with status canceled' } });
  });
});
