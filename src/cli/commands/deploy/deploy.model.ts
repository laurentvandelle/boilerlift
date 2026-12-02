import { TargetRun } from '#src/cli/targets.render';

/** How the report is worded: the --dry-run flag, and whether the command line named targets (`-t` or `--all`). */
export interface DeployFormat {
  dryRun: boolean;
  named: boolean;
}

/** The target a deploy runs on: its name, and its url, the instance the lock file records under. */
export interface DeployTarget {
  name: string;
  instance: string;
}

/** What deploy prints: the run of each target it delivered to. */
export type DeployOutput = TargetRun[];
