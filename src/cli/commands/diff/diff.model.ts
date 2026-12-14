import { TargetRun } from '#src/cli/targets.render';

/** The target diff runs on: its name, its url and its workflows folder. */
export interface DiffTarget {
  name: string;
  instance: string;
  folder: string;
}

/** How the next steps are written: with `--target <name>` when the command line picked targets (`-t` or `--all`). */
export interface DiffFormat {
  named: boolean;
}

/** What diff prints: the run of each target it read. */
export type DiffOutput = TargetRun[];
