import { CredentialEntry } from '#src/core/compile/credential.model';
import { LocalWorkflow, StableName } from '#src/core/compile/workflow.model';
import { isRecord } from '#src/core/common/is-record';
import { Result, err, ok } from '#src/core/common/result';
import { WorkflowChange, workflowChanges } from '#src/core/deliver/normalize';
import { DiffCredential, DiffReport, WorkflowDiff } from '#src/core/diff/diff.model';
import { WorkflowId } from '#src/core/n8n/n8n.model';
import { ManagedRead } from '#src/core/status/status.model';
import { describeFailure, readOrder, stopsStatus } from '#src/core/status/status.rules';

/**
 * The workflows diff compares: every one of the target with no name, else the one whose stable name is `name`, or
 * whose id in the lock file is `name`. A name that matches neither is an error carrying the stable names of the
 * target, sorted.
 */
export function selectWorkflows(
  workflows: LocalWorkflow[],
  managed: ReadonlyMap<StableName, WorkflowId>,
  name: string | undefined,
): Result<LocalWorkflow[], StableName[]> {
  const ordered = readOrder(workflows);
  if (name === undefined) {
    return ok(ordered);
  }
  const chosen = ordered.find((workflow) => workflow.stableName === name || managed.get(workflow.stableName) === name);
  return chosen === undefined ? err(ordered.map(({ stableName }) => stableName)) : ok([chosen]);
}

/**
 * Decides the diff of each workflow from what diff read, in reading order. A workflow with no recorded id, or whose id
 * answers 404, is `missing`; an archived draft `differs`, whatever its content; a draft with no change is `identical`.
 * Each credential change shows the key of the target's list that has its id (`credentials`). The first failed read
 * that is not a 404 stops the diff.
 */
export function decideDiff(reads: readonly ManagedRead[], credentials: readonly CredentialEntry[]): DiffReport {
  const diffs: WorkflowDiff[] = [];
  for (const read of reads) {
    const { workflow } = read;
    const local = { stableName: workflow.stableName, path: workflow.path, name: workflow.name };
    if (read.id === undefined) {
      diffs.push({ ...local, state: 'missing' });
      continue;
    }
    const { id, draft } = read;
    if (!draft.ok) {
      if (stopsStatus(draft.error)) {
        return { workflows: [], error: describeFailure(draft.error) };
      }
      diffs.push({ ...local, state: 'missing', previousId: id });
      continue;
    }
    const body = draft.value.body;
    const changes = workflowChanges(workflow, body).map((change) => withCredentialKeys(change, credentials));
    if (body.isArchived || changes.length > 0) {
      diffs.push({ ...local, state: 'differs', id, archived: body.isArchived, published: false, changes });
      continue;
    }
    const published = body.activeVersionId !== null && body.activeVersionId === body.versionId;
    diffs.push({ ...local, state: 'identical', id, published });
  }
  return { workflows: diffs };
}

/** A credential change with each `{ id, name }` it carries shown with its key in the list of the target. */
function withCredentialKeys(change: WorkflowChange, credentials: readonly CredentialEntry[]): WorkflowChange {
  if (change.kind !== 'credential') {
    return change;
  }
  const show = (value: unknown): DiffCredential => credentialOf(value, credentials);
  switch (change.change) {
  case 'added':
    return { ...change, file: show(change.file) };
  case 'removed':
    return { ...change, draft: show(change.draft) };
  case 'changed':
    return { ...change, draft: show(change.draft), file: show(change.file) };
  }
}

function credentialOf(value: unknown, credentials: readonly CredentialEntry[]): DiffCredential {
  const id = isRecord(value) ? value.id : undefined;
  const name = isRecord(value) ? value.name : undefined;
  const entry = credentials.find((credential) => credential.id === id);
  return { key: entry?.key ?? null, id: id ?? null, name: name ?? null };
}
