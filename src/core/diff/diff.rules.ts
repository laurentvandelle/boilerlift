import { CredentialEntry } from '#src/core/compile/credential.model';
import { isRecord } from '#src/core/common/is-record';
import { WorkflowChange, workflowChanges } from '#src/core/deliver/normalize';
import { DiffCredential, DiffReport, WorkflowDiff } from '#src/core/diff/diff.model';
import { ManagedRead } from '#src/core/status/status.model';
import { describeFailure, stopsStatus } from '#src/core/status/status.rules';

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
