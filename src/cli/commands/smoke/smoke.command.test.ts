import { describe, expect, test } from 'vitest';
import { CommandContext } from '#src/cli/cli.model';
import { FAKE_DEV_URL, FAKE_PROD_URL, fakeAnswer, fakeContext, fakeLockFile, fakeProjectConfig, fakeSingleTarget, fakeProgressOutput } from '#src/cli/cli.fake';
import { smokeCommand } from '#src/cli/commands/smoke/smoke.command';
import { runCli } from '#src/cli/run-cli';
import { expect as smokeExpect } from '#src/core/compile/smoke-matchers';
import { fakeSmokeFile } from '#src/core/compile/smoke.fake';
import { SmokeDefinition } from '#src/core/compile/smoke.model';
import { fakeLocalWorkflow, fakeNode, fakeWorkflowFile } from '#src/core/compile/workflow.fake';
import { fakeLockText } from '#src/core/lock/lock-file.fake';
import { FakeN8n, FakeN8nOptions, fakeN8n, fakeN8nByOrigin, fakeN8nWorkflow, unreachable } from '#src/core/n8n/n8n.fake';

/** Smoke tests orders, by the id the default lock file records for it, without asking. */
const YES = { positionals: [], values: { yes: true, id: 'ord1' } };

const ORDERS = fakeLocalWorkflow('orders', {
  path: 'workflows/orders.workflow.ts',
  name: 'Orders',
  nodes: [
    fakeNode({ id: 'a', name: 'Every morning', type: 'n8n-nodes-base.cron' }),
    fakeNode({ id: 'b', name: 'Get mail', type: 'n8n-nodes-base.gmail', position: [200, 0] }),
    fakeNode({ id: 'c', name: 'Format', type: 'n8n-nodes-base.set', position: [400, 0] }),
  ],
  connections: {
    'Every morning': { main: [[{ node: 'Get mail', type: 'main', index: 0 }]] },
    'Get mail': { main: [[{ node: 'Format', type: 'main', index: 0 }]] },
  },
});
const REPORT = fakeLocalWorkflow('report', { path: 'workflows/report.workflow.ts', name: 'Report' });

const SMOKE: SmokeDefinition = {
  trigger: 'Every morning',
  input: [{}],
  mocks: { 'Get mail': [{ subject: 'Order 1' }] },
  expected: { Format: [{ subject: 'Order 1' }] },
};

/** A project with ORDERS (and its smoke file) and REPORT, on target dev of `n8n`, the lock file recording ord1 and rep1 for them. */
function context(n8n: FakeN8n, overrides: Partial<CommandContext> = {}, smoke: SmokeDefinition | Record<string, unknown> = SMOKE): CommandContext {
  return fakeContext({
    registry: [smokeCommand],
    loadProjectConfig: fakeSingleTarget(),
    loadWorkflowFiles: () => Promise.resolve([ORDERS, REPORT].map(fakeWorkflowFile)),
    loadSmokeFiles: () => Promise.resolve([fakeSmokeFile(ORDERS.path, smoke)]),
    fetch: n8n.fetch,
    ...fakeLockFile({ text: fakeLockText({ orders: 'ord1', report: 'rep1' }) }).context,
    ...overrides,
  });
}

function passedOutput(): string {
  return [
    'lift smoke · dev (https://n8n.example.com)',
    '',
    '✓ orders  passed  workflows/orders.workflow.ts  (execution 1)',
    '',
    '1 passed, 0 failed, 0 timed out, 0 not smoke tested',
    '',
  ].join('\n');
}

describe('smokeCommand', () => {
  test('Should report the smoke test as passed, exit 0 and leave no smoke temp workflow when the result of a Cron workflow matches its smoke file', async () => {
    const n8n = fakeN8n();

    const result = await smokeCommand.run(YES, context(n8n));

    expect([result, n8n.workflows]).toEqual([{ exitCode: 0, stdout: passedOutput(), stderr: '' }, []]);
  });

  test('Should show the expected and received values, exit 5, remove the smoke temp workflow and leave the draft unchanged when an expression gives an empty field', async () => {
    const deployed = fakeN8nWorkflow(ORDERS, { id: 'ord1' });
    const n8n = fakeN8n({ workflows: [deployed], execution: { outputs: { Format: [{ subject: '' }] } } });
    const ctx = context(n8n, fakeLockFile({ text: fakeLockText({ orders: 'ord1' }) }).context);

    const result = await smokeCommand.run({ positionals: [], values: { yes: true } }, ctx);

    expect([result, n8n.workflows]).toEqual([
      {
        exitCode: 5,
        stdout: [
          'lift smoke · dev (https://n8n.example.com)',
          '',
          '✗ orders  failed  workflows/orders.workflow.ts  (execution 1)',
          '  node Format: [0].subject',
          '    expected "Order 1"',
          '    received ""',
          '– report  not smoke tested  workflows/report.workflow.ts (no smoke file)',
          '',
          '0 passed, 1 failed, 0 timed out, 1 not smoke tested',
          '',
        ].join('\n'),
        stderr: '',
      },
      [deployed],
    ]);
  });

  test('Should show the matcher as expected and exit 5 when a field does not match it', async () => {
    const n8n = fakeN8n({ execution: { outputs: { Format: [{ subject: 'Order 1' }] } } });

    const result = await smokeCommand.run(YES, context(n8n, {}, { ...SMOKE, expected: { Format: [{ subject: 'Order 1', id: smokeExpect.anything() }] } }));

    expect(result).toEqual({
      exitCode: 5,
      stdout: [
        'lift smoke · dev (https://n8n.example.com)',
        '',
        '✗ orders  failed  workflows/orders.workflow.ts  (execution 1)',
        '  node Format: [0].id',
        '    expected expect.anything()',
        '    received (no value)',
        '',
        '0 passed, 1 failed, 0 timed out, 0 not smoke tested',
        '',
      ].join('\n'),
      stderr: '',
    });
  });

  test('Should send no email and give the next node its mock when the smoke file has a mock for a Gmail node', async () => {
    const n8n = fakeN8n();

    await smokeCommand.run(YES, context(n8n));

    expect([n8n.created[0]?.nodes.some((node) => JSON.stringify(node).includes('gmail')), n8n.executions[0]?.runs['Format']]).toEqual([false, [{ outputs: [[{ subject: 'Order 1' }]], source: [{ node: 'Get mail', output: 0, run: 0 }] }]]);
  });

  test('Should run from the local file and deploy nothing when the workflow was never deployed', async () => {
    const n8n = fakeN8n();
    const lock = fakeLockFile();

    const result = await smokeCommand.run({ positionals: [], values: { yes: true } }, context(n8n, lock.context));

    expect([result.exitCode, lock.writes, n8n.workflows]).toEqual([0, [], []]);
  });

  test('Should say to lift deploy before lift publish when the local file differs from its draft', async () => {
    const n8n = fakeN8n({ workflows: [fakeN8nWorkflow(ORDERS, { id: 'ord1', nodes: [] })] });
    const ctx = context(n8n, fakeLockFile({ text: fakeLockText({ orders: 'ord1' }) }).context);

    const result = await smokeCommand.run(YES, ctx);

    expect(result.stdout).toContain('✓ orders  passed  workflows/orders.workflow.ts  (execution 1)\n  draft differs from the local file: lift deploy before lift publish\n');
  });

  test('Should list what will run, ask [y/N], and run nothing and exit 1 when the answer is Enter', async () => {
    const n8n = fakeN8n();
    const answer = fakeAnswer('');

    const result = await smokeCommand.run({ positionals: [], values: {} }, context(n8n, { isInteractive: true, ask: answer.ask }));

    expect([answer.prompts, result, n8n.calls.filter((call) => !call.startsWith('GET '))]).toEqual([
      [
        [
          'lift smoke runs these workflows on n8n, each as a smoke temp workflow built from its local file:',
          '',
          'dev (https://n8n.example.com)\n– orders  workflows/orders.workflow.ts',
          '',
          'Their nodes run for real, except the nodes with mocks: they can send messages or write data. Run 1 smoke test? [y/N] ',
        ].join('\n'),
      ],
      { exitCode: 1, stdout: '', stderr: 'Nothing ran: the answer was not yes.\n' },
      [],
    ]);
  });

  test('Should run the smoke tests when the answer is yes', async () => {
    const n8n = fakeN8n();

    const result = await smokeCommand.run({ positionals: [], values: { id: 'ord1' } }, context(n8n, { isInteractive: true, ask: fakeAnswer('y').ask }));

    expect(result.exitCode).toBe(0);
  });

  test('Should run nothing, exit 1 and give lift smoke --yes next when there is no terminal to ask', async () => {
    const n8n = fakeN8n();

    const result = await smokeCommand.run({ positionals: [], values: { id: 'ord1' } }, context(n8n));

    expect([result, n8n.calls.filter((call) => !call.startsWith('GET '))]).toEqual([
      {
        exitCode: 1,
        stdout: '',
        stderr: [
          'dev (https://n8n.example.com)',
          '– orders  workflows/orders.workflow.ts',
          '',
          'Nothing ran: lift smoke runs workflows for real and needs a yes, but there is no terminal to ask. Run it again with --yes.',
          '',
          '→ lift smoke --id ord1 --yes',
          '',
        ].join('\n'),
      },
      [],
    ]);
  });

  test('Should list every workflow as not smoke tested, ask nothing and exit 0 when no workflow has a smoke file', async () => {
    const n8n = fakeN8n();

    const result = await smokeCommand.run({ positionals: [], values: {} }, context(n8n, { loadSmokeFiles: () => Promise.resolve([]) }));

    expect([result.exitCode, result.stdout, n8n.calls]).toEqual([
      0,
      [
        'lift smoke · dev (https://n8n.example.com)',
        '',
        '– orders  not smoke tested  workflows/orders.workflow.ts (no smoke file)',
        '– report  not smoke tested  workflows/report.workflow.ts (no smoke file)',
        '',
        '0 passed, 0 failed, 0 timed out, 2 not smoke tested',
        '',
      ].join('\n'),
      [],
    ]);
  });

  test('Should exit 1 before anything runs when the smoke file names a node the workflow does not have', async () => {
    const n8n = fakeN8n();

    const result = await smokeCommand.run(YES, context(n8n, {}, { ...SMOKE, expected: { Nope: [] } }));

    expect([result, n8n.calls]).toEqual([
      {
        exitCode: 1,
        stdout: '',
        stderr: [
          '✗ workflows/orders.workflow.smoke.ts  expected on "Nope": no node named "Nope" in workflows/orders.workflow.ts',
          '',
          'Invalid smoke files. Smoke runs nothing.',
          '',
        ].join('\n'),
      },
      [],
    ]);
  });

  test('Should exit 1 before anything runs and say to rename samples when the smoke file still uses samples', async () => {
    const n8n = fakeN8n();

    const result = await smokeCommand.run({ positionals: [], values: { yes: true } }, context(n8n, {}, { ...SMOKE, samples: {} }));

    expect([result, n8n.calls]).toEqual([
      {
        exitCode: 1,
        stdout: '',
        stderr: [
          '✗ workflows/orders.workflow.smoke.ts  samples is now called mocks: rename samples to mocks',
          '',
          'Invalid smoke files. Smoke runs nothing.',
          '',
        ].join('\n'),
      },
      [],
    ]);
  });

  test('Should exit 1 when the workflow picked by --id has no smoke file', async () => {
    const result = await smokeCommand.run({ positionals: [], values: { yes: true, id: 'rep1' } }, context(fakeN8n()));

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'Workflow report has no smoke file on target dev: write workflows/report.workflow.smoke.ts with defineSmoke.\n',
    });
  });

  test('Should fail the smoke test, exit 5 and remove the smoke temp workflow when the execution does not end within --timeout', async () => {
    const n8n = fakeN8n({ execution: { running: true } });

    const result = await smokeCommand.run({ positionals: [], values: { id: 'ord1', yes: true, timeout: '30' } }, context(n8n));

    expect([result.exitCode, result.stdout.split('\n').slice(2, 4), n8n.workflows]).toEqual([
      5,
      ['✗ orders  timed out after 30 s  workflows/orders.workflow.ts  (execution 1)', '  the execution did not end within 30 s; --timeout <seconds> waits longer'],
      [],
    ]);
  });

  test('Should wait the timeout of the smoke file rather than --timeout, and say so, when the smoke file sets one', async () => {
    const n8n = fakeN8n({ execution: { running: true } });

    const result = await smokeCommand.run({ positionals: [], values: { id: 'ord1', yes: true, timeout: '30' } }, context(n8n, {}, { ...SMOKE, timeout: 2 }));

    expect([result.exitCode, result.stdout.split('\n').slice(2, 4)]).toEqual([
      5,
      ['✗ orders  timed out after 2 s  workflows/orders.workflow.ts  (execution 1)', '  the execution did not end within 2 s; a longer timeout in its smoke file waits longer'],
    ]);
  });

  test('Should warn with the workflow link and keep exit 0 when the smoke temp workflow cannot be removed', async () => {
    const n8n = fakeN8n({ failures: [{ kind: 'http-error', call: 'DELETE /api/v1/workflows/w1', status: 500, message: 'boom' }] });

    const result = await smokeCommand.run(YES, context(n8n));

    expect([result.exitCode, result.stdout.split('\n').slice(3, 7)]).toEqual([
      0,
      [
        '',
        '! orders: the smoke temp workflow could not be removed  https://n8n.example.com/workflow/w1',
        '  DELETE /api/v1/workflows/w1 : HTTP 500: boom',
        '  the next lift smoke removes it',
      ],
    ]);
  });

  test('Should show the after hook error next to the run error and exit 5 when after throws after a failed run', async () => {
    const n8n = fakeN8n({ execution: { errors: { Format: 'Bad request' } } });
    const smoke = { ...SMOKE, after: (): Promise<void> => Promise.reject(new Error('cleanup failed')) };

    const result = await smokeCommand.run(YES, context(n8n, {}, smoke));

    expect(result).toEqual({
      exitCode: 5,
      stdout: [
        'lift smoke · dev (https://n8n.example.com)',
        '',
        '✗ orders  failed  workflows/orders.workflow.ts  (execution 1)',
        '  execution error in node Format: Bad request',
        '  after hook: cleanup failed',
        '',
        '0 passed, 1 failed, 0 timed out, 0 not smoke tested',
        '',
      ].join('\n'),
      stderr: '',
    });
  });

  test('Should give the hook error as JSON, keep error null and exit 5 when before throws', async () => {
    const n8n = fakeN8n();
    const smoke = { ...SMOKE, before: (): never => { throw new Error('no test customer'); } };

    const result = await smokeCommand.run({ positionals: [], values: { id: 'ord1', yes: true, json: true } }, context(n8n, {}, smoke));

    const payload: unknown = JSON.parse(result.stdout);
    expect([result.exitCode, payload]).toEqual([
      5,
      expect.objectContaining({
        workflows: [
          expect.objectContaining({
            outcome: 'failed',
            executionId: null,
            error: null,
            hookError: { hook: 'before', message: 'no test customer' },
            removal: { status: 'not-created' },
          }),
        ],
      }),
    ]);
  });

  test('Should exit 1, run nothing and list the workflows of the target with their ids when --id matches no recorded id', async () => {
    const n8n = fakeN8n();
    const ctx = context(n8n, fakeLockFile({ text: fakeLockText({ orders: 'ord1' }) }).context);

    const result = await smokeCommand.run({ positionals: [], values: { yes: true, id: 'nope' } }, ctx);

    expect([result, n8n.calls]).toEqual([
      {
        exitCode: 1,
        stdout: '',
        stderr: [
          'boilerlift.lock.json records no workflow with id nope for target dev.',
          '',
          'Workflows of target dev:',
          '  orders  ord1',
          '  report  not deployed',
          '',
        ].join('\n'),
      },
      [],
    ]);
  });

  test('Should exit 1 with the unknown id when --id is given a stable name', async () => {
    const result = await smokeCommand.run({ positionals: [], values: { yes: true, id: 'orders' } }, context(fakeN8n()));

    expect([result.exitCode, result.stderr.split('\n')[0]]).toEqual([1, 'boilerlift.lock.json records no workflow with id orders for target dev.']);
  });

  test('Should exit 1 when --timeout is not a whole number of seconds', async () => {
    const result = await smokeCommand.run({ positionals: [], values: { yes: true, timeout: '1.5' } }, context(fakeN8n()));

    expect(result).toEqual({ exitCode: 1, stdout: '', stderr: '--timeout takes a whole number of seconds above 0, found "1.5".\n' });
  });
});

describe('lift smoke progress', () => {
  test('Should report the planning, then one step per smoke test, when it runs them', async () => {
    const progress = fakeProgressOutput();
    const ctx = context(fakeN8n({ workflows: [fakeN8nWorkflow(ORDERS, { id: 'ord1' })] }), { progressOutput: progress.output });

    await smokeCommand.run(YES, ctx);

    expect(progress.steps()).toEqual([
      'Loading the project',
      'Planning smoke tests orders (1/1)',
      'Listing workflows',
      'Smoke testing orders (1/1)',
    ]);
  });

  test('Should count per target and name each one when several targets are selected', async () => {
    const progress = fakeProgressOutput();
    const n8n = fakeN8nByOrigin({ [FAKE_DEV_URL]: fakeN8n(), [FAKE_PROD_URL]: fakeN8n() });
    const targets = {
      dev: { url: FAKE_DEV_URL, apiKey: 'k', workflows: './workflows' },
      prod: { url: FAKE_PROD_URL, apiKey: 'k', workflows: './workflows' },
    };
    const ctx = context(fakeN8n(), { loadProjectConfig: fakeProjectConfig({ targets }), fetch: n8n, progressOutput: progress.output });

    await smokeCommand.run({ positionals: [], values: { yes: true, all: true } }, ctx);

    expect(progress.steps()).toEqual([
      'Loading the project',
      'Planning smoke tests orders on dev (1/1)',
      'Planning smoke tests orders on prod (1/1)',
      'Listing workflows on dev',
      'Smoke testing orders on dev (1/1)',
      'Listing workflows on prod',
      'Smoke testing orders on prod (1/1)',
    ]);
  });
});

describe('lift smoke, whole output through runCli', () => {
  test('Should print the passed smoke test when it is run with --yes', async () => {
    const result = await runCli(['smoke', '--id', 'ord1', '-t', 'dev', '--yes'], context(fakeN8n()));

    expect(result).toEqual({ exitCode: 0, stdout: passedOutput(), stderr: '' });
  });

  test('Should give the result of each smoke tested workflow per target as JSON when --all --json --yes is given on several targets', async () => {
    const dev = fakeN8n();
    const prod = fakeN8n({ execution: { outputs: { Format: [] } } });
    const ctx = context(dev, {
      loadProjectConfig: fakeProjectConfig({
        targets: { dev: { url: FAKE_DEV_URL, apiKey: 'dev-secret', workflows: './workflows' }, prod: { url: FAKE_PROD_URL, apiKey: 'prod-secret', workflows: './workflows' } },
      }),
      fetch: fakeN8nByOrigin({ [FAKE_DEV_URL]: dev, [FAKE_PROD_URL]: prod }),
      loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(ORDERS)]),
    });

    const result = await runCli(['smoke', '--all', '--json', '--yes'], ctx);

    const workflow = { stableName: 'orders', path: 'workflows/orders.workflow.ts', name: 'Orders', executionId: '1', differs: false, note: null, hookError: null };
    const leftovers = { removed: [], failed: [] };
    expect([result.exitCode, JSON.parse(result.stdout), result.stderr]).toEqual([
      5,
      {
        targets: [
          {
            target: 'dev',
            instance: FAKE_DEV_URL,
            workflows: [{ ...workflow, outcome: 'passed', mismatches: [], error: null, removal: { status: 'removed' } }],
            summary: { passed: 1, failed: 0, timedOut: 0, notSmokeTested: 0 },
            leftovers,
            error: null,
            exitCode: 0,
          },
          {
            target: 'prod',
            instance: FAKE_PROD_URL,
            workflows: [
              {
                ...workflow,
                outcome: 'failed',
                mismatches: [{ node: 'Format', kind: 'count', path: null, expected: 1, received: 0 }],
                error: null,
                removal: { status: 'removed' },
              },
            ],
            summary: { passed: 0, failed: 1, timedOut: 0, notSmokeTested: 0 },
            leftovers,
            error: null,
            exitCode: 5,
          },
        ],
        exitCode: 5,
      },
      '',
    ]);
  });

  test('Should tell the user to run lift ping and exit 3 when the instance cannot be reached', async () => {
    const n8n = fakeN8n({ failures: [unreachable('POST /api/v1/workflows', 'connection refused')] } satisfies FakeN8nOptions);

    const result = await runCli(['smoke', '--id', 'ord1', '--yes'], context(n8n));

    expect(result).toEqual({
      exitCode: 3,
      stdout: [
        'lift smoke · dev (https://n8n.example.com)',
        '',
        '✗ orders  failed  workflows/orders.workflow.ts',
        '  POST /api/v1/workflows : unreachable: connection refused',
        '',
        '0 passed, 1 failed, 0 timed out, 0 not smoke tested',
        '',
      ].join('\n'),
      stderr: '✗ POST /api/v1/workflows : unreachable: connection refused\n  → lift ping\n',
    });
  });

  test('Should exit 1 with the reason and the help, and run nothing, when a workflow name is given as a positional', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['smoke', 'orders', '--yes'], context(n8n));

    expect([result.exitCode, result.stdout, result.stderr.split('\n').slice(0, 3), n8n.calls]).toEqual([
      1,
      '',
      ['lift smoke takes no name: use --id <id> to pick one workflow.', '', 'Usage: lift smoke [--target <name> | --all] [--id <id>] [--yes] [--force] [--timeout <seconds>] [--json]'],
      [],
    ]);
  });

  test('Should exit 1 with the reason and the help, and run nothing, when --id is given twice', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['smoke', '--id', 'ord1', '--id=rep1', '--yes', '--json'], context(n8n));

    expect([result.exitCode, result.stdout, result.stderr.split('\n').slice(0, 2), n8n.calls]).toEqual([1, '', ['--id given more than once.', ''], []]);
  });

  test('Should give the unknown id and the workflows of the target with their ids as JSON when --id matches no recorded id', async () => {
    const result = await runCli(['smoke', '--id', 'nope', '--yes', '--json'], context(fakeN8n(), fakeLockFile({ text: fakeLockText({ orders: 'ord1' }) }).context));

    const message = 'boilerlift.lock.json records no workflow with id nope for target dev.';
    expect([result.exitCode, JSON.parse(result.stdout)]).toEqual([
      1,
      {
        target: 'dev',
        instance: 'https://n8n.example.com',
        error: { kind: 'unknown-workflow', message, id: 'nope', available: [{ stableName: 'orders', id: 'ord1' }, { stableName: 'report', id: null }] },
        exitCode: 1,
      },
    ]);
  });

  test('Should list --id when the help of smoke is asked for', async () => {
    const result = await runCli(['smoke', '--help'], context(fakeN8n()));

    expect(result.stdout).toContain('--id <id>');
  });

  test('Should list every exit code of smoke when its help is asked for', async () => {
    const result = await runCli(['smoke', '--help'], context(fakeN8n()));

    expect(result.stdout).toContain(
      [
        'Exit codes:',
        '  0  Every smoke test passed, or there was none to run',
        '  1  Usage error, missing or invalid boilerlift.config.ts or boilerlift.lock.json, unknown target or workflow, missing API key or workflows folder, invalid workflow or smoke files, or no yes: nothing ran',
        '  3  The n8n instance cannot be reached, or a read failed',
        '  4  The API key is rejected',
        '  5  At least one smoke test failed or timed out',
        '  8  Workflows use credentials the target does not provide: nothing ran',
        '  9  Workflows use credential(), and the API key lacks the credential:list scope: nothing ran',
      ].join('\n'),
    );
  });
});
