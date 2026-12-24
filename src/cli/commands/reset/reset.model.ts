import { Deps } from '#src/cli/cli.model';
import { TargetRun } from '#src/cli/targets.render';
import { RemovalMode } from '#src/core/removal/removal.model';
import { ResetPlan } from '#src/core/reset/reset.model';

/** The needs a run of reset reads. */
export type ResetDeps = Deps<'targets' | 'loadWorkflowFiles' | 'readLockFile' | 'writeLockFile' | 'ask' | 'isInteractive' | 'progress'>;

/** What the command line asks of a run: list only, remove without asking, print JSON, and archive or delete for good. */
export interface ResetRunOptions {
  dryRun: boolean;
  yes: boolean;
  json: boolean;
  mode: RemovalMode;
}

/** The target reset runs on: its name, its url (the instance the lock file records under) and its workflows folder. */
export interface ResetTarget {
  name: string;
  instance: string;
  folder: string;
}

/** One target whose reads went through: what reset removes there, and the entries it keeps for the other targets. */
export interface PlannedReset {
  target: ResetTarget;
  plan: Extract<ResetPlan, { kind: 'ready' }>;
}

/** What the command prints: the run of its one target, or a declined confirmation, in the mode it asked about. */
export type ResetOutput = { kind: 'run'; run: TargetRun } | { kind: 'declined'; mode: RemovalMode };

/**
 * Why reset lists the workflows without removing them: `dry-run` (`--dry-run`), or `confirmation-needed` (no terminal,
 * or `--json`, and neither `--yes` nor `--force`: exit 11).
 */
export type ListingStage = 'dry-run' | 'confirmation-needed';
