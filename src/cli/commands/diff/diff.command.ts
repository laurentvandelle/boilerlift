import { CommandDefinition } from '#src/cli/cli.model';
import { DiffFormat, DiffOutput } from '#src/cli/commands/diff/diff.model';
import { renderTargetDiff, renderTooManyNames } from '#src/cli/commands/diff/diff.render';
import { defineCommand } from '#src/cli/define-command';
import { renderConfigError, renderTargets } from '#src/cli/targets.render';
import {
  EXIT_API_KEY_REJECTED,
  EXIT_CREDENTIALS_MISSING,
  EXIT_CREDENTIAL_SCOPE_MISSING,
  EXIT_DIFFERS,
  EXIT_OK,
  EXIT_UNREACHABLE,
  EXIT_USAGE,
} from '#src/cli/exit-codes';
import { credentialsFilePath } from '#src/core/compile/credential-lists';
import { err, ok } from '#src/core/common/result';
import { CONFIG_FILE, checkWorkflowFolders } from '#src/core/config/project-config';
import { readDiffTargets } from '#src/core/diff/diff-targets';
import { LOCK_FILE } from '#src/core/lock/lock-file';
import { CREDENTIAL_LIST_SCOPE } from '#src/core/n8n/n8n-api';

const DESCRIPTION = `Shows, node by node, how each workflow file of a target differs from its current n8n draft:
the content the next lift deploy overwrites, so a change made in the n8n editor shows before a
deploy replaces it. With a name (the stable name of a workflow file, or the n8n id
./${LOCK_FILE} records for it), diffs that workflow only. Without one, shows every workflow
that differs or is missing on the instance, then the counts.
Each change shows where it is (node Slack: parameters.channel), then the n8n draft value after -
and the file value after +. Nodes are matched by name: a node renamed in the editor shows as one
removed and one added. Arrays of the same length are compared item by item; an array of another
length shows whole. As deploy does, only the settings the file sets are compared, and the pin
data only when the file has a pinData key. A credential shows by its key in
./${credentialsFilePath('<target>')}, or by its name and id when that list has none; a
credential('key') that does not resolve stops diff, as it stops deploy.
A line says whether the published version matches the file, from the version ids: it matches
only when the draft holds the file and is the published version.

Diff only reads: it changes nothing on the instance or in the project. --json gives each
workflow its state and each change its kind, node, path, draft and file values.`;

export const diffCommand: CommandDefinition = defineCommand({
  name: 'diff',
  summary: 'Show how each workflow file differs from its n8n draft',
  help: {
    positionals: '[<name|id>]',
    description: DESCRIPTION,
    exitCodes: [
      [EXIT_OK, 'Every workflow compared is identical to its n8n draft'],
      [
        EXIT_USAGE,
        `Usage error, missing or invalid ${CONFIG_FILE} or ${LOCK_FILE}, unknown target or workflow, missing API key or workflows folder, or invalid workflow files`,
      ],
      [EXIT_UNREACHABLE, 'The n8n instance cannot be reached, or a read failed'],
      [EXIT_API_KEY_REJECTED, 'The API key is rejected'],
      [EXIT_CREDENTIALS_MISSING, 'Workflows use credentials the target does not provide'],
      [EXIT_CREDENTIAL_SCOPE_MISSING, `Workflows use credential(), and the API key lacks the ${CREDENTIAL_LIST_SCOPE} scope`],
      [EXIT_DIFFERS, 'At least one workflow differs from its n8n draft, or is missing on the instance'],
    ],
  },
  allowPositionals: true,
  options: {
    json: { type: 'boolean', description: 'Print the diff as JSON', format: true },
  },
  needs: ['targets', 'isDirectory', 'loadCredentialsFiles', 'loadWorkflowFiles', 'readLockFile', 'progress'],
  prepare: async ({ format, positionals }, { targets: { config, selected }, isDirectory }) => {
    if (positionals.length > 1) {
      return err(renderTooManyNames(positionals, format));
    }
    const folders = await checkWorkflowFolders(config, [...selected], isDirectory);
    return folders.ok ? ok(positionals[0]) : err(renderConfigError(folders.error, format));
  },
  modes: {},
  default: async (name, { targets, loadCredentialsFiles, loadWorkflowFiles, readLockFile, progress }, { target: selection }): Promise<DiffOutput> => {
    const format: DiffFormat = { named: selection.kind !== 'default' };
    const diffs = await readDiffTargets(
      { targets: targets.selected, ...(name === undefined ? {} : { name }) },
      { loadCredentialsFiles, loadWorkflowFiles, lock: { read: () => readLockFile(LOCK_FILE) }, progress },
    );
    return diffs.map((diff) => renderTargetDiff(diff, format));
  },
  render: (runs, { format, target }) => renderTargets(runs, { json: format.json, all: target.kind === 'all' }),
});
