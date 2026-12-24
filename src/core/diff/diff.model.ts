import { Progress } from '#src/core/common/progress.model';
import { CredentialsFile } from '#src/core/compile/credential.model';
import { LoadProblem, StableName, WorkflowFileLoader } from '#src/core/compile/workflow.model';
import { WorkflowChange } from '#src/core/deliver/normalize';
import { LockFileError, LockReader } from '#src/core/lock/lock-file.model';
import { ConnectedTarget, WorkflowId } from '#src/core/n8n/n8n.model';
import { StatusError } from '#src/core/status/status.model';

/**
 * A credential as diff shows it: its key in `credentials/<target>.ts` when the list of the target has its id, else
 * null, so it is shown by its name and id.
 */
export interface DiffCredential {
  key: string | null;
  id: unknown;
  name: unknown;
}

/**
 * How one workflow file compares with its n8n draft, the content the next deploy overwrites:
 * - `missing`: the lock file records no id for it, or the recorded id answers 404 (`previousId`).
 * - `identical`: the draft holds the file. `published`: the published version is that draft (`activeVersionId` is
 *   `versionId`), so it holds the file too.
 * - `differs`: the draft differs from the file (`changes`, in the order of `workflowChanges`), or it is archived in n8n
 *   (`archived`), even with no change. Its published version is never known to hold the file (`published` is false).
 *
 * A `credential` change carries `DiffCredential`s as its values.
 */
export type WorkflowDiff = { stableName: StableName; path: string; name: string } & (
  | { state: 'missing'; previousId?: WorkflowId }
  | { state: 'identical'; id: WorkflowId; published: boolean }
  | { state: 'differs'; id: WorkflowId; archived: boolean; published: false; changes: WorkflowChange[] }
);

/** The diff of the workflows of one target, or why it stopped: the errors of status. A stopped diff carries no workflow. */
export type DiffReport = { workflows: WorkflowDiff[]; error?: undefined } | { workflows: []; error: StatusError };

/**
 * What diff read on one target, tagged by `kind`:
 * - `invalid-files`: a workflow file of its folder does not load; the instance was not read.
 * - `invalid-lock-file`: the lock file cannot be read; the instance was not read.
 * - `unknown-workflow`: the name or id given matches no workflow file of the target, nor an id the lock file records
 *   for one; `available` lists the stable names of its workflows. The instance was not read.
 * - `report`: the diff of each workflow, or the read that stopped it. `named`: one workflow was asked for.
 */
export type TargetDiff =
  | { kind: 'invalid-files'; target: ConnectedTarget; problems: LoadProblem[] }
  | { kind: 'invalid-lock-file'; target: ConnectedTarget; error: LockFileError }
  | { kind: 'unknown-workflow'; target: ConnectedTarget; name: string; available: StableName[] }
  | { kind: 'report'; target: ConnectedTarget; report: DiffReport; named: boolean };

export interface DiffTargetsInput {
  /** The selected targets, in the order diff reads them. */
  targets: readonly ConnectedTarget[];
  /** The stable name, or the n8n id the lock file records, of the one workflow to diff; every workflow when undefined. */
  name?: string;
}

/** The ports diff reads the project through. It never writes. */
export interface DiffPorts {
  /** Imports the credential lists of a folder. Called before `loadWorkflowFiles`: the lists give `credential()` its types. */
  loadCredentialsFiles: (dir: string) => Promise<CredentialsFile[]>;
  loadWorkflowFiles: WorkflowFileLoader;
  lock: LockReader;
  /** Told of each progress step as it starts. */
  progress: Progress;
}
