import { describe, expect, test } from 'vitest';
import { FakeLockFile, fakeContext, fakeLockFile, fakeSingleTarget } from '#src/cli/cli.fake';
import { versionCommand } from '#src/cli/commands/version/version.command';
import { runCli } from '#src/cli/run-cli';
import { CommandContext } from '#src/cli/cli.model';

// The whole output through runCli: exit code, stdout and stderr, byte for byte.

/** A context of versionCommand on the single target `dev` at https://n8n.example.com, with an empty lock file. */
function runCliContext(overrides: Partial<CommandContext> = {}, lock: FakeLockFile = fakeLockFile()): CommandContext {
  return fakeContext({ registry: [versionCommand], loadProjectConfig: fakeSingleTarget(), ...lock.context, ...overrides });
}

describe('lift version, whole output through runCli', () => {
  test('Should print the version when it is run', async () => {
    const ctx = runCliContext();

    const result = await runCli(['version'], ctx);

    expect(result).toEqual({
      exitCode: 0,
      stdout: '0.0.0\n',
      stderr: '',
    });
  });

  test('Should print the usage error when a positional is given', async () => {
    const ctx = runCliContext();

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
