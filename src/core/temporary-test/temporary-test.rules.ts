import { isItemList } from '#src/core/compile/load-smokes';
import { WorkflowContent } from '#src/core/compile/workflow.model';
import { isRecord } from '#src/core/common/is-record';
import { Result, err, ok } from '#src/core/common/result';
import { N8nExecution, N8nListedWorkflow } from '#src/core/n8n/n8n.model';
import { isTriggerNode, nodeItems } from '#src/core/smoke/smoke.rules';
import { TemporaryTestError, TemporaryTestInput, TemporaryWorkflowItem, TemporaryWorkflowRun } from '#src/core/temporary-test/temporary-test.model';

/** The start of the name of every temporary workflow of a test. The sweep of `lift smoke` never matches it. */
export const TEST_NAME_PREFIX = '[lift test] ';

/** The default maximum wait, in seconds. */
const DEFAULT_TIMEOUT_SECONDS = 300;

/**
 * What the expiry adds to the maximum wait, in ms: 10 minutes. It covers the calls before and after the wait (each one
 * up to 20 s), the removal, and the difference between the clocks of two machines that share an instance.
 */
export const EXPIRY_MARGIN_MS = 10 * 60 * 1_000;

/** The longest workflow name n8n takes. */
const N8N_NAME_MAX = 128;

/** The expiry at the end of the name of a temporary workflow: ` expires 2026-12-24T15:30:00.000Z`. */
const EXPIRY_PATTERN = / expires (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)$/;

const OPTION_NAMES: ReadonlySet<string> = new Set(['trigger', 'input', 'mocks', 'target', 'timeout']);

/**
 * The options of a test, checked, since a test may be plain JavaScript. An unknown option is an error: a typo in `mocks`
 * would otherwise run its nodes for real.
 */
export function parseOptions(options: unknown): Result<TemporaryTestInput, TemporaryTestError> {
  if (!isRecord(options)) {
    return invalidOptions(['the second argument must be an object with trigger and input']);
  }
  const { trigger, input, mocks: rawMocks = {}, target, timeout = DEFAULT_TIMEOUT_SECONDS } = options;
  const mocks = itemsByNode(rawMocks);
  const triggerValid = typeof trigger === 'string' && trigger !== '';
  const inputValid = isItemList(input);
  const targetValid = target === undefined || typeof target === 'string';
  const timeoutValid = typeof timeout === 'number' && Number.isFinite(timeout) && timeout > 0;
  const unknown = Object.keys(options).filter((name) => !OPTION_NAMES.has(name));
  if (!triggerValid || !inputValid || mocks === undefined || !targetValid || !timeoutValid || unknown.length > 0) {
    return invalidOptions([
      ...unknown.map((name) => `unknown option "${name}"`),
      ...(triggerValid ? [] : ['trigger must be a node name']),
      ...(inputValid ? [] : ['input must be a list of items, each an object']),
      ...(mocks === undefined ? ['mocks must map node names to lists of items, each an object'] : []),
      ...(targetValid ? [] : ['target must be a target name']),
      ...(timeoutValid ? [] : ['timeout must be a number of seconds above 0']),
    ]);
  }
  return ok({ trigger, input, mocks, timeoutMs: timeout * 1_000, ...(target === undefined ? {} : { target }) });
}

function invalidOptions(problems: string[]): Result<never, TemporaryTestError> {
  return err({ kind: 'invalid-options', message: `Invalid options of runTemporaryWorkflow: ${problems.join('; ')}` });
}

/** An object of node name → list of items; undefined for anything else. */
function itemsByNode(value: unknown): Record<string, TemporaryWorkflowItem[]> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const byNode: Record<string, TemporaryWorkflowItem[]> = {};
  for (const [node, items] of Object.entries(value)) {
    if (!isItemList(items)) {
      return undefined;
    }
    byNode[node] = items;
  }
  return byNode;
}

/** The first node name of the test that does not fit `workflow`, if any: nothing is created then. */
export function checkNodes(workflow: WorkflowContent, { trigger, mocks }: Pick<TemporaryTestInput, 'trigger' | 'mocks'>): Result<void, TemporaryTestError> {
  const nodes = new Map(workflow.nodes.map((node) => [node.name, node]));
  const start = nodes.get(trigger);
  if (start === undefined) {
    return err({ kind: 'unknown-node', message: `trigger "${trigger}": no node named "${trigger}" in workflow "${workflow.name}"` });
  }
  if (!isTriggerNode(start)) {
    return err({ kind: 'not-a-trigger', message: `trigger "${trigger}" is not a trigger node (${start.type}) in workflow "${workflow.name}"` });
  }
  for (const name of Object.keys(mocks)) {
    if (!nodes.has(name)) {
      return err({ kind: 'unknown-node', message: `mocks on "${name}": no node named "${name}" in workflow "${workflow.name}"` });
    }
    if (name === trigger) {
      return err({ kind: 'mocked-trigger', message: `mocks on "${name}": it is the trigger, whose output is input` });
    }
  }
  return ok(undefined);
}

/**
 * The name of a temporary workflow: `[lift test] <workflow name> <run id> expires <time>`. A long workflow name is cut,
 * so n8n takes the whole name and the expiry is never lost.
 */
export function testTempName(workflowName: string, runId: string, expiresAt: number): string {
  const end = ` ${runId} expires ${new Date(expiresAt).toISOString()}`;
  const room = N8N_NAME_MAX - TEST_NAME_PREFIX.length - end.length;
  return `${TEST_NAME_PREFIX}${[...workflowName].slice(0, room).join('')}${end}`;
}

/**
 * True when `workflow` is a temporary workflow of a test whose expiry has passed at `now`. One that has not expired may
 * belong to a run still going, and a name without an expiry is not one of ours: both are left alone.
 */
export function isExpired(workflow: Pick<N8nListedWorkflow, 'name'>, now: number): boolean {
  const expiry = workflow.name.startsWith(TEST_NAME_PREFIX) ? EXPIRY_PATTERN.exec(workflow.name)?.[1] : undefined;
  return expiry !== undefined && Date.parse(expiry) < now;
}

/** The data of an execution that ended, without the webhook node Boilerlift added. */
export function readRun({ id, status, runs, error }: N8nExecution, webhookNode: string): TemporaryWorkflowRun {
  const { [webhookNode]: _webhook, ...nodeRuns } = runs;
  const data = { executionId: id, nodes: nodeItems(nodeRuns) };
  if (status === 'success') {
    return { ...data, status: 'success' };
  }
  const failed = lastFailedNode(nodeRuns);
  const node = error?.node ?? failed?.node;
  const message = error?.message ?? failed?.message ?? `the execution ended with status ${status}`;
  return { ...data, status: 'failed', error: { message, ...(node === undefined ? {} : { node }) } };
}

/** The last node whose last run holds an error: the one that failed when the main error of n8n names none. */
function lastFailedNode(runs: N8nExecution['runs']): { node: string; message: string } | undefined {
  return Object.entries(runs)
    .flatMap(([node, list]) => {
      const message = list.at(-1)?.error;
      return message === undefined ? [] : [{ node, message }];
    })
    .at(-1);
}
