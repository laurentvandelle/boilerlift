import { describe, expect, test } from 'vitest';
import { CommandContext, WorkflowFile } from '#src/cli/cli.model';
import {
  FAKE_DEV_URL as DEV_URL,
  FAKE_PROD_URL as PROD_URL,
  FakeLockFile,
  fakeContext,
  fakeCredentialsFolder,
  fakeLockFile,
  fakeSingleTarget,
  fakeTwoTargets,
  fakeProgressOutput,
} from '#src/cli/cli.fake';
import { credsSyncCommand } from '#src/cli/commands/creds-sync/creds-sync.command';
import { fakeWorkflowFileUsing } from '#src/core/compile/credential.fake';
import { FakeN8n, fakeCredential, fakeN8n, fakeN8nByOrigin, httpError, unreachable } from '#src/core/n8n/n8n.fake';
import { runCli } from '#src/cli/run-cli';

const INPUT = { positionals: [], values: {} };
const JSON_INPUT = { positionals: [], values: { json: true } };
const LIST_CALL = 'GET /api/v1/credentials';

/** The workflow files of each folder, by folder. */
function workflowFolders(folders: Record<string, WorkflowFile[]>): CommandContext['loadWorkflowFiles'] {
  return (dir) => Promise.resolve(folders[dir] ?? []);
}

/** A creds sync context on the single target `dev`, its workflows in ./workflows, and an empty credentials folder. */
function context(overrides: Partial<CommandContext> = {}): CommandContext {
  return fakeContext({ registry: [credsSyncCommand], loadProjectConfig: fakeSingleTarget(), ...fakeCredentialsFolder().context, ...overrides });
}

describe('credsSyncCommand', () => {
  test('Should write the list of the target to credentials/<target>.ts when it syncs', async () => {
    const folder = fakeCredentialsFolder();
    const ctx = context({ fetch: fakeN8n({ credentials: [fakeCredential('Slack', { type: 'slackApi', id: '7' })] }).fetch, ...folder.context });

    await credsSyncCommand.run(INPUT, ctx);

    expect(folder.text('credentials/dev.ts')).toContain('  { key: "slack", name: "Slack", type: "slackApi", id: "7" },\n');
  });

  test('Should print one line per missing key, with its type and workflows, and exit 8, when workflows use keys the list lacks', async () => {
    const ctx = context({
      fetch: fakeN8n({ credentials: [fakeCredential('Slack')] }).fetch,
      loadWorkflowFiles: workflowFolders({
        './workflows': [
          fakeWorkflowFileUsing('workflows/invoice-sync.workflow.ts', ['gmail-sales'], 'gmailOAuth2'),
          fakeWorkflowFileUsing('workflows/crm-import.workflow.ts', ['gmail-sales', 'slack'], 'gmailOAuth2'),
        ],
      }),
    });

    const result = await credsSyncCommand.run(INPUT, ctx);

    expect(result).toEqual({
      exitCode: 8,
      stdout:
        'lift creds sync · dev (https://n8n.example.com)\n\nSynced 1 credentials from dev.\nWrote credentials/dev.ts.\n' +
        'Missing on dev: gmail-sales (gmailOAuth2), used by: crm-import, invoice-sync\n',
      stderr: '1 missing on dev. Exit code 8.\n',
    });
  });

  test('Should take the type of a missing key from the lists of the project when the instance no longer has it', async () => {
    const folder = fakeCredentialsFolder({
      files: [{ path: 'credentials/dev.ts', content: [{ key: 'gmail-sales', name: 'Gmail sales', type: 'gmailOAuth2', id: '1' }] }],
    });
    const ctx = context({
      fetch: fakeN8n().fetch,
      loadWorkflowFiles: workflowFolders({ './workflows': [fakeWorkflowFileUsing('workflows/invoice-sync.workflow.ts', ['gmail-sales'], 'unknown:gmail-sales')] }),
      ...folder.context,
    });

    const result = await credsSyncCommand.run(INPUT, ctx);

    expect(result.stdout).toContain('Missing on dev: gmail-sales (gmailOAuth2), used by: invoice-sync\n');
  });

  test('Should say the instance is empty and exit 0 when it has no credentials', async () => {
    const ctx = context({ fetch: fakeN8n().fetch });

    const result = await credsSyncCommand.run(INPUT, ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: 'lift creds sync · dev (https://n8n.example.com)\n\nSynced 0 credentials from dev.\nThe instance of dev has no credentials.\nWrote credentials/dev.ts.\n',
      stderr: '',
    });
  });

  test('Should scan only the workflows folder of the target when several targets are declared', async () => {
    const ctx = context({
      loadProjectConfig: fakeTwoTargets(),
      fetch: fakeN8nByOrigin({ [DEV_URL]: fakeN8n(), [PROD_URL]: fakeN8n() }),
      loadWorkflowFiles: workflowFolders({ './dev': [], './prod': [fakeWorkflowFileUsing('prod/billing.workflow.ts', ['stripe'])] }),
    });

    const result = await credsSyncCommand.run({ positionals: [], values: { target: 'dev' } }, ctx);

    expect(result.exitCode).toBe(0);
  });

  test('Should print the list and the missing keys of the target as JSON when --json is set', async () => {
    const ctx = context({
      fetch: fakeN8n({ credentials: [fakeCredential('Slack', { id: '7', type: 'slackApi' })] }).fetch,
      loadWorkflowFiles: workflowFolders({ './workflows': [fakeWorkflowFileUsing('workflows/a.workflow.ts', ['ghost'], 'unknown:ghost')] }),
    });

    const result = await credsSyncCommand.run(JSON_INPUT, ctx);

    expect(JSON.parse(result.stdout)).toEqual({
      target: 'dev',
      url: 'https://n8n.example.com',
      file: 'credentials/dev.ts',
      credentials: [{ key: 'slack', name: 'Slack', type: 'slackApi', id: '7' }],
      missing: [{ key: 'ghost', type: null, workflows: ['a'] }],
      exitCode: 8,
    });
  });

  test('Should name the credential:list scope, exit 9 and write nothing when the instance answers 403', async () => {
    const folder = fakeCredentialsFolder();
    const ctx = context({ fetch: fakeN8n({ failures: [httpError(LIST_CALL, 403)] }).fetch, ...folder.context });

    const result = await credsSyncCommand.run(INPUT, ctx);

    expect(result).toEqual({
      exitCode: 9,
      stdout: '',
      stderr:
        'Cannot sync the credentials of dev: GET /api/v1/credentials : HTTP 403: the API key lacks the credential:list scope\n' +
        '  → Give the API key of the target the credential:list scope in n8n → Settings → n8n API, or create a key that has it, then run lift creds sync again\n',
    });
    expect(folder.writes).toEqual([]);
  });

  test('Should tell to run lift ping, exit 4 and write nothing when the instance rejects the key', async () => {
    const folder = fakeCredentialsFolder();
    const ctx = context({ fetch: fakeN8n({ failures: [httpError(LIST_CALL, 401)] }).fetch, ...folder.context });

    const result = await credsSyncCommand.run(INPUT, ctx);

    expect(result.exitCode).toBe(4);
    expect(result.stderr).toContain('→ Run lift ping');
    expect(folder.writes).toEqual([]);
  });

  test('Should exit 10 with the reason when the file cannot be written', async () => {
    const folder = fakeCredentialsFolder({ writeFailure: 'EACCES: permission denied' });
    const ctx = context({ fetch: fakeN8n().fetch, ...folder.context });

    const result = await credsSyncCommand.run(INPUT, ctx);

    expect(result.exitCode).toBe(10);
    expect(result.stderr).toContain('credentials/dev.ts : EACCES: permission denied');
  });

  test('Should sync every target into its own file and exit with the worst code when --all is set', async () => {
    const folder = fakeCredentialsFolder();
    const ctx = context({
      loadProjectConfig: fakeTwoTargets(),
      fetch: fakeN8nByOrigin({ [DEV_URL]: fakeN8n(), [PROD_URL]: fakeN8n({ failures: [httpError(LIST_CALL, 403)] }) }),
      ...folder.context,
    });

    const result = await credsSyncCommand.run({ positionals: [], values: { all: true } }, ctx);

    expect(result.exitCode).toBe(9);
    expect(folder.writes).toEqual(['credentials/dev.ts']);
  });

  test('Should load the credential lists before the workflow files when it syncs', async () => {
    const order: string[] = [];
    const ctx = context({
      fetch: fakeN8n().fetch,
      loadCredentialsFiles: (dir) => {
        order.push(`lists ${dir}`);
        return Promise.resolve([]);
      },
      loadWorkflowFiles: (dir) => {
        order.push(`workflows ${dir}`);
        return Promise.resolve([]);
      },
    });

    await credsSyncCommand.run(INPUT, ctx);

    expect(order).toEqual(['lists credentials', 'workflows ./workflows']);
  });
});

describe('lift creds sync progress', () => {
  test('Should report the credentials it reads when it syncs', async () => {
    const progress = fakeProgressOutput();
    const ctx = context({ fetch: fakeN8n().fetch, progressOutput: progress.output });

    await credsSyncCommand.run(INPUT, ctx);

    expect(progress.steps()).toEqual([
      'Loading the project',
      'Reading credentials',
    ]);
  });
});

// The whole output through runCli: exit code, stdout and stderr, byte for byte.

const REFUSED = 'connect ECONNREFUSED 127.0.0.1:5678';

/** A context of credsSyncCommand on the single target `dev` at https://n8n.example.com, with an empty lock file. */
function runCliContext(overrides: Partial<CommandContext> = {}, lock: FakeLockFile = fakeLockFile()): CommandContext {
  return fakeContext({ registry: [credsSyncCommand], loadProjectConfig: fakeSingleTarget(), ...lock.context, ...overrides });
}

/** An instance that cannot be reached on `call`, the first call of the command. */
function unreachableOn(call: string): FakeN8n {
  return fakeN8n({ failures: [unreachable(call, REFUSED)] });
}

describe('lift creds sync, whole output through runCli', () => {
  test('Should print the synced count and the file written when the list is synced', async () => {
    const n8n = fakeN8n({ credentials: [fakeCredential('gmail-sales')] });

    const result = await runCli(['creds', 'sync'], runCliContext({ fetch: n8n.fetch, ...fakeCredentialsFolder().context }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `lift creds sync · dev (https://n8n.example.com)

Synced 1 credentials from dev.
Wrote credentials/dev.ts.
`,
      stderr: '',
    });
  });

  test('Should print the list as JSON when the list is synced and --json is given', async () => {
    const n8n = fakeN8n({ credentials: [fakeCredential('gmail-sales')] });

    const result = await runCli(['creds', 'sync', '--json'], runCliContext({ fetch: n8n.fetch, ...fakeCredentialsFolder().context }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `{
  "target": "dev",
  "url": "https://n8n.example.com",
  "file": "credentials/dev.ts",
  "credentials": [
    {
      "key": "gmail-sales",
      "name": "gmail-sales",
      "type": "httpHeaderAuth",
      "id": "gmail-sales-id"
    }
  ],
  "missing": [],
  "exitCode": 0
}
`,
      stderr: '',
    });
  });

  test('Should print the usage error when an option is unknown', async () => {
    const ctx = runCliContext();

    const result = await runCli(['creds', 'sync', '--nope'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `Unknown option '--nope'

Usage: lift creds sync [--target <name> | --all] [--json]

Write the credentials of your n8n instance to your project

Lists the credentials of the n8n instance of each target it runs on, and writes them to
./credentials/<target>.ts: the key, name, type and n8n id of each one, never a secret. Commit
the file: a workflow then picks a credential by its key, with credentials: credential('key'),
and the editor offers the keys of every target.

A key is the name of the credential in kebab-case. Two credentials whose names give the same key
get -2, -3… in the order of their n8n ids. A credential renamed in n8n gets a new key; one deleted
leaves the list at the next sync.

Then it reports each key that the workflows of the target use and that its list does not have,
with its type and the workflows that use it. The list is written all the same.

creds sync only reads the instance: it never changes a credential there. Deploy resolves each
credential('key') through the list of the target it deploys to.

Targets (declared in ./boilerlift.config.ts):
  url     Root URL of the n8n instance (Boilerlift adds /api/v1)
  apiKey  Its n8n API key (n8n → Settings → n8n API). Read it from the environment in the
          file, for example process.env.N8N_API_KEY: the variables of ./.env are loaded
          first, and a variable already set in the environment wins.
With one target declared, the command runs on it. With several, name one with --target,
or run on every one in turn with --all.

Options:
      --json           Print the report as JSON
  -t, --target <name>  Run on this target of boilerlift.config.ts
      --all            Run on every target, in the order boilerlift.config.ts declares them
  -h, --help           Show this help

Exit codes:
  0   The list is written, and the workflows use no missing credential
  1   Usage error, missing or invalid boilerlift.config.ts, unknown target, missing API key or workflows folder
  3   The n8n instance cannot be reached: the list was left as it was
  4   The API key is rejected: the list was left as it was
  8   The list is written, but workflows use credentials it does not have
  9   The API key lacks the credential:list scope: the list was left as it was
  10  ./credentials/<target>.ts could not be written
With --all, the exit code is the highest of the targets.
`,
    });
  });

  test('Should tell to run lift ping when the instance cannot be reached', async () => {
    const n8n = unreachableOn('GET /api/v1/credentials');

    const result = await runCli(['creds', 'sync'], runCliContext({ fetch: n8n.fetch, ...fakeCredentialsFolder().context }));

    expect(result).toEqual({
      exitCode: 3,
      stdout: '',
      stderr: `Cannot sync the credentials of dev: GET /api/v1/credentials : unreachable: connect ECONNREFUSED 127.0.0.1:5678
  → Run lift ping to check the url and the API key of the target, then run lift creds sync again
`,
    });
  });

  test('Should print the error as JSON when the instance cannot be reached and --json is given', async () => {
    const n8n = unreachableOn('GET /api/v1/credentials');

    const result = await runCli(['creds', 'sync', '--json'], runCliContext({ fetch: n8n.fetch, ...fakeCredentialsFolder().context }));

    expect(result).toEqual({
      exitCode: 3,
      stdout: `{
  "target": "dev",
  "url": "https://n8n.example.com",
  "error": {
    "kind": "unreachable",
    "call": "GET /api/v1/credentials",
    "detail": "unreachable: connect ECONNREFUSED 127.0.0.1:5678",
    "hint": "Run lift ping to check the url and the API key of the target, then run lift creds sync again"
  },
  "exitCode": 3
}
`,
      stderr: '',
    });
  });
});
