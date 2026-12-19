import { CliResult, Deps } from '#src/cli/cli.model';
import { TargetRun } from '#src/cli/targets.render';

/** What the command line asks: the one workflow to smoke test (every one when undefined), and the maximum wait. */
export interface SmokePrepared {
  name?: string;
  timeoutMs: number;
}

/**
 * How the output is written: with `--target <name>` in the next steps when the command line picked targets (`-t` or
 * `--all`), and the maximum wait of a smoke test, in seconds, for a timeout.
 */
export interface SmokeFormat {
  named: boolean;
  timeoutSeconds: number;
}

/** The options the handler runs with. */
export interface SmokeRunOptions extends SmokePrepared {
  /** `--yes` or `--force`: run without asking. */
  yes: boolean;
  json: boolean;
  named: boolean;
}

export type SmokeDeps = Deps<
  | 'targets'
  | 'loadCredentialsFiles'
  | 'loadWorkflowFiles'
  | 'loadSmokeFiles'
  | 'readLockFile'
  | 'ask'
  | 'isInteractive'
  | 'now'
  | 'sleep'
  | 'within'
  | 'newRunId'
>;

/**
 * What smoke prints, tagged by `kind`: the run of each target (`runs`), or a stop before anything ran, already
 * rendered: the confirmation was not yes, or could not be asked (`not-confirmed`).
 */
export type SmokeOutput = { kind: 'runs'; runs: TargetRun[] } | { kind: 'not-confirmed'; result: CliResult };
