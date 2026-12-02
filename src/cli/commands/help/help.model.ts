import { CommandDefinition } from '#src/cli/cli.model';

/** What lift help prints: the global help, the help of one command, or the name no command has. */
export type HelpOutput = { kind: 'global' } | { kind: 'command'; command: CommandDefinition } | { kind: 'unknown'; name: string };
