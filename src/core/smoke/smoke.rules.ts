import { isDeepStrictEqual } from 'node:util';
import { isItemList } from '#src/core/compile/load-smokes';
import { isSmokeMatcher, matches } from '#src/core/compile/smoke-matchers';
import { LocalSmoke, SmokeItem, SmokeNodeItems } from '#src/core/compile/smoke.model';
import { LoadProblem, LocalWorkflow, StableName, WorkflowContent, WorkflowNode } from '#src/core/compile/workflow.model';
import { isRecord } from '#src/core/common/is-record';
import { Result, err, ok } from '#src/core/common/result';
import { N8nListedWorkflow, N8nNodeRun, N8nWorkflowBody } from '#src/core/n8n/n8n.model';
import { NodeMismatch } from '#src/core/smoke/smoke.model';

/** The start of the name of every smoke temp workflow: what the sweep of leftovers looks for. */
export const SMOKE_NAME_PREFIX = '[lift smoke] ';

/** The name of the webhook node that starts a smoke temp workflow, unless the workflow has a node of that name. */
const WEBHOOK_NODE = '[lift smoke] webhook';

/** The statuses of an execution that has ended. Any other (`new`, `running`, `waiting`…) has not. */
const ENDED_STATUSES: ReadonlySet<string> = new Set(['success', 'error', 'crashed', 'canceled']);

/** The node types n8n starts a workflow from that do not end in `Trigger`. */
const OTHER_TRIGGER_TYPES: ReadonlySet<string> = new Set(['webhook', 'cron', 'interval', 'start']);

const RESPOND_TO_WEBHOOK = 'n8n-nodes-base.respondToWebhook';

/** The name of a smoke temp workflow on the instance: `[lift smoke] <workflow name> <run id>`. */
export function smokeTempName(workflowName: string, runId: string): string {
  return `${SMOKE_NAME_PREFIX}${workflowName} ${runId}`;
}

/** True when n8n starts a workflow from a node of this type: `…Trigger` (Schedule, Gmail, Manual…), Webhook, Cron. */
export function isTriggerNode(node: WorkflowNode): boolean {
  const base = node.type.split('.').pop() ?? node.type;
  return base.toLowerCase().endsWith('trigger') || OTHER_TRIGGER_TYPES.has(base);
}

/**
 * Pairs each smoke file with the workflow file next to it (same folder, `<stable name>.workflow.ts`), and checks every
 * node name it uses: `trigger` must be a trigger node of the workflow, and each key of `mocks` and `expected` a node
 * of it (`mocks` never on the trigger: its output is `input`). A smoke file with no workflow file next to it, or a
 * name the workflow does not have, is a problem: nothing runs while one is left.
 */
export function pairSmokes(workflows: readonly LocalWorkflow[], smokes: readonly LocalSmoke[]): Result<Map<StableName, LocalSmoke>, LoadProblem[]> {
  const byPath = new Map(workflows.map((workflow) => [workflow.path, workflow]));
  const paired = new Map<StableName, LocalSmoke>();
  const problems: LoadProblem[] = [];
  for (const smoke of smokes) {
    const workflow = byPath.get(smoke.workflowPath);
    if (workflow === undefined) {
      problems.push({ kind: 'invalid-shape', path: smoke.path, detail: `no workflow file ${smoke.workflowPath} next to it; rename or remove the smoke file` });
      continue;
    }
    const details = nodeProblems(workflow, smoke);
    if (details.length > 0) {
      problems.push({ kind: 'invalid-shape', path: smoke.path, detail: details.join('; ') });
      continue;
    }
    paired.set(workflow.stableName, smoke);
  }
  return problems.length > 0 ? err(problems) : ok(paired);
}

/** What is wrong with the node names of `smoke` for `workflow`, one clause each. */
function nodeProblems(workflow: LocalWorkflow, smoke: LocalSmoke): string[] {
  const nodes = new Map(workflow.nodes.map((node) => [node.name, node]));
  const unknown = (field: string, name: string): string => `${field} "${name}": no node named "${name}" in ${workflow.path}`;
  const problems: string[] = [];
  const trigger = nodes.get(smoke.trigger);
  if (trigger === undefined) {
    problems.push(unknown('trigger', smoke.trigger));
  } else if (!isTriggerNode(trigger)) {
    problems.push(`trigger "${smoke.trigger}" is not a trigger node (${trigger.type})`);
  }
  for (const name of Object.keys(smoke.mocks)) {
    if (!nodes.has(name)) {
      problems.push(unknown('mocks on', name));
    } else if (name === smoke.trigger) {
      problems.push(`mocks on "${name}": it is the trigger, whose output is the input of the smoke file`);
    }
  }
  for (const name of Object.keys(smoke.expected)) {
    if (!nodes.has(name)) {
      problems.push(unknown('expected on', name));
    }
  }
  return problems;
}

/** A smoke temp workflow to create, and the path of the webhook that starts it. */
export interface SmokeTemp {
  body: N8nWorkflowBody;
  webhookPath: string;
  /** The name of the webhook node smoke adds: not a node of the workflow, so `after` does not see it. */
  webhookNode: string;
}

/** The smoke temp workflow of `workflow` (its `credential()` markers resolved) for `smoke`, named after `runId`. */
export function buildSmokeTemp(workflow: LocalWorkflow, smoke: TempStart, runId: string): SmokeTemp {
  return buildTemp(workflow, smoke, { name: smokeTempName(workflow.name, runId), webhookPath: `lift-smoke-${runId}`, webhookNode: WEBHOOK_NODE });
}

/** What a temporary workflow starts from: its trigger, the items that trigger outputs, and the mocks by node name. */
export type TempStart = Pick<LocalSmoke, 'trigger' | 'mocks'> & { input: readonly SmokeItem[] };

/** How a temporary workflow is named on the instance: its name, its webhook path, and the name of its webhook node. */
export interface TempNaming {
  name: string;
  webhookPath: string;
  /** Gets a number after it when the workflow already has a node of that name. */
  webhookNode: string;
}

/**
 * The temporary workflow of `workflow` (its `credential()` markers resolved), for a smoke test or a temporary workflow
 * test:
 * - the trigger of `start` becomes a node of the same name that outputs `input`, started by a webhook that
 *   answers at once (`responseMode: onReceived`); every other trigger is removed with its connections;
 * - each node of `mocks` becomes a node of the same name that outputs its mock, on its first output, and never runs;
 * - each Respond to Webhook node becomes a node that passes its input on and answers nothing;
 * - the settings keep every value but the error workflow, and save the data of every execution so it can be read;
 * - the pin data of the file is not sent.
 */
export function buildTemp(workflow: WorkflowContent, start: TempStart, { name, webhookPath, webhookNode }: TempNaming): SmokeTemp {
  const removed = new Set(workflow.nodes.filter((node) => node.name !== start.trigger && isTriggerNode(node)).map((node) => node.name));
  const nodes: WorkflowNode[] = [];
  for (const node of workflow.nodes) {
    if (removed.has(node.name)) {
      continue;
    }
    const items = node.name === start.trigger ? start.input : start.mocks[node.name];
    if (items !== undefined) {
      nodes.push(outputNode(node, items));
    } else if (node.type === RESPOND_TO_WEBHOOK) {
      nodes.push(passThroughNode(node));
    } else {
      nodes.push(node);
    }
  }
  const trigger = workflow.nodes.find((node) => node.name === start.trigger);
  const webhook = freeName(webhookNode, workflow.nodes);
  const [x, y] = trigger?.position ?? [0, 0];
  nodes.unshift({
    name: webhook,
    type: 'n8n-nodes-base.webhook',
    typeVersion: 2,
    position: [x - 220, y],
    webhookId: webhookPath,
    parameters: { httpMethod: 'POST', path: webhookPath, responseMode: 'onReceived', options: {} },
  });
  const connections: Record<string, unknown> = { [webhook]: { main: [[{ node: start.trigger, type: 'main', index: 0 }]] } };
  for (const [source, outputs] of Object.entries(workflow.connections)) {
    if (!removed.has(source)) {
      connections[source] = withoutEdgesTo(outputs, removed);
    }
  }
  const { errorWorkflow: _errorWorkflow, ...settings } = workflow.settings;
  return {
    body: {
      name,
      nodes,
      connections,
      settings: { ...settings, saveDataSuccessExecution: 'all', saveDataErrorExecution: 'all' },
    },
    webhookPath,
    webhookNode: webhook,
  };
}

/** A Code node named as `node`, at its place, that outputs `items` whatever it receives. */
function outputNode(node: WorkflowNode, items: readonly SmokeItem[]): WorkflowNode {
  return {
    ...(node.id === undefined ? {} : { id: node.id }),
    name: node.name,
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: node.position,
    parameters: { mode: 'runOnceForAllItems', jsCode: `return ${JSON.stringify(items.map((json) => ({ json })))};` },
  };
}

/** A No Operation node named as `node`, at its place: it passes its input on. */
function passThroughNode(node: WorkflowNode): WorkflowNode {
  return { ...(node.id === undefined ? {} : { id: node.id }), name: node.name, type: 'n8n-nodes-base.noOp', typeVersion: 1, position: node.position, parameters: {} };
}

/** `wanted`, or with a number after it when the workflow already has a node of that name. */
function freeName(wanted: string, nodes: readonly WorkflowNode[]): string {
  const names = new Set(nodes.map((node) => node.name));
  let name = wanted;
  for (let index = 2; names.has(name); index += 1) {
    name = `${wanted} ${index}`;
  }
  return name;
}

/** The outputs of one source of `connections`, without the edges to the nodes of `removed`. */
function withoutEdgesTo(outputs: unknown, removed: ReadonlySet<string>): unknown {
  if (!isRecord(outputs)) {
    return outputs;
  }
  const kept: Record<string, unknown> = {};
  for (const [type, lists] of Object.entries(outputs)) {
    const all: unknown[] = Array.isArray(lists) ? lists : [];
    kept[type] = all.map((list) => {
      const edges: unknown[] | null = Array.isArray(list) ? list : null;
      return edges === null ? list : edges.filter((edge) => !(isRecord(edge) && typeof edge.node === 'string' && removed.has(edge.node)));
    });
  }
  return kept;
}

/** True when an execution of this status has ended: `success`, `error`, `crashed` or `canceled`. */
export function hasEnded(status: string): boolean {
  return ENDED_STATUSES.has(status);
}

/**
 * Compares the output of each node of `expected` with what it output in the execution (`runs`): every item of every
 * run, every output in order. A node that did not run, another number of items, or a listed field that differs is a
 * mismatch. A field the smoke file does not list is ignored; a nested object is compared the same way, field by field.
 * A field set to an `expect` matcher only has to match it. Any other value (a list, a text, a number) must be equal as a
 * whole.
 */
export function compareOutput(expected: Readonly<Record<string, readonly SmokeItem[]>>, runs: Readonly<Record<string, N8nNodeRun[]>>): NodeMismatch[] {
  const mismatches: NodeMismatch[] = [];
  for (const [node, items] of Object.entries(expected)) {
    const ran = runs[node];
    if (ran === undefined || ran.length === 0) {
      mismatches.push({ node, kind: 'not-run' });
      continue;
    }
    const received = ran.flatMap((run) => run.outputs.flat());
    if (received.length !== items.length) {
      mismatches.push({ node, kind: 'count', expected: items.length, received: received.length });
      continue;
    }
    items.forEach((item, index) => mismatches.push(...fieldMismatches(node, item, received[index], `[${index}]`)));
  }
  return mismatches;
}

/** Each field of `expected` that `received` does not have the same, at its path under `path`. */
function fieldMismatches(node: string, expected: Readonly<Record<string, unknown>>, received: unknown, path: string): NodeMismatch[] {
  const mismatches: NodeMismatch[] = [];
  for (const [key, value] of Object.entries(expected)) {
    const got = isRecord(received) ? received[key] : undefined;
    const at = /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
    if (isSmokeMatcher(value)) {
      if (!matches(value, got)) {
        mismatches.push({ node, kind: 'value', path: at, expected: value, received: got });
      }
    } else if (isRecord(value) && isRecord(got)) {
      mismatches.push(...fieldMismatches(node, value, got, at));
    } else if (!isDeepStrictEqual(value, got)) {
      mismatches.push({ node, kind: 'value', path: at, expected: value, received: got });
    }
  }
  return mismatches;
}

/** The message of the hook error when `before` returns an input that is not a list of items. */
export const INVALID_BEFORE_INPUT = 'returned invalid input (a list of items)';

/**
 * The message of the hook error of a smoke hook that ran past the maximum wait, in the wording of a timed-out
 * execution: what waits longer is the `timeout` of the smoke file when it set the wait, else `--timeout`.
 */
export function hookTimedOutMessage(timeoutSeconds: number, timeoutFrom: 'smoke-file' | 'run'): string {
  const longer = timeoutFrom === 'smoke-file' ? 'a longer timeout in its smoke file waits longer' : '--timeout <seconds> waits longer';
  return `did not end within ${timeoutSeconds} s; ${longer}`;
}

/**
 * What `before` returned, read for the run: its `input` (undefined when it returned none) and its `context`. Anything
 * but an object returns neither. An `input` that is not a list of items is `invalid-input`: nothing runs.
 */
export function readSetup(returned: unknown): Result<{ input?: SmokeItem[]; context: unknown }, { kind: 'invalid-input' }> {
  if (!isRecord(returned)) {
    return ok({ context: undefined });
  }
  const { input, context } = returned;
  if (input === undefined) {
    return ok({ context });
  }
  return isItemList(input) ? ok({ input, context }) : err({ kind: 'invalid-input' });
}

/**
 * The items each node that ran received and output, for `after`: every run of the node, flattened in order. A run's
 * input is the output its `source` names (the upstream node, its output, its run); a trigger has no source, so its
 * input is `[]`. An item that is not an object is left out.
 */
export function nodeItems(runs: Readonly<Record<string, readonly N8nNodeRun[]>>): Record<string, SmokeNodeItems> {
  const nodes: Record<string, SmokeNodeItems> = {};
  for (const [node, list] of Object.entries(runs)) {
    const input = list.flatMap((run) => run.source.flatMap(({ node: from, output, run: index }) => runs[from]?.[index]?.outputs[output] ?? []));
    const output = list.flatMap((run) => run.outputs.flat());
    nodes[node] = { input: input.filter(isRecord), output: output.filter(isRecord) };
  }
  return nodes;
}

/**
 * True when `workflow` is a smoke temp workflow an earlier run left: its name starts with `[lift smoke] ` and it was
 * created more than `maxAgeMs` before `now`. A younger one may belong to a run still going; one with no creation date is
 * left alone.
 */
export function isLeftover(workflow: N8nListedWorkflow, now: number, maxAgeMs: number): boolean {
  if (!workflow.name.startsWith(SMOKE_NAME_PREFIX) || workflow.createdAt === undefined) {
    return false;
  }
  const created = Date.parse(workflow.createdAt);
  return !Number.isNaN(created) && now - created > maxAgeMs;
}

/**
 * The confirmation rule of smoke: `y` or `yes`, in any case, runs the smoke tests. Enter, any other answer, or a closed
 * stdin (`undefined`) is a no. The default is no, since the workflows run for real.
 */
export function isSmokeConfirmed(answer: string | undefined): boolean {
  const word = answer?.trim().toLowerCase();
  return word === 'y' || word === 'yes';
}
