import { Progress } from '#src/core/common/progress.model';
import { CredentialsFile } from '#src/core/compile/credential.model';
import { LocalSmoke, SmokeFileLoader } from '#src/core/compile/smoke.model';
import { LoadProblem, LocalWorkflow, StableName, WorkflowFileLoader } from '#src/core/compile/workflow.model';
import { LockFileError, LockReader } from '#src/core/lock/lock-file.model';
import { ConnectedTarget, WorkflowId } from '#src/core/n8n/n8n.model';
import { RecordedWorkflow, StatusError, StatusReadError } from '#src/core/status/status.model';

/** A workflow of the project, as a smoke result names it. */
export interface SmokeWorkflow {
  stableName: StableName;
  path: string;
  name: string;
}

/**
 * One smoke test ready to run: the workflow with its `credential()` markers resolved for the target, its smoke test,
 * and whether its n8n draft differs from the local file (state `differs` of status): the result then carries a note.
 */
export interface PlannedSmoke {
  workflow: LocalWorkflow;
  smoke: LocalSmoke;
  differs: boolean;
}

/**
 * What smoke read on one target before running anything, tagged by `kind`. Every kind but `ready` stops the whole run
 * before anything is created on any target.
 * - `invalid-files`: a workflow file of its folder does not load.
 * - `invalid-smoke-files`: a smoke file does not load, has no workflow file next to it, or names a node the workflow
 *   does not have (or a `trigger` that is not a trigger node).
 * - `invalid-lock-file`: the lock file cannot be read.
 * - `unknown-id`: the id given (`--id`) is recorded in the lock file for no workflow of the target; `available` lists
 *   its workflows, each with the id recorded for it, if any.
 * - `no-smoke-file`: the workflow picked by its id has no smoke file.
 * - `stopped`: a `credential()` marker does not resolve on the target, or a read of the instance failed.
 * - `ready`: the smoke tests to run, and the workflows of the target that have no smoke file (`untested`).
 */
export type TargetSmokePlan =
  | { kind: 'invalid-files'; target: ConnectedTarget; problems: LoadProblem[] }
  | { kind: 'invalid-smoke-files'; target: ConnectedTarget; problems: LoadProblem[] }
  | { kind: 'invalid-lock-file'; target: ConnectedTarget; error: LockFileError }
  | { kind: 'unknown-id'; target: ConnectedTarget; id: string; available: RecordedWorkflow[] }
  | { kind: 'no-smoke-file'; target: ConnectedTarget; workflow: SmokeWorkflow }
  | { kind: 'stopped'; target: ConnectedTarget; error: StatusError }
  | { kind: 'ready'; target: ConnectedTarget; smokes: PlannedSmoke[]; untested: SmokeWorkflow[] };

export type ReadyPlan = Extract<TargetSmokePlan, { kind: 'ready' }>;

/**
 * What smoke plans for the selected targets, tagged by `kind`:
 * - `held-back`: a target is not ready; nothing runs anywhere.
 * - `nothing-to-run`: every target is ready, and none has a smoke test to run.
 * - `needs-confirmation`: the smoke tests run once the command has a yes (`isSmokeConfirmed`) or `--yes`.
 */
export type SmokePlan =
  | { kind: 'held-back'; plans: TargetSmokePlan[] }
  | { kind: 'nothing-to-run'; plans: ReadyPlan[] }
  | { kind: 'needs-confirmation'; plans: ReadyPlan[] };

/**
 * One node whose output does not match the smoke file:
 * - `not-run`: the node did not run.
 * - `count`: it output another number of items.
 * - `value`: the field at `path` (`[0].customer.email`) is not the expected value. A field the node did not output is
 *   received as `undefined`.
 */
export type NodeMismatch =
  | { node: string; kind: 'not-run' }
  | { node: string; kind: 'count'; expected: number; received: number }
  | { node: string; kind: 'value'; path: string; expected: unknown; received: unknown };

/**
 * Why a smoke test failed without a mismatch: the execution ended with an error, a call to the instance failed, or
 * there was no input to run with (the smoke file sets none, and `before` returned none).
 */
export type SmokeError =
  | { kind: 'execution'; message: string; node?: string; status: string }
  | { kind: 'call'; call: string; detail: string }
  | { kind: 'no-input'; message: string };

/**
 * A smoke hook that failed: it threw, it ran past the maximum wait, or `before` returned an input that is not a list
 * of items. Apart from `error`, which keeps the error of the run.
 */
export interface SmokeHookError {
  hook: 'before' | 'after';
  message: string;
}

/**
 * What became of the smoke temp workflow after its smoke test: removed, never created, or still on the instance
 * because its removal failed (the next run removes it).
 */
export type TempRemoval = { status: 'removed' } | { status: 'not-created' } | { status: 'failed'; id: WorkflowId; call: string; detail: string };

/**
 * The result of one smoke test, tagged by `outcome`. `executionId` is null when no execution was found. `hookError` is
 * the smoke hook that failed, or null.
 * - `passed`: every node of `expected` output what the smoke file expects, and no hook failed.
 * - `failed`: a node did not (`mismatches`), the execution or a call failed (`error`), or a hook threw.
 * - `timed-out`: the execution, or a hook, did not end within the maximum wait, `timeoutMs`: the `timeout` of the
 *   smoke file (`smoke-file`), or the default of the run (`run`).
 */
export type SmokeResult = SmokeWorkflow & { differs: boolean; removal: TempRemoval; hookError: SmokeHookError | null } & (
  | { outcome: 'passed'; executionId: string }
  | { outcome: 'failed'; executionId: string | null; mismatches: NodeMismatch[]; error?: SmokeError }
  | { outcome: 'timed-out'; executionId: string | null; timeoutMs: number; timeoutFrom: 'smoke-file' | 'run' }
);

/** A smoke temp workflow left by an earlier run, older than the maximum wait, that smoke could not remove. */
export interface LeftoverFailure {
  id: WorkflowId;
  name: string;
  call: string;
  detail: string;
}

/** The leftovers of earlier runs that smoke removed at the start, and the ones it could not. */
export interface LeftoverSweep {
  removed: WorkflowId[];
  failed: LeftoverFailure[];
}

/**
 * The smoke tests of one target, in the order they ran, the workflows with no smoke file, and the leftovers swept at
 * the start. `error`: a call that stops the target (the instance is unreachable, or rejects the API key); the smoke
 * tests after it did not run.
 */
export interface SmokeReport {
  results: SmokeResult[];
  untested: SmokeWorkflow[];
  leftovers: LeftoverSweep;
  error?: StatusReadError;
}

export interface TargetSmokeReport {
  target: ConnectedTarget;
  report: SmokeReport;
}

export interface SmokeTargetsInput {
  /** The selected targets, in the order smoke reads and runs them. */
  targets: readonly ConnectedTarget[];
  /** The n8n id the lock file records for the one workflow to smoke test, on each target; every one when undefined. */
  id?: string;
}

/** The ports smoke reads the project through. It never writes to the project. */
export interface SmokePorts {
  /** Imports the credential lists of a folder. Called before `loadWorkflowFiles`: the lists give `credential()` its types. */
  loadCredentialsFiles: (dir: string) => Promise<CredentialsFile[]>;
  loadWorkflowFiles: WorkflowFileLoader;
  loadSmokeFiles: SmokeFileLoader;
  lock: LockReader;
  /** Told of each progress step as it starts. */
  progress: Progress;
}

/** Time, as smoke reads and waits for it: ms since the epoch, a pause of `ms`, and a wait bounded to `ms`. */
export interface Clock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** Waits for `promise` for `ms` at most: its value, or `timed-out` past `ms`. A rejection is passed on. */
  within: <T>(promise: Promise<T>, ms: number) => Promise<Bounded<T>>;
}

/** What a wait bounded by `Clock.within` gives: the value of the promise, or `timed-out`. */
export type Bounded<T> = { status: 'settled'; value: T } | { status: 'timed-out' };

export interface SmokeRunOptions {
  /**
   * The maximum wait of a smoke test whose smoke file sets no `timeout`, in ms: past it, the smoke test has timed out.
   * The `timeout` of a smoke file wins.
   */
  timeoutMs: number;
  clock: Clock;
  /** A new run id, unique on the instance: it names the smoke temp workflow and its webhook. */
  runId: () => string;
  /** Told of each progress step as it starts: one per smoke test, from its `before` hook to its removal. */
  progress: Progress;
  /**
   * When true, the first smoke test that cannot run stops the whole run: a call that stops its target (the instance is
   * unreachable, or rejects the API key), or a smoke temp workflow that could not be created. No further smoke test
   * runs, on any target. Publish runs this way; lift smoke does not, and the next targets still run.
   */
  haltOnStop?: boolean;
}
