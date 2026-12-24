import { CommandDefinition, TargetSelection } from '#src/cli/cli.model';
import { SmokeDeps, SmokeFormat, SmokeOutput, SmokeRunOptions } from '#src/cli/commands/smoke/smoke.model';
import {
  DIFFERS_NOTE,
  renderConfirmation,
  renderConfirmationNeeded,
  renderDeclined,
  renderInvalidTimeout,
  renderNothingToRun,
  renderPlan,
  renderTargetReport,
} from '#src/cli/commands/smoke/smoke.render';
import { defineCommand } from '#src/cli/define-command';
import { renderConfigError, renderTargets } from '#src/cli/targets.render';
import {
  EXIT_API_KEY_REJECTED,
  EXIT_CREDENTIALS_MISSING,
  EXIT_CREDENTIAL_SCOPE_MISSING,
  EXIT_OK,
  EXIT_PARTIAL_FAILURE,
  EXIT_UNREACHABLE,
  EXIT_USAGE,
} from '#src/cli/exit-codes';
import { err, ok } from '#src/core/common/result';
import { CONFIG_FILE, checkWorkflowFolders } from '#src/core/config/project-config';
import { LOCK_FILE } from '#src/core/lock/lock-file';
import { CREDENTIAL_LIST_SCOPE } from '#src/core/n8n/n8n-api';
import { DEFAULT_TIMEOUT_MS, isSmokeConfirmed, planSmokeTargets, runSmokeTargets } from '#src/core/smoke/smoke-targets';
import { SMOKE_NAME_PREFIX } from '#src/core/smoke/smoke.rules';

const DEFAULT_TIMEOUT_SECONDS = DEFAULT_TIMEOUT_MS / 1_000;

const DESCRIPTION = `Runs the smoke test of each workflow file that has a smoke file, on the n8n instance of a
target, and checks the output of the nodes it names. The smoke file of workflows/orders.workflow.ts
is workflows/orders.workflow.smoke.ts, next to it: export default defineSmoke({ trigger, input,
mocks, expected }) from 'boilerlift'.
With --id, smoke tests only the workflow whose n8n id ./${LOCK_FILE} records for the target
(lift status shows it). Without it, smoke tests every workflow that has a smoke file, and lists
the others as not smoke tested.

Each smoke test runs a smoke temp workflow built from the local file, with its credential()
markers resolved as lift deploy resolves them, named "${SMOKE_NAME_PREFIX}<workflow name> <run id>".
The trigger of the smoke file outputs its input; the other triggers are removed; the nodes with
mocks output their mock and do not run; a Respond to Webhook node does nothing; the error
workflow is not called. Smoke creates it, publishes it, calls its webhook, waits for its
execution to end (the timeout of the smoke file, else --timeout, else ${DEFAULT_TIMEOUT_SECONDS} s at most), then
removes it, passed or failed. At the start, it removes the smoke temp workflows earlier runs left
that are older than the longest of those waits.
Nothing is deployed: the draft and the published version are never changed, published or run.
When the draft differs from the local file, the result says "${DIFFERS_NOTE}".
A smoke file can also set before and after, smoke hooks that run on this machine around the
run, each within the wait of its smoke test: before prepares test data and may return the
input; after checks the real effects and cleans up. A hook that fails fails the smoke test,
with its hookError.

The other nodes run for real: they can send messages, write data or call sub-workflows. Smoke
lists what will run and asks on stderr: y or yes runs; Enter, any other answer, a closed stdin,
or no terminal runs nothing and exits ${EXIT_USAGE}. -y or -f skips the question. --json gives each
workflow its outcome, each mismatch its node, path, expected and received values, and the
execution id: scripts and CI read it with the exit code.`;

export const smokeCommand: CommandDefinition = defineCommand({
  name: 'smoke',
  summary: 'Run each workflow on n8n with the data of its smoke file and check its output',
  help: {
    noPositionals: 'lift smoke takes no name: use --id <id> to pick one workflow.',
    description: DESCRIPTION,
    exitCodes: [
      [EXIT_OK, 'Every smoke test passed, or there was none to run'],
      [
        EXIT_USAGE,
        `Usage error, missing or invalid ${CONFIG_FILE} or ${LOCK_FILE}, unknown target or workflow, missing API key or workflows folder, invalid workflow or smoke files, or no yes: nothing ran`,
      ],
      [EXIT_UNREACHABLE, 'The n8n instance cannot be reached, or a read failed'],
      [EXIT_API_KEY_REJECTED, 'The API key is rejected'],
      [EXIT_PARTIAL_FAILURE, 'At least one smoke test failed or timed out'],
      [EXIT_CREDENTIALS_MISSING, 'Workflows use credentials the target does not provide: nothing ran'],
      [EXIT_CREDENTIAL_SCOPE_MISSING, `Workflows use credential(), and the API key lacks the ${CREDENTIAL_LIST_SCOPE} scope: nothing ran`],
    ],
  },
  allowPositionals: false,
  options: {
    id: { type: 'string', valueName: 'id', single: true, description: `Smoke test only the workflow ${LOCK_FILE} records under this n8n id for the target` },
    yes: { type: 'boolean', short: 'y', description: 'Run without asking for confirmation' },
    force: { type: 'boolean', short: 'f', description: 'Same as --yes' },
    timeout: { type: 'string', valueName: 'seconds', description: `The maximum wait of each smoke test whose smoke file sets no timeout (default ${DEFAULT_TIMEOUT_SECONDS})` },
    json: { type: 'boolean', description: 'Print the result as JSON', format: true },
  },
  needs: ['targets', 'isDirectory', 'loadCredentialsFiles', 'loadWorkflowFiles', 'loadSmokeFiles', 'readLockFile', 'ask', 'isInteractive', 'now', 'sleep', 'within', 'newRunId', 'progress'],
  prepare: async ({ format, options }, { targets: { config, selected }, isDirectory }) => {
    const timeout = options.text('timeout');
    const seconds = timeout === undefined ? DEFAULT_TIMEOUT_SECONDS : Number(timeout);
    if (!Number.isInteger(seconds) || seconds <= 0) {
      return err(renderInvalidTimeout(timeout ?? '', format));
    }
    const folders = await checkWorkflowFolders(config, [...selected], isDirectory);
    if (!folders.ok) {
      return err(renderConfigError(folders.error, format));
    }
    const id = options.text('id');
    return ok({ ...(id === undefined ? {} : { id }), timeoutMs: seconds * 1_000 });
  },
  modes: {},
  default: (prepared, deps, { options, format, target }) =>
    run(deps, { ...prepared, yes: options.flag('yes') || options.flag('force'), json: format.json, named: target.kind !== 'default' }, rerunOf(prepared.id, target)),
  render: (output, { format, target }) => {
    switch (output.kind) {
    case 'not-confirmed':
      return output.result;
    case 'runs':
      return renderTargets(output.runs, { json: format.json, all: target.kind === 'all' });
    }
  },
});

/** The command line to run again with --yes: the same --id and targets. */
function rerunOf(id: string | undefined, target: TargetSelection): string {
  const parts = ['lift smoke', ...(id === undefined ? [] : [`--id ${id}`]), '--yes'];
  switch (target.kind) {
  case 'default':
    break;
  case 'one':
    parts.push(`--target ${target.name}`);
    break;
  case 'all':
    parts.push('--all');
    break;
  }
  return parts.join(' ');
}

/** Plans every target, asks, then runs the smoke tests, by the options and whether a person can answer. */
async function run(deps: SmokeDeps, { id, timeoutMs, yes, json, named }: SmokeRunOptions, rerun: string): Promise<SmokeOutput> {
  const { targets, loadCredentialsFiles, loadWorkflowFiles, loadSmokeFiles, readLockFile, ask, isInteractive, now, sleep, within, newRunId, progress } = deps;
  const format: SmokeFormat = { named };
  const plan = await planSmokeTargets(
    { targets: targets.selected, ...(id === undefined ? {} : { id }) },
    { loadCredentialsFiles, loadWorkflowFiles, loadSmokeFiles, lock: { read: () => readLockFile(LOCK_FILE) }, progress },
  );
  switch (plan.kind) {
  case 'held-back':
    return { kind: 'runs', runs: plan.plans.map((target) => renderPlan(target, format)) };
  case 'nothing-to-run':
    return { kind: 'runs', runs: plan.plans.map(renderNothingToRun) };
  case 'needs-confirmation':
    break;
  }
  if (!yes) {
    if (json || !isInteractive) {
      return { kind: 'not-confirmed', result: renderConfirmationNeeded(plan.plans, { json }, rerun) };
    }
    if (!isSmokeConfirmed(await ask(renderConfirmation(plan.plans)))) {
      return { kind: 'not-confirmed', result: renderDeclined({ json }) };
    }
  }
  const reports = await runSmokeTargets(plan.plans, { timeoutMs, clock: { now, sleep, within }, runId: newRunId, progress });
  return { kind: 'runs', runs: reports.map((report) => renderTargetReport(report, format)) };
}
