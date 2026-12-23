// Copied from boilerlift-template (src/common/workflow.ts), so the debug workflows are built as a new project builds them.
// The glue between the n8n Workflow SDK (`@n8n/workflow-sdk`) and boilerlift, for the workflow files.
// sdkWorkflow() turns an SDK workflow builder into the default export of a workflow file: the SDK writes the n8n JSON
// (node ids, connections, and the positions of its auto layout), the pin-data file and the settings are added here, and
// boilerlift's defineWorkflow types the result for `lift deploy`. credential() is boilerlift's, typed for an SDK node.
// code() is boilerlift's too, wrapped here so the project has one place to adapt it.
import type { NodeConfig, WorkflowBuilder } from '@n8n/workflow-sdk';
import {
  code as boilerliftCode,
  type CodeParameters,
  type CredentialKey,
  credential as boilerliftCredential,
  defineWorkflow,
  type Workflow,
  type WorkflowConnections,
  type WorkflowNode,
} from 'boilerlift';

/** The types of a Code node function: its context in each run mode, its items, and the parameters `code()` returns. */
export type {
  AllItemsContext,
  CodeParameters,
  DateTime,
  DateTimeClass,
  EachItemContext,
  Item,
  Json,
  NodeOutput,
  SharedContext,
} from 'boilerlift';

/**
 * boilerlift's `code(fn, options)`: the parameters of a Code node that runs the named function `fn`, spread into the
 * node config: `parameters: { ...code(sayHello) }`, or `code(fn, { mode: 'each' })` to run once for each item. Every
 * workflow of the project goes through it: adapt it here. The cast gives callers both overloads of boilerlift's
 * `code()`, which check `fn` and `options`; the wrapper only passes them on.
 */
export const code = ((fn: never, options: never): CodeParameters => boilerliftCode(fn, options)) as typeof boilerliftCode;

/** The `credentials` of an SDK node config. */
export type SdkCredentials = NonNullable<NodeConfig['credentials']>;

/**
 * boilerlift's `credential(key)`, for the `credentials` of an SDK node config: `config: { credentials: credential('gmail-sales') }`.
 * It returns boilerlift's marker unchanged, `{ [type]: { boilerlift: 'credential', key } }`, which the SDK copies into
 * the JSON as it is and deploy resolves per target. Only its type changes: the SDK types `credentials` with n8n's
 * `{ id, name }`, which the marker stands in for until deploy.
 */
export function credential<const Key extends CredentialKey>(key: Key): SdkCredentials {
  return boilerliftCredential(key) as unknown as SdkCredentials;
}

/** What a workflow file adds to the SDK workflow: its pin-data file and its settings. */
export interface SdkWorkflowOptions {
  /**
   * The default export of `<name>.pin-data.ts`: node name → pinned items. Left out, the workflow has no `pinData` key,
   * so deploy keeps the pins set by hand in n8n; `{}` clears them.
   */
  pinData?: Record<string, readonly unknown[]>;
  /** The workflow settings, such as `{ executionOrder: 'v1' }`. They replace the settings of the builder. */
  settings?: Record<string, unknown>;
}

/**
 * The workflow `builder` describes, as `lift deploy` reads it: `builder.toJSON({ tidyUp: true })`, with `pinData` and
 * `settings` set from `options`.
 */
export function sdkWorkflow(builder: WorkflowBuilder, options: SdkWorkflowOptions = {}): Workflow {
  const json = builder.toJSON({ tidyUp: true });
  // The SDK names every node (from its type when config.name is empty) and may leave parameters out.
  const nodes = json.nodes.map(({ name, parameters, ...rest }): WorkflowNode => ({
    ...rest,
    name: name ?? rest.id,
    parameters: parameters ?? {},
  }));
  return defineWorkflow({
    ...json,
    nodes,
    // The SDK's IConnection is boilerlift's WorkflowConnection ({ node, type, index }) without its index signature.
    connections: json.connections as WorkflowConnections,
    ...(options.pinData === undefined ? {} : { pinData: options.pinData }),
    ...(options.settings === undefined ? {} : { settings: options.settings }),
  });
}
