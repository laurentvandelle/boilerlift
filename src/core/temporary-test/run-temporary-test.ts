import { CREDENTIALS_DIR, targetCredentials } from '#src/core/compile/credential-lists';
import { isWorkflowFilePath, loadWorkflows } from '#src/core/compile/load-workflows';
import { LocalWorkflow } from '#src/core/compile/workflow.model';
import { Result, err, ok } from '#src/core/common/result';
import { describeConfigError } from '#src/core/config/config-error';
import { ConfigError, Target } from '#src/core/config/config.model';
import { CONFIG_FILE, targetsToRun } from '#src/core/config/project-config';
import { ResolutionError } from '#src/core/deliver/deploy.model';
import { resolveCredentials } from '#src/core/deliver/resolve-credentials';
import { API_KEY_HINT, workflowLink } from '#src/core/n8n/n8n-api';
import { ApiFailure, N8nClient, WorkflowId } from '#src/core/n8n/n8n.model';
import { SmokeTemp, buildTemp } from '#src/core/smoke/smoke.rules';
import { TempRemoval } from '#src/core/smoke/smoke.model';
import { TempRun, removeTemp, runTemp, sweepTemps } from '#src/core/smoke/temp-workflow';
import { StatusReadError } from '#src/core/status/status.model';
import { describeFailure } from '#src/core/status/status.rules';
import {
  TemporaryTestError,
  TemporaryTestInput,
  TemporaryTestPorts,
  TemporaryWorkflowRun,
} from '#src/core/temporary-test/temporary-test.model';
import { EXPIRY_MARGIN_MS, checkNodes, isExpired, parseOptions, readRun, testTempName } from '#src/core/temporary-test/temporary-test.rules';

/**
 * One temporary workflow test: runs the workflow file at `path` (from the project root) on the instance of its target,
 * as a temporary workflow built from the local file, and returns the data of the run. Everything local is checked
 * before the first call. Then it removes the expired temporary workflows of earlier tests, resolves the `credential()`
 * markers as deploy does, creates the temporary workflow, runs it and removes it, whatever happens. The draft and the
 * published version of the workflow are never read, changed or run. A run that ended in error is a value, not an error.
 */
export async function runTemporaryTest(path: unknown, options: unknown, ports: TemporaryTestPorts): Promise<Result<TemporaryWorkflowRun, TemporaryTestError>> {
  const parsed = parseOptions(options);
  if (!parsed.ok) {
    return parsed;
  }
  const input = parsed.value;
  const target = selectTarget(targetsToRun(await ports.loadProjectConfig(), input.target === undefined ? { kind: 'default' } : { kind: 'one', name: input.target }), ports.cwd);
  if (!target.ok) {
    return target;
  }
  // Before the workflow file, which may call credential().
  const credentials = await ports.loadCredentialsFiles(CREDENTIALS_DIR);
  const workflow = await loadWorkflow(path, ports);
  if (!workflow.ok) {
    return workflow;
  }
  const checked = checkNodes(workflow.value, input);
  if (!checked.ok) {
    return checked;
  }

  const client = ports.connect(target.value.connection);
  const swept = await sweepTemps(client, (listed) => isExpired(listed, ports.clock.now()));
  if (!swept.ok) {
    return err(callError(swept.error, target.value));
  }
  for (const left of swept.value.failed) {
    ports.warn(leftoverWarning(left, left.name, target.value));
  }
  const resolved = await resolveCredentials({
    workflows: [workflow.value],
    client,
    target: target.value.name,
    credentials: targetCredentials(credentials, target.value.name),
    command: 'the test',
  });
  if (!resolved.ok) {
    return err(resolutionError(resolved.error, target.value));
  }
  const [ready = workflow.value] = resolved.value;
  return runOnInstance(client, ready, input, target.value, ports);
}

/** The temporary workflow, from its creation to its removal. */
async function runOnInstance(
  client: N8nClient,
  workflow: LocalWorkflow,
  input: TemporaryTestInput,
  target: Target,
  ports: TemporaryTestPorts,
): Promise<Result<TemporaryWorkflowRun, TemporaryTestError>> {
  const { clock } = ports;
  const runId = ports.runId();
  const deadline = clock.now() + input.timeoutMs;
  const temp = buildTemp(workflow, input, {
    name: testTempName(workflow.name, runId, deadline + EXPIRY_MARGIN_MS),
    webhookPath: `lift-test-${runId}`,
    webhookNode: '[lift test] webhook',
  });
  const created = await client.createWorkflow(temp.body);
  if (!created.ok) {
    return err(failedCall(created.error, target));
  }
  const id = created.value.body.id;
  let run: TempRun;
  try {
    run = await runTemp(client, id, temp.webhookPath, deadline, clock);
  } finally {
    // Even when something unexpected throws: the throw then goes on, unchanged.
    await cleanUp(client, id, temp, target, ports);
  }
  switch (run.kind) {
  case 'ended':
    return ok(readRun(run.execution, temp.webhookNode));
  case 'timed-out':
    return err(timedOut(workflow, input, target, run.executionId));
  case 'webhook-not-ready':
    return err(clock.now() >= deadline ? timedOut(workflow, input, target, null) : failedCall(run.failure, target));
  case 'call-failed':
    return err(failedCall(run.failure, target));
  }
}

/** Removes the temporary workflow. A failure is a warning: it changes neither the data nor the error of the test. */
async function cleanUp(client: N8nClient, id: WorkflowId, temp: SmokeTemp, target: Target, { warn }: TemporaryTestPorts): Promise<void> {
  let removal: TempRemoval;
  try {
    removal = await removeTemp(client, id);
  } catch (error) {
    // Expected failures are returned (ADR 0006). This catch keeps an unexpected one from replacing the result of the test.
    removal = { status: 'failed', id, call: 'removal', detail: error instanceof Error ? error.message : String(error) };
  }
  if (removal.status === 'failed') {
    warn(leftoverWarning(removal, temp.body.name, target));
  }
}

function leftoverWarning({ id, call, detail }: { id: WorkflowId; call: string; detail: string }, name: string, target: Target): string {
  return `Boilerlift could not remove the temporary workflow "${name}" (${call}: ${detail}). It is still on the instance: ${workflowLink(target.connection.url.value, id)}. A temporary workflow test that runs after its expiry removes it.`;
}

function selectTarget(resolved: ReturnType<typeof targetsToRun>, cwd: string): Result<Target, TemporaryTestError> {
  if (!resolved.ok) {
    return err(configError(resolved.error, cwd));
  }
  const [target] = resolved.value.targets;
  return target === undefined ? err({ kind: 'invalid-config', message: `${CONFIG_FILE} declares no target` }) : ok(target);
}

/** The config error in the words of a test: it names the folder searched, and the `target` option. */
function configError(error: ConfigError, cwd: string): TemporaryTestError {
  const message = describeConfigError(error).trimEnd();
  switch (error.kind) {
  case 'no-config-file':
    return { kind: 'no-config-file', message: `No ${CONFIG_FILE} in ${cwd}, the current folder: run the tests from the project root` };
  case 'target-required':
    return { kind: 'target-required', message: `${CONFIG_FILE} declares several targets, and the test names none: set the target option to one of ${error.available.join(', ')}` };
  case 'unreadable-config':
  case 'invalid-config':
  case 'missing-workflows':
    return { kind: 'invalid-config', message };
  case 'unknown-target':
  case 'missing-api-key':
    return { kind: error.kind, message };
  }
}

async function loadWorkflow(path: unknown, { cwd, loadWorkflowFile }: TemporaryTestPorts): Promise<Result<LocalWorkflow, TemporaryTestError>> {
  if (typeof path !== 'string' || !isWorkflowFilePath(path)) {
    return err({ kind: 'invalid-workflow', message: 'The first argument of runTemporaryWorkflow must be the path of a .workflow.ts file, from the project root' });
  }
  const loaded = loadWorkflows([await loadWorkflowFile(path)]);
  if (!loaded.ok) {
    return err({ kind: 'invalid-workflow', message: `Cannot load the workflow file in ${cwd}: ${loaded.error.map((problem) => `${problem.path}: ${problem.detail}`).join('; ')}` });
  }
  const [workflow] = loaded.value;
  return workflow === undefined ? err({ kind: 'invalid-workflow', message: `No workflow in ${path}` }) : ok(workflow);
}

function resolutionError(error: ResolutionError, target: Target): TemporaryTestError {
  return error.kind === 'list-failed' ? failedCall(error.failure, target) : { kind: error.kind, message: `${error.detail}. ${error.hint}` };
}

function failedCall(failure: ApiFailure, target: Target): TemporaryTestError {
  return callError(describeFailure(failure), target);
}

/** A failed call to the instance, whose URL the message names. */
function callError({ kind, call, detail }: StatusReadError, { name, connection }: Target): TemporaryTestError {
  const message = `n8n at ${connection.url.value} (target ${name}): ${call}: ${detail}`;
  switch (kind) {
  case 'unreachable':
    return { kind, message };
  case 'key-rejected':
    return { kind, message: `${message}. ${API_KEY_HINT}` };
  case 'read-failed':
    return { kind: 'call-failed', message };
  }
}

function timedOut({ path }: LocalWorkflow, { timeoutMs }: TemporaryTestInput, { name }: Target, executionId: string | null): TemporaryTestError {
  const execution = executionId === null ? '' : ` (execution ${executionId})`;
  return { kind: 'timed-out', message: `The run of ${path} on target ${name}${execution} did not end within ${timeoutMs / 1_000} s: a longer timeout, in seconds, waits longer` };
}
