import { Progress, TargetProgress } from '#src/core/common/progress.model';
import { CredentialEntry, CredentialsFile } from '#src/core/compile/credential.model';
import { SmokeFileLoader } from '#src/core/compile/smoke.model';
import { LoadProblem, LocalWorkflow, StableName, WorkflowFileLoader } from '#src/core/compile/workflow.model';
import { LockFileError, LockReader } from '#src/core/lock/lock-file.model';
import { ConnectedTarget, N8nClient, WorkflowId } from '#src/core/n8n/n8n.model';
import { LeftoverSweep, PlannedSmoke, SmokeResult } from '#src/core/smoke/smoke.model';
import { StatusError, StatusReadError } from '#src/core/status/status.model';

/** The local fields of a workflow of the project, as publish reports it. */
export interface PublishedWorkflow {
  stableName: StableName;
  path: string;
  name: string;
  id: WorkflowId;
}

/**
 * What publish does, or would do, with one workflow of the plan:
 * - `to-publish`: its draft holds the local file and is waiting to be published (`draft-pending`).
 * - `already-published`: a named workflow whose published version already holds the local file (`up-to-date`).
 * - `refused`: a named workflow whose local file differs from the draft (`differs`): deploy it first. The run exits 5.
 * - `differs`: without names, a workflow whose local file differs from the draft, often after a change made in the n8n
 *   editor. It is reported so that it is not left out without a word, never published, and not an error.
 */
export type PlannedPublish = PublishedWorkflow & { action: 'to-publish' | 'already-published' | 'refused' | 'differs' };

/**
 * Why a name given on the command line is unknown on a target, tagged by `reason`: no workflow file has that stable
 * name (`no-file`), the lock file records no id for it or n8n no longer has that id (`not-deployed`), or it is archived
 * in n8n (`archived`). Any unknown name stops publish before anything is asked or published.
 */
export interface UnknownName {
  name: string;
  reason: 'no-file' | 'not-deployed' | 'archived';
}

/**
 * What publish found on one target, from reads only:
 * - `ready`: the workflows of the plan, in stable-name order; empty when nothing is waiting.
 * - `unknown-names`: names that match no deployed workflow. Nothing is published, on any target.
 * - `stopped`: a read failed, or a `credential()` marker does not resolve (status' error). Nothing is published, on any
 *   target.
 */
export type PublishPlan =
  | { kind: 'ready'; workflows: PlannedPublish[] }
  | { kind: 'unknown-names'; unknown: UnknownName[] }
  | { kind: 'stopped'; error: StatusError };

export interface PlanPublishInput {
  workflows: LocalWorkflow[];
  client: N8nClient;
  /** The ids the lock file records for this instance, by stable name (`managedIds`). The only workflows publish touches. */
  managed: Map<StableName, WorkflowId>;
  /** The stable names given on the command line. Empty: every workflow whose draft is waiting to be published. */
  names: string[];
  /** The name of the target: the credential hints name it. */
  target: string;
  /** The credential list of the target (`credentials/<target>.ts`), through which `credential()` markers resolve. */
  credentials: readonly CredentialEntry[];
  /** Told of each progress step on the target as it starts. */
  progress: TargetProgress;
}

/**
 * Why n8n did not publish one workflow, tagged by `kind`: no answer or not the n8n public API (`unreachable`), the API
 * key is rejected (`key-rejected`), or n8n answered another error, such as a workflow it cannot publish (`rejected`).
 */
export interface PublishFailure {
  kind: 'unreachable' | 'key-rejected' | 'rejected';
  /** The call that failed, for example `POST /api/v1/workflows/abc/activate`. */
  call: string;
  detail: string;
}

/**
 * The smoke test of one workflow that publish was to publish (`to-publish`), tagged by `outcome`:
 * - `passed`: its smoke test passed.
 * - `failed`: its smoke test failed, or timed out (`result.outcome` `timed-out`, the timeout as its reason).
 * - `not-run`: it has a smoke file, but a smoke test before it could not run, which stopped every smoke test.
 * - `skipped`: it has a smoke file, and `--skip-smoke` skipped it.
 * - `none`: it has no smoke file.
 */
export type PublishSmoke =
  | { outcome: 'passed'; result: Extract<SmokeResult, { outcome: 'passed' }> }
  | { outcome: 'failed'; result: Extract<SmokeResult, { outcome: 'failed' | 'timed-out' }> }
  | { outcome: 'not-run' }
  | { outcome: 'skipped' }
  | { outcome: 'none' };

/** What publish did with one workflow of the plan. `smoke`: its smoke test when it was to publish, else null. */
export type PublishResult = PublishedWorkflow & { smoke: PublishSmoke | null } & (
    | { action: 'published' }
    | { action: 'already-published' }
    | { action: 'refused' }
    | { action: 'differs' }
    | { action: 'failed'; error: PublishFailure }
  );

/**
 * What publish did on one target. Its outcome is `partial` when a workflow was refused or failed; the others are still
 * published. A `differs` workflow, found without names, does not change the outcome.
 */
export interface PublishReport {
  results: PublishResult[];
  outcome: 'completed' | 'partial';
}

/**
 * What publish found on one target, from reads only, tagged by `kind`:
 * - `invalid-files`: a workflow file of its folder does not load.
 * - `invalid-smoke-files`: a smoke file does not load, has no workflow file next to it, or names a node the workflow
 *   does not have. Never with `--skip-smoke`.
 * - `invalid-lock-file`: the lock file cannot be read.
 * - `not-ready`: a name is unknown there, or a read failed (`PublishPlan` other than `ready`).
 * - `ready`: the workflows of its plan, in stable-name order; empty when nothing is waiting. `smokes`: the smoke tests
 *   of its `to-publish` workflows that have a smoke file, run before anything is published; `skipped`: the `to-publish`
 *   workflows that have one, under `--skip-smoke`.
 */
export type TargetPublishPlan =
  | { kind: 'invalid-files'; target: ConnectedTarget; problems: LoadProblem[] }
  | { kind: 'invalid-smoke-files'; target: ConnectedTarget; problems: LoadProblem[] }
  | { kind: 'invalid-lock-file'; target: ConnectedTarget; error: LockFileError }
  | { kind: 'not-ready'; target: ConnectedTarget; plan: Exclude<PublishPlan, { kind: 'ready' }> }
  | { kind: 'ready'; target: ConnectedTarget; workflows: PlannedPublish[]; smokes: PlannedSmoke[]; skipped: StableName[] };

/** A target whose plan is ready to publish. */
export type ReadyPublish = Extract<TargetPublishPlan, { kind: 'ready' }>;

/**
 * What publish found on every selected target, tagged by `kind`. Nothing is published yet:
 * - `held-back`: at least one target is not ready, so nothing is published on any target. Every plan, in order.
 * - `needs-confirmation`: every target is ready and a draft waits to be published: publish asks first.
 * - `ready`: every target is ready and no draft waits: publish reports without asking.
 */
export type PublishRun =
  | { kind: 'held-back'; plans: TargetPublishPlan[] }
  | { kind: 'needs-confirmation'; ready: ReadyPublish[] }
  | { kind: 'ready'; ready: ReadyPublish[] };

export interface PublishTargetsInput {
  /** The selected targets, in the order publish reads them. */
  targets: readonly ConnectedTarget[];
  /** The stable names given on the command line. Empty: every workflow whose draft is waiting to be published. */
  names: string[];
  /** `--skip-smoke`: publish without running any smoke test. */
  skipSmoke: boolean;
}

/** The ports publish reads the project through. It never writes the lock file. */
export interface PublishPorts {
  /** Imports the credential lists of a folder. Called before `loadWorkflowFiles`: the lists give `credential()` its types. */
  loadCredentialsFiles: (dir: string) => Promise<CredentialsFile[]>;
  loadWorkflowFiles: WorkflowFileLoader;
  loadSmokeFiles: SmokeFileLoader;
  lock: LockReader;
  /** Told of each progress step as it starts. */
  progress: Progress;
}

/**
 * What the smoke tests of one target left beside the outcome of each workflow: the leftovers of earlier runs swept at
 * the start, and the call that stopped them (`error`): the instance is unreachable, rejects the API key, or did not
 * create a smoke temp workflow.
 */
export interface PublishSmokeRun {
  leftovers: LeftoverSweep;
  error?: StatusReadError;
}

/** What publish did on one target: what it published, and what its smoke tests left. */
export interface TargetPublished {
  target: ConnectedTarget;
  report: PublishReport;
  smoke: PublishSmokeRun;
}

/** One workflow of the plan of a target where nothing was published, with its smoke test when it was to publish. */
export type BlockedPublish = PlannedPublish & { smoke: PublishSmoke | null };

/** A target where nothing was published because a smoke test failed or could not run, on it or on another target. */
export interface TargetSmokeBlocked {
  target: ConnectedTarget;
  workflows: BlockedPublish[];
  smoke: PublishSmokeRun;
}

/**
 * What publish did once confirmed, tagged by `kind`:
 * - `published`: every smoke test passed (or none ran): the drafts were published on each target.
 * - `smoke-blocked`: a smoke test failed, or one could not run (then a target's `smoke.error`): nothing was published,
 *   on any target.
 */
export type PublishApplied = { kind: 'published'; targets: TargetPublished[] } | { kind: 'smoke-blocked'; targets: TargetSmokeBlocked[] };
