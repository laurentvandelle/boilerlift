import { Result, err, ok } from '#src/core/common/result';
import { classifyHttpError } from '#src/core/n8n/n8n-api';
import { ApiFailure, N8nClient, N8nExecution, N8nListedWorkflow, WorkflowId } from '#src/core/n8n/n8n.model';
import { Clock, LeftoverSweep, TempRemoval } from '#src/core/smoke/smoke.model';
import { hasEnded } from '#src/core/smoke/smoke.rules';
import { StatusReadError } from '#src/core/status/status.model';
import { describeFailure } from '#src/core/status/status.rules';

// What a smoke test and a temporary workflow test do the same way with a temporary workflow on the instance: run it
// until it ends, remove it, and sweep the ones earlier runs left.

/** How many times the webhook is called while n8n answers 404 right after the publish. */
const WEBHOOK_ATTEMPTS = 10;

/** The pause between two webhook calls that answered 404, in ms. */
const WEBHOOK_RETRY_MS = 1_000;

/** The pause between two reads of the executions of a temporary workflow, in ms. */
const POLL_MS = 1_000;

/**
 * How the run of a temporary workflow went:
 * - `ended`: its execution ended, whatever its status.
 * - `timed-out`: no execution ended before the deadline.
 * - `webhook-not-ready`: the webhook still answered 404 at the last attempt, or at the deadline.
 * - `call-failed`: a call to the instance failed.
 */
export type TempRun =
  | { kind: 'ended'; execution: N8nExecution }
  | { kind: 'timed-out'; executionId: string | null }
  | { kind: 'webhook-not-ready'; failure: ApiFailure }
  | { kind: 'call-failed'; failure: ApiFailure; executionId: string | null };

/**
 * Publishes the temporary workflow `id`, calls its webhook (again while n8n answers 404), then reads its execution
 * until it ends or `deadline` (ms since the epoch) is over.
 */
export async function runTemp(client: N8nClient, id: WorkflowId, webhookPath: string, deadline: number, clock: Pick<Clock, 'now' | 'sleep'>): Promise<TempRun> {
  const published = await client.publishWorkflow(id);
  if (!published.ok) {
    return { kind: 'call-failed', failure: published.error, executionId: null };
  }
  for (let attempt = 1; ; attempt += 1) {
    const called = await client.callWebhook(webhookPath);
    if (called.ok) {
      break;
    }
    if (called.error.kind !== 'http-error' || called.error.status !== 404) {
      return { kind: 'call-failed', failure: called.error, executionId: null };
    }
    if (attempt >= WEBHOOK_ATTEMPTS || clock.now() >= deadline) {
      return { kind: 'webhook-not-ready', failure: called.error };
    }
    await clock.sleep(WEBHOOK_RETRY_MS);
  }
  for (;;) {
    const listed = await client.listExecutions(id);
    if (!listed.ok) {
      return { kind: 'call-failed', failure: listed.error, executionId: null };
    }
    const [latest] = listed.value.body;
    if (latest !== undefined && hasEnded(latest.status)) {
      const read = await client.getExecution(latest.id);
      return read.ok ? { kind: 'ended', execution: read.value.body } : { kind: 'call-failed', failure: read.error, executionId: latest.id };
    }
    if (clock.now() >= deadline) {
      return { kind: 'timed-out', executionId: latest?.id ?? null };
    }
    await clock.sleep(POLL_MS);
  }
}

/**
 * Removes a temporary workflow: unpublishes it, archives it, then deletes it for good. Only the delete decides: a 404
 * means it is already gone, any other failure leaves it on the instance, for a later run to remove.
 */
export async function removeTemp(client: N8nClient, id: WorkflowId): Promise<TempRemoval> {
  await client.unpublishWorkflow(id);
  await client.archiveWorkflow(id);
  const deleted = await client.deleteWorkflow(id);
  if (deleted.ok || (deleted.error.kind === 'http-error' && classifyHttpError(deleted.error.status) === 'not-found')) {
    return { status: 'removed' };
  }
  const { call, detail } = describeFailure(deleted.error);
  return { status: 'failed', id, call, detail };
}

/** Removes every workflow of the instance that `isLeftover` picks. The error is the failure of the list. */
export async function sweepTemps(client: N8nClient, isLeftover: (workflow: N8nListedWorkflow) => boolean): Promise<Result<LeftoverSweep, StatusReadError>> {
  const listed = await client.listWorkflows();
  if (!listed.ok) {
    return err(describeFailure(listed.error));
  }
  const sweep: LeftoverSweep = { removed: [], failed: [] };
  for (const workflow of listed.value.body.filter(isLeftover)) {
    const removal = await removeTemp(client, workflow.id);
    if (removal.status === 'failed') {
      sweep.failed.push({ id: workflow.id, name: workflow.name, call: removal.call, detail: removal.detail });
    } else {
      sweep.removed.push(workflow.id);
    }
  }
  return ok(sweep);
}
