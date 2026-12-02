import { CommandDefinition } from '#src/cli/cli.model';
import { HelpOutput } from '#src/cli/commands/help/help.model';
import { renderHelpOutput } from '#src/cli/commands/help/help.render';
import { defineCommand } from '#src/cli/define-command';
import { EXIT_OK, EXIT_USAGE } from '#src/cli/exit-codes';

export const helpCommand: CommandDefinition = defineCommand({
  name: 'help',
  summary: 'Show help for Boilerlift or for one command',
  help: {
    positionals: '[command]',
    exitCodes: [
      [EXIT_OK, 'The help is printed'],
      [EXIT_USAGE, 'Unknown command'],
    ],
  },
  allowPositionals: true,
  options: {},
  needs: ['registry'],
  modes: {},
  default: (_prepared, { registry }, { positionals }) => Promise.resolve(help(positionals, registry)),
  render: (output, { deps: { registry } }) => renderHelpOutput(output, registry),
});

function help(positionals: string[], registry: readonly CommandDefinition[]): HelpOutput {
  // A command of two words, such as `creds sync`, is named by two positionals.
  const name = positionals.join(' ');
  if (name === '') {
    return { kind: 'global' };
  }
  const command = registry.find((candidate) => candidate.name === name);
  return command === undefined ? { kind: 'unknown', name } : { kind: 'command', command };
}
