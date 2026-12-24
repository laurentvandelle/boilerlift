import { CommandDefinition } from '#src/cli/cli.model';
import { PublishFormat, PublishOutput } from '#src/cli/commands/publish/publish.model';
import {
  renderConfirmation,
  renderDeclined,
  renderHeldBackPlan,
  renderReport,
  renderSmokeBlocked,
} from '#src/cli/commands/publish/publish.render';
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
  publishSmokeExitCode,
} from '#src/cli/exit-codes';
import { credentialsFilePath } from '#src/core/compile/credential-lists';
import { err, ok } from '#src/core/common/result';
import { CONFIG_FILE, checkWorkflowFolders } from '#src/core/config/project-config';
import { LOCK_FILE } from '#src/core/lock/lock-file';
import { CREDENTIAL_LIST_SCOPE } from '#src/core/n8n/n8n-api';
import { applyPublishTargets, isPublishConfirmed, planPublishTargets } from '#src/core/publish/publish-targets';
import { DEFAULT_TIMEOUT_MS } from '#src/core/smoke/smoke-targets';

const DESCRIPTION = `Publishes deployed drafts on the n8n instance of a target: the draft becomes the published
version, and the workflow runs it on its triggers.
  With names, publishes only those workflows. Without names, publishes every workflow whose
  draft is waiting to be published (the "draft not yet published" state of lift status), and
  lists the workflows that differ from n8n, such as after a change in the n8n editor, without
  publishing them.
A node that picks a credential with credential('key') is compared with the n8n id and name of
that key in ./${credentialsFilePath('<target>')}, as deploy sends it. A key that does not resolve
stops publish before anything is published, as it stops deploy.
Before publishing, publish runs the smoke test of each workflow it is about to publish that has
a smoke file (<stable name>.workflow.smoke.ts, as lift smoke runs it), on every selected target,
one after another. The nodes run for real, except the nodes with mocks: they can send messages
or write data. A smoke test waits the timeout of its smoke file, or ${DEFAULT_TIMEOUT_MS / 60_000} minutes. If one fails or
times out, the others still run, then nothing is published, on any target. If one cannot run
(the instance cannot be reached, or the smoke temp workflow is not created), the smoke tests stop
there and nothing is published. A workflow with no smoke file is published as before.
--skip-smoke publishes without running any smoke test.
Publish lists the workflows of every selected target, marking those it smoke tests first, then
asks once, on stderr, and reads the answer from stdin, TTY or not. Enter, y or yes runs the smoke
tests and publishes; any other answer, or a closed stdin, runs and publishes nothing. -y or -f
skips the question.

A name that matches no workflow file, no id in ./${LOCK_FILE}, or an archived workflow is unknown:
nothing is published, on any target. A named workflow whose local file differs from the n8n draft
is not published: run lift deploy first; the others are still published. A named workflow
already published is skipped. Your workflows are found by the ids of ./${LOCK_FILE} only, never
by name or tag. With --all, every target is read first; if one has a problem, nothing is published.`;

export const publishCommand: CommandDefinition = defineCommand({
  name: 'publish',
  summary: 'Publish your deployed drafts on your n8n instance',
  help: {
    positionals: '[names...]',
    description: DESCRIPTION,
    exitCodes: [
      [EXIT_OK, 'Every workflow published, already published, or nothing to publish'],
      [
        EXIT_USAGE,
        `Usage error, missing or invalid ${CONFIG_FILE} or ${LOCK_FILE}, unknown target or workflow name, missing API key or workflows folder, invalid workflow files, or the confirmation was not yes`,
      ],
      [EXIT_UNREACHABLE, 'The n8n instance cannot be reached, a read failed, or a smoke test could not run: nothing was published'],
      [EXIT_API_KEY_REJECTED, 'The API key is rejected: nothing was published'],
      [
        EXIT_PARTIAL_FAILURE,
        'A smoke test failed or timed out: nothing was published. Or at least one workflow was not published (differs from n8n, or n8n refused it); the others were',
      ],
      [EXIT_CREDENTIALS_MISSING, 'Workflows use credentials the target does not provide: nothing was published'],
      [EXIT_CREDENTIAL_SCOPE_MISSING, `Workflows use credential(), and the API key lacks the ${CREDENTIAL_LIST_SCOPE} scope: nothing was published`],
    ],
  },
  allowPositionals: true,
  options: {
    yes: { type: 'boolean', short: 'y', description: 'Publish without asking for confirmation' },
    force: { type: 'boolean', short: 'f', description: 'Same as --yes' },
    'skip-smoke': { type: 'boolean', description: 'Publish without running any smoke test' },
    json: { type: 'boolean', description: 'Print the result as JSON', format: true },
  },
  needs: ['targets', 'isDirectory', 'loadCredentialsFiles', 'loadWorkflowFiles', 'loadSmokeFiles', 'readLockFile', 'ask', 'now', 'sleep', 'within', 'newRunId', 'progress'],
  prepare: async ({ format }, { targets: { config, selected }, isDirectory }) => {
    const folders = await checkWorkflowFolders(config, [...selected], isDirectory);
    return folders.ok ? ok(undefined) : err(renderConfigError(folders.error, format));
  },
  modes: {},
  default: async (_prepared, deps, { positionals: names, options, target: selection }): Promise<PublishOutput> => {
    const { targets, loadCredentialsFiles, loadWorkflowFiles, loadSmokeFiles, readLockFile, ask, now, sleep, within, newRunId, progress } = deps;
    const format: PublishFormat = { named: selection.kind !== 'default' };
    const run = await planPublishTargets(
      { targets: targets.selected, names, skipSmoke: options.flag('skip-smoke') },
      { loadCredentialsFiles, loadWorkflowFiles, loadSmokeFiles, lock: { read: () => readLockFile(LOCK_FILE) }, progress },
    );
    if (run.kind === 'held-back') {
      return { kind: 'runs', runs: run.plans.map((plan) => renderHeldBackPlan(plan, format)) };
    }
    const yes = options.flag('yes') || options.flag('force');
    if (run.kind === 'needs-confirmation' && !yes && !isPublishConfirmed(await ask(renderConfirmation(run.ready, format)))) {
      return { kind: 'declined', names };
    }
    const applied = await applyPublishTargets(run.ready, { timeoutMs: DEFAULT_TIMEOUT_MS, clock: { now, sleep, within }, runId: newRunId, progress });
    switch (applied.kind) {
    case 'published':
      return { kind: 'runs', runs: applied.targets.map((target) => renderReport(target, format, names.length > 0)) };
    case 'smoke-blocked': {
      const exitCode = publishSmokeExitCode(applied.targets);
      const stopped = applied.targets.some(({ smoke }) => smoke.error !== undefined);
      return { kind: 'runs', runs: applied.targets.map((target) => renderSmokeBlocked(target, stopped, exitCode, format)) };
    }
    }
  },
  render: (output, { format, target }) =>
    output.kind === 'declined'
      ? renderDeclined(output.names, target, format)
      : renderTargets(output.runs, { json: format.json, all: target.kind === 'all' }),
});
