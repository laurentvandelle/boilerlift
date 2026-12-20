import { CREDENTIALS_DIR, targetCredentials } from '#src/core/compile/credential-lists';
import { CredentialsFile } from '#src/core/compile/credential.model';
import { LocalSmoke } from '#src/core/compile/smoke.model';
import { LocalWorkflow, StableName } from '#src/core/compile/workflow.model';
import { Result, err, ok } from '#src/core/common/result';
import { loadSmokes } from '#src/core/compile/load-smokes';
import { loadWorkflows } from '#src/core/compile/load-workflows';
import { everyTargetReady } from '#src/core/common/every-target-ready';
import { resolveCredentials } from '#src/core/deliver/resolve-credentials';
import { isSameContent, isSamePinData } from '#src/core/deliver/normalize';
import { managedIds, readLock } from '#src/core/lock/lock-file';
import { classifyHttpError } from '#src/core/n8n/n8n-api';
import { ApiFailure, ConnectedTarget, N8nClient, N8nExecution, WorkflowId } from '#src/core/n8n/n8n.model';
import {
  Clock,
  LeftoverSweep,
  PlannedSmoke,
  ReadyPlan,
  SmokePlan,
  SmokePorts,
  SmokeHookError,
  SmokeReport,
  SmokeResult,
  SmokeRunOptions,
  SmokeTargetsInput,
  SmokeWorkflow,
  TargetSmokePlan,
  TargetSmokeReport,
  TempRemoval,
} from '#src/core/smoke/smoke.model';
import { INVALID_BEFORE_INPUT, buildSmokeTemp, hookTimedOutMessage, compareOutput, hasEnded, isLeftover, nodeItems, pairSmokes, readSetup } from '#src/core/smoke/smoke.rules';
import { StatusError, StatusReadError } from '#src/core/status/status.model';
import { credentialStop, describeFailure, readOrder, selectWorkflowById, stopsStatus } from '#src/core/status/status.rules';

export { isSmokeConfirmed } from '#src/core/smoke/smoke.rules';

/** How many times smoke calls the webhook while n8n answers 404 right after the publish. */
export const WEBHOOK_ATTEMPTS = 10;

/** The pause between two webhook calls that answered 404, in ms. */
export const WEBHOOK_RETRY_MS = 1_000;

/** The pause between two reads of the executions of a smoke temp workflow, in ms. */
export const POLL_MS = 1_000;

/** The default maximum wait of one smoke test, in ms: 5 minutes. */
export const DEFAULT_TIMEOUT_MS = 5 * 60 * 1_000;

/**
 * Plans the smoke tests of each selected target in turn: its workflow files and smoke files, the lock file, the
 * workflows selected (the one the lock file records under `id`, or every one), the node names of each smoke file, the `credential()` markers resolved as
 * deploy does, and whether each draft differs from its file. GET calls only: nothing is created yet. When a target is not
 * ready, nothing runs anywhere (`held-back`); otherwise the command asks for a confirmation first.
 */
export async function planSmokeTargets({ targets, id }: SmokeTargetsInput, ports: SmokePorts): Promise<SmokePlan> {
  const credentials = await ports.loadCredentialsFiles(CREDENTIALS_DIR);
  const plans: TargetSmokePlan[] = [];
  for (const target of targets) {
    plans.push(await planTarget(target, id, credentials, ports));
  }
  const ready = everyTargetReady(plans);
  if (!ready.ok) {
    return { kind: 'held-back', plans: ready.error };
  }
  return ready.value.some((plan) => plan.smokes.length > 0) ? { kind: 'needs-confirmation', plans: ready.value } : { kind: 'nothing-to-run', plans: ready.value };
}

async function planTarget(target: ConnectedTarget, id: string | undefined, credentials: readonly CredentialsFile[], ports: SmokePorts): Promise<TargetSmokePlan> {
  const loaded = loadWorkflows(await ports.loadWorkflowFiles(target.workflows));
  if (!loaded.ok) {
    return { kind: 'invalid-files', target, problems: loaded.error };
  }
  const smokes = loadSmokes(await ports.loadSmokeFiles(target.workflows));
  const paired = smokes.ok ? pairSmokes(loaded.value, smokes.value) : smokes;
  if (!paired.ok) {
    return { kind: 'invalid-smoke-files', target, problems: paired.error };
  }
  const lock = await readLock(ports.lock);
  if (!lock.ok) {
    return { kind: 'invalid-lock-file', target, error: lock.error };
  }
  const managed = managedIds(lock.value, target.connection.url.value);
  const selected = id === undefined ? ok(readOrder(loaded.value)) : selectWorkflowById(loaded.value, managed, id);
  if (!selected.ok) {
    return { kind: 'unknown-id', target, id: id ?? '', available: selected.error };
  }
  const [picked] = selected.value;
  if (id !== undefined && picked !== undefined && !paired.value.has(picked.stableName)) {
    return { kind: 'no-smoke-file', target, workflow: refOf(picked) };
  }
  const tested = selected.value.filter((workflow) => paired.value.has(workflow.stableName));
  const untested = selected.value.filter((workflow) => !paired.value.has(workflow.stableName)).map(refOf);
  if (tested.length === 0) {
    return { kind: 'ready', target, smokes: [], untested };
  }
  const { client } = target;
  const resolved = await resolveCredentials({
    workflows: tested,
    client,
    target: target.name,
    credentials: targetCredentials(credentials, target.name),
    command: 'smoke',
  });
  if (!resolved.ok) {
    const stop = credentialStop(resolved.error);
    return stop.error === undefined ? { kind: 'ready', target, smokes: [], untested } : { kind: 'stopped', target, error: stop.error };
  }
  const planned: PlannedSmoke[] = [];
  for (const workflow of resolved.value) {
    const smoke = paired.value.get(workflow.stableName);
    if (smoke === undefined) {
      continue;
    }
    const id = managed.get(workflow.stableName);
    if (id === undefined) {
      planned.push({ workflow, smoke, differs: false });
      continue;
    }
    const draft = await client.getWorkflow(id);
    if (!draft.ok) {
      if (stopsStatus(draft.error)) {
        return { kind: 'stopped', target, error: describeFailure(draft.error) };
      }
      planned.push({ workflow, smoke, differs: false });
      continue;
    }
    const body = draft.value.body;
    planned.push({ workflow, smoke, differs: !body.isArchived && !(isSameContent(workflow, body) && isSamePinData(workflow, body)) });
  }
  return { kind: 'ready', target, smokes: planned, untested };
}

/**
 * Plans the smoke tests of `workflows` on `target`, for a command that already chose them (publish, its drafts waiting
 * to be published): each one with a smoke file in `smokes` gets its `credential()` markers resolved as deploy does. Its
 * draft holds the local file, so none differs. A marker that does not resolve, or a failed read, is the error.
 */
export async function planSmokeTests(
  target: ConnectedTarget,
  workflows: readonly LocalWorkflow[],
  smokes: ReadonlyMap<StableName, LocalSmoke>,
  credentials: readonly CredentialsFile[],
): Promise<Result<PlannedSmoke[], StatusError>> {
  const tested = workflows.filter((workflow) => smokes.has(workflow.stableName));
  if (tested.length === 0) {
    return ok([]);
  }
  const resolved = await resolveCredentials({
    workflows: tested,
    client: target.client,
    target: target.name,
    credentials: targetCredentials(credentials, target.name),
    command: 'publish',
  });
  if (!resolved.ok) {
    const stop = credentialStop(resolved.error);
    return stop.error === undefined ? ok([]) : err(stop.error);
  }
  return ok(resolved.value.flatMap((workflow) => {
    const smoke = smokes.get(workflow.stableName);
    return smoke === undefined ? [] : [{ workflow, smoke, differs: false }];
  }));
}

function refOf({ stableName, path, name }: SmokeWorkflow): SmokeWorkflow {
  return { stableName, path, name };
}

/**
 * Runs the smoke tests of each ready target in turn. On each target, it first removes the smoke temp workflows earlier
 * runs left that are older than the maximum wait, then runs each smoke test: it creates the smoke temp workflow,
 * publishes it, calls its webhook (again while n8n answers 404), reads its execution until it ends or the maximum wait
 * is over, compares the output, then removes the smoke temp workflow, passed or failed. The draft and the published
 * version of the workflow are never read, changed or run here. A call that finds the instance unreachable, or the API
 * key rejected, stops the target; the next targets still run.
 */
export async function runSmokeTargets(plans: readonly ReadyPlan[], options: SmokeRunOptions): Promise<TargetSmokeReport[]> {
  const sweepAgeMs = Math.max(options.timeoutMs, ...plans.flatMap(({ smokes }) => smokes.map(({ smoke }) => smoke.timeoutMs ?? 0)));
  const reports: TargetSmokeReport[] = [];
  for (const plan of plans) {
    const report = await runTarget(plan, options, sweepAgeMs);
    reports.push({ target: plan.target, report });
    if (options.haltOnStop === true && report.error !== undefined) {
      break;
    }
  }
  return reports;
}

async function runTarget({ target, smokes, untested }: ReadyPlan, options: SmokeRunOptions, sweepAgeMs: number): Promise<SmokeReport> {
  const leftovers: LeftoverSweep = { removed: [], failed: [] };
  if (smokes.length === 0) {
    return { results: [], untested, leftovers };
  }
  const { client } = target;
  const swept = await sweepLeftovers(client, options.clock, sweepAgeMs, leftovers);
  if (swept !== undefined) {
    return { results: [], untested, leftovers, error: swept };
  }
  const results: SmokeResult[] = [];
  for (const planned of smokes) {
    const { result, stop } = await runSmoke(client, planned, options);
    results.push(result);
    if (stop !== undefined) {
      return { results, untested, leftovers, error: stop };
    }
  }
  return { results, untested, leftovers };
}

/**
 * Removes the leftovers older than `maxAgeMs` into `sweep`: the longest maximum wait among the smoke tests of the run,
 * so a smoke temp workflow of a run still going is left alone. The failure of the list stops the target.
 */
async function sweepLeftovers(client: N8nClient, clock: Clock, maxAgeMs: number, sweep: LeftoverSweep): Promise<StatusReadError | undefined> {
  const listed = await client.listWorkflows();
  if (!listed.ok) {
    return describeFailure(listed.error);
  }
  const now = clock.now();
  for (const workflow of listed.value.body.filter((candidate) => isLeftover(candidate, now, maxAgeMs))) {
    const removal = await removeTemp(client, workflow.id);
    if (removal.status === 'failed') {
      sweep.failed.push({ id: workflow.id, name: workflow.name, call: removal.call, detail: removal.detail });
    } else {
      sweep.removed.push(workflow.id);
    }
  }
  return undefined;
}

/** The maximum wait of one smoke test, in ms, and where it comes from: its hooks and its execution each get it whole. */
type Wait = Pick<Extract<SmokeResult, { outcome: 'timed-out' }>, 'timeoutMs' | 'timeoutFrom'>;

/** What one smoke test gives before its removal: its outcome, the call that stops the target, and the runs it read. */
type Exercise = { result: RunOutcome; stop?: StatusReadError; runs?: N8nExecution['runs'] };
type RunOutcome = DistributiveOmit<SmokeResult, keyof SmokeWorkflow | 'differs' | 'removal' | 'hookError'>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** How a smoke hook ended: its value, a throw, or a wait past the maximum wait. */
type HookRun = { kind: 'done'; value: unknown } | { kind: 'threw'; hookError: SmokeHookError } | { kind: 'timed-out'; hookError: SmokeHookError };

/**
 * One smoke test: its `before` hook, then the smoke temp workflow from its creation to its removal, then its `after`
 * hook. A `before` that fails stops the smoke test there: nothing is created and `after` does not run.
 */
async function runSmoke(client: N8nClient, { workflow, smoke, differs }: PlannedSmoke, options: SmokeRunOptions): Promise<{ result: SmokeResult; stop?: StatusReadError }> {
  const ref = { ...refOf(workflow), differs };
  const notCreated: TempRemoval = { status: 'not-created' };
  const wait: Wait = smoke.timeoutMs === undefined ? { timeoutMs: options.timeoutMs, timeoutFrom: 'run' } : { timeoutMs: smoke.timeoutMs, timeoutFrom: 'smoke-file' };
  let input = smoke.input;
  let context: unknown = undefined;
  if (smoke.before !== undefined) {
    const before = await runHook('before', smoke.before, wait, options.clock);
    switch (before.kind) {
    case 'threw':
      return { result: { ...ref, outcome: 'failed', executionId: null, mismatches: [], removal: notCreated, hookError: before.hookError } };
    case 'timed-out':
      return { result: { ...ref, outcome: 'timed-out', executionId: null, ...wait, removal: notCreated, hookError: before.hookError } };
    case 'done':
      break;
    }
    const setup = readSetup(before.value);
    if (!setup.ok) {
      const hookError: SmokeHookError = { hook: 'before', message: INVALID_BEFORE_INPUT };
      return { result: { ...ref, outcome: 'failed', executionId: null, mismatches: [], removal: notCreated, hookError } };
    }
    input = setup.value.input ?? input;
    context = setup.value.context;
  }
  const { result, removal, stop, runs } =
    input === undefined
      ? { result: noInput(), removal: notCreated, runs: undefined, stop: undefined }
      : await exerciseTemp(client, workflow, { ...smoke, input }, wait, options);
  const after = smoke.after;
  const { outcome, hookError } =
    after === undefined
      ? { outcome: result, hookError: null }
      : await afterRun(() => after({ outcome: result.outcome, executionId: result.executionId, nodes: nodeItems(runs ?? {}), context }), result, wait, options.clock);
  return { result: { ...ref, ...outcome, removal, hookError }, ...(stop === undefined ? {} : { stop }) };
}

/** No input to run with: the smoke file sets none, and `before` returned none. */
function noInput(): RunOutcome {
  return {
    outcome: 'failed',
    executionId: null,
    mismatches: [],
    error: { kind: 'no-input', message: 'no input to run with: before returned no input, and the smoke file sets none' },
  };
}

/** The smoke temp workflow of one smoke test, from its creation to its removal, with the runs of its execution. */
async function exerciseTemp(
  client: N8nClient,
  workflow: LocalWorkflow,
  smoke: Parameters<typeof buildSmokeTemp>[1] & Pick<PlannedSmoke['smoke'], 'expected'>,
  wait: Wait,
  options: SmokeRunOptions,
): Promise<Exercise & { removal: TempRemoval }> {
  const temp = buildSmokeTemp(workflow, smoke, options.runId());
  const deadline = options.clock.now() + wait.timeoutMs;
  const created = await client.createWorkflow(temp.body);
  if (!created.ok) {
    const failed = callFailed(created.error, null);
    // A smoke temp workflow that could not be created: the smoke test cannot run, which halts a run that asks for it.
    const stop = failed.stop ?? (options.haltOnStop === true ? describeFailure(created.error) : undefined);
    return { result: failed.result, removal: { status: 'not-created' }, ...(stop === undefined ? {} : { stop }) };
  }
  const id = created.value.body.id;
  const { result, stop, runs } = await exercise(client, id, temp.webhookPath, smoke.expected, deadline, wait, options);
  const removal = await removeTemp(client, id);
  const { [temp.webhookNode]: _webhook, ...nodeRuns } = runs ?? {};
  return { result, removal, ...(stop === undefined ? {} : { stop }), ...(runs === undefined ? {} : { runs: nodeRuns }) };
}

/**
 * Runs a smoke hook, bounded by the maximum wait of its smoke test: each hook gets the whole of it, apart from the
 * deadline of the execution.
 */
async function runHook(hook: SmokeHookError['hook'], call: () => Promise<unknown>, { timeoutMs, timeoutFrom }: Wait, clock: Clock): Promise<HookRun> {
  // A hook is code the author of the smoke file wrote: its throw is caught here, at the boundary, and becomes the
  // hookError of the result. Elsewhere in core an expected failure is returned and a throw is a bug (ADR 0006), but
  // smoke cannot make code it does not own return a Result.
  try {
    const bounded = await clock.within(call(), timeoutMs);
    if (bounded.status === 'settled') {
      return { kind: 'done', value: bounded.value };
    }
    return { kind: 'timed-out', hookError: { hook, message: hookTimedOutMessage(timeoutMs / 1_000, timeoutFrom) } };
  } catch (error) {
    return { kind: 'threw', hookError: { hook, message: error instanceof Error ? error.message : String(error) } };
  }
}

/**
 * Runs the `after` hook once the run is over, and what its failure does to the outcome: a passed smoke test fails when
 * the hook throws, and times out when it runs past the wait; a failed or timed-out one keeps its outcome.
 */
async function afterRun(call: () => Promise<unknown>, result: RunOutcome, wait: Wait, clock: Clock): Promise<{ outcome: RunOutcome; hookError: SmokeHookError | null }> {
  const after = await runHook('after', call, wait, clock);
  switch (after.kind) {
  case 'done':
    return { outcome: result, hookError: null };
  case 'threw':
    return { outcome: result.outcome === 'passed' ? { outcome: 'failed', executionId: result.executionId, mismatches: [] } : result, hookError: after.hookError };
  case 'timed-out':
    return { outcome: result.outcome === 'passed' ? { outcome: 'timed-out', executionId: result.executionId, ...wait } : result, hookError: after.hookError };
  }
}

/** Publishes the smoke temp workflow, calls its webhook, waits for its execution to end, then compares its output. */
async function exercise(
  client: N8nClient,
  id: WorkflowId,
  webhookPath: string,
  expected: PlannedSmoke['smoke']['expected'],
  deadline: number,
  wait: Wait,
  { clock }: SmokeRunOptions,
): Promise<Exercise> {
  const published = await client.publishWorkflow(id);
  if (!published.ok) {
    return callFailed(published.error, null);
  }
  for (let attempt = 1; ; attempt += 1) {
    const called = await client.callWebhook(webhookPath);
    if (called.ok) {
      break;
    }
    const warmingUp = called.error.kind === 'http-error' && called.error.status === 404;
    if (!warmingUp || attempt >= WEBHOOK_ATTEMPTS || clock.now() >= deadline) {
      return callFailed(called.error, null);
    }
    await clock.sleep(WEBHOOK_RETRY_MS);
  }
  for (;;) {
    const listed = await client.listExecutions(id);
    if (!listed.ok) {
      return callFailed(listed.error, null);
    }
    const [latest] = listed.value.body;
    if (latest !== undefined && hasEnded(latest.status)) {
      return readOutcome(client, latest.id, expected);
    }
    if (clock.now() >= deadline) {
      return { result: { outcome: 'timed-out', executionId: latest?.id ?? null, ...wait } };
    }
    await clock.sleep(POLL_MS);
  }
}

/** Reads the execution that ended: failed with its error, unless it succeeded, then the comparison of its output. */
async function readOutcome(client: N8nClient, executionId: string, expected: PlannedSmoke['smoke']['expected']): Promise<Exercise> {
  const read = await client.getExecution(executionId);
  if (!read.ok) {
    return callFailed(read.error, executionId);
  }
  const execution = read.value.body;
  if (execution.status !== 'success') {
    const { message = `the execution ended with status ${execution.status}`, node } = execution.error ?? {};
    return {
      result: {
        outcome: 'failed',
        executionId,
        mismatches: [],
        error: { kind: 'execution', message, status: execution.status, ...(node === undefined ? {} : { node }) },
      },
      runs: execution.runs,
    };
  }
  const mismatches = compareOutput(expected, execution.runs);
  return { result: mismatches.length === 0 ? { outcome: 'passed', executionId } : { outcome: 'failed', executionId, mismatches }, runs: execution.runs };
}

/** A failed call: the smoke test failed with it; an unreachable instance or a rejected API key also stops the target. */
function callFailed(failure: ApiFailure, executionId: string | null): Exercise {
  const read = describeFailure(failure);
  const result: RunOutcome = { outcome: 'failed', executionId, mismatches: [], error: { kind: 'call', call: read.call, detail: read.detail } };
  return read.kind === 'read-failed' ? { result } : { result, stop: read };
}

/**
 * Removes a smoke temp workflow: unpublishes it, archives it, then deletes it for good. Only the delete decides: a 404
 * means it is already gone, any other failure leaves it on the instance, for the next run to remove.
 */
async function removeTemp(client: N8nClient, id: WorkflowId): Promise<TempRemoval> {
  await client.unpublishWorkflow(id);
  await client.archiveWorkflow(id);
  const deleted = await client.deleteWorkflow(id);
  if (deleted.ok || (deleted.error.kind === 'http-error' && classifyHttpError(deleted.error.status) === 'not-found')) {
    return { status: 'removed' };
  }
  const { call, detail } = describeFailure(deleted.error);
  return { status: 'failed', id, call, detail };
}
