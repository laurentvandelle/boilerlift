import { Deps } from '#src/cli/cli.model';
import { TargetRun } from '#src/cli/targets.render';
import { CleanGroups } from '#src/core/clean/clean.model';
import { RemovalMode } from '#src/core/removal/removal.model';

/** The needs a run of clean reads. */
export type CleanDeps = Deps<'targets' | 'loadWorkflowFiles' | 'readLockFile' | 'writeLockFile' | 'ask' | 'isInteractive' | 'progress'>;

/**
 * What the command line asks of a run: list only, clean without asking, print JSON, write `--target` in next steps, and
 * archive or delete for good.
 */
export interface CleanRunOptions {
  dryRun: boolean;
  yes: boolean;
  json: boolean;
  named: boolean;
  mode: RemovalMode;
}

/** The target clean runs on: its name, its url (the instance the lock file records under) and its workflows folder. */
export interface CleanTarget {
  name: string;
  instance: string;
  folder: string;
}

/**
 * How the output is written: next steps with `--target <name>` when the command line picked targets (`-t` or `--all`),
 * and the wording of `mode`: archive, or delete for good (`--delete`, which every next step to clean again keeps).
 */
export interface CleanFormat {
  named: boolean;
  mode: RemovalMode;
}

/** One target whose reads went through, with the groups clean found there. */
export interface PlannedTarget {
  target: CleanTarget;
  groups: CleanGroups;
}

/**
 * What the command prints: the run of each target, the invalid lock file on each selected target (read before any
 * target), or a declined confirmation, in the mode it asked about.
 */
export type CleanOutput =
  | { kind: 'runs'; runs: TargetRun[] }
  | { kind: 'invalid-lock-file'; runs: TargetRun[] }
  | { kind: 'declined'; mode: RemovalMode };

/**
 * Why clean lists the removed workflows without archiving them: `dry-run` (`--dry-run`), or `confirmation-needed` (no
 * terminal, or `--json`, and neither `--yes` nor `--force`: exit 11).
 */
export type ListingStage = 'dry-run' | 'confirmation-needed';
