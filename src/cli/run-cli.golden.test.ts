import { describe, expect, test } from 'vitest';
import { FakeLockFile, fakeAnswer, fakeContext, fakeCredentialsFolder, fakeLockFile, fakeProjectConfig, fakeProjectFolder, fakeSingleTarget } from '#src/cli/cli.fake';
import { CommandContext } from '#src/cli/cli.model';
import { COMMANDS } from '#src/cli/registry';
import { runCli } from '#src/cli/run-cli';
import { fakeLocalWorkflow, fakeWorkflowFile } from '#src/core/compile/workflow.fake';
import { fakeLockText } from '#src/core/lock/lock-file.fake';
import { FakeN8n, fakeCredential, fakeN8n, fakeN8nWorkflow, unreachable } from '#src/core/n8n/n8n.fake';

// The whole output of every command, pinned through runCli: exit code, stdout and stderr, byte for byte. A change of
// structure under src/cli/ must leave every one of them as it is.

const INVOICE = fakeLocalWorkflow('invoice-sync', { path: 'workflows/invoice-sync.workflow.ts', name: 'Invoice sync' });
const REPORT = fakeLocalWorkflow('daily-report', { path: 'workflows/daily-report.workflow.ts', name: 'Daily report' });
const REFUSED = 'connect ECONNREFUSED 127.0.0.1:5678';

/** A context of the real registry on the single target `dev` at https://n8n.example.com, with an empty lock file. */
function context(overrides: Partial<CommandContext> = {}, lock: FakeLockFile = fakeLockFile()): CommandContext {
  return fakeContext({ registry: COMMANDS, loadProjectConfig: fakeSingleTarget(), ...lock.context, ...overrides });
}

/** An instance that cannot be reached on `call`, the first call of the command. */
function unreachableOn(call: string): FakeN8n {
  return fakeN8n({ failures: [unreachable(call, REFUSED)] });
}

/** A lock file that records daily-report as rep1 on the instance of `dev`. */
function reportRecorded(): FakeLockFile {
  return fakeLockFile({ text: fakeLockText({ 'daily-report': 'rep1' }) });
}

/** daily-report is recorded and its draft waits to be published. */
function draftWaiting(): CommandContext {
  const n8n = fakeN8n({ workflows: [fakeN8nWorkflow(REPORT, { id: 'rep1', versionId: 'v2', activeVersionId: 'v1' })] });
  return context({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(REPORT)]), ask: fakeAnswer('n').ask }, reportRecorded());
}

/** Two targets on one instance whose folders both hold invoice-sync. */
function sharedEntry(): CommandContext {
  return context({
    loadProjectConfig: fakeProjectConfig({
      targets: {
        dev: { url: 'https://n8n.example.com', apiKey: 'secret', workflows: './dev' },
        staging: { url: 'https://n8n.example.com', apiKey: 'secret', workflows: './staging' },
      },
    }),
    loadWorkflowFiles: (dir) => Promise.resolve([fakeWorkflowFile({ ...INVOICE, path: `${dir.slice(2)}/invoice-sync.workflow.ts` })]),
  });
}

function initFolder(fetchError?: Parameters<typeof fakeProjectFolder>[0]): CommandContext {
  return context({ ...fakeProjectFolder({ template: [{ path: 'package.json', text: '{}\n' }], ...fetchError }).context });
}

const FETCH_FAILED = { fetchError: { kind: 'fetch-failed', url: 'https://github.com/laurentvandelle/boilerlift-template', tag: 'v0.0.0', reason: 'network down' } } as const;

describe('lift api', () => {
  test('Should print the answer of n8n when the call succeeds', async () => {
    const n8n = fakeN8n({ tags: [{ id: 't1', name: 'billing' }] });

    const result = await runCli(['api', 'GET', '/tags'], context({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `{
  "data": [
    {
      "id": "t1",
      "name": "billing"
    }
  ],
  "nextCursor": null
}
`,
      stderr: '',
    });
  });

  test('Should print the reason and the usage line when the method is unknown', async () => {
    const ctx = context();

    const result = await runCli(['api', 'FOO', '/workflows'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `Unknown method "FOO": use one of GET, POST, PUT, PATCH, DELETE.

Usage: lift api <METHOD> <path> [body | -] [--target <name>]
`,
    });
  });

  test('Should print the reason, its fix and the usage line when the body is read from a terminal', async () => {
    const ctx = context({ isInteractive: true });

    const result = await runCli(['api', 'POST', '/workflows', '-'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `The body is -, but stdin is a terminal: nothing pipes the JSON in.
→ cat body.json | lift api POST /workflows -

Usage: lift api <METHOD> <path> [body | -] [--target <name>]
`,
    });
  });

  test('Should stop on the call when the instance cannot be reached', async () => {
    const n8n = unreachableOn('GET /api/v1/tags');

    const result = await runCli(['api', 'GET', '/tags'], context({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 3,
      stdout: '',
      stderr: `✗ GET /api/v1/tags : cannot reach https://n8n.example.com: connect ECONNREFUSED 127.0.0.1:5678
  → Check that the instance is up, and the url of target "dev" in boilerlift.config.ts
`,
    });
  });
});

describe('lift clean', () => {
  test('Should say there is nothing to clean when the lock file records nothing', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['clean'], context({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `lift clean · dev (https://n8n.example.com)

Nothing to clean: every workflow boilerlift.lock.json records still has its file.
`,
      stderr: '',
    });
  });

  test('Should print an empty result as JSON when the lock file records nothing and --json is given', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['clean', '--json'], context({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `{
  "target": "dev",
  "instance": "https://n8n.example.com",
  "stage": "nothing-to-clean",
  "message": "Nothing to clean: every workflow boilerlift.lock.json records still has its file.",
  "removed": [],
  "notDeployed": [],
  "unmanaged": [],
  "exitCode": 0
}
`,
      stderr: '',
    });
  });

  test('Should print the usage error when an option is unknown', async () => {
    const ctx = context();

    const result = await runCli(['clean', '--nope'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `Unknown option '--nope'

Usage: lift clean [--target <name> | --all] [--yes] [--force] [--delete] [--dry-run] [--json]

Archive the workflows you removed from the project

Archives, on the n8n instance of a target, the workflows you removed from the project: the
workflows ./boilerlift.lock.json records for that instance whose file is gone from the folder of every
target on it. A workflow another target on the same instance still has a file for is kept.
Archiving is what a delete in the n8n editor does: the workflow can be unarchived. Without
--delete, clean never deletes a workflow for good.
Clean lists three groups: the removed workflows, which it archives; the files not deployed yet,
with lift deploy next; and the workflows of the instance that ./boilerlift.lock.json does not record,
which it never touches. Your workflows are found by the ids of ./boilerlift.lock.json only, never by
name or tag.

Before archiving, clean lists the removed workflows of every selected target and asks once, on
stderr: y or yes archives; Enter, any other answer, or a closed stdin archives nothing. -y or -f
skips the question. Without a terminal, or with --json, clean never asks: unless -y or -f is
given, it lists them, archives nothing and exits 11, with lift clean --yes as the next step.

Each archived workflow, and each one already archived or no longer in n8n, loses its entry in
./boilerlift.lock.json: commit the file. A workflow n8n refuses to archive keeps its entry; the others
are still cleaned. With --all, every target is read first; if one has a problem, nothing is
archived.

--delete deletes the removed workflows for good instead: it cannot be undone. Each one is
archived first, when it is not archived yet, then deleted, so a failed delete leaves it archived
and recoverable; it keeps its entry, and the next lift clean --delete deletes it. A removed
workflow already archived in n8n is deleted too. The question says the deletion is permanent,
and the next step without a terminal is lift clean --delete --yes.

--dry-run lists what clean would archive (or delete, with --delete), asks nothing and changes
nothing.

Targets (declared in ./boilerlift.config.ts):
  url     Root URL of the n8n instance (Boilerlift adds /api/v1)
  apiKey  Its n8n API key (n8n → Settings → n8n API). Read it from the environment in the
          file, for example process.env.N8N_API_KEY: the variables of ./.env are loaded
          first, and a variable already set in the environment wins.
With one target declared, the command runs on it. With several, name one with --target,
or run on every one in turn with --all.

Options:
  -y, --yes            Archive without asking for confirmation
  -f, --force          Same as --yes
      --delete         Delete the removed workflows for good instead of archiving them
      --dry-run        List what clean would archive or delete; change nothing
      --json           Print the result as JSON
  -t, --target <name>  Run on this target of boilerlift.config.ts
      --all            Run on every target, in the order boilerlift.config.ts declares them
  -h, --help           Show this help

Exit codes:
  0   Every removed workflow cleaned, nothing to clean, a dry run, or the confirmation was not yes
  1   Usage error, missing or invalid boilerlift.config.ts or boilerlift.lock.json, unknown target, missing API key or workflows folder
  3   The n8n instance cannot be reached, or a read failed: nothing was archived or deleted
  4   The API key is rejected: nothing was archived or deleted
  5   At least one workflow was not cleaned and keeps its entry; the others were
  11  Workflows to archive or delete, but no terminal (or --json) to confirm, and no --yes: nothing changed
With --all, the exit code is the highest of the targets.
`,
    });
  });

  test('Should print the config error as JSON when the target is unknown and --json is given', async () => {
    const ctx = context();

    const result = await runCli(['clean', '--target', 'nope', '--json'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: `{
  "error": {
    "kind": "unknown-target",
    "message": "Unknown target \\"nope\\": boilerlift.config.ts does not declare it.\\nAvailable targets: dev"
  },
  "availableTargets": [
    "dev"
  ],
  "exitCode": 1
}
`,
      stderr: `Unknown target "nope": boilerlift.config.ts does not declare it.
Available targets: dev
`,
    });
  });

  test('Should stop with lift ping next when the instance cannot be reached', async () => {
    const n8n = unreachableOn('GET /api/v1/workflows/rep1');

    const result = await runCli(['clean'], context({ fetch: n8n.fetch }, reportRecorded()));

    expect(result).toEqual({
      exitCode: 3,
      stdout: '',
      stderr: `✗ GET /api/v1/workflows/rep1 : unreachable: connect ECONNREFUSED 127.0.0.1:5678
  → lift ping

Nothing was archived.
`,
    });
  });

  test('Should print the stop as JSON when the instance cannot be reached and --json is given', async () => {
    const n8n = unreachableOn('GET /api/v1/workflows/rep1');

    const result = await runCli(['clean', '--json'], context({ fetch: n8n.fetch }, reportRecorded()));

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

describe('lift creds sync', () => {
  test('Should print the synced count and the file written when the list is synced', async () => {
    const n8n = fakeN8n({ credentials: [fakeCredential('gmail-sales')] });

    const result = await runCli(['creds', 'sync'], context({ fetch: n8n.fetch, ...fakeCredentialsFolder().context }));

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

    const result = await runCli(['creds', 'sync', '--json'], context({ fetch: n8n.fetch, ...fakeCredentialsFolder().context }));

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
    const ctx = context();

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

    const result = await runCli(['creds', 'sync'], context({ fetch: n8n.fetch, ...fakeCredentialsFolder().context }));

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

    const result = await runCli(['creds', 'sync', '--json'], context({ fetch: n8n.fetch, ...fakeCredentialsFolder().context }));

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

describe('lift deploy', () => {
  test('Should report the workflow created when it is deployed', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['deploy'], context({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE)]) }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `lift deploy · dev (https://n8n.example.com)

+ invoice-sync  created  https://n8n.example.com/workflow/w1

1 created, 0 updated, 0 restored, 0 skipped, 0 failed.
Tag boilerlift:dev added to 1 workflows

→ lift publish  publishes the drafts
→ commit boilerlift.lock.json  it was updated
`,
      stderr: '',
    });
  });

  test('Should report the workflow created as JSON when it is deployed with --json', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['deploy', '--json'], context({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE)]) }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `{
  "target": "dev",
  "instance": "https://n8n.example.com",
  "dryRun": false,
  "results": [
    {
      "stableName": "invoice-sync",
      "path": "workflows/invoice-sync.workflow.ts",
      "action": "created",
      "id": "w1",
      "name": "Invoice sync",
      "url": "https://n8n.example.com/workflow/w1"
    }
  ],
  "summary": {
    "created": 1,
    "recreated": 0,
    "updated": 0,
    "restored": 0,
    "skipped": 0,
    "failed": 0,
    "notProcessed": 0
  },
  "warnings": [],
  "lockFile": {
    "path": "boilerlift.lock.json",
    "changed": true
  },
  "tag": {
    "name": "boilerlift:dev",
    "added": 1
  },
  "error": null,
  "next": "lift publish",
  "exitCode": 0
}
`,
      stderr: '',
    });
  });

  test('Should print the usage error when an option is unknown', async () => {
    const ctx = context();

    const result = await runCli(['deploy', '--nope'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `Unknown option '--nope'

Usage: lift deploy [--target <name> | --all] [--dry-run] [--json]

Deliver your workflows to your n8n instance as drafts

Delivers every workflow in the workflows folder of a target of ./boilerlift.config.ts
(*.workflow.ts with a default export, or *.json), pasted from an n8n export, to its n8n instance:
  new workflows are created (never published) and their n8n ids recorded in ./boilerlift.lock.json,
  changed workflows are updated as drafts: the published version keeps running until
  lift publish publishes them,
  unchanged workflows are skipped,
  workflows deleted (archived) in the n8n editor are restored as unpublished drafts.
The stable name is the file name without .workflow.ts / .json: 1 to 64 of a-z, 0-9 and -.
Each delivered workflow also gets the tag boilerlift:<target>, for display in n8n only; set
tag: false on the target in ./boilerlift.config.ts to turn it off. A tag failure is only a warning.

boilerlift.lock.json records, for each instance (the url of a target), the n8n id of each stable name. Deploy finds
your workflows by these ids only: never by name or tag, and it never touches a workflow it does
not record. Commit the file after each deploy that changes it, so the next deploy, from any
machine, updates the same workflows. A recorded id that n8n no longer has (deleted for good)
is created again from code, and the new id recorded.

Nothing is written until the instance proves it saves drafts (n8n 2.35.0 or later).
A failure on one workflow fails only that workflow; the others are still delivered.
With --all, every target is checked first (config, API key, folder), and if one is broken nothing
is written. Then a failed target does not stop the next ones. Two targets on the same instance
whose folders hold the same stable name would share one entry of boilerlift.lock.json: deploy refuses
them before writing.

A node that picks a credential with credential('key') gets the n8n id and name of that key in
./credentials/<target>.ts, the list lift creds sync writes for the target deployed to.
Before writing, deploy checks each id on the instance. A key the list lacks, an id gone from the
instance or a type changed there stops that target before anything is written: run
lift creds sync on the target, or create the credential in n8n. A credential renamed in n8n
still resolves. Only the key, name, type and id are read, never a secret.

--dry-run reads the instance and shows what deploy would create, update, restore, skip or fail,
and any blocker, without writing anything. It exits with the same codes as a real deploy.

Targets (declared in ./boilerlift.config.ts):
  url     Root URL of the n8n instance (Boilerlift adds /api/v1)
  apiKey  Its n8n API key (n8n → Settings → n8n API). Read it from the environment in the
          file, for example process.env.N8N_API_KEY: the variables of ./.env are loaded
          first, and a variable already set in the environment wins.
With one target declared, the command runs on it. With several, name one with --target,
or run on every one in turn with --all.

Options:
      --dry-run        Show what deploy would do; write nothing
      --json           Print the report as JSON
  -t, --target <name>  Run on this target of boilerlift.config.ts
      --all            Run on every target, in the order boilerlift.config.ts declares them
  -h, --help           Show this help

Exit codes:
  0  Every workflow delivered, or nothing to deploy
  1  Usage error, missing or invalid boilerlift.config.ts, unknown target, missing API key or workflows folder, targets sharing a workflow on one instance, or invalid workflow files
  3  The n8n instance cannot be reached
  4  The API key is rejected
  5  At least one workflow failed; the others were delivered
  6  The instance is older than n8n 2.35.0: nothing was written
  7  A workflow was created but boilerlift.lock.json could not be written: the run stopped there
  8  Workflows use credentials the target does not provide: nothing was written to it
  9  Workflows use credential(), and the API key lacks the credential:list scope: nothing was written to the target
With --all, the exit code is the highest of the targets.
`,
    });
  });

  test('Should print the config error as JSON when the target is unknown and --json is given', async () => {
    const ctx = context();

    const result = await runCli(['deploy', '--target', 'nope', '--json'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: `{
  "error": {
    "kind": "unknown-target",
    "message": "Unknown target \\"nope\\": boilerlift.config.ts does not declare it.\\nAvailable targets: dev"
  },
  "availableTargets": [
    "dev"
  ],
  "exitCode": 1
}
`,
      stderr: `Unknown target "nope": boilerlift.config.ts does not declare it.
Available targets: dev
`,
    });
  });

  test('Should send nothing and name both targets when two targets on one instance hold the same workflow', async () => {
    const ctx = sharedEntry();

    const result = await runCli(['deploy', '--all'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `✗ invoice-sync  targets dev (dev/invoice-sync.workflow.ts) and staging (staging/invoice-sync.workflow.ts) both deploy it to https://n8n.example.com

Targets share a workflow on the same instance. Nothing was sent to n8n.

→ Both would use one entry of boilerlift.lock.json and overwrite each other. Rename one of the files, or point the targets at different instances in boilerlift.config.ts.
`,
    });
  });

  test('Should print the shared entry as JSON when two targets on one instance hold the same workflow and --json is given', async () => {
    const ctx = sharedEntry();

    const result = await runCli(['deploy', '--all', '--json'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: `{
  "error": {
    "kind": "shared-lock-entry",
    "message": "Targets share a workflow on the same instance. Nothing was sent to n8n.\\n✗ invoice-sync  targets dev (dev/invoice-sync.workflow.ts) and staging (staging/invoice-sync.workflow.ts) both deploy it to https://n8n.example.com\\n  → Both would use one entry of boilerlift.lock.json and overwrite each other. Rename one of the files, or point the targets at different instances in boilerlift.config.ts."
  },
  "exitCode": 1
}
`,
      stderr: `✗ invoice-sync  targets dev (dev/invoice-sync.workflow.ts) and staging (staging/invoice-sync.workflow.ts) both deploy it to https://n8n.example.com

Targets share a workflow on the same instance. Nothing was sent to n8n.

→ Both would use one entry of boilerlift.lock.json and overwrite each other. Rename one of the files, or point the targets at different instances in boilerlift.config.ts.
`,
    });
  });

  test('Should stop with the call that failed when the instance cannot be reached', async () => {
    const n8n = unreachableOn('GET /api/v1/openapi.yml');

    const result = await runCli(['deploy'], context({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE)]) }));

    expect(result).toEqual({
      exitCode: 3,
      stdout: 'lift deploy · dev (https://n8n.example.com)\n',
      stderr: `✗ GET /api/v1/openapi.yml : unreachable: connect ECONNREFUSED 127.0.0.1:5678
  → Run lift ping to check the url of the target and your network, then run deploy again

Nothing was written to n8n.
`,
    });
  });

  test('Should print the stop as JSON when the instance cannot be reached and --json is given', async () => {
    const n8n = unreachableOn('GET /api/v1/openapi.yml');

    const result = await runCli(['deploy', '--json'], context({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE)]) }));

    expect(result).toEqual({
      exitCode: 3,
      stdout: `{
  "target": "dev",
  "instance": "https://n8n.example.com",
  "dryRun": false,
  "results": [],
  "summary": {
    "created": 0,
    "recreated": 0,
    "updated": 0,
    "restored": 0,
    "skipped": 0,
    "failed": 0,
    "notProcessed": 0
  },
  "warnings": [],
  "lockFile": {
    "path": "boilerlift.lock.json",
    "changed": false
  },
  "tag": {
    "name": "boilerlift:dev",
    "added": 0
  },
  "error": {
    "call": "GET /api/v1/openapi.yml",
    "detail": "unreachable: connect ECONNREFUSED 127.0.0.1:5678",
    "hint": "Run lift ping to check the url of the target and your network, then run deploy again"
  },
  "next": null,
  "exitCode": 3
}
`,
      stderr: '',
    });
  });
});

describe('lift help', () => {
  test('Should print the global help when no command is given', async () => {
    const ctx = context();

    const result = await runCli([], ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: `Usage: lift <command> [options]

Write n8n workflows in TypeScript, test them, and lift them from dev to prod.

Commands:
  help        Show help for Boilerlift or for one command
  version     Print the Boilerlift version
  init        Create a Boilerlift project in a new folder
  ping        Check the connection to your n8n instance
  status      Show where each workflow stands on your n8n instance
  deploy      Deliver your workflows to your n8n instance as drafts
  publish     Publish your deployed drafts on your n8n instance
  clean       Archive the workflows you removed from the project
  reset       Remove every workflow Boilerlift deployed on one target
  creds sync  Write the credentials of your n8n instance to your project
  api         Make one call to the n8n public API of a target

Options:
  -h, --help           Show this help
  -v, --version        Print the Boilerlift version
  -t, --target <name>  Run on this target of boilerlift.config.ts
      --all            Run on every target, in the order boilerlift.config.ts declares them

Run \`lift help <command>\` for the options of one command.
\`boilerlift\` is an alias of \`lift\`.
`,
      stderr: '',
    });
  });

  test('Should print the global help when help is run alone', async () => {
    const ctx = context();

    const result = await runCli(['help'], ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: `Usage: lift <command> [options]

Write n8n workflows in TypeScript, test them, and lift them from dev to prod.

Commands:
  help        Show help for Boilerlift or for one command
  version     Print the Boilerlift version
  init        Create a Boilerlift project in a new folder
  ping        Check the connection to your n8n instance
  status      Show where each workflow stands on your n8n instance
  deploy      Deliver your workflows to your n8n instance as drafts
  publish     Publish your deployed drafts on your n8n instance
  clean       Archive the workflows you removed from the project
  reset       Remove every workflow Boilerlift deployed on one target
  creds sync  Write the credentials of your n8n instance to your project
  api         Make one call to the n8n public API of a target

Options:
  -h, --help           Show this help
  -v, --version        Print the Boilerlift version
  -t, --target <name>  Run on this target of boilerlift.config.ts
      --all            Run on every target, in the order boilerlift.config.ts declares them

Run \`lift help <command>\` for the options of one command.
\`boilerlift\` is an alias of \`lift\`.
`,
      stderr: '',
    });
  });

  test('Should print the help of the command when help names one', async () => {
    const ctx = context();

    const result = await runCli(['help', 'deploy'], ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: `Usage: lift deploy [--target <name> | --all] [--dry-run] [--json]

Deliver your workflows to your n8n instance as drafts

Delivers every workflow in the workflows folder of a target of ./boilerlift.config.ts
(*.workflow.ts with a default export, or *.json), pasted from an n8n export, to its n8n instance:
  new workflows are created (never published) and their n8n ids recorded in ./boilerlift.lock.json,
  changed workflows are updated as drafts: the published version keeps running until
  lift publish publishes them,
  unchanged workflows are skipped,
  workflows deleted (archived) in the n8n editor are restored as unpublished drafts.
The stable name is the file name without .workflow.ts / .json: 1 to 64 of a-z, 0-9 and -.
Each delivered workflow also gets the tag boilerlift:<target>, for display in n8n only; set
tag: false on the target in ./boilerlift.config.ts to turn it off. A tag failure is only a warning.

boilerlift.lock.json records, for each instance (the url of a target), the n8n id of each stable name. Deploy finds
your workflows by these ids only: never by name or tag, and it never touches a workflow it does
not record. Commit the file after each deploy that changes it, so the next deploy, from any
machine, updates the same workflows. A recorded id that n8n no longer has (deleted for good)
is created again from code, and the new id recorded.

Nothing is written until the instance proves it saves drafts (n8n 2.35.0 or later).
A failure on one workflow fails only that workflow; the others are still delivered.
With --all, every target is checked first (config, API key, folder), and if one is broken nothing
is written. Then a failed target does not stop the next ones. Two targets on the same instance
whose folders hold the same stable name would share one entry of boilerlift.lock.json: deploy refuses
them before writing.

A node that picks a credential with credential('key') gets the n8n id and name of that key in
./credentials/<target>.ts, the list lift creds sync writes for the target deployed to.
Before writing, deploy checks each id on the instance. A key the list lacks, an id gone from the
instance or a type changed there stops that target before anything is written: run
lift creds sync on the target, or create the credential in n8n. A credential renamed in n8n
still resolves. Only the key, name, type and id are read, never a secret.

--dry-run reads the instance and shows what deploy would create, update, restore, skip or fail,
and any blocker, without writing anything. It exits with the same codes as a real deploy.

Targets (declared in ./boilerlift.config.ts):
  url     Root URL of the n8n instance (Boilerlift adds /api/v1)
  apiKey  Its n8n API key (n8n → Settings → n8n API). Read it from the environment in the
          file, for example process.env.N8N_API_KEY: the variables of ./.env are loaded
          first, and a variable already set in the environment wins.
With one target declared, the command runs on it. With several, name one with --target,
or run on every one in turn with --all.

Options:
      --dry-run        Show what deploy would do; write nothing
      --json           Print the report as JSON
  -t, --target <name>  Run on this target of boilerlift.config.ts
      --all            Run on every target, in the order boilerlift.config.ts declares them
  -h, --help           Show this help

Exit codes:
  0  Every workflow delivered, or nothing to deploy
  1  Usage error, missing or invalid boilerlift.config.ts, unknown target, missing API key or workflows folder, targets sharing a workflow on one instance, or invalid workflow files
  3  The n8n instance cannot be reached
  4  The API key is rejected
  5  At least one workflow failed; the others were delivered
  6  The instance is older than n8n 2.35.0: nothing was written
  7  A workflow was created but boilerlift.lock.json could not be written: the run stopped there
  8  Workflows use credentials the target does not provide: nothing was written to it
  9  Workflows use credential(), and the API key lacks the credential:list scope: nothing was written to the target
With --all, the exit code is the highest of the targets.
`,
      stderr: '',
    });
  });

  test('Should print the help of the command when --help follows it', async () => {
    const ctx = context();

    const result = await runCli(['creds', 'sync', '--help'], ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: `Usage: lift creds sync [--target <name> | --all] [--json]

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
      stderr: '',
    });
  });

  test('Should print the usage error with the global help when help names an unknown command', async () => {
    const ctx = context();

    const result = await runCli(['help', 'nope'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `Unknown command: nope

Usage: lift <command> [options]

Write n8n workflows in TypeScript, test them, and lift them from dev to prod.

Commands:
  help        Show help for Boilerlift or for one command
  version     Print the Boilerlift version
  init        Create a Boilerlift project in a new folder
  ping        Check the connection to your n8n instance
  status      Show where each workflow stands on your n8n instance
  deploy      Deliver your workflows to your n8n instance as drafts
  publish     Publish your deployed drafts on your n8n instance
  clean       Archive the workflows you removed from the project
  reset       Remove every workflow Boilerlift deployed on one target
  creds sync  Write the credentials of your n8n instance to your project
  api         Make one call to the n8n public API of a target

Options:
  -h, --help           Show this help
  -v, --version        Print the Boilerlift version
  -t, --target <name>  Run on this target of boilerlift.config.ts
      --all            Run on every target, in the order boilerlift.config.ts declares them

Run \`lift help <command>\` for the options of one command.
\`boilerlift\` is an alias of \`lift\`.
`,
    });
  });

  test('Should print the usage error with the global help when the command is unknown', async () => {
    const ctx = context();

    const result = await runCli(['nope'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `Unknown command: nope

Usage: lift <command> [options]

Write n8n workflows in TypeScript, test them, and lift them from dev to prod.

Commands:
  help        Show help for Boilerlift or for one command
  version     Print the Boilerlift version
  init        Create a Boilerlift project in a new folder
  ping        Check the connection to your n8n instance
  status      Show where each workflow stands on your n8n instance
  deploy      Deliver your workflows to your n8n instance as drafts
  publish     Publish your deployed drafts on your n8n instance
  clean       Archive the workflows you removed from the project
  reset       Remove every workflow Boilerlift deployed on one target
  creds sync  Write the credentials of your n8n instance to your project
  api         Make one call to the n8n public API of a target

Options:
  -h, --help           Show this help
  -v, --version        Print the Boilerlift version
  -t, --target <name>  Run on this target of boilerlift.config.ts
      --all            Run on every target, in the order boilerlift.config.ts declares them

Run \`lift help <command>\` for the options of one command.
\`boilerlift\` is an alias of \`lift\`.
`,
    });
  });

  test('Should print the usage error with the global help when a global option is unknown', async () => {
    const ctx = context();

    const result = await runCli(['--nope'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `Unknown option: --nope

Usage: lift <command> [options]

Write n8n workflows in TypeScript, test them, and lift them from dev to prod.

Commands:
  help        Show help for Boilerlift or for one command
  version     Print the Boilerlift version
  init        Create a Boilerlift project in a new folder
  ping        Check the connection to your n8n instance
  status      Show where each workflow stands on your n8n instance
  deploy      Deliver your workflows to your n8n instance as drafts
  publish     Publish your deployed drafts on your n8n instance
  clean       Archive the workflows you removed from the project
  reset       Remove every workflow Boilerlift deployed on one target
  creds sync  Write the credentials of your n8n instance to your project
  api         Make one call to the n8n public API of a target

Options:
  -h, --help           Show this help
  -v, --version        Print the Boilerlift version
  -t, --target <name>  Run on this target of boilerlift.config.ts
      --all            Run on every target, in the order boilerlift.config.ts declares them

Run \`lift help <command>\` for the options of one command.
\`boilerlift\` is an alias of \`lift\`.
`,
    });
  });
});

describe('lift init', () => {
  test('Should list the files created and the next steps when the folder is new', async () => {
    const ctx = initFolder();

    const result = await runCli(['init', 'my-workflows'], ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: `✓ package.json

The project is not ready yet. Run these commands, in order, to finish the setup:
→ cd my-workflows
→ git init
→ npm install
→ cp .env.example .env, then fill in N8N_URL and N8N_API_KEY
→ npx lift ping
`,
      stderr: '',
    });
  });

  test('Should print the files and the next steps as JSON when the folder is new and --json is given', async () => {
    const ctx = initFolder();

    const result = await runCli(['init', 'my-workflows', '--json'], ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: `{
  "folder": "my-workflows",
  "files": [
    {
      "path": "package.json",
      "status": "created"
    }
  ],
  "next": [
    "cd my-workflows",
    "git init",
    "npm install",
    "cp .env.example .env, then fill in N8N_URL and N8N_API_KEY",
    "npx lift ping"
  ],
  "exitCode": 0
}
`,
      stderr: '',
    });
  });

  test('Should print the reason and the hint when no folder is given', async () => {
    const ctx = initFolder();

    const result = await runCli(['init'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `lift init needs a folder to create the project in.
  → Name a new or empty folder, for example lift init my-workflows.
`,
    });
  });

  test('Should print the error as JSON when no folder is given and --json is given', async () => {
    const ctx = initFolder();

    const result = await runCli(['init', '--json'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: `{
  "error": {
    "kind": "no-folder",
    "message": "lift init needs a folder to create the project in."
  },
  "exitCode": 1
}
`,
      stderr: `lift init needs a folder to create the project in.
  → Name a new or empty folder, for example lift init my-workflows.
`,
    });
  });

  test('Should print the reason of git when the template cannot be fetched', async () => {
    const ctx = initFolder(FETCH_FAILED);

    const result = await runCli(['init', 'my-workflows'], ctx);

    expect(result).toEqual({
      exitCode: 13,
      stdout: '',
      stderr: `Cannot get the Project template v0.0.0 from https://github.com/laurentvandelle/boilerlift-template: network down
  → Check your network connection, then run lift init again.
`,
    });
  });

  test('Should print the error as JSON when the template cannot be fetched and --json is given', async () => {
    const ctx = initFolder(FETCH_FAILED);

    const result = await runCli(['init', 'my-workflows', '--json'], ctx);

    expect(result).toEqual({
      exitCode: 13,
      stdout: `{
  "error": {
    "kind": "fetch-failed",
    "message": "Cannot get the Project template v0.0.0 from https://github.com/laurentvandelle/boilerlift-template: network down"
  },
  "exitCode": 13
}
`,
      stderr: `Cannot get the Project template v0.0.0 from https://github.com/laurentvandelle/boilerlift-template: network down
  → Check your network connection, then run lift init again.
`,
    });
  });
});

describe('lift ping', () => {
  test('Should print every check when the instance accepts the key', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['ping'], context({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `lift ping · dev
  URL      https://n8n.example.com (from boilerlift.config.ts)
  API key  •••• (set, from boilerlift.config.ts)

✓ Node     24.0.0 (requires ≥ 22.18.0)
✓ URL      reachable (GET /healthz → 200)
✓ API key  accepted (GET /api/v1/workflows → 200)

All checks passed.
`,
      stderr: '',
    });
  });

  test('Should print every check as JSON when the instance accepts the key and --json is given', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['ping', '--json'], context({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `{
  "target": "dev",
  "url": "https://n8n.example.com",
  "apiKey": {
    "set": true,
    "source": "boilerlift.config.ts"
  },
  "checks": [
    {
      "name": "node",
      "status": "ok",
      "detail": "24.0.0 (requires ≥ 22.18.0)"
    },
    {
      "name": "url",
      "status": "ok",
      "detail": "reachable (GET /healthz → 200)"
    },
    {
      "name": "apiKey",
      "status": "ok",
      "detail": "accepted (GET /api/v1/workflows → 200)"
    }
  ],
  "warnings": [],
  "exitCode": 0
}
`,
      stderr: '',
    });
  });

  test('Should print the usage error when a positional is given', async () => {
    const ctx = context();

    const result = await runCli(['ping', 'extra'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `Unexpected argument 'extra'. This command does not take positional arguments

Usage: lift ping [--target <name> | --all] [--json]

Check the connection to your n8n instance

Checks the connection to the n8n instance of each target it runs on: Node.js, the instance,
its public API and the API key.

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
  0  Every check passed
  1  Usage error, missing or invalid boilerlift.config.ts, unknown target or missing API key
  2  Node.js is older than 22.18
  3  The n8n instance or its public API cannot be reached
  4  The API key is rejected
With --all, the exit code is the highest of the targets.
`,
    });
  });

  test('Should print the failed check when the instance cannot be reached', async () => {
    const n8n = unreachableOn('GET /healthz');

    const result = await runCli(['ping'], context({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 3,
      stdout: `lift ping · dev
  URL      https://n8n.example.com (from boilerlift.config.ts)
  API key  •••• (set, from boilerlift.config.ts)

✓ Node     24.0.0 (requires ≥ 22.18.0)
✗ URL      unreachable: connect ECONNREFUSED 127.0.0.1:5678
  → Check the url of the target in boilerlift.config.ts: it must be the root URL of your n8n instance, for example https://your-n8n.example.com
– API key  skipped because the URL check failed

1 check failed. Exit code 3.
`,
      stderr: '1 check failed. Exit code 3.\n',
    });
  });

  test('Should print the failed check as JSON when the instance cannot be reached and --json is given', async () => {
    const n8n = unreachableOn('GET /healthz');

    const result = await runCli(['ping', '--json'], context({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 3,
      stdout: `{
  "target": "dev",
  "url": "https://n8n.example.com",
  "apiKey": {
    "set": true,
    "source": "boilerlift.config.ts"
  },
  "checks": [
    {
      "name": "node",
      "status": "ok",
      "detail": "24.0.0 (requires ≥ 22.18.0)"
    },
    {
      "name": "url",
      "status": "failed",
      "detail": "unreachable: connect ECONNREFUSED 127.0.0.1:5678",
      "hint": "Check the url of the target in boilerlift.config.ts: it must be the root URL of your n8n instance, for example https://your-n8n.example.com"
    },
    {
      "name": "apiKey",
      "status": "skipped",
      "detail": "skipped because the URL check failed"
    }
  ],
  "warnings": [],
  "exitCode": 3
}
`,
      stderr: '',
    });
  });
});

describe('lift publish', () => {
  test('Should say there is nothing to publish when no draft waits', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['publish'], context({ fetch: n8n.fetch }));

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

    const result = await runCli(['publish', '--json'], context({ fetch: n8n.fetch }));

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
    const ctx = context();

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

    const result = await runCli(['publish'], context({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(REPORT)]) }, reportRecorded()));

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

    const result = await runCli(['publish', '--json'], context({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(REPORT)]) }, reportRecorded()));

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

describe('lift reset', () => {
  test('Should say there is nothing to remove when the lock file records nothing for the target', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['reset', '--target', 'dev'], context({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `lift reset · dev (https://n8n.example.com)

Nothing to remove on dev.
`,
      stderr: '',
    });
  });

  test('Should print an empty list as JSON when the lock file records nothing for the target and --json is given', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['reset', '--target', 'dev', '--json'], context({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `{
  "target": "dev",
  "instance": "https://n8n.example.com",
  "stage": "nothing-to-remove",
  "message": "Nothing to remove on dev.",
  "workflows": [],
  "kept": [],
  "exitCode": 0
}
`,
      stderr: '',
    });
  });

  test('Should refuse when --target is not given', async () => {
    const ctx = context();

    const result = await runCli(['reset'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `lift reset needs --target <name>, even with a single target declared: it resets one named target, never --all.
`,
    });
  });

  test('Should print the refusal as JSON when --target is not given and --json is given', async () => {
    const ctx = context();

    const result = await runCli(['reset', '--json'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: `{
  "error": {
    "kind": "target-not-named",
    "message": "lift reset needs --target <name>, even with a single target declared: it resets one named target, never --all."
  },
  "exitCode": 1
}
`,
      stderr: `lift reset needs --target <name>, even with a single target declared: it resets one named target, never --all.
`,
    });
  });

  test('Should stop with lift ping next when the instance cannot be reached', async () => {
    const n8n = unreachableOn('GET /api/v1/workflows/rep1');

    const result = await runCli(['reset', '--target', 'dev'], context({ fetch: n8n.fetch }, reportRecorded()));

    expect(result).toEqual({
      exitCode: 3,
      stdout: '',
      stderr: `✗ GET /api/v1/workflows/rep1 : unreachable: connect ECONNREFUSED 127.0.0.1:5678
  → lift ping --target dev

Nothing was archived.
`,
    });
  });

  test('Should print the stop as JSON when the instance cannot be reached and --json is given', async () => {
    const n8n = unreachableOn('GET /api/v1/workflows/rep1');

    const result = await runCli(['reset', '--target', 'dev', '--json'], context({ fetch: n8n.fetch }, reportRecorded()));

    expect(result).toEqual({
      exitCode: 3,
      stdout: `{
  "target": "dev",
  "instance": "https://n8n.example.com",
  "error": {
    "kind": "unreachable",
    "call": "GET /api/v1/workflows/rep1",
    "detail": "unreachable: connect ECONNREFUSED 127.0.0.1:5678",
    "next": "lift ping --target dev"
  },
  "exitCode": 3
}
`,
      stderr: '',
    });
  });
});

describe('lift status', () => {
  test('Should list each workflow with its state when the instance is read', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['status'], context({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE)]) }));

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

    const result = await runCli(['status', '--json'], context({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE)]) }));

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
    const ctx = context();

    const result = await runCli(['status', '--managed', 'maybe'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: '--managed takes true or false, found "maybe".\n',
    });
  });

  test('Should print the error as JSON when --managed is neither true nor false and --json is given', async () => {
    const ctx = context();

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

    const result = await runCli(['status'], context({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE)]) }));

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

    const result = await runCli(['status', '--json'], context({ fetch: n8n.fetch, loadWorkflowFiles: () => Promise.resolve([fakeWorkflowFile(INVOICE)]) }));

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

describe('lift version', () => {
  test('Should print the version when it is run', async () => {
    const ctx = context();

    const result = await runCli(['version'], ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: '0.0.0\n',
      stderr: '',
    });
  });

  test('Should print the usage error when a positional is given', async () => {
    const ctx = context();

    const result = await runCli(['version', 'extra'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `Unexpected argument 'extra'. This command does not take positional arguments

Usage: lift version

Print the Boilerlift version

Options:
  -h, --help  Show this help

Exit codes:
  0  The version is printed
  1  Usage error
`,
    });
  });
});
