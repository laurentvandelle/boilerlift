import { CommandDefinition, Deps } from '#src/cli/cli.model';
import { DeployOutput, DeployRunOptions } from '#src/cli/commands/deploy/deploy.model';
import { renderDelivery, renderSharedEntries } from '#src/cli/commands/deploy/deploy.render';
import { defineCommand } from '#src/cli/define-command';
import { renderConfigError, renderTargets } from '#src/cli/targets.render';
import { credentialsFilePath } from '#src/core/compile/credential-lists';
import {
  EXIT_API_KEY_REJECTED,
  EXIT_CREDENTIALS_MISSING,
  EXIT_CREDENTIAL_SCOPE_MISSING,
  EXIT_DRAFTS_UNSUPPORTED,
  EXIT_LOCK_WRITE_FAILED,
  EXIT_NODES_MISSING,
  EXIT_OK,
  EXIT_PARTIAL_FAILURE,
  EXIT_UNREACHABLE,
  EXIT_USAGE,
} from '#src/cli/exit-codes';
import { err } from '#src/core/common/result';
import { CONFIG_FILE, checkWorkflowFolders } from '#src/core/config/project-config';
import { deliverTargets, loadDeliverySources } from '#src/core/deliver/deliver';
import { DeliverySources } from '#src/core/deliver/deliver.model';
import { LOCK_FILE } from '#src/core/lock/lock-file';
import { LockStore } from '#src/core/lock/lock-file.model';
import { COMMUNITY_PACKAGE_LIST_SCOPE, CREDENTIAL_LIST_SCOPE, MIN_N8N_VERSION } from '#src/core/n8n/n8n-api';

const DESCRIPTION = `Delivers every workflow in the workflows folder of a target of ./${CONFIG_FILE}
(*.workflow.ts with a default export), pasted from an n8n export, to its n8n instance:
  new workflows are created (never published) and their n8n ids recorded in ./${LOCK_FILE},
  changed workflows are updated as drafts: the published version keeps running until
  lift publish publishes them,
  unchanged workflows are skipped,
  workflows deleted (archived) in the n8n editor are restored as unpublished drafts.
The stable name is the file name without .workflow.ts: 1 to 64 of a-z, 0-9 and -.
Each delivered workflow also gets the tag boilerlift:<target>, for display in n8n only; set
tag: false on the target in ./${CONFIG_FILE} to turn it off. A tag failure is only a warning.

${LOCK_FILE} records, for each instance (the url of a target), the n8n id of each stable name. Deploy finds
your workflows by these ids only: never by name or tag, and it never touches a workflow it does
not record. Commit the file after each deploy that changes it, so the next deploy, from any
machine, updates the same workflows. A recorded id that n8n no longer has (deleted for good)
is created again from code, and the new id recorded.

Nothing is written until the instance proves it saves drafts (n8n ${MIN_N8N_VERSION} or later).
A failure on one workflow fails only that workflow; the others are still delivered.
With --all, every target is checked first (config, API key, folder), and if one is broken nothing
is written. Then a failed target does not stop the next ones. Two targets on the same instance
whose folders hold the same stable name would share one entry of ${LOCK_FILE}: deploy refuses
them before writing.

When workflows use community nodes (from an npm package installed on the instance), deploy first
reads the packages installed there, which needs the ${COMMUNITY_PACKAGE_LIST_SCOPE} scope. A node the
instance cannot run stops that target before anything is written: its package is not installed or
failed to load, the package does not have the node, or its typeVersion is newer than the installed
one. A disabled node is only a warning. If the packages cannot be read, deploy goes on with a
warning. A package installed by hand on the server is not in the list of n8n: use
--skip-node-check. Private CUSTOM.* nodes are not checked.

Native nodes, the ones n8n ships itself, are checked against the n8n version of the instance. Its
nodes are read from https://cdn.jsdelivr.net, which gets that version only: never your workflows,
the url or the API key. An unknown type or typeVersion stops the target as above. If the version
or its nodes cannot be read, deploy goes on with a warning. A node that a setting of the server
hides is not reported. --skip-node-check turns this check off too.

A node that picks a credential with credential('key') gets the n8n id and name of that key in
./${credentialsFilePath('<target>')}, the list lift creds sync writes for the target deployed to.
Before writing, deploy checks each id on the instance. A key the list lacks, an id gone from the
instance or a type changed there stops that target before anything is written: run
lift creds sync on the target, or create the credential in n8n. A credential renamed in n8n
still resolves. Only the key, name, type and id are read, never a secret.

--dry-run reads the instance and shows what deploy would create, update, restore, skip or fail,
and any blocker, without writing anything. It exits with the same codes as a real deploy.`;

export const deployCommand: CommandDefinition = defineCommand({
  name: 'deploy',
  summary: 'Deliver your workflows to your n8n instance as drafts',
  help: {
    description: DESCRIPTION,
    exitCodes: [
      [EXIT_OK, 'Every workflow delivered, or nothing to deploy'],
      [
        EXIT_USAGE,
        `Usage error, missing or invalid ${CONFIG_FILE}, unknown target, missing API key or workflows folder, targets sharing a workflow on one instance, or invalid workflow files`,
      ],
      [EXIT_UNREACHABLE, 'The n8n instance cannot be reached'],
      [EXIT_API_KEY_REJECTED, 'The API key is rejected'],
      [EXIT_PARTIAL_FAILURE, 'At least one workflow failed; the others were delivered'],
      [EXIT_DRAFTS_UNSUPPORTED, `The instance is older than n8n ${MIN_N8N_VERSION}: nothing was written`],
      [EXIT_LOCK_WRITE_FAILED, `A workflow was created but ${LOCK_FILE} could not be written: the run stopped there`],
      [EXIT_CREDENTIALS_MISSING, 'Workflows use credentials the target does not provide: nothing was written to it'],
      [EXIT_CREDENTIAL_SCOPE_MISSING, `Workflows use credential(), and the API key lacks the ${CREDENTIAL_LIST_SCOPE} scope: nothing was written to the target`],
      [EXIT_NODES_MISSING, 'Workflows use community or native nodes the instance cannot run: nothing was written to the target'],
    ],
  },
  allowPositionals: false,
  options: {
    'dry-run': { type: 'boolean', description: 'Show what deploy would do; write nothing', mode: true },
    'skip-node-check': { type: 'boolean', description: 'Deploy without checking that the instance has the nodes' },
    json: { type: 'boolean', description: 'Print the report as JSON', format: true },
  },
  needs: ['targets', 'isDirectory', 'loadCredentialsFiles', 'loadWorkflowFiles', 'readLockFile', 'writeLockFile', 'nativeNodes', 'progress'],
  prepare: async ({ format }, { targets: { config, selected }, isDirectory, loadCredentialsFiles, loadWorkflowFiles }) => {
    const folders = await checkWorkflowFolders(config, [...selected], isDirectory);
    if (!folders.ok) {
      return err(renderConfigError(folders.error, format));
    }
    const sources = await loadDeliverySources(config, selected, { loadCredentialsFiles, loadWorkflowFiles });
    return sources.ok ? sources : err(renderSharedEntries(sources.error, format));
  },
  modes: {
    'dry-run': (sources, deps, { target, options }) =>
      eachTarget(sources, deps, { dryRun: true, named: target.kind !== 'default', skipNodeCheck: options.flag('skip-node-check') }),
  },
  default: (sources, deps, { target, options }) =>
    eachTarget(sources, deps, { dryRun: false, named: target.kind !== 'default', skipNodeCheck: options.flag('skip-node-check') }),
  render: (runs, { format, target }) => renderTargets(runs, { json: format.json, all: target.kind === 'all' }),
});

/** Runs deploy, or the dry run `run.dryRun` names, on each selected target, and renders the run of each one. */
async function eachTarget(
  sources: DeliverySources,
  { targets, readLockFile, writeLockFile, nativeNodes, progress }: Deps<'targets' | 'readLockFile' | 'writeLockFile' | 'nativeNodes' | 'progress'>,
  run: DeployRunOptions,
): Promise<DeployOutput> {
  const lock: LockStore = { read: () => readLockFile(LOCK_FILE), write: (text) => writeLockFile(LOCK_FILE, text) };
  const { skipNodeCheck, ...format } = run;
  const deliveries = await deliverTargets({ sources, targets: targets.selected, mode: format.dryRun ? 'dry-run' : 'deploy', skipNodeCheck }, { lock, nativeNodes, progress });
  return deliveries.map((delivery) => renderDelivery(delivery, format));
}
