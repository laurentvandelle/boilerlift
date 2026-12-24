import { CredentialsFile } from '#src/core/compile/credential.model';
import { WorkflowFile } from '#src/core/compile/workflow.model';
import { ConnectionConfig, ProjectConfigFile } from '#src/core/config/config.model';
import { N8nClient } from '#src/core/n8n/n8n.model';
import { Clock } from '#src/core/smoke/smoke.model';

/** One item of n8n data: the `json` of the item, `{ email: 'ada@example.com' }`. Binary data is not included. */
export type TemporaryWorkflowItem = Record<string, unknown>;

/** What `runTemporaryWorkflow` takes besides the workflow file. Every node is named as in the workflow. */
export interface TemporaryWorkflowOptions {
  /** The trigger node the run starts from. Its output is `input`, so `$json` and `$('Trigger')` read it. */
  trigger: string;
  /** The items the trigger outputs, in the shape the real trigger gives. */
  input: readonly Readonly<TemporaryWorkflowItem>[];
  /** Node name → the items it outputs instead of running. Every node without a mock runs for real. */
  mocks?: Readonly<Record<string, readonly Readonly<TemporaryWorkflowItem>[]>>;
  /** The target of `boilerlift.config.ts` to run on. Optional when the config declares only one. */
  target?: string;
  /**
   * The maximum wait for the run, in seconds: 300 by default. The timeout of the test runner must be longer, and is
   * often in milliseconds.
   */
  timeout?: number;
}

/** The items one node received and output: every run and every output of the node, merged in order. */
export interface TemporaryWorkflowNode {
  /** Empty for the trigger. */
  input: TemporaryWorkflowItem[];
  output: TemporaryWorkflowItem[];
}

/** Why the run failed: the message of n8n, and the name of the node that failed, when n8n names one. */
export interface TemporaryWorkflowFailure {
  message: string;
  node?: string;
}

/**
 * The data of a run that ended, tagged by `status`. `failed` covers an execution that ended in error, crashed or was
 * canceled: `nodes` then holds the nodes that ran before it stopped.
 */
export type TemporaryWorkflowRun = {
  /** The id of the execution on the instance. */
  executionId: string;
  /** Node name → the items it received and output, for each node that ran. */
  nodes: Record<string, TemporaryWorkflowNode>;
} & ({ status: 'success'; error?: undefined } | { status: 'failed'; error: TemporaryWorkflowFailure });

/**
 * Why there is no finished run:
 * - `invalid-options`: an option is missing, has the wrong shape, or does not exist.
 * - `no-config-file`: there is no `boilerlift.config.ts` in the current folder.
 * - `invalid-config`: `boilerlift.config.ts` cannot be imported, or is not a valid config.
 * - `target-required`: the config declares several targets, and the test names none.
 * - `unknown-target`: the config does not declare the target the test names.
 * - `missing-api-key`: the API key of the target is empty.
 * - `invalid-workflow`: the workflow file does not load.
 * - `unknown-node`: `trigger` or a key of `mocks` is not a node of the workflow.
 * - `not-a-trigger`: `trigger` is a node that is not a trigger node.
 * - `mocked-trigger`: `mocks` has the trigger, whose output is `input`.
 * - `credentials-missing`: the target does not provide a credential of the workflow.
 * - `credential-scope-missing`: the API key cannot list the credentials.
 * - `unreachable`: the instance gives no answer, or not the one of the n8n public API.
 * - `key-rejected`: the instance rejects the API key.
 * - `call-failed`: another call to the instance failed.
 * - `timed-out`: the run did not end within its maximum wait.
 */
export type TemporaryWorkflowErrorKind =
  | 'invalid-options'
  | 'no-config-file'
  | 'invalid-config'
  | 'target-required'
  | 'unknown-target'
  | 'missing-api-key'
  | 'invalid-workflow'
  | 'unknown-node'
  | 'not-a-trigger'
  | 'mocked-trigger'
  | 'credentials-missing'
  | 'credential-scope-missing'
  | 'unreachable'
  | 'key-rejected'
  | 'call-failed'
  | 'timed-out';

/** Why a temporary workflow test has no finished run, as `core/` returns it. `src/testing.ts` throws it. */
export interface TemporaryTestError {
  kind: TemporaryWorkflowErrorKind;
  message: string;
}

/** The options once checked, with the maximum wait in ms. */
export interface TemporaryTestInput {
  trigger: string;
  input: TemporaryWorkflowItem[];
  mocks: Record<string, TemporaryWorkflowItem[]>;
  target?: string;
  timeoutMs: number;
}

/** The ports a temporary workflow test runs through. It never writes to the project. */
export interface TemporaryTestPorts {
  /** The project root, for the messages. */
  cwd: string;
  loadProjectConfig: () => Promise<ProjectConfigFile>;
  /** Imports the credential lists of a folder. Called before `loadWorkflowFile`: the lists give `credential()` its types. */
  loadCredentialsFiles: (dir: string) => Promise<CredentialsFile[]>;
  /** Imports one workflow file, by its path from the project root. */
  loadWorkflowFile: (path: string) => Promise<WorkflowFile>;
  /** The client of the instance of a target. */
  connect: (connection: ConnectionConfig) => N8nClient;
  clock: Pick<Clock, 'now' | 'sleep'>;
  /** A new run id, unique on the instance: it names the temporary workflow and its webhook. */
  runId: () => string;
  /** Tells the author about a temporary workflow left on the instance, without changing the result. */
  warn: (message: string) => void;
}
