import { CliResult } from '#src/cli/cli.model';
import { VersionOutput } from '#src/cli/commands/version/version.model';
import { EXIT_OK } from '#src/cli/exit-codes';

/** The Boilerlift version, alone on stdout. */
export function renderVersion(version: VersionOutput): CliResult {
  return { exitCode: EXIT_OK, stdout: `${version}\n`, stderr: '' };
}
