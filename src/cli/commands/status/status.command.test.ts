import { describe, expect, test } from 'vitest';
import { CommandContext } from '#src/cli/cli.model';
import {
  FAKE_DEV_URL as DEV_URL,
  FakeLockFile,
  fakeContext,
  fakeCredentialsFolder,
  fakeLockFile,
  fakeSingleTarget,
  fakeTwoTargets,
  fakeProgressOutput,
} from '#src/cli/cli.fake';
import { statusCommand } from '#src/cli/commands/status/status.command';
import { fakeCredentialEntry, fakeLocalWorkflowUsing } from '#src/core/compile/credential.fake';
import { fakeLocalWorkflow, fakeNode, fakeWorkflowFile } from '#src/core/compile/workflow.fake';
import { LocalWorkflow, WorkflowNode } from '#src/core/compile/workflow.model';
import { fakeLockText } from '#src/core/lock/lock-file.fake';
import { FakeN8n, fakeCredential, fakeN8n, fakeN8nByOrigin, fakeN8nWorkflow, httpError, unreachable } from '#src/core/n8n/n8n.fake';
import { runCli } from '#src/cli/run-cli';

const TEXT = { positionals: [], values: {} };
const JSON_INPUT = { positionals: [], values: { json: true } };

const CRM = fakeLocalWorkflow('crm-import', { path: 'workflows/crm-import.workflow.ts', name: 'CRM import' });
const REPORT = fakeLocalWorkflow('daily-report', { path: 'workflows/daily-report.workflow.ts', name: 'Daily report' });
const INVOICE = fakeLocalWorkflow('invoice-sync', { path: 'workflows/invoice-sync.workflow.ts', name: 'Invoice sync' });
const WEEKLY = fakeLocalWorkflow('weekly', { path: 'workflows/weekly.workflow.ts', name: 'Weekly' });
const HAND_MADE = fakeLocalWorkflow('hand-made', { name: 'Hand made' });
const OLD_HAND_MADE = fakeLocalWorkflow('old-hand-made', { name: 'Old hand made' });
const FILES = [CRM, REPORT, INVOICE, WEEKLY].map(fakeWorkflowFile);
const INVOICE_USING = fakeLocalWorkflowUsing('invoice-sync', ['gmail-sales']);

/** The nodes of `workflow` with each `credential()` marker resolved, as deploy writes them to n8n. */
function resolvedNodes(workflow: LocalWorkflow): WorkflowNode[] {
  return workflow.nodes.map((node) => ({ ...node, credentials: { httpHeaderAuth: { id: 'gmail-sales-id', name: 'gmail-sales' } } }));
}

/** CRM differs, REPORT is a draft not yet published, WEEKLY is archived, INVOICE is not recorded; two hand-made workflows, one archived. */
function mixedInstance(): FakeN8n {
  return fakeN8n({
    workflows: [
      fakeN8nWorkflow(CRM, { id: 'crm1', nodes: [fakeNode({ name: 'Changed in n8n' })] }),
      fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' }),
      fakeN8nWorkflow(WEEKLY, { id: 'wk1', isArchived: true }),
      fakeN8nWorkflow(HAND_MADE, { id: 'h1' }),
      fakeN8nWorkflow(OLD_HAND_MADE, { id: 'h2', isArchived: true }),
    ],
  });
}

function mixedLock(): FakeLockFile {
  return fakeLockFile({ text: fakeLockText({ 'crm-import': 'crm1', 'daily-report': 'rep1', weekly: 'wk1' }) });
}

function context(n8n: FakeN8n, overrides: Partial<CommandContext> = {}, lock: FakeLockFile = mixedLock()): CommandContext {
  return fakeContext({
    registry: [statusCommand],
    loadProjectConfig: fakeSingleTarget(),
    loadWorkflowFiles: () => Promise.resolve(FILES),
    fetch: n8n.fetch,
    ...lock.context,
    ...overrides,
  });
}

describe('statusCommand', () => {
  test('Should show each workflow with its state and next step when it runs on the only target', async () => {
    const ctx = context(mixedInstance());

    const result = await statusCommand.run(TEXT, ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: [
        'lift status · dev (https://n8n.example.com)',
        '',
        '~ crm-import    differs from n8n — next deploy overwrites the n8n draft  https://n8n.example.com/workflow/crm1',
        '  → lift deploy',
        '^ daily-report  draft not yet published  https://n8n.example.com/workflow/rep1',
        '  → lift publish daily-report',
        '+ invoice-sync  missing on the instance (workflows/invoice-sync.workflow.ts)',
        '  → lift deploy',
        '↺ weekly        archived in n8n — next deploy restores it  https://n8n.example.com/workflow/wk1',
        '  → lift deploy',
        '· Hand made     not in my project (h1)  https://n8n.example.com/workflow/h1',
        '',
        '1 missing, 1 archived, 1 differ, 1 draft not yet published, 0 up to date, 0 removed, 1 not in my project.',
        '',
      ].join('\n'),
      stderr: '',
    });
  });

  test('Should show a lock entry with no workflow file as removed, with lift clean next, when its file was deleted', async () => {
    const lock = fakeLockFile({ text: fakeLockText({ weekly: 'wk1', 'old-report': 'old1' }) });
    const ctx = context(fakeN8n({ workflows: [fakeN8nWorkflow(WEEKLY, { id: 'wk1' })] }), { loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(WEEKLY)]) }, lock);

    const result = await statusCommand.run({ positionals: [], values: { managed: 'true' } }, ctx);

    expect(result.stdout).toBe(
      [
        'lift status · dev (https://n8n.example.com)',
        '',
        '= weekly      up to date  https://n8n.example.com/workflow/wk1',
        '- old-report  removed from the project — lift clean archives it (old1)',
        '  → lift clean',
        '',
        '0 missing, 0 archived, 0 differ, 0 draft not yet published, 1 up to date, 1 removed, 0 not in my project.',
        '',
      ].join('\n'),
    );
  });

  test('Should give a removed workflow no url in the JSON when its file was deleted', async () => {
    const lock = fakeLockFile({ text: fakeLockText({ weekly: 'wk1', 'old-report': 'old1' }) });
    const ctx = context(fakeN8n({ workflows: [fakeN8nWorkflow(WEEKLY, { id: 'wk1' })] }), { loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(WEEKLY)]) }, lock);

    const result = await statusCommand.run({ positionals: [], values: { managed: 'true', json: true } }, ctx);

    expect(JSON.parse(result.stdout)).toMatchObject({ workflows: [{ state: 'up-to-date' }, { state: 'removed', id: 'old1', url: null }] });
  });

  test('Should build the workflow link without a double slash when the target url ends with a slash', async () => {
    const n8n = fakeN8n({ workflows: [fakeN8nWorkflow(WEEKLY, { id: 'wk1' })] });
    const ctx = context(
      n8n,
      { loadProjectConfig: fakeSingleTarget('https://n8n.example.com/'), loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(WEEKLY)]) },
      fakeLockFile({ text: fakeLockText({ weekly: 'wk1' }) }),
    );

    const result = await statusCommand.run({ positionals: [], values: { managed: 'true' } }, ctx);

    expect(result.stdout).toContain('= weekly  up to date  https://n8n.example.com/workflow/wk1\n');
  });

  test('Should give each workflow its state and the command to run next when --json is given', async () => {
    const ctx = context(mixedInstance());

    const result = await statusCommand.run(JSON_INPUT, ctx);

    expect(JSON.parse(result.stdout)).toMatchObject({
      target: 'dev',
      instance: 'https://n8n.example.com',
      message: null,
      workflows: [
        { state: 'differs', stableName: 'crm-import', path: 'workflows/crm-import.workflow.ts', name: 'CRM import', id: 'crm1', url: 'https://n8n.example.com/workflow/crm1', next: 'lift deploy' },
        { state: 'draft-pending', stableName: 'daily-report', id: 'rep1', url: 'https://n8n.example.com/workflow/rep1', next: 'lift publish daily-report' },
        { state: 'missing', stableName: 'invoice-sync', id: null, url: null, next: 'lift deploy' },
        { state: 'archived', stableName: 'weekly', id: 'wk1', url: 'https://n8n.example.com/workflow/wk1', next: 'lift deploy' },
        { state: 'unmanaged', stableName: null, path: null, name: 'Hand made', id: 'h1', url: 'https://n8n.example.com/workflow/h1', isArchived: false, next: null },
      ],
      error: null,
      exitCode: 0,
    });
  });

  test('Should add --target to the next command when a target is named', async () => {
    const ctx = context(mixedInstance());

    const result = await statusCommand.run({ positionals: [], values: { json: true, target: 'dev' } }, ctx);

    expect(JSON.parse(result.stdout)).toMatchObject({
      workflows: [
        { stableName: 'crm-import', next: 'lift deploy --target dev' },
        { stableName: 'daily-report', next: 'lift publish daily-report --target dev' },
        {},
        {},
        {},
      ],
    });
  });

  test('Should show the up to date workflows with no next step when the published version holds the local file', async () => {
    const n8n = fakeN8n({ workflows: [fakeN8nWorkflow(CRM, { id: 'crm1' })] });
    const ctx = context(n8n, { loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(CRM)]) }, fakeLockFile({ text: fakeLockText({ 'crm-import': 'crm1' }) }));

    const result = await statusCommand.run(TEXT, ctx);

    expect(result.stdout).toBe(
      'lift status · dev (https://n8n.example.com)\n\n= crm-import  up to date  https://n8n.example.com/workflow/crm1\n\n0 missing, 0 archived, 0 differ, 0 draft not yet published, 1 up to date, 0 removed, 0 not in my project.\n',
    );
  });

  test('Should list the archived workflows that are not in the project when --archived is given', async () => {
    const ctx = context(mixedInstance());

    const result = await statusCommand.run({ positionals: [], values: { archived: true } }, ctx);

    expect(result.stdout).toContain('· Old hand made  not in my project (h2, archived)');
  });

  test('Should show only the workflows of the project when --managed=true is given', async () => {
    const n8n = mixedInstance();
    const ctx = context(n8n);

    const result = await statusCommand.run({ positionals: [], values: { managed: 'true' } }, ctx);

    expect(result.stdout).not.toContain('not in my project (');
    expect(n8n.requests.some((request) => request.includes('/api/v1/workflows?'))).toBe(false);
  });

  test('Should show only the workflows that are not in the project when --managed=false is given', async () => {
    const ctx = context(mixedInstance());

    const result = await statusCommand.run({ positionals: [], values: { managed: 'false', json: true } }, ctx);

    expect(JSON.parse(result.stdout)).toMatchObject({ workflows: [{ state: 'unmanaged', id: 'h1' }] });
  });

  test('Should show the empty message and still list the instance workflows when the project has no workflow file', async () => {
    const n8n = fakeN8n({ workflows: [fakeN8nWorkflow(HAND_MADE, { id: 'h1' })] });
    const ctx = context(n8n, { loadWorkflowFiles: () => Promise.resolve([]) }, fakeLockFile());

    const result = await statusCommand.run(TEXT, ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: [
        'lift status · dev (https://n8n.example.com)',
        '',
        '· Hand made  not in my project (h1)  https://n8n.example.com/workflow/h1',
        '',
        'No workflow yet in ./workflows. Add a workflow file there, then run lift deploy.',
        '0 missing, 0 archived, 0 differ, 0 draft not yet published, 0 up to date, 0 removed, 1 not in my project.',
        '',
      ].join('\n'),
      stderr: '',
    });
  });

  test('Should tell the user to run lift ping on the named target and exit 4 when the API key is rejected', async () => {
    const n8n = fakeN8n({ failures: [httpError('GET /api/v1/workflows/crm1', 401)] });
    const ctx = context(n8n);

    const result = await statusCommand.run({ positionals: [], values: { json: true, target: 'dev' } }, ctx);

    expect(result.exitCode).toBe(4);
    expect(JSON.parse(result.stdout)).toMatchObject({
      error: { kind: 'key-rejected', call: 'GET /api/v1/workflows/crm1', detail: 'HTTP 401', next: 'lift ping --target dev' },
      exitCode: 4,
    });
  });

  test('Should show the draft deploy wrote as not yet published when the workflow picks a credential with credential()', async () => {
    const n8n = fakeN8n({
      credentials: [fakeCredential('gmail-sales')],
      workflows: [fakeN8nWorkflow(INVOICE_USING, { id: 'inv1', nodes: resolvedNodes(INVOICE_USING), versionId: 'v2', activeVersionId: 'v1' })],
    });
    const folder = fakeCredentialsFolder({ files: [{ path: 'credentials/dev.ts', content: [fakeCredentialEntry('gmail-sales')] }] });
    const ctx = context(n8n, { ...folder.context, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE_USING)]) }, fakeLockFile({ text: fakeLockText({ 'invoice-sync': 'inv1' }) }));

    const result = await statusCommand.run({ positionals: [], values: { managed: 'true' } }, ctx);

    expect(result.stdout).toContain('^ invoice-sync  draft not yet published  https://n8n.example.com/workflow/inv1\n  → lift publish invoice-sync\n');
  });

  test('Should list each missing credential with the creds sync hint and exit 8 when the target lacks a credential the workflows use', async () => {
    const n8n = fakeN8n({ workflows: [fakeN8nWorkflow(INVOICE_USING, { id: 'inv1' })] });
    const ctx = context(n8n, { loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE_USING)]) }, fakeLockFile({ text: fakeLockText({ 'invoice-sync': 'inv1' }) }));

    const result = await statusCommand.run(TEXT, ctx);

    expect(result).toEqual({
      exitCode: 8,
      stdout: 'lift status · dev (https://n8n.example.com)\n',
      stderr: [
        '✗ GET /api/v1/credentials : 1 credential missing on target dev: gmail-sales',
        '  gmail-sales (httpHeaderAuth)  not in credentials/dev.ts; used by invoice-sync',
        '  → Run lift creds sync --target dev to update credentials/dev.ts, or create the missing credentials in n8n first, then run status again',
        '',
      ].join('\n'),
    });
  });

  test('Should give the credential error with its hint and creds sync as next in the JSON when the target lacks a credential', async () => {
    const n8n = fakeN8n({ workflows: [fakeN8nWorkflow(INVOICE_USING, { id: 'inv1' })] });
    const ctx = context(n8n, { loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE_USING)]) }, fakeLockFile({ text: fakeLockText({ 'invoice-sync': 'inv1' }) }));

    const result = await statusCommand.run(JSON_INPUT, ctx);

    expect(JSON.parse(result.stdout)).toMatchObject({
      exitCode: 8,
      error: { kind: 'credentials-missing', hint: 'Run lift creds sync --target dev to update credentials/dev.ts, or create the missing credentials in n8n first, then run status again', missing: [{ key: 'gmail-sales', reason: 'not-listed' }], next: 'lift creds sync --target dev' },
    });
  });

  test('Should exit 1 when the lock file is invalid', async () => {
    const ctx = context(mixedInstance(), {}, fakeLockFile({ text: '{' }));

    const result = await statusCommand.run(TEXT, ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Invalid boilerlift.lock.json.');
  });

  test('Should exit 1 when a workflow file does not load', async () => {
    const ctx = context(mixedInstance(), { loadWorkflowFiles: () => Promise.resolve([{ path: 'workflows/Bad Name.workflow.ts', content: {} }]) });

    const result = await statusCommand.run(TEXT, ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Invalid workflow files.');
  });

  test('Should change nothing on the instance or in the lock file when it runs', async () => {
    const n8n = mixedInstance();
    const lock = mixedLock();
    const ctx = context(n8n, {}, lock);

    await statusCommand.run(TEXT, ctx);

    expect(n8n.requests.every((request) => request.startsWith('GET '))).toBe(true);
    expect(lock.writes).toEqual([]);
  });

  test('Should show one block per target with --target in each next step when --all is given', async () => {
    const dev = fakeN8n();
    const prod = fakeN8n();
    const ctx = fakeContext({
      registry: [statusCommand],
      loadProjectConfig: fakeTwoTargets(),
      loadWorkflowFiles: (dir) => Promise.resolve(dir === './dev' ? [fakeWorkflowFile(CRM)] : []),
      fetch: fakeN8nByOrigin({ [DEV_URL]: dev, 'https://prod.example.com': prod }),
    });

    const result = await statusCommand.run({ positionals: [], values: { all: true } }, ctx);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('── dev (https://dev.example.com)\nlift status · dev (https://dev.example.com)\n\n+ crm-import');
    expect(result.stdout).toContain('  → lift deploy --target dev');
    expect(result.stdout).toContain('No workflow yet in ./prod. Add a workflow file there, then run lift deploy.');
  });
});

describe('lift status progress', () => {
  test('Should count the drafts it reads, then report the list, when it reads the instance', async () => {
    const progress = fakeProgressOutput();
    const ctx = context(mixedInstance(), { progressOutput: progress.output });

    await statusCommand.run(TEXT, ctx);

    expect(progress.steps()).toEqual([
      'Loading the project',
      'Reading drafts crm-import (1/3)',
      'Reading drafts daily-report (2/3)',
      'Reading drafts weekly (3/3)',
      'Listing workflows',
    ]);
  });
});

// The whole output through runCli: exit code, stdout and stderr, byte for byte.

const REFUSED = 'connect ECONNREFUSED 127.0.0.1:5678';

/** A context of statusCommand on the single target `dev` at https://n8n.example.com, with an empty lock file. */
function runCliContext(overrides: Partial<CommandContext> = {}, lock: FakeLockFile = fakeLockFile()): CommandContext {
  return fakeContext({ registry: [statusCommand], loadProjectConfig: fakeSingleTarget(), ...lock.context, ...overrides });
}

/** An instance that cannot be reached on `call`, the first call of the command. */
function unreachableOn(call: string): FakeN8n {
  return fakeN8n({ failures: [unreachable(call, REFUSED)] });
}

describe('lift status, whole output through runCli', () => {
  test('Should list each workflow with its state when the instance is read', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['status'], runCliContext({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE)]) }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `lift status · dev (https://n8n.example.com)

+ invoice-sync  missing on the instance (workflows/invoice-sync.workflow.ts)
  → lift deploy

1 missing, 0 archived, 0 differ, 0 draft not yet published, 0 up to date, 0 removed, 0 not in my project.
`,
      stderr: '',
    });
  });

  test('Should list each workflow as JSON when the instance is read and --json is given', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['status', '--json'], runCliContext({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE)]) }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `{
  "target": "dev",
  "instance": "https://n8n.example.com",
  "message": null,
  "workflows": [
    {
      "state": "missing",
      "stableName": "invoice-sync",
      "path": "workflows/invoice-sync.workflow.ts",
      "name": "Invoice sync",
      "id": null,
      "url": null,
      "next": "lift deploy"
    }
  ],
  "summary": {
    "missing": 1,
    "archived": 0,
    "differs": 0,
    "draft-pending": 0,
    "up-to-date": 0,
    "removed": 0,
    "unmanaged": 0
  },
  "error": null,
  "exitCode": 0
}
`,
      stderr: '',
    });
  });

  test('Should print the reason when --managed is neither true nor false', async () => {
    const ctx = runCliContext();

    const result = await runCli(['status', '--managed', 'maybe'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: '--managed takes true or false, found "maybe".\n',
    });
  });

  test('Should print the error as JSON when --managed is neither true nor false and --json is given', async () => {
    const ctx = runCliContext();

    const result = await runCli(['status', '--managed', 'maybe', '--json'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: `{
  "error": {
    "kind": "invalid-option",
    "message": "--managed takes true or false, found \\"maybe\\"."
  },
  "exitCode": 1
}
`,
      stderr: '--managed takes true or false, found "maybe".\n',
    });
  });

  test('Should stop with lift ping next when the instance cannot be reached', async () => {
    const n8n = unreachableOn('GET /api/v1/workflows');

    const result = await runCli(['status'], runCliContext({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE)]) }));

    expect(result).toEqual({
      exitCode: 3,
      stdout: 'lift status · dev (https://n8n.example.com)\n',
      stderr: `✗ GET /api/v1/workflows : unreachable: connect ECONNREFUSED 127.0.0.1:5678
  → lift ping
`,
    });
  });

  test('Should print the stop as JSON when the instance cannot be reached and --json is given', async () => {
    const n8n = unreachableOn('GET /api/v1/workflows');

    const result = await runCli(['status', '--json'], runCliContext({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE)]) }));

    expect(result).toEqual({
      exitCode: 3,
      stdout: `{
  "target": "dev",
  "instance": "https://n8n.example.com",
  "message": null,
  "workflows": [],
  "summary": {
    "missing": 0,
    "archived": 0,
    "differs": 0,
    "draft-pending": 0,
    "up-to-date": 0,
    "removed": 0,
    "unmanaged": 0
  },
  "error": {
    "kind": "unreachable",
    "call": "GET /api/v1/workflows",
    "detail": "unreachable: connect ECONNREFUSED 127.0.0.1:5678",
    "next": "lift ping"
  },
  "exitCode": 3
}
`,
      stderr: '',
    });
  });
});
