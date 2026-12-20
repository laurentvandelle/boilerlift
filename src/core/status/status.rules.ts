import { LocalWorkflow, StableName } from '#src/core/compile/workflow.model';
import { Result, err, ok } from '#src/core/common/result';
import { ResolutionError } from '#src/core/deliver/deploy.model';
import { isSameContent, isSamePinData } from '#src/core/deliver/normalize';
import { MIN_N8N_VERSION, classifyHttpError } from '#src/core/n8n/n8n-api';
import { ApiFailure, N8nWorkflow, WorkflowId } from '#src/core/n8n/n8n.model';
import {
  ManagedRead,
  ManagedStatus,
  RecordedWorkflow,
  RemovedStatus,
  StatusError,
  StatusInput,
  StatusReadError,
  StatusReads,
  StatusReport,
  UnmanagedStatus,
  WorkflowStatus,
} from '#src/core/status/status.model';

/** The workflows of the project in the order status reads and shows them: by stable name. */
export function readOrder(workflows: LocalWorkflow[]): LocalWorkflow[] {
  return [...workflows].sort((a, b) => a.stableName.localeCompare(b.stableName));
}

/**
 * The workflows a command over one or every workflow reads (diff): every one of the target with no name, else the one whose stable name is `name`, or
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
 * The workflow a command picks by its n8n id (smoke `--id`): the one whose id in the lock file, for the target, is `id`.
 * A stable name is never matched. An id that matches none is an error carrying every workflow of the target, by stable
 * name, with the id the lock file records for it (none when it is not deployed there).
 */
export function selectWorkflowById(
  workflows: LocalWorkflow[],
  managed: ReadonlyMap<StableName, WorkflowId>,
  id: string,
): Result<LocalWorkflow[], RecordedWorkflow[]> {
  const ordered = readOrder(workflows);
  const chosen = ordered.find((workflow) => managed.get(workflow.stableName) === id);
  if (chosen !== undefined) {
    return ok([chosen]);
  }
  return err(
    ordered.map(({ stableName }): RecordedWorkflow => {
      const recorded = managed.get(stableName);
      return recorded === undefined ? { stableName } : { stableName, id: recorded };
    }),
  );
}

/** Whether a failed read stops status: anything but a 404, which only means the recorded workflow is missing. */
export function stopsStatus(failure: ApiFailure): boolean {
  return !(failure.kind === 'http-error' && classifyHttpError(failure.status) === 'not-found');
}

/**
 * Decides where each workflow stands from what status read. Workflows of the project come first, in reading order,
 * then the removed entries by stable name, then the workflows the lock file does not record, archived ones only with
 * `--archived`, in the order n8n lists them. The first failed read stops status.
 */
export function decideStatus({ managed, removed, filter }: Pick<StatusInput, 'managed' | 'removed' | 'filter'>, reads: StatusReads): StatusReport {
  const statuses: WorkflowStatus[] = [];
  if (filter.managed) {
    for (const read of reads.managed) {
      const status = managedStatus(read);
      if (!status.ok) {
        return stopped(status.error);
      }
      statuses.push(status.value);
    }
    const gone = [...removed].sort(([a], [b]) => a.localeCompare(b));
    statuses.push(...gone.map(([stableName, id]): RemovedStatus => ({ state: 'removed', stableName, id })));
  }
  if (filter.unmanaged && reads.listed !== undefined) {
    if (!reads.listed.ok) {
      return stopped(describeFailure(reads.listed.error));
    }
    const recorded = new Set<WorkflowId>(managed.values());
    const others = reads.listed.value.body
      .filter(({ id, isArchived }) => !recorded.has(id) && (filter.archived || !isArchived))
      .map(({ id, name, isArchived }): UnmanagedStatus => ({ state: 'unmanaged', id, name, isArchived }));
    statuses.push(...others);
  }
  return { workflows: statuses };
}

function managedStatus(read: ManagedRead): Result<ManagedStatus, StatusError> {
  const { workflow } = read;
  const local = { stableName: workflow.stableName, path: workflow.path, name: workflow.name };
  if (read.id === undefined) {
    return ok({ ...local, state: 'missing' });
  }
  const { id, draft } = read;
  if (!draft.ok) {
    return stopsStatus(draft.error) ? err(describeFailure(draft.error)) : ok({ ...local, state: 'missing', previousId: id });
  }
  return ok({ ...local, state: stateOf(workflow, draft.value.body), id });
}

function stateOf(local: LocalWorkflow, instance: N8nWorkflow): 'archived' | 'differs' | 'draft-pending' | 'up-to-date' {
  if (instance.isArchived) {
    return 'archived';
  }
  if (!isSameContent(local, instance) || !isSamePinData(local, instance)) {
    return 'differs';
  }
  const { versionId, activeVersionId } = instance;
  return activeVersionId === null || activeVersionId !== versionId ? 'draft-pending' : 'up-to-date';
}

function stopped(error: StatusError): StatusReport {
  return { workflows: [], error };
}

/**
 * What status reports when the `credential()` markers do not resolve: it stops before comparing any workflow, with the
 * credential error of deploy, or a failed list of the credentials as a failed read.
 */
export function credentialStop(error: ResolutionError): StatusReport {
  return stopped(error.kind === 'list-failed' ? describeFailure(error.failure) : error);
}

/** What a failed read means for status (and diff): a rejected key, an unreachable instance, or another failed read. */
export function describeFailure(failure: ApiFailure): StatusReadError {
  switch (failure.kind) {
  case 'unreachable':
    return { kind: 'unreachable', call: failure.call, detail: `unreachable: ${failure.reason}` };
  case 'invalid-response':
    return {
      kind: 'unreachable',
      call: failure.call,
      detail: `unexpected answer (HTTP ${failure.status}): ${failure.detail}, check that the url points to n8n ${MIN_N8N_VERSION} or later`,
    };
  case 'http-error': {
    const detail = `HTTP ${failure.status}${failure.message === undefined ? '' : `: ${failure.message}`}`;
    return { kind: classifyHttpError(failure.status) === 'key-rejected' ? 'key-rejected' : 'read-failed', call: failure.call, detail };
  }
  }
}
