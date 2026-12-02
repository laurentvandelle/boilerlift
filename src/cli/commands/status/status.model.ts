import { TargetRun } from '#src/cli/targets.render';

/** The target status runs on: its name, its url (the instance the lock file records under) and its workflows folder. */
export interface StatusTarget {
  name: string;
  instance: string;
  folder: string;
}

/** How the next steps are written: with `--target <name>` when the command line picked targets (`-t` or `--all`). */
export interface StatusFormat {
  named: boolean;
  /** The workflows of the project are shown (not `--managed=false`): an empty project then gets its message. */
  managed: boolean;
}

/** What status prints: the run of each target it read. */
export type StatusOutput = TargetRun[];
