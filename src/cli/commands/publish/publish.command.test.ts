import { describe, expect, test } from 'vitest';
import { CommandContext, CommandInput } from '#src/cli/cli.model';
import { FAKE_DEV_URL, FAKE_PROD_URL, FakeLockFile, fakeAnswer, fakeContext, fakeCredentialsFolder, fakeLockFile, fakeSingleTarget, fakeTwoTargets } from '#src/cli/cli.fake';
import { publishCommand } from '#src/cli/commands/publish/publish.command';
import { fakeCredentialEntry, fakeLocalWorkflowUsing } from '#src/core/compile/credential.fake';
import { fakeLocalWorkflow, fakeNode, fakeWorkflowFile } from '#src/core/compile/workflow.fake';
import { LocalWorkflow, WorkflowNode } from '#src/core/compile/workflow.model';
import { fakeLockText } from '#src/core/lock/lock-file.fake';
import { FakeN8n, fakeCredential, fakeN8n, fakeN8nByOrigin, fakeN8nWorkflow, httpError, unreachable } from '#src/core/n8n/n8n.fake';
import { runCli } from '#src/cli/run-cli';

const TEXT: CommandInput = { positionals: [], values: {} };
const YES: CommandInput = { positionals: [], values: { yes: true } };

const CRM = fakeLocalWorkflow('crm-import', { path: 'workflows/crm-import.workflow.ts', name: 'CRM import' });
const REPORT = fakeLocalWorkflow('daily-report', { path: 'workflows/daily-report.workflow.ts', name: 'Daily report' });
const WEEKLY = fakeLocalWorkflow('weekly', { path: 'workflows/weekly.workflow.ts', name: 'Weekly' });
const NEW = fakeLocalWorkflow('invoice-sync', { path: 'workflows/invoice-sync.workflow.ts', name: 'Invoice sync' });
const FILES = [CRM, REPORT, WEEKLY, NEW].map(fakeWorkflowFile);
const INVOICE_USING = fakeLocalWorkflowUsing('invoice-sync', ['gmail-sales']);

/** The nodes of `workflow` with each `credential()` marker resolved, as deploy writes them to n8n. */
function resolvedNodes(workflow: LocalWorkflow): WorkflowNode[] {
  return workflow.nodes.map((node) => ({ ...node, credentials: { httpHeaderAuth: { id: 'gmail-sales-id', name: 'gmail-sales' } } }));
}

/** CRM differs, REPORT is a draft not yet published, WEEKLY is up to date, NEW is not deployed. */
function instance(): FakeN8n {
  return fakeN8n({
    workflows: [
      fakeN8nWorkflow(CRM, { id: 'crm1', nodes: [fakeNode({ name: 'Changed in n8n' })] }),
      fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' }),
      fakeN8nWorkflow(WEEKLY, { id: 'wk1' }),
    ],
  });
}

function context(n8n: FakeN8n, overrides: Partial<CommandContext> = {}): CommandContext {
  return fakeContext({
    registry: [publishCommand],
    loadProjectConfig: fakeSingleTarget(),
    loadWorkflowFiles: () => Promise.resolve(FILES),
    fetch: n8n.fetch,
    ...fakeLockFile({ text: fakeLockText({ 'crm-import': 'crm1', 'daily-report': 'rep1', weekly: 'wk1' }) }).context,
    ...overrides,
  });
}

function published(n8n: FakeN8n): string[] {
  return n8n.calls.filter((call) => call.endsWith('/activate'));
}

describe('publishCommand', () => {
  test('Should list the drafts waiting and ask before publishing when no name is given', async () => {
    const n8n = instance();
    const stdin = fakeAnswer('y');

    const result = await publishCommand.run(TEXT, context(n8n, { ask: stdin.ask }));

    expect(stdin.prompts).toEqual([
      [
        'lift publish · dev (https://n8n.example.com)',
        '',
        '✗ crm-import    differs from n8n, not published',
        '  → lift deploy  first',
        '^ daily-report  draft not yet published, will be published',
        '',
        'Publish 1 workflow? [Y/n] ',
      ].join('\n'),
    ]);
    expect(result).toEqual({
      exitCode: 0,
      stdout: [
        'lift publish · dev (https://n8n.example.com)',
        '',
        '✗ crm-import    not published  differs from n8n: the local file and the n8n draft differ  https://n8n.example.com/workflow/crm1',
        '  → Run lift deploy first (it replaces any change made in the n8n editor), then lift publish crm-import',
        '^ daily-report  published  https://n8n.example.com/workflow/rep1 (the workflow now runs this version)',
        '',
        '1 published, 1 to deploy first, 0 failed.',
        '',
      ].join('\n'),
      stderr: '',
    });
    expect(n8n.workflows.find(({ id }) => id === 'rep1')).toMatchObject({ activeVersionId: 'v2' });
  });

  test('Should colour the question like the result when colour is on', async () => {
    const n8n = instance();
    const stdin = fakeAnswer('n');

    await publishCommand.run(TEXT, context(n8n, { ask: stdin.ask, color: true }));

    expect(stdin.prompts[0]).toContain('\u001b[31m✗\u001b[39m crm-import    differs from n8n, not published\n  \u001b[36m→ lift deploy\u001b[39m  first\n');
  });

  test('Should publish when the answer is empty (Enter)', async () => {
    const n8n = instance();

    const result = await publishCommand.run(TEXT, context(n8n, { ask: fakeAnswer('').ask }));

    expect(result.exitCode).toBe(0);
    expect(published(n8n)).toEqual(['POST /api/v1/workflows/rep1/activate']);
  });

  test('Should publish nothing and exit 1 with "Nothing published." when the answer is not yes', async () => {
    const n8n = instance();

    const result = await publishCommand.run(TEXT, context(n8n, { ask: fakeAnswer('n').ask }));

    expect(result).toEqual({ exitCode: 1, stdout: '', stderr: 'Nothing published.\n' });
    expect(published(n8n)).toEqual([]);
  });

  test('Should publish nothing and exit 1 when stdin closes before an answer', async () => {
    const n8n = instance();

    const result = await publishCommand.run(TEXT, context(n8n, { ask: fakeAnswer(undefined).ask }));

    expect(result.exitCode).toBe(1);
    expect(published(n8n)).toEqual([]);
  });

  test('Should publish without asking when --yes or --force is given', async () => {
    const n8n = instance();

    const result = await publishCommand.run({ positionals: [], values: { force: true } }, context(n8n));

    expect(result.exitCode).toBe(0);
    expect(published(n8n)).toEqual(['POST /api/v1/workflows/rep1/activate']);
  });

  test('Should count the workflows that differ from n8n and exit 0 when every one differs and no name is given', async () => {
    const n8n = fakeN8n({ workflows: [fakeN8nWorkflow(CRM, { id: 'crm1', nodes: [fakeNode({ name: 'Changed in n8n' })] }), fakeN8nWorkflow(WEEKLY, { id: 'wk1' })] });

    const result = await publishCommand.run(TEXT, context(n8n));

    expect(result).toEqual({
      exitCode: 0,
      stdout: [
        'lift publish · dev (https://n8n.example.com)',
        '',
        '✗ crm-import  not published  differs from n8n: the local file and the n8n draft differ  https://n8n.example.com/workflow/crm1',
        '  → Run lift deploy first (it replaces any change made in the n8n editor), then lift publish crm-import',
        '',
        'Nothing published: 1 workflow differs from n8n.',
        '',
      ].join('\n'),
      stderr: '',
    });
    expect(published(n8n)).toEqual([]);
  });

  test('Should count the workflows in the plural when several differ from n8n and no name is given', async () => {
    const changed = { nodes: [fakeNode({ name: 'Changed in n8n' })] };
    const n8n = fakeN8n({ workflows: [fakeN8nWorkflow(CRM, { id: 'crm1', ...changed }), fakeN8nWorkflow(REPORT, { id: 'rep1', ...changed })] });

    const result = await publishCommand.run(TEXT, context(n8n));

    expect(result.stdout).toContain('\nNothing published: 2 workflows differ from n8n.\n');
  });

  test('Should publish the draft deploy wrote when the workflow picks a credential with credential()', async () => {
    const n8n = fakeN8n({
      credentials: [fakeCredential('gmail-sales')],
      workflows: [fakeN8nWorkflow(INVOICE_USING, { id: 'inv1', nodes: resolvedNodes(INVOICE_USING), versionId: 'v2', activeVersionId: 'v1' })],
    });
    const folder = fakeCredentialsFolder({ files: [{ path: 'credentials/dev.ts', content: [fakeCredentialEntry('gmail-sales')] }] });
    const ctx = context(n8n, { ...folder.context, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE_USING)]), ...fakeLockFile({ text: fakeLockText({ 'invoice-sync': 'inv1' }) }).context });

    const result = await publishCommand.run(YES, ctx);

    expect([result.exitCode, published(n8n)]).toEqual([0, ['POST /api/v1/workflows/inv1/activate']]);
  });

  test('Should publish nothing and exit 8 with the creds sync hint when the target lacks a credential the workflows use', async () => {
    const n8n = fakeN8n({ workflows: [fakeN8nWorkflow(INVOICE_USING, { id: 'inv1', versionId: 'v2', activeVersionId: 'v1' })] });
    const ctx = context(n8n, { loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE_USING)]), ...fakeLockFile({ text: fakeLockText({ 'invoice-sync': 'inv1' }) }).context });

    const result = await publishCommand.run(YES, ctx);

    expect(result).toEqual({
      exitCode: 8,
      stdout: '',
      stderr: [
        '✗ GET /api/v1/credentials : 1 credential missing on target dev: gmail-sales',
        '  gmail-sales (httpHeaderAuth)  not in credentials/dev.ts; used by invoice-sync',
        '  → Run lift creds sync --target dev to update credentials/dev.ts, or create the missing credentials in n8n first, then run publish again',
        '',
        'Nothing was published.',
        '',
      ].join('\n'),
    });
    expect(published(n8n)).toEqual([]);
  });

  test('Should report an up-to-date named workflow as already published and exit 0 when it is the only one named', async () => {
    const n8n = instance();

    const result = await publishCommand.run({ positionals: ['weekly'], values: {} }, context(n8n));

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('= weekly  already published  the published version holds the local file');
    expect(published(n8n)).toEqual([]);
  });

  test('Should refuse the differing workflow, publish the others and exit 5 when a named workflow differs from n8n', async () => {
    const n8n = instance();

    const result = await publishCommand.run({ positionals: ['crm-import', 'daily-report'], values: { yes: true } }, context(n8n));

    expect(result.exitCode).toBe(5);
    expect(result.stdout).toContain(
      '✗ crm-import    not published  differs from n8n: the local file and the n8n draft differ  https://n8n.example.com/workflow/crm1\n' +
        '  → Run lift deploy first (it replaces any change made in the n8n editor), then lift publish crm-import\n',
    );
    expect(result.stderr).toBe('Not published: crm-import.\n\n→ lift publish  once the step under each line is done\n');
    expect(published(n8n)).toEqual(['POST /api/v1/workflows/rep1/activate']);
  });

  test('Should publish nothing, ask nothing and exit 1 when a name is unknown', async () => {
    const n8n = instance();

    const result = await publishCommand.run({ positionals: ['daily-report', 'invoice-sync', 'nope'], values: {} }, context(n8n));

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: [
        '✗ invoice-sync  not deployed to this instance: boilerlift.lock.json records no id for it, or n8n no longer has that id',
        '  → lift deploy',
        '✗ nope          no workflow file with this name in ./workflows',
        '  → lift status',
        '',
        'Unknown workflow names. Nothing was published.',
        '',
      ].join('\n'),
    });
    expect(published(n8n)).toEqual([]);
  });

  test('Should give each result and its next command in the JSON when --json is given', async () => {
    const n8n = instance();

    const result = await publishCommand.run({ positionals: ['crm-import', 'daily-report'], values: { yes: true, json: true } }, context(n8n));

    expect(JSON.parse(result.stdout)).toEqual({
      target: 'dev',
      instance: 'https://n8n.example.com',
      message: null,
      results: [
        { stableName: 'crm-import', path: 'workflows/crm-import.workflow.ts', name: 'CRM import', id: 'crm1', url: 'https://n8n.example.com/workflow/crm1', action: 'refused', next: 'lift deploy' },
        { stableName: 'daily-report', path: 'workflows/daily-report.workflow.ts', name: 'Daily report', id: 'rep1', url: 'https://n8n.example.com/workflow/rep1', action: 'published', next: null },
      ],
      summary: { published: 1, alreadyPublished: 0, refused: 1, differs: 0, failed: 0 },
      exitCode: 5,
    });
  });

  test('Should keep publishing the others and exit 5 when n8n refuses to publish one workflow', async () => {
    const other = fakeLocalWorkflow('other', { path: 'workflows/other.workflow.ts' });
    const n8n = fakeN8n({
      workflows: [
        fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' }),
        fakeN8nWorkflow(other, { id: 'oth1', versionId: 'v2', activeVersionId: null }),
      ],
      failures: [httpError('POST /api/v1/workflows/oth1/activate', 400, 'Workflow has no node to start the workflow')],
    });
    const ctx = context(n8n, {
      loadWorkflowFiles: () => Promise.resolve([REPORT, other].map(fakeWorkflowFile)),
      ...fakeLockFile({ text: fakeLockText({ 'daily-report': 'rep1', other: 'oth1' }) }).context,
    });

    const result = await publishCommand.run(YES, ctx);

    expect(result.exitCode).toBe(5);
    expect(result.stdout).toContain(
      '✗ other         failed\n' +
        '  POST /api/v1/workflows/oth1/activate : HTTP 400: Workflow has no node to start the workflow\n' +
        '  → Fix the workflow file, run lift deploy, then lift publish other\n',
    );
    expect(n8n.workflows.find(({ id }) => id === 'rep1')).toMatchObject({ activeVersionId: 'v2' });
  });

  test('Should give a failed workflow no url in the JSON when n8n refuses to publish it', async () => {
    const n8n = fakeN8n({
      workflows: [fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' })],
      failures: [httpError('POST /api/v1/workflows/rep1/activate', 400, 'Workflow has no node to start the workflow')],
    });
    const ctx = context(n8n, { loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(REPORT)]) });

    const result = await publishCommand.run({ positionals: [], values: { yes: true, json: true } }, ctx);

    expect(JSON.parse(result.stdout)).toMatchObject({ results: [{ stableName: 'daily-report', action: 'failed', url: null }] });
  });

  test('Should indent each line of a multi-line n8n message under the result, above the step, when n8n refuses to publish', async () => {
    const message = 'Cannot publish workflow: 1 node have configuration issues:\n\nNode "Webhook":\n  - Missing required credential: httpHeaderAuth';
    const n8n = fakeN8n({
      workflows: [fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' })],
      failures: [httpError('POST /api/v1/workflows/rep1/activate', 400, message)],
    });

    const result = await publishCommand.run(YES, context(n8n, { loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(REPORT)]) }));

    expect(result.stdout).toContain(
      [
        '✗ daily-report  failed',
        '  POST /api/v1/workflows/rep1/activate : HTTP 400: Cannot publish workflow: 1 node have configuration issues:',
        '  Node "Webhook":',
        '    - Missing required credential: httpHeaderAuth',
        '  → Fix the workflow file, run lift deploy, then lift publish daily-report',
        '',
        '0 published, 1 failed.',
        '',
      ].join('\n'),
    );
  });

  test('Should point to the workflow file and lift deploy, and exit 5, when n8n refuses to publish a named workflow', async () => {
    const n8n = refusingReport(400);

    const result = await publishCommand.run({ positionals: ['daily-report'], values: { yes: true } }, refusingContext(n8n));

    expect(result.exitCode).toBe(5);
    expect(result.stdout).toContain('  → Fix the workflow file, run lift deploy, then lift publish daily-report\n');
  });

  test('Should carry --target in both commands of the step when n8n refuses to publish on a target named on the command line', async () => {
    const n8n = refusingReport(400);

    const result = await publishCommand.run({ positionals: ['daily-report'], values: { target: 'dev', yes: true } }, refusingContext(n8n));

    expect(result.stdout).toContain('  → Fix the workflow file, run lift deploy --target dev, then lift publish daily-report --target dev\n');
  });

  test('Should give lift deploy as next in the JSON when n8n refuses to publish a named workflow', async () => {
    const n8n = refusingReport(400);

    const result = await publishCommand.run({ positionals: ['daily-report'], values: { yes: true, json: true } }, refusingContext(n8n));

    expect(JSON.parse(result.stdout)).toMatchObject({ results: [{ stableName: 'daily-report', action: 'failed', next: 'lift deploy' }] });
  });

  test('Should give lift deploy --target as next in the JSON when n8n refuses to publish on a target named on the command line', async () => {
    const n8n = refusingReport(400);

    const result = await publishCommand.run({ positionals: ['daily-report'], values: { target: 'dev', yes: true, json: true } }, refusingContext(n8n));

    expect(JSON.parse(result.stdout)).toMatchObject({ results: [{ stableName: 'daily-report', action: 'failed', next: 'lift deploy --target dev' }] });
  });

  test('Should point to the workflow file and lift deploy when n8n fails to publish with a server error', async () => {
    const n8n = refusingReport(500);

    const result = await publishCommand.run({ positionals: ['daily-report'], values: { yes: true } }, refusingContext(n8n));

    expect(result.stdout).toContain('  → Fix the workflow file, run lift deploy, then lift publish daily-report\n');
  });

  test('Should keep the deploy-first step when a named workflow differs from n8n', async () => {
    const n8n = instance();

    const result = await publishCommand.run({ positionals: ['crm-import'], values: { yes: true } }, context(n8n));

    expect(result.stdout).toContain('  → Run lift deploy first (it replaces any change made in the n8n editor), then lift publish crm-import\n');
  });
});

/** daily-report waits to be published, and n8n answers its publish with the HTTP error `status`. */
function refusingReport(status: number): FakeN8n {
  return fakeN8n({
    workflows: [fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' })],
    failures: [httpError('POST /api/v1/workflows/rep1/activate', status, 'Workflow has no node to start the workflow')],
  });
}

function refusingContext(n8n: FakeN8n): CommandContext {
  return context(n8n, { loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(REPORT)]) });
}

describe('publishCommand targets', () => {
  function twoTargets(dev: FakeN8n, prod: FakeN8n, overrides: Partial<CommandContext> = {}): CommandContext {
    const lock = {
      version: 1,
      instances: { [FAKE_DEV_URL]: { 'daily-report': { n8nId: 'rep1' } }, [FAKE_PROD_URL]: { 'daily-report': { n8nId: 'rep2' } } },
    };
    return context(dev, {
      loadProjectConfig: fakeTwoTargets(),
      fetch: fakeN8nByOrigin({ [FAKE_DEV_URL]: dev, [FAKE_PROD_URL]: prod }),
      loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(REPORT)]),
      ...fakeLockFile({ text: `${JSON.stringify(lock, null, 2)}\n` }).context,
      ...overrides,
    });
  }

  test('Should ask once with one listing grouped by target, then publish on each target, when --all is given', async () => {
    const dev = fakeN8n({ workflows: [fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' })] });
    const prod = fakeN8n({ workflows: [fakeN8nWorkflow(REPORT, { id: 'rep2', versionId: 'v2', activeVersionId: 'v1' })] });
    const stdin = fakeAnswer('yes');

    const result = await publishCommand.run({ positionals: [], values: { all: true } }, twoTargets(dev, prod, { ask: stdin.ask }));

    expect(stdin.prompts).toEqual([
      [
        `lift publish · dev (${FAKE_DEV_URL})`,
        '',
        '^ daily-report  draft not yet published, will be published',
        '',
        `lift publish · prod (${FAKE_PROD_URL})`,
        '',
        '^ daily-report  draft not yet published, will be published',
        '',
        'Publish 2 workflows on 2 targets? [Y/n] ',
      ].join('\n'),
    ]);
    expect(result.exitCode).toBe(0);
    expect([published(dev), published(prod)]).toEqual([['POST /api/v1/workflows/rep1/activate'], ['POST /api/v1/workflows/rep2/activate']]);
  });

  test('Should publish nothing on any target when a name is unknown on one of them', async () => {
    const dev = fakeN8n({ workflows: [fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' })] });
    const prod = fakeN8n();

    const result = await publishCommand.run({ positionals: ['daily-report'], values: { all: true, yes: true } }, twoTargets(dev, prod));

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain('Nothing published: another target has a problem.');
    expect(result.stderr).toContain('  → lift deploy --target prod');
    expect([published(dev), published(prod)]).toEqual([[], []]);
  });
});

// The whole output through runCli: exit code, stdout and stderr, byte for byte.

const REFUSED = 'connect ECONNREFUSED 127.0.0.1:5678';

/** A context of publishCommand on the single target `dev` at https://n8n.example.com, with an empty lock file. */
function runCliContext(overrides: Partial<CommandContext> = {}, lock: FakeLockFile = fakeLockFile()): CommandContext {
  return fakeContext({ registry: [publishCommand], loadProjectConfig: fakeSingleTarget(), ...lock.context, ...overrides });
}

/** An instance that cannot be reached on `call`, the first call of the command. */
function unreachableOn(call: string): FakeN8n {
  return fakeN8n({ failures: [unreachable(call, REFUSED)] });
}

/** A lock file that records daily-report as rep1 on the instance of `dev`. */
function reportRecorded(): FakeLockFile {
  return fakeLockFile({ text: fakeLockText({ 'daily-report': 'rep1' }) });
}

const WAITING_REPORT = fakeLocalWorkflow('daily-report', { path: 'workflows/daily-report.workflow.ts', name: 'Daily report' });

/** daily-report is recorded and its draft waits to be published. */
function draftWaiting(): CommandContext {
  const n8n = fakeN8n({ workflows: [fakeN8nWorkflow(WAITING_REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' })] });
  return runCliContext({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(WAITING_REPORT)]), ask: fakeAnswer('n').ask }, reportRecorded());
}

describe('lift publish, whole output through runCli', () => {
  test('Should say there is nothing to publish when no draft waits', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['publish'], runCliContext({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `lift publish · dev (https://n8n.example.com)

Nothing to publish: no draft is waiting to be published.
`,
      stderr: '',
    });
  });

  test('Should print an empty result as JSON when no draft waits and --json is given', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['publish', '--json'], runCliContext({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `{
  "target": "dev",
  "instance": "https://n8n.example.com",
  "message": "Nothing to publish: no draft is waiting to be published.",
  "results": [],
  "summary": {
    "published": 0,
    "alreadyPublished": 0,
    "refused": 0,
    "differs": 0,
    "failed": 0
  },
  "exitCode": 0
}
`,
      stderr: '',
    });
  });

  test('Should publish nothing and say so when the answer is not yes', async () => {
    const ctx = draftWaiting();

    const result = await runCli(['publish'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'Nothing published.\n',
    });
  });

  test('Should give the command with --yes as JSON when the answer is not yes and --json is given', async () => {
    const ctx = draftWaiting();

    const result = await runCli(['publish', 'daily-report', '--json'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: `{
  "published": false,
  "message": "Nothing published.",
  "next": "lift publish daily-report --yes",
  "exitCode": 1
}
`,
      stderr: 'Nothing published.\n',
    });
  });

  test('Should print the usage error when an option is unknown', async () => {
    const ctx = runCliContext();

    const result = await runCli(['publish', '--nope'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `Unknown option '--nope'. To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- "--nope"

Usage: lift publish [names...] [--target <name> | --all] [--yes] [--force] [--json]

Publish your deployed drafts on your n8n instance

Publishes deployed drafts on the n8n instance of a target: the draft becomes the published
version, and the workflow runs it on its triggers.
  With names, publishes only those workflows. Without names, publishes every workflow whose
  draft is waiting to be published (the "draft not yet published" state of lift status), and
  lists the workflows that differ from n8n, such as after a change in the n8n editor, without
  publishing them.
A node that picks a credential with credential('key') is compared with the n8n id and name of
that key in ./credentials/<target>.ts, as deploy sends it. A key that does not resolve
stops publish before anything is published, as it stops deploy.
Before publishing, publish lists the workflows of every selected target, then asks once, on
stderr, and reads the answer from stdin, TTY or not. Enter, y or yes publishes; any other answer,
or a closed stdin, publishes nothing. -y or -f skips the question.

A name that matches no workflow file, no id in ./boilerlift.lock.json, or an archived workflow is unknown:
nothing is published, on any target. A named workflow whose local file differs from the n8n draft
is not published: run lift deploy first; the others are still published. A named workflow
already published is skipped. Your workflows are found by the ids of ./boilerlift.lock.json only, never
by name or tag. With --all, every target is read first; if one has a problem, nothing is published.

Targets (declared in ./boilerlift.config.ts):
  url     Root URL of the n8n instance (Boilerlift adds /api/v1)
  apiKey  Its n8n API key (n8n → Settings → n8n API). Read it from the environment in the
          file, for example process.env.N8N_API_KEY: the variables of ./.env are loaded
          first, and a variable already set in the environment wins.
With one target declared, the command runs on it. With several, name one with --target,
or run on every one in turn with --all.

Options:
  -y, --yes            Publish without asking for confirmation
  -f, --force          Same as --yes
      --json           Print the result as JSON
  -t, --target <name>  Run on this target of boilerlift.config.ts
      --all            Run on every target, in the order boilerlift.config.ts declares them
  -h, --help           Show this help

Exit codes:
  0  Every workflow published, already published, or nothing to publish
  1  Usage error, missing or invalid boilerlift.config.ts or boilerlift.lock.json, unknown target or workflow name, missing API key or workflows folder, invalid workflow files, or the confirmation was not yes
  3  The n8n instance cannot be reached, or a read failed: nothing was published
  4  The API key is rejected: nothing was published
  5  At least one workflow was not published (differs from n8n, or n8n refused it); the others were
  8  Workflows use credentials the target does not provide: nothing was published
  9  Workflows use credential(), and the API key lacks the credential:list scope: nothing was published
With --all, the exit code is the highest of the targets.
`,
    });
  });

  test('Should stop with lift ping next when the instance cannot be reached', async () => {
    const n8n = unreachableOn('GET /api/v1/workflows/rep1');

    const result = await runCli(['publish'], runCliContext({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(WAITING_REPORT)]) }, reportRecorded()));

    expect(result).toEqual({
      exitCode: 3,
      stdout: '',
      stderr: `✗ GET /api/v1/workflows/rep1 : unreachable: connect ECONNREFUSED 127.0.0.1:5678
  → lift ping

Nothing was published.
`,
    });
  });

  test('Should print the stop as JSON when the instance cannot be reached and --json is given', async () => {
    const n8n = unreachableOn('GET /api/v1/workflows/rep1');

    const result = await runCli(['publish', '--json'], runCliContext({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(WAITING_REPORT)]) }, reportRecorded()));

    expect(result).toEqual({
      exitCode: 3,
      stdout: `{
  "target": "dev",
  "instance": "https://n8n.example.com",
  "error": {
    "kind": "unreachable",
    "call": "GET /api/v1/workflows/rep1",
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
