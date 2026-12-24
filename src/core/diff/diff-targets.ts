import { TargetProgress } from '#src/core/common/progress.model';
import { targetProgress } from '#src/core/common/progress';
import { loadOnce } from '#src/core/common/load-once';
import { CREDENTIALS_DIR, targetCredentials } from '#src/core/compile/credential-lists';
import { CredentialEntry } from '#src/core/compile/credential.model';
import { loadWorkflows } from '#src/core/compile/load-workflows';
import { LocalWorkflow, StableName } from '#src/core/compile/workflow.model';
import { resolveCredentials } from '#src/core/deliver/resolve-credentials';
import { DiffPorts, DiffReport, DiffTargetsInput, TargetDiff } from '#src/core/diff/diff.model';
import { decideDiff } from '#src/core/diff/diff.rules';
import { managedIds, readLock } from '#src/core/lock/lock-file';
import { ConnectedTarget, WorkflowId } from '#src/core/n8n/n8n.model';
import { ManagedRead } from '#src/core/status/status.model';
import { credentialStop, selectWorkflows, stopsStatus } from '#src/core/status/status.rules';

/**
 * Reads, for each selected target in turn, how each of its workflow files (or the one `name` picks) differs from its
 * current n8n draft, the content the next deploy overwrites. A target that cannot be read does not stop the next ones.
 * The credential lists are read once, before the workflow files; each target resolves its `credential()` markers
 * through its own list, as deploy does, and a marker that does not resolve stops that target, as it stops status.
 * GET calls only: it writes nothing, to the instance or to the project.
 */
export async function readDiffTargets({ targets, name }: DiffTargetsInput, { loadCredentialsFiles, loadWorkflowFiles: load, lock: store, progress }: DiffPorts): Promise<TargetDiff[]> {
  const credentials = await loadCredentialsFiles(CREDENTIALS_DIR);
  const loadWorkflowFiles = await loadOnce(targets.map(({ workflows }) => workflows), load);
  const diffs: TargetDiff[] = [];
  for (const target of targets) {
    const loaded = loadWorkflows(await loadWorkflowFiles(target.workflows));
    if (!loaded.ok) {
      diffs.push({ kind: 'invalid-files', target, problems: loaded.error });
      continue;
    }
    const lock = await readLock(store);
    if (!lock.ok) {
      diffs.push({ kind: 'invalid-lock-file', target, error: lock.error });
      continue;
    }
    const managed = managedIds(lock.value, target.connection.url.value);
    const selected = selectWorkflows(loaded.value, managed, name);
    if (!selected.ok) {
      diffs.push({ kind: 'unknown-workflow', target, name: name ?? '', available: selected.error });
      continue;
    }
    const report = await readDiff(target, selected.value, managed, targetCredentials(credentials, target.name), targetProgress(progress, target.name));
    diffs.push({ kind: 'report', target, report, named: name !== undefined });
  }
  return diffs;
}

/** The diff of `workflows` on one target: their markers resolved, then each recorded draft read by its id. */
async function readDiff(
  target: ConnectedTarget,
  workflows: LocalWorkflow[],
  managed: ReadonlyMap<StableName, WorkflowId>,
  credentials: readonly CredentialEntry[],
  progress: TargetProgress,
): Promise<DiffReport> {
  const { client } = target;
  const resolved = await resolveCredentials({ workflows, client, target: target.name, credentials, command: 'diff', progress });
  if (!resolved.ok) {
    const stop = credentialStop(resolved.error);
    return stop.error === undefined ? { workflows: [] } : { workflows: [], error: stop.error };
  }
  const starting = progress.pass('read-draft', resolved.value.filter(({ stableName }) => managed.has(stableName)).length);
  const reads: ManagedRead[] = [];
  for (const workflow of resolved.value) {
    const id = managed.get(workflow.stableName);
    if (id === undefined) {
      reads.push({ workflow });
      continue;
    }
    starting(workflow.stableName);
    const draft = await client.getWorkflow(id);
    reads.push({ workflow, id, draft });
    if (!draft.ok && stopsStatus(draft.error)) {
      break;
    }
  }
  return decideDiff(reads, credentials);
}
