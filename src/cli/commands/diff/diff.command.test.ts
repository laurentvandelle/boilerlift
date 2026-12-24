import { describe, expect, test } from 'vitest';
import { CommandContext } from '#src/cli/cli.model';
import { FAKE_DEV_URL as DEV_URL, FakeLockFile, fakeContext, fakeCredentialsFolder, fakeLockFile, fakeSingleTarget, fakeTwoTargets, fakeProgressOutput } from '#src/cli/cli.fake';
import { diffCommand } from '#src/cli/commands/diff/diff.command';
import { fakeCredentialEntry } from '#src/core/compile/credential.fake';
import { fakeLocalWorkflow, fakeNode, fakeWorkflowFile } from '#src/core/compile/workflow.fake';
import { fakeLockText } from '#src/core/lock/lock-file.fake';
import { FakeN8n, fakeN8n, fakeN8nByOrigin, fakeN8nWorkflow, unreachable } from '#src/core/n8n/n8n.fake';
import { runCli } from '#src/cli/run-cli';

const TEXT = { positionals: [], values: {} };

const CRM = fakeLocalWorkflow('crm-import', {
  path: 'workflows/crm-import.workflow.ts',
  name: 'CRM import',
  nodes: [fakeNode({ name: 'Fetch', parameters: { url: 'https://api.example.com/v2' } })],
});
const REPORT = fakeLocalWorkflow('daily-report', { path: 'workflows/daily-report.workflow.ts', name: 'Daily report' });
const INVOICE = fakeLocalWorkflow('invoice-sync', { path: 'workflows/invoice-sync.workflow.ts', name: 'Invoice sync' });
const WEEKLY = fakeLocalWorkflow('weekly', { path: 'workflows/weekly.workflow.ts', name: 'Weekly' });
const FILES = [CRM, REPORT, INVOICE, WEEKLY].map(fakeWorkflowFile);

/** CRM's Fetch url was changed in the editor, REPORT is identical, WEEKLY is archived, INVOICE is not recorded. */
function mixedInstance(): FakeN8n {
  return fakeN8n({
    workflows: [
      fakeN8nWorkflow(CRM, { id: 'crm1', name: 'CRM', nodes: [fakeNode({ name: 'Fetch', parameters: { url: 'https://api.example.com/v1' } })] }),
      fakeN8nWorkflow(REPORT, { id: 'rep1' }),
      fakeN8nWorkflow(WEEKLY, { id: 'wk1', isArchived: true }),
    ],
  });
}

function mixedLock(): FakeLockFile {
  return fakeLockFile({ text: fakeLockText({ 'crm-import': 'crm1', 'daily-report': 'rep1', weekly: 'wk1' }) });
}

function context(n8n: FakeN8n, overrides: Partial<CommandContext> = {}, lock: FakeLockFile = mixedLock()): CommandContext {
  return fakeContext({
    registry: [diffCommand],
    loadProjectConfig: fakeSingleTarget(),
    loadWorkflowFiles: () => Promise.resolve(FILES),
    fetch: n8n.fetch,
    ...lock.context,
    ...overrides,
  });
}

describe('diffCommand', () => {
  test('Should show the changes of each workflow that differs or is missing, then the counts, and exit 15 when no name is given', async () => {
    const ctx = context(mixedInstance());

    const result = await diffCommand.run(TEXT, ctx);

    expect(result).toEqual({
      exitCode: 15,
      stdout: [
        'lift diff · dev (https://n8n.example.com)',
        '',
        '~ crm-import    differs from the n8n draft  https://n8n.example.com/workflow/crm1',
        '  name',
        '    - "CRM"',
        '    + "CRM import"',
        '  node Fetch: parameters.url',
        '    - "https://api.example.com/v1"',
        '    + "https://api.example.com/v2"',
        '  published version does not match the file',
        '  → lift deploy',
        '+ invoice-sync  missing on the instance (workflows/invoice-sync.workflow.ts)',
        '  → lift deploy',
        '↺ weekly        differs from the n8n draft  https://n8n.example.com/workflow/wk1',
        '  archived on the instance; lift deploy restores it',
        '  published version does not match the file',
        '  → lift deploy',
        '',
        '1 identical, 2 differ, 1 missing',
        '',
      ].join('\n'),
      stderr: '',
    });
  });

  test('Should show only the summary line and exit 0 when nothing differs', async () => {
    const ctx = context(fakeN8n({ workflows: [fakeN8nWorkflow(REPORT, { id: 'rep1' })] }), { loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(REPORT)]) });

    const result = await diffCommand.run(TEXT, ctx);

    expect(result).toEqual({ exitCode: 0, stdout: 'lift diff · dev (https://n8n.example.com)\n\n1 identical, 0 differ, 0 missing\n', stderr: '' });
  });

  test('Should show the named workflow as identical with the published line and exit 0 when its draft holds the file', async () => {
    const ctx = context(mixedInstance());

    const result = await diffCommand.run({ positionals: ['daily-report'], values: {} }, ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: [
        'lift diff · dev (https://n8n.example.com)',
        '',
        '= daily-report  identical to the n8n draft  https://n8n.example.com/workflow/rep1',
        '  published version matches the file',
        '',
      ].join('\n'),
      stderr: '',
    });
  });

  test('Should diff the workflow the lock file records under the id when an n8n id is given', async () => {
    const ctx = context(mixedInstance());

    const result = await diffCommand.run({ positionals: ['rep1'], values: {} }, ctx);

    expect(result.stdout).toContain('= daily-report  identical to the n8n draft');
  });

  test('Should exit 1 and list the workflows of the target when the name is unknown', async () => {
    const n8n = mixedInstance();

    const result = await diffCommand.run({ positionals: ['nope'], values: {} }, context(n8n));

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: [
        'Unknown workflow "nope" on target dev: no workflow file has that name, and boilerlift.lock.json records no such id for one.',
        '',
        'Workflows of target dev:',
        '  crm-import',
        '  daily-report',
        '  invoice-sync',
        '  weekly',
        '',
      ].join('\n'),
    });
  });

  test('Should exit 1 when more than one name is given', async () => {
    const result = await diffCommand.run({ positionals: ['crm-import', 'weekly'], values: {} }, context(mixedInstance()));

    expect(result).toEqual({ exitCode: 1, stdout: '', stderr: 'lift diff takes at most one workflow name or id, found 2: crm-import, weekly.\n' });
  });

  test('Should show a credential by its key, or by its name and id when the list has none, when a node picks another credential', async () => {
    const local = fakeLocalWorkflow('crm-import', { nodes: [fakeNode({ name: 'Slack', credentials: { slackApi: { id: 'c1', name: 'Bot' } } })] });
    const n8n = fakeN8n({ workflows: [fakeN8nWorkflow(local, { id: 'crm1', nodes: [fakeNode({ name: 'Slack', credentials: { slackApi: { id: 'c9', name: 'Stray' } } })] })] });
    const lists = fakeCredentialsFolder({ files: [{ path: 'credentials/dev.ts', content: [fakeCredentialEntry('Bot', { key: 'bot', id: 'c1', type: 'slackApi' })] }] });
    const ctx = context(n8n, { loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(local)]), ...lists.context });

    const result = await diffCommand.run({ positionals: ['crm-import'], values: {} }, ctx);

    expect(result.stdout).toContain(['  node Slack: credentials.slackApi', '    - "Stray" (id c9)', '    + bot'].join('\n'));
  });

  test('Should change nothing on the instance or in the lock file when it runs', async () => {
    const n8n = mixedInstance();
    const lock = mixedLock();

    await diffCommand.run(TEXT, context(n8n, {}, lock));

    expect([n8n.requests.every((request) => request.startsWith('GET ')), lock.writes]).toEqual([true, []]);
  });

  test('Should show one block per target with --target in each next step when --all is given', async () => {
    const ctx = fakeContext({
      registry: [diffCommand],
      loadProjectConfig: fakeTwoTargets(),
      loadWorkflowFiles: (dir) => Promise.resolve(dir === './dev' ? [fakeWorkflowFile(INVOICE)] : []),
      fetch: fakeN8nByOrigin({ [DEV_URL]: fakeN8n(), 'https://prod.example.com': fakeN8n() }),
    });

    const result = await diffCommand.run({ positionals: [], values: { all: true } }, ctx);

    expect([result.exitCode, result.stdout]).toEqual([15, expect.stringContaining('+ invoice-sync  missing on the instance (workflows/invoice-sync.workflow.ts)\n  → lift deploy --target dev')]);
  });
});

describe('lift diff progress', () => {
  test('Should count the drafts it reads when it compares the workflows', async () => {
    const progress = fakeProgressOutput();
    const ctx = context(mixedInstance(), { progressOutput: progress.output });

    await diffCommand.run(TEXT, ctx);

    expect(progress.steps()).toEqual([
      'Loading the project',
      'Reading drafts crm-import (1/3)',
      'Reading drafts daily-report (2/3)',
      'Reading drafts weekly (3/3)',
    ]);
  });
});

// The whole output through runCli: exit code, stdout and stderr, byte for byte.

const REFUSED = 'connect ECONNREFUSED 127.0.0.1:5678';

describe('lift diff, whole output through runCli', () => {
  test('Should print each workflow and its changes as JSON when --json is given', async () => {
    const result = await runCli(['diff', 'crm-import', '--json'], context(mixedInstance()));

    expect([result.exitCode, JSON.parse(result.stdout), result.stderr]).toEqual([
      15,
      {
        target: 'dev',
        instance: 'https://n8n.example.com',
        workflows: [
          {
            state: 'differs',
            stableName: 'crm-import',
            path: 'workflows/crm-import.workflow.ts',
            name: 'CRM import',
            id: 'crm1',
            url: 'https://n8n.example.com/workflow/crm1',
            archived: false,
            published: false,
            changes: [
              { kind: 'name', change: 'changed', node: null, path: 'name', draft: 'CRM', file: 'CRM import' },
              { kind: 'node', change: 'changed', node: 'Fetch', path: 'parameters.url', draft: 'https://api.example.com/v1', file: 'https://api.example.com/v2' },
            ],
            next: 'lift deploy',
          },
        ],
        summary: { identical: 0, differs: 1, missing: 0 },
        error: null,
        exitCode: 15,
      },
      '',
    ]);
  });

  test('Should tell the user to run lift ping and exit 3 when the instance cannot be reached', async () => {
    const n8n = fakeN8n({ failures: [unreachable('GET /api/v1/workflows/crm1', REFUSED)] });

    const result = await runCli(['diff'], context(n8n));

    expect(result).toEqual({
      exitCode: 3,
      stdout: 'lift diff · dev (https://n8n.example.com)\n',
      stderr: `✗ GET /api/v1/workflows/crm1 : unreachable: ${REFUSED}\n  → lift ping\n`,
    });
  });

  test('Should list every exit code of diff, 15 included, when its help is asked for', async () => {
    const result = await runCli(['diff', '--help'], context(mixedInstance()));

    expect(result.stdout).toContain('15  At least one workflow differs from its n8n draft, or is missing on the instance');
  });
});
