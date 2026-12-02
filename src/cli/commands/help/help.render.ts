import { CliResult, CommandDefinition, CommandOption } from '#src/cli/cli.model';
import { HelpOutput } from '#src/cli/commands/help/help.model';
import { GLOBAL_OPTIONS, commandOptions } from '#src/cli/options';
import { ONE_TARGET_HELP, TARGETS_HELP } from '#src/cli/targets.render';
import { usageError } from '#src/cli/errors.render';
import { EXIT_OK } from '#src/cli/exit-codes';

/** A help text on stdout, exit 0. */
export function renderHelp(help: string): CliResult {
  return { exitCode: EXIT_OK, stdout: help, stderr: '' };
}

/** What lift help prints: the global help or the help of one command on stdout, or the usage error of an unknown name. */
export function renderHelpOutput(output: HelpOutput, registry: readonly CommandDefinition[]): CliResult {
  switch (output.kind) {
  case 'global':
    return renderHelp(renderGlobalHelp(registry));
  case 'command':
    return renderHelp(renderCommandHelp(output.command));
  case 'unknown':
    return unknownCommand(output.name, registry);
  }
}

/** The usage error for a name that no registered command has, with the global help. */
export function unknownCommand(name: string, registry: readonly CommandDefinition[]): CliResult {
  return usageError(`Unknown command: ${name}`, renderGlobalHelp(registry));
}

export function renderGlobalHelp(registry: readonly CommandDefinition[]): string {
  const commands = table(registry.map((command): Row => [command.name, command.summary]));
  const options = table(optionRows(GLOBAL_OPTIONS));
  return `Usage: lift <command> [options]

Write n8n workflows in TypeScript, test them, and lift them from dev to prod.

Commands:
${commands}
Options:
${options}
Run \`lift help <command>\` for the options of one command.
\`boilerlift\` is an alias of \`lift\`.
`;
}

/**
 * The help of one command, built from its definition: the usage line (from its name, positionals and options), the
 * summary, the description, how it picks its targets (when it needs them), its options with `-h, --help`, and its exit
 * codes.
 */
export function renderCommandHelp(command: CommandDefinition): string {
  const sections = [
    `Usage: ${usageLine(command)}`,
    command.summary,
    ...(command.help.description === undefined ? [] : [command.help.description]),
    ...(command.targets ? [command.allTargets ? TARGETS_HELP : ONE_TARGET_HELP] : []),
    `Options:\n${table(optionRows(commandOptions(command)))}`,
    `Exit codes:\n${table(command.help.exitCodes.map(([code, meaning]): Row => [String(code), meaning]))}${
      command.targets && command.allTargets ? 'With --all, the exit code is the highest of the targets.\n' : ''
    }`,
  ];
  return sections.map((section) => section.replace(/\n$/, '')).join('\n\n') + '\n';
}

/**
 * `lift <name> [positionals] [--target <name> | --all] [--flag] [--text <text>]`, from the declared options and the
 * target options when the command needs targets; `--help` is left out.
 */
function usageLine(command: CommandDefinition): string {
  const options = Object.entries(command.options).map(([name, option]) =>
    option.type === 'string' ? `[--${name} <${option.valueName ?? name}>]` : `[--${name}]`,
  );
  return [
    'lift',
    command.name,
    ...(command.help.positionals === undefined ? [] : [command.help.positionals]),
    ...(command.targets ? [command.allTargets ? '[--target <name> | --all]' : '[--target <name>]'] : []),
    ...options,
  ].join(' ');
}

/** One line of a help table: the left column, then its description. */
type Row = [string, string];

function optionRows(options: Readonly<Record<string, CommandOption>>): Row[] {
  return Object.entries(options).map(([name, option]): Row => {
    const flag = option.short === undefined ? `    --${name}` : `-${option.short}, --${name}`;
    const value = option.type === 'string' ? ` <${option.valueName ?? name}>` : '';
    return [`${flag}${value}`, option.description];
  });
}

function table(rows: readonly (readonly [string, string])[]): string {
  const width = Math.max(...rows.map(([left]) => left.length));
  return rows.map(([left, right]) => `  ${left.padEnd(width)}  ${right}\n`).join('');
}
