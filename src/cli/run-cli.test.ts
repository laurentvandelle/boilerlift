import { describe, expect, test } from 'vitest';
import { FakeLockFile, fakeContext, fakeLockFile, fakeSingleTarget, fakeTwoTargets } from '#src/cli/cli.fake';
import { CliResult, CommandContext, CommandDefinition } from '#src/cli/cli.model';
import { helpCommand } from '#src/cli/commands/help/help.command';
import { renderCommandHelp, renderGlobalHelp } from '#src/cli/commands/help/help.render';
import { versionCommand } from '#src/cli/commands/version/version.command';
import { defineCommand } from '#src/cli/define-command';
import { COMMANDS } from '#src/cli/registry';
import { crashResult, runCli } from '#src/cli/run-cli';

const echoCommand: CommandDefinition = defineCommand({
  name: 'echo',
  summary: 'Echo the parsed input',
  help: { exitCodes: [[0, 'The input is echoed']] },
  allowPositionals: false,
  options: {
    name: { type: 'string', short: 'n', description: 'Name to echo' },
    loud: { type: 'boolean', description: 'Shout' },
  },
  needs: [],
  modes: {},
  default: (_prepared, _deps, { options }) => Promise.resolve(`${String(options.text('name'))}${options.flag('loud') ? '!' : ''}`),
  render: (text) => ({ exitCode: 0, stdout: `${text}\n`, stderr: '' }),
});

/** A command whose `--only` is `single`, and that takes no positional and says what replaces it. */
const onceCommand: CommandDefinition = defineCommand({
  name: 'once',
  summary: 'Take one value',
  help: { noPositionals: 'once takes no name: use --only <value>.', exitCodes: [[0, 'The value is echoed']] },
  allowPositionals: false,
  options: {
    only: { type: 'string', single: true, description: 'Given once at most' },
    last: { type: 'string', description: 'The last value wins' },
  },
  needs: [],
  modes: {},
  default: (_prepared, _deps, { options }) => Promise.resolve(`${String(options.text('only'))} ${String(options.text('last'))}`),
  render: (text) => ({ exitCode: 0, stdout: `${text}\n`, stderr: '' }),
});

/** A command with two mode options: each one runs its own handler. */
const pickCommand: CommandDefinition = defineCommand({
  name: 'pick',
  summary: 'Pick one way',
  help: { exitCodes: [[0, 'The way is picked']] },
  allowPositionals: false,
  options: {
    left: { type: 'boolean', description: 'Go left', mode: true },
    right: { type: 'boolean', description: 'Go right', mode: true },
  },
  needs: [],
  modes: { left: () => Promise.resolve('left'), right: () => Promise.resolve('right') },
  default: () => Promise.resolve('straight'),
  render: (way) => ({ exitCode: 0, stdout: `${way}\n`, stderr: '' }),
});

/** A command with a bug: it throws instead of returning a CliResult. */
const throwingCommand: CommandDefinition = defineCommand({
  name: 'boom',
  summary: 'Throw',
  help: { exitCodes: [[0, 'Never']] },
  allowPositionals: false,
  options: {},
  needs: [],
  modes: {},
  default: () => Promise.reject(new Error('EACCES: permission denied, scandir workflows')),
  render: (): CliResult => ({ exitCode: 0, stdout: '', stderr: '' }),
});

/** A command that runs on targets: it prints the selection runCli handed it, then the names of the targets it runs on. */
const targetCommand: CommandDefinition = defineCommand({
  name: 'aim',
  summary: 'Print the selected targets',
  help: { exitCodes: [[0, 'The targets are printed']] },
  allowPositionals: false,
  options: {},
  needs: ['targets'],
  modes: {},
  default: (_prepared, { targets }) => Promise.resolve(targets.selected.map(({ name }) => name).join(',')),
  render: (names, { target }) => ({ exitCode: 0, stdout: `${JSON.stringify(target)} ${names}\n`, stderr: '' }),
});

/** A command that runs on one target only (`allTargets: false`): it takes --target, not --all. */
const oneTargetCommand: CommandDefinition = defineCommand({
  name: 'aim-one',
  summary: 'Print the selected target',
  help: { exitCodes: [[0, 'The target is printed']] },
  allowPositionals: false,
  options: {},
  needs: ['targets'],
  allTargets: false,
  modes: {},
  default: (_prepared, { targets }) => Promise.resolve(targets.selected.map(({ name }) => name).join(',')),
  render: (names) => ({ exitCode: 0, stdout: `${names}\n`, stderr: '' }),
});

/** A command of two words, as `creds sync`, that runs on targets and prints its selection. */
const groupedCommand: CommandDefinition = defineCommand({
  name: 'pair up',
  summary: 'Pair the targets up',
  help: { exitCodes: [[0, 'Paired']] },
  allowPositionals: false,
  options: { loud: { type: 'boolean', description: 'Shout' } },
  needs: ['targets'],
  modes: {},
  default: (_prepared, { targets }, { options }) => Promise.resolve(`${targets.selected.map(({ name }) => name).join(',')}${options.flag('loud') ? '!' : ''}`),
  render: (names) => ({ exitCode: 0, stdout: `${names}\n`, stderr: '' }),
});

const ctx: CommandContext = fakeContext({
  version: '1.2.3',
  loadProjectConfig: fakeTwoTargets(),
  registry: [helpCommand, versionCommand, echoCommand, onceCommand, pickCommand, throwingCommand, targetCommand, oneTargetCommand, groupedCommand],
});
const GLOBAL_HELP = renderGlobalHelp(ctx.registry);

describe('runCli', () => {
  test('Should list every command of the CLI when called with --help', async () => {
    const cli = fakeContext({ registry: COMMANDS });

    const result = await runCli(['--help'], cli);

    expect(result).toEqual({
      exitCode: 0,
      stderr: '',
      stdout: `Usage: lift <command> [options]

Write n8n workflows in TypeScript, test them, and lift them from dev to prod.

Commands:
  help        Show help for Boilerlift or for one command
  version     Print the Boilerlift version
  init        Create a Boilerlift project in a new folder
  ping        Check the connection to your n8n instance
  status      Show where each workflow stands on your n8n instance
  diff        Show how each workflow file differs from its n8n draft
  smoke       Run each workflow on n8n with the data of its smoke file and check its output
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

  test.each([['--version'], ['-v'], ['version']])('Should print the version when called with %s', async (arg) => {
    const args = [arg];

    const result = await runCli(args, ctx);

    expect(result).toEqual({ exitCode: 0, stdout: '1.2.3\n', stderr: '' });
  });

  test.each([['--help'], ['-h'], ['help']])('Should print the global help when called with %s', async (arg) => {
    const args = [arg];

    const result = await runCli(args, ctx);

    expect(result).toEqual({ exitCode: 0, stdout: GLOBAL_HELP, stderr: '' });
  });

  test('Should print the global help when called without arguments', async () => {
    const args: string[] = [];

    const result = await runCli(args, ctx);

    expect(result).toEqual({ exitCode: 0, stdout: GLOBAL_HELP, stderr: '' });
  });

  test('Should print the help of a command when called with --help after it', async () => {
    const args = ['version', '--help'];

    const result = await runCli(args, ctx);

    expect(result).toEqual({ exitCode: 0, stdout: renderCommandHelp(versionCommand), stderr: '' });
  });

  test('Should pass an option to the command when it is given by its short alias', async () => {
    const args = ['echo', '-n', 'lift'];

    const result = await runCli(args, ctx);

    expect(result).toEqual({ exitCode: 0, stdout: 'lift\n', stderr: '' });
  });

  test('Should pass the options to the command when they are given by their long names', async () => {
    const args = ['echo', '--name', 'lift', '--loud'];

    const result = await runCli(args, ctx);

    expect(result).toEqual({ exitCode: 0, stdout: 'lift!\n', stderr: '' });
  });

  test('Should print the usage error with the help of the command when an option marked single is given twice', async () => {
    const result = await runCli(['once', '--only', 'a', '--only=b'], ctx);

    expect(result).toEqual({ exitCode: 1, stdout: '', stderr: `--only given more than once.\n\n${renderCommandHelp(onceCommand)}` });
  });

  test('Should keep the last value of an option not marked single when it is given twice', async () => {
    const result = await runCli(['once', '--only', 'a', '--last', 'x', '--last', 'y'], ctx);

    expect(result).toEqual({ exitCode: 0, stdout: 'a y\n', stderr: '' });
  });

  test('Should print the reason of the command with its help when a positional is given to a command that names what replaces it', async () => {
    const result = await runCli(['once', 'a'], ctx);

    expect(result).toEqual({ exitCode: 1, stdout: '', stderr: `once takes no name: use --only <value>.\n\n${renderCommandHelp(onceCommand)}` });
  });

  test('Should print the global help and fail when the command is unknown', async () => {
    const args = ['foo'];

    const result = await runCli(args, ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Unknown command: foo');
    expect(result.stderr).toContain(GLOBAL_HELP);
  });

  test('Should print the global help and fail when the global option is unknown', async () => {
    const args = ['--nope'];

    const result = await runCli(args, ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Unknown option: --nope');
    expect(result.stderr).toContain(GLOBAL_HELP);
  });

  test('Should print the command help and fail when a command option is unknown', async () => {
    const args = ['echo', '--nope'];

    const result = await runCli(args, ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(renderCommandHelp(echoCommand));
  });

  test('Should fail when a command that takes no arguments gets one', async () => {
    const args = ['version', 'extra'];

    const result = await runCli(args, ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(renderCommandHelp(versionCommand));
  });

  test('Should run the handler of the mode option when it is the only one given', async () => {
    const args = ['pick', '--right'];

    const result = await runCli(args, ctx);

    expect(result).toEqual({ exitCode: 0, stdout: 'right\n', stderr: '' });
  });

  test('Should print the command help and fail when two mode options are given together', async () => {
    const args = ['pick', '--left', '--right'];

    const result = await runCli(args, ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(`--left and --right cannot be used together\n\n${renderCommandHelp(pickCommand)}`);
  });

  test('Should let the error reach the caller, not report a usage error, when a command throws', async () => {
    const run = runCli(['boom'], ctx);

    await expect(run).rejects.toThrow('EACCES: permission denied, scandir workflows');
  });
});

describe('crashResult', () => {
  test('Should exit 1 with the stack and without the help when an error escapes a command', () => {
    const error = new Error('EACCES: permission denied, scandir workflows');

    const result = crashResult(error);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(`${error.stack ?? ''}\n`);
    expect(result.stderr).toContain('Error: EACCES: permission denied, scandir workflows\n    at ');
    expect(result.stderr).not.toContain('Usage:');
  });

  test('Should print the value when something other than an Error is thrown', () => {
    const result = crashResult('plain string');

    expect(result).toEqual({ exitCode: 1, stdout: '', stderr: 'plain string\n' });
  });

  test('Should exit 1 with a usage error when --target and --all are given together', async () => {
    const result = await runCli(['aim', '--target', 'prod', '--all'], ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('--target and --all cannot be used together');
  });

  test('Should pass the named target to the command when --target follows the command name', async () => {
    const result = await runCli(['aim', '-t', 'prod'], ctx);

    expect(result.stdout).toBe('{"kind":"one","name":"prod"} prod\n');
  });

  test('Should pass the target options to the command when they come before the command name', async () => {
    const result = await runCli(['--target', 'prod', 'aim'], ctx);

    expect(result.stdout).toBe('{"kind":"one","name":"prod"} prod\n');
  });

  test('Should select every target when --all is given', async () => {
    const result = await runCli(['--all', 'aim'], ctx);

    expect(result.stdout).toBe('{"kind":"all"} dev,prod\n');
  });

  test('Should select the default target when neither --target nor --all is given', async () => {
    const single = fakeContext({ registry: ctx.registry, loadProjectConfig: fakeSingleTarget() });

    const result = await runCli(['aim'], single);

    expect(result.stdout).toBe('{"kind":"default"} dev\n');
  });

  test('Should reject --target as an unknown option when the command runs on no target', async () => {
    const result = await runCli(['version', '--target', 'prod'], ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Unknown option '--target'");
  });

  test('Should list the target options in the help of a command when it runs on targets', async () => {
    const result = await runCli(['aim', '--help'], ctx);

    expect(result.stdout).toContain('-t, --target <name>  Run on this target of boilerlift.config.ts');
  });

  test('Should reject --all as an unknown option when the command runs on one target only', async () => {
    const result = await runCli(['aim-one', '--all'], ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Unknown option '--all'");
  });

  test('Should reject --all before the name as an unknown option when the command runs on one target only', async () => {
    const result = await runCli(['--all', 'aim-one'], ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Unknown option '--all'");
  });

  test('Should run on the named target when a command that runs on one target only gets --target', async () => {
    const result = await runCli(['aim-one', '-t', 'prod'], ctx);

    expect(result).toEqual({ exitCode: 0, stdout: 'prod\n', stderr: '' });
  });

  test('Should leave --all out of the help when the command runs on one target only', async () => {
    const result = await runCli(['aim-one', '--help'], ctx);

    expect(result.stdout).toContain('Usage: lift aim-one [--target <name>]\n');
    expect(result.stdout).toContain('-t, --target <name>  Run on this target of boilerlift.config.ts');
    expect(result.stdout).toContain('With several, name one with --target.\n');
    expect(result.stdout).not.toContain('--all');
  });

  test('Should name --target alone as the fix when a command that runs on one target only names none of several', async () => {
    const result = await runCli(['aim-one'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'boilerlift.config.ts declares several targets, and the command names none.\nAvailable targets: dev, prod\nName one with --target <name>.\n',
    });
  });

  test('Should run a command of two words with its options when both words are given', async () => {
    const result = await runCli(['pair', 'up', '--target', 'prod', '--loud'], ctx);

    expect(result.stdout).toBe('prod!\n');
  });

  test('Should take the target options before a command of two words when they lead', async () => {
    const result = await runCli(['--target', 'dev', 'pair', 'up'], ctx);

    expect(result.stdout).toBe('dev\n');
  });

  test('Should name both words as an unknown command when the second word is not a command of the group', async () => {
    const result = await runCli(['pair', 'down'], ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Unknown command: pair down');
  });
});

// The whole output through runCli: exit code, stdout and stderr, byte for byte.

/** A context of the real registry on the single target `dev` at https://n8n.example.com, with an empty lock file. */
function runCliContext(overrides: Partial<CommandContext> = {}, lock: FakeLockFile = fakeLockFile()): CommandContext {
  return fakeContext({ registry: COMMANDS, loadProjectConfig: fakeSingleTarget(), ...lock.context, ...overrides });
}

describe('lift help, whole output through runCli', () => {
  test('Should print the global help when no command is given', async () => {
    const ctx = runCliContext();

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
  diff        Show how each workflow file differs from its n8n draft
  smoke       Run each workflow on n8n with the data of its smoke file and check its output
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
    const ctx = runCliContext();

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
  diff        Show how each workflow file differs from its n8n draft
  smoke       Run each workflow on n8n with the data of its smoke file and check its output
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
    const ctx = runCliContext();

    const result = await runCli(['help', 'deploy'], ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: `Usage: lift deploy [--target <name> | --all] [--dry-run] [--skip-node-check] [--json]

Deliver your workflows to your n8n instance as drafts

Delivers every workflow in the workflows folder of a target of ./boilerlift.config.ts
(*.workflow.ts with a default export), pasted from an n8n export, to its n8n instance:
  new workflows are created (never published) and their n8n ids recorded in ./boilerlift.lock.json,
  changed workflows are updated as drafts: the published version keeps running until
  lift publish publishes them,
  unchanged workflows are skipped,
  workflows deleted (archived) in the n8n editor are restored as unpublished drafts.
The stable name is the file name without .workflow.ts: 1 to 64 of a-z, 0-9 and -.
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

When workflows use community nodes (from an npm package installed on the instance), deploy first
reads the packages installed there, which needs the communityPackage:list scope. A node the
instance cannot run stops that target before anything is written: its package is not installed or
failed to load, the package does not have the node, or its typeVersion is newer than the installed
one. A disabled node is only a warning. If the packages cannot be read, deploy goes on with a
warning. A package installed by hand on the server is not in the list of n8n: use
--skip-node-check. Private CUSTOM.* nodes are not checked.

Native nodes, the ones n8n ships itself, are checked against the n8n version of the instance. Its
nodes are read from https://cdn.jsdelivr.net, which gets that version only: never your workflows,
the url or the API key. An unknown type or typeVersion stops the target as above. If the version
or its nodes cannot be read, deploy goes on with a warning. A node that a setting of the server
hides is not reported. --skip-node-check turns this check off too.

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
      --dry-run          Show what deploy would do; write nothing
      --skip-node-check  Deploy without checking that the instance has the nodes
      --json             Print the report as JSON
  -t, --target <name>    Run on this target of boilerlift.config.ts
      --all              Run on every target, in the order boilerlift.config.ts declares them
  -h, --help             Show this help

Exit codes:
  0   Every workflow delivered, or nothing to deploy
  1   Usage error, missing or invalid boilerlift.config.ts, unknown target, missing API key or workflows folder, targets sharing a workflow on one instance, or invalid workflow files
  3   The n8n instance cannot be reached
  4   The API key is rejected
  5   At least one workflow failed; the others were delivered
  6   The instance is older than n8n 2.35.0: nothing was written
  7   A workflow was created but boilerlift.lock.json could not be written: the run stopped there
  8   Workflows use credentials the target does not provide: nothing was written to it
  9   Workflows use credential(), and the API key lacks the credential:list scope: nothing was written to the target
  16  Workflows use community or native nodes the instance cannot run: nothing was written to the target
With --all, the exit code is the highest of the targets.
`,
      stderr: '',
    });
  });

  test('Should print the help of the command when --help follows it', async () => {
    const ctx = runCliContext();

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
    const ctx = runCliContext();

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
  diff        Show how each workflow file differs from its n8n draft
  smoke       Run each workflow on n8n with the data of its smoke file and check its output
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
    const ctx = runCliContext();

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
  diff        Show how each workflow file differs from its n8n draft
  smoke       Run each workflow on n8n with the data of its smoke file and check its output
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
    const ctx = runCliContext();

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
  diff        Show how each workflow file differs from its n8n draft
  smoke       Run each workflow on n8n with the data of its smoke file and check its output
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
