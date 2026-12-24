import { TargetProgress } from '#src/core/common/progress.model';
import { CredentialEntry, MissingCredential } from '#src/core/compile/credential.model';
import { LocalWorkflow, WorkflowContent, StableName } from '#src/core/compile/workflow.model';
import { ApiFailure, N8nClient, N8nTag, WorkflowId } from '#src/core/n8n/n8n.model';
import { NativeNodeSource } from '#src/core/native-nodes/native-nodes.model';

export type DeployAction = 'created' | 'recreated' | 'updated' | 'skipped' | 'restored' | 'failed' | 'not-processed';

/** Why one workflow failed. */
export interface WorkflowError {
  /** The call that failed, for example `PUT /api/v1/workflows/abc`. */
  call: string;
  detail: string;
  /** The next step for the user. */
  hint: string;
}

/** An action on an existing workflow of the instance: it carries the id of that workflow. */
type TargetAction =
  | { action: 'updated'; id: WorkflowId }
  | { action: 'skipped'; id: WorkflowId }
  | { action: 'restored'; id: WorkflowId };

/** A failed workflow carries its error, and the id of its target when it had one. */
type FailedAction = { action: 'failed'; id?: WorkflowId; error: WorkflowError };

/**
 * The action a plan takes on one workflow, and what it carries. A `created` step has no id yet. A `recreated` step
 * carries the recorded id that the instance no longer knows (404). A `not-processed` step carries nothing: a failure
 * stopped the run first.
 */
export type PlannedAction =
  | { action: 'created' }
  | { action: 'recreated'; previousId: WorkflowId }
  | TargetAction
  | FailedAction
  | { action: 'not-processed' };

/**
 * The action a report shows for one workflow. A real deploy gives a created or recreated workflow its new id; a dry
 * run has none.
 */
export type ResultAction =
  | { action: 'created'; id?: WorkflowId }
  | { action: 'recreated'; previousId: WorkflowId; id?: WorkflowId }
  | TargetAction
  | FailedAction
  | { action: 'not-processed' };

/** One workflow in a report. */
export type DeployResult = {
  stableName: StableName;
  path: string;
  name: string;
} & ResultAction;

/**
 * What went wrong with a deploy, tagged by `kind`. `STOPS_RUN` in deploy-failure.ts derives from the kind whether it
 * stops the run.
 * - `unreachable`: the instance gives no answer, or an answer that is not the n8n public API. Stops the run.
 * - `key-rejected`: the instance rejects the API key. Stops the run.
 * - `drafts-unsupported`: the instance is older than MIN_N8N_VERSION. Stops the run before any write.
 * - `nodes-missing`: workflows use community or native nodes the instance cannot run. Stops the run before any write.
 * - `credential-scope-missing`: workflows use `credential()`, and the API key cannot list the credentials (403).
 *   Stops the run before any write.
 * - `credentials-missing`: workflows use credentials the target does not provide. Stops the run before any write.
 * - `workflow-failed`: one workflow failed; the others are still delivered.
 * - `lock-write-failed`: a workflow was created, but its id could not be recorded in the lock file. Stops the run.
 */
export type DeployErrorKind =
  | 'unreachable'
  | 'key-rejected'
  | 'drafts-unsupported'
  | 'nodes-missing'
  | 'credential-scope-missing'
  | 'credentials-missing'
  | 'workflow-failed'
  | 'lock-write-failed';

/**
 * Why a credential the workflows use is missing on the target:
 * - `not-listed`: its key is not in `credentials/<target>.ts`.
 * - `gone`: the list has it, but the instance no longer has its id.
 * - `type-changed`: the instance has its id under another type than the list says.
 */
export type MissingReason = 'not-listed' | 'gone' | 'type-changed';

/** A credential the workflows of the target use and that the target does not provide, and why. */
export interface UnresolvedCredential extends MissingCredential {
  reason: MissingReason;
  /** The id the list gives it; absent when the list does not have the key. */
  id?: string;
}

/** A node a workflow uses, with the npm package it comes from. */
export interface PackagedNode {
  workflow: StableName;
  /** The name of the node in the workflow. */
  node: string;
  type: string;
  typeVersion: number;
  /** The npm package the node comes from: its type before the last dot. */
  packageName: string;
  /** The node is turned off in the workflow: a missing one is a warning, not a stop. */
  disabled: boolean;
}

/** A community node a workflow uses: a node that comes from an npm package installed on the instance. */
export type CommunityNode = PackagedNode;

/** A native node a workflow uses: a node that n8n ships itself, from a package of `NATIVE_PACKAGES`. */
export type NativeNode = PackagedNode;

/**
 * Why the instance cannot run a community node:
 * - `package-not-installed`: its package is not in the list of the instance.
 * - `package-not-loaded`: its package is installed but failed to load.
 * - `not-in-package`: its installed package does not have the node.
 * - `version-too-new`: its `typeVersion` is newer than `latestVersion`, the one the installed package has.
 */
export type MissingNodeReason =
  | { reason: 'package-not-installed' | 'package-not-loaded' | 'not-in-package' }
  | { reason: 'version-too-new'; latestVersion: number };

/** A community node the instance cannot run as the workflow file writes it, and why. */
export type MissingCommunityNode = CommunityNode & MissingNodeReason;

/**
 * Why the n8n version of the instance cannot run a native node:
 * - `unknown-type`: it has no node of this type.
 * - `unknown-version`: it has the node, but not in this `typeVersion`, too old or too new. `availableVersions` are the
 *   ones it has.
 */
export type MissingNativeNodeReason =
  | { reason: 'unknown-type' }
  | { reason: 'unknown-version'; availableVersions: readonly number[] };

/**
 * A native node the n8n version of the instance does not have, and why: that version, and `listVersion`, the version of
 * the package whose list says so, which can be another patch.
 */
export type MissingNativeNode = NativeNode & MissingNativeNodeReason & { n8nVersion: string; listVersion: string };

/** A node the instance of a target cannot run as the workflow file writes it. `reason` tells the two kinds apart. */
export type MissingNode = MissingCommunityNode | MissingNativeNode;

/**
 * How the check of the community nodes of a target went, tagged by `status`:
 * - `not-needed`: no workflow uses a community node, so the packages were not read.
 * - `skipped`: `--skip-node-check`. It carries the community nodes left unchecked.
 * - `not-checked`: the packages could not be read, and the deploy goes on. It carries the community nodes left
 *   unchecked, and why with the fix (`cause`).
 * - `checked`: the packages were read, by `call`. It carries the missing nodes, disabled ones included, in the order of the workflows.
 */
export type NodeCheck =
  | { status: 'not-needed' }
  | { status: 'skipped'; nodes: CommunityNode[] }
  | { status: 'not-checked'; nodes: CommunityNode[]; cause: WorkflowError }
  | { status: 'checked'; call: string; missing: MissingCommunityNode[] };

/**
 * How the check of the native nodes of a target went, tagged by `status`:
 * - `not-needed`: no workflow uses a native node, so nothing was read.
 * - `skipped`: `--skip-node-check`.
 * - `not-checked`: the n8n version of the instance, or the native nodes of that version, could not be read, and the
 *   deploy goes on. It carries why with the fix (`cause`), and the version when it was read.
 * - `checked`: checked against the nodes of `n8nVersion`, the version that `call` gave. It carries the missing nodes,
 *   disabled ones included, in the order of the workflows.
 *
 * It never lists the nodes left unchecked: nearly every node of a project is a native one.
 */
export type NativeNodeCheck =
  | { status: 'not-needed' }
  | { status: 'skipped' }
  | { status: 'not-checked'; n8nVersion?: string; cause: WorkflowError }
  | { status: 'checked'; call: string; n8nVersion: string; missing: MissingNativeNode[] };

/** The two halves of the node check. */
export interface NodeChecks {
  nodeCheck: NodeCheck;
  nativeNodeCheck: NativeNodeCheck;
}

/** Why the node check stopped the run, with the checks themselves when both ended. */
export type NodeStop = { error: DeployError } & Partial<NodeChecks>;

/** What deploy keeps of the API spec: the call that read it, and the n8n version it gives, when it gives one. */
export interface ApiSpec {
  call: string;
  n8nVersion: string | undefined;
}

/**
 * A deploy error. `credentials-missing` also carries each missing credential, sorted by key, and `nodes-missing` each
 * missing node that is not disabled, with one step per kind of node in `hints` (`hint` holds them all).
 */
export type DeployError =
  | (WorkflowError & { kind: Exclude<DeployErrorKind, 'credentials-missing' | 'nodes-missing'> })
  | (WorkflowError & { kind: 'nodes-missing'; hints: string[]; missing: MissingNode[] })
  | (WorkflowError & { kind: 'credentials-missing'; missing: UnresolvedCredential[] });

/**
 * Why the `credential()` markers of a target do not resolve, as deploy, status and publish all report it: the API key
 * cannot list the credentials (`credential-scope-missing`), or a key is missing on the target (`credentials-missing`).
 */
export type CredentialError =
  | (WorkflowError & { kind: 'credential-scope-missing' })
  | (WorkflowError & { kind: 'credentials-missing'; missing: UnresolvedCredential[] });

/** What resolves the markers, a command or a temporary workflow test: its hints say what to run again. */
export type ResolvingCommand = 'deploy' | 'status' | 'publish' | 'diff' | 'smoke' | 'the test';

/** What `resolveCredentials` reads the markers of one target through. */
export interface CredentialResolution<W extends WorkflowContent & { path: string } = LocalWorkflow> {
  workflows: W[];
  client: N8nClient;
  /** The name of the target: the hints name it. */
  target: string;
  /** The credential list of the target (`credentials/<target>.ts`). Empty when the project has none. */
  credentials: readonly CredentialEntry[];
  command: ResolvingCommand;
  /** Told of each progress step on the target as it starts. */
  progress: TargetProgress;
}

/**
 * Why the markers did not resolve: a credential error, or a failed list of the credentials (`list-failed`) that each
 * command words as its own read failure.
 */
export type ResolutionError = CredentialError | { kind: 'list-failed'; failure: ApiFailure };

/**
 * Something that went through but that the user should know about. It is data: the deploy command words it as what
 * deploy did, or for a dry run as what deploy would do.
 * - `restored`: the recorded workflow was archived in n8n, and deploy restores it as an unpublished draft.
 * - `tag-failed`: the workflow was delivered, but the target tag `tag` could not be found, created or added to it:
 *   `call` failed with `detail`. It changes neither the action nor the outcome.
 */
export type DeployWarning =
  | { kind: 'restored'; stableName: StableName; id: WorkflowId }
  | { kind: 'tag-failed'; stableName: StableName; tag: string; call: string; detail: string };

/**
 * The target tag of a report: its name, and how many workflows received it, or for a dry run would receive it. A
 * workflow that already has it does not count.
 */
export interface TargetTagStatus {
  name: string;
  added: number;
}

/**
 * How a run ended, tagged by `outcome`: it went to the end (`completed`), it went to the end but a workflow failed
 * (`partial`), or a failure stopped it (`stopped`), which it carries.
 */
export type RunEnd =
  | { outcome: 'completed' | 'partial'; error?: undefined }
  | { outcome: 'stopped'; error: DeployError };

/**
 * The lock file of a report. `changed` is true when deploy wrote it, or for a dry run when deploy would write it:
 * some workflow is created or recreated.
 */
export interface LockFileStatus {
  path: string;
  changed: boolean;
}

export type DeployReport = {
  /** Every local workflow, in stable-name order. Empty when the run stopped before any workflow. */
  results: DeployResult[];
  warnings: DeployWarning[];
  lockFile: LockFileStatus;
  /** Absent when the target turns the tag off. */
  tag?: TargetTagStatus;
  /** Absent, both, when the run stopped before the node check ended. */
  nodeCheck?: NodeCheck;
  nativeNodeCheck?: NativeNodeCheck;
} & RunEnd;

export interface DeployInput {
  workflows: LocalWorkflow[];
  client: N8nClient;
  /** The ids the lock file records for this instance, by stable name (`managedIds`). The only managed workflows. */
  managed: Map<StableName, WorkflowId>;
  /** The target tag to add to every delivered workflow: the target's name. Absent when the target turns it off. */
  targetTag?: string;
  /** The name of the target: the hints name it. */
  target: string;
  /**
   * The credential list of the target (`credentials/<target>.ts`), through which each `credential()` marker resolves.
   * Empty when the project has none.
   */
  credentials: readonly CredentialEntry[];
  /** Where the native nodes of the n8n version of the instance are read. */
  nativeNodes: NativeNodeSource;
  /** Deploys without the node check (`--skip-node-check`): neither the installed packages nor the native nodes are read. */
  skipNodeCheck?: boolean;
  /** Told of each progress step on the target as it starts. */
  progress: TargetProgress;
}

/** One workflow in a deploy plan: the action a deploy would take, and what apply needs to take it. */
export type PlannedStep = { workflow: LocalWorkflow } & PlannedAction;

/** What a deploy would do, computed from reads only. A dry run renders it; a real deploy applies it. */
export type DeployPlan = {
  /** Every local workflow, in stable-name order. Empty when the plan stopped before any workflow. */
  steps: PlannedStep[];
  warnings: DeployWarning[];
  /** The tags each workflow the plan read has on the instance, by stable name. A workflow it did not read has none. */
  tags: Map<StableName, N8nTag[]>;
  /**
   * The pins of each draft the plan read, by stable name, when the file has no `pinData` key and the draft has pins: an
   * update sends them back, so they stay as they are.
   */
  keptPinData: Map<StableName, Record<string, unknown>>;
  /** Absent, both, when the plan stopped before the node check ended. */
  nodeCheck?: NodeCheck;
  nativeNodeCheck?: NativeNodeCheck;
} & RunEnd;
