import { TargetRun } from '#src/cli/targets.render';

/** The target publish runs on: its name, its url (the instance the lock file records under) and its workflows folder. */
export interface PublishTarget {
  name: string;
  instance: string;
  folder: string;
}

/** How the next steps are written: with `--target <name>` when the command line picked targets (`-t` or `--all`). */
export interface PublishFormat {
  named: boolean;
}

/** What the command prints: the run of each target, or a declined confirmation. */
export type PublishOutput = { kind: 'runs'; runs: TargetRun[] } | { kind: 'declined'; names: string[] };

