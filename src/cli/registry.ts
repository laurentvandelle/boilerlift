import { CommandDefinition } from '#src/cli/cli.model';
import { apiCommand } from '#src/cli/commands/api/api.command';
import { cleanCommand } from '#src/cli/commands/clean/clean.command';
import { credsSyncCommand } from '#src/cli/commands/creds-sync/creds-sync.command';
import { deployCommand } from '#src/cli/commands/deploy/deploy.command';
import { diffCommand } from '#src/cli/commands/diff/diff.command';
import { helpCommand } from '#src/cli/commands/help/help.command';
import { initCommand } from '#src/cli/commands/init/init.command';
import { publishCommand } from '#src/cli/commands/publish/publish.command';
import { resetCommand } from '#src/cli/commands/reset/reset.command';
import { pingCommand } from '#src/cli/commands/ping/ping.command';
import { smokeCommand } from '#src/cli/commands/smoke/smoke.command';
import { statusCommand } from '#src/cli/commands/status/status.command';
import { versionCommand } from '#src/cli/commands/version/version.command';

export const COMMANDS: readonly CommandDefinition[] = [
  helpCommand,
  versionCommand,
  initCommand,
  pingCommand,
  statusCommand,
  diffCommand,
  smokeCommand,
  deployCommand,
  publishCommand,
  cleanCommand,
  resetCommand,
  credsSyncCommand,
  apiCommand,
];
