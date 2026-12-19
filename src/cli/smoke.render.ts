import { cause, warning } from '#src/cli/output.render';
import { TargetPlace } from '#src/cli/targets.render';
import { isSmokeMatcher, matcherText } from '#src/core/compile/smoke-matchers';
import { workflowLink } from '#src/core/n8n/n8n-api';
import { LeftoverSweep, NodeMismatch, SmokeError, SmokeHookError, SmokeResult, TempRemoval } from '#src/core/smoke/smoke.model';
import { hookTimedOutMessage } from '#src/core/smoke/smoke.rules';

// The smoke rendering lift smoke and lift publish share: what failed in a smoke test, its --json fields, and the
// warnings of a smoke temp workflow left on the instance. A command never imports another, so it lives here.

/** A smoke test that did not pass: it failed, or timed out. */
export type UnpassedSmoke = Extract<SmokeResult, { outcome: 'failed' | 'timed-out' }>;

/** The reason of a timed-out smoke test: `timed out after 30 s`. */
export function timeoutReason(result: Extract<SmokeResult, { outcome: 'timed-out' }>): string {
  return `timed out after ${result.timeoutMs / 1_000} s`;
}

/** The lines under a smoke test that failed: the error of its execution or call, the hook that failed, then each mismatch. */
export function failureLines(result: Extract<SmokeResult, { outcome: 'failed' }>): string[] {
  return [...(result.error === undefined ? [] : errorLines(result.error)), ...hookLines(result.hookError), ...result.mismatches.flatMap(mismatchLines)];
}

/**
 * The lines under a smoke test that timed out, as lift smoke writes them: the execution that did not end, unless a
 * hook ran past the wait itself, then the hook that failed.
 */
export function timedOutLines(result: Extract<SmokeResult, { outcome: 'timed-out' }>): string[] {
  const timedOut = hookTimedOutMessage(result.timeoutMs / 1_000, result.timeoutFrom);
  const hookTimedOut = result.hookError !== null && result.hookError.message === timedOut;
  return [...(hookTimedOut ? [] : [`the execution ${timedOut}`]), ...hookLines(result.hookError)];
}

/** The smoke hook that failed, on one line: `after hook: <message>`. */
export function hookLines(hookError: SmokeHookError | null): string[] {
  return hookError === null ? [] : [`${hookError.hook} hook: ${hookError.message}`];
}

function errorLines(error: SmokeError): string[] {
  switch (error.kind) {
  case 'execution':
    return [error.node === undefined ? `execution ${error.status}: ${error.message}` : `execution ${error.status} in node ${error.node}: ${error.message}`];
  case 'call':
    return cause(error.call, error.detail);
  case 'no-input':
    return [error.message];
  }
}

/** A value on one line, as JSON; a field the node did not output is `(no value)`, a matcher as the smoke file writes it. */
function valueText(value: unknown): string {
  if (isSmokeMatcher(value)) {
    return matcherText(value);
  }
  return value === undefined ? '(no value)' : (JSON.stringify(value) ?? 'undefined');
}

function mismatchLines(mismatch: NodeMismatch): string[] {
  switch (mismatch.kind) {
  case 'not-run':
    return [`node ${mismatch.node}: did not run`];
  case 'count':
    return [`node ${mismatch.node}: ${itemCount(mismatch.expected)} expected, ${itemCount(mismatch.received)} received`];
  case 'value':
    return [`node ${mismatch.node}: ${mismatch.path}`, `  expected ${valueText(mismatch.expected)}`, `  received ${valueText(mismatch.received)}`];
  }
}

function itemCount(count: number): string {
  return count === 1 ? '1 item' : `${count} items`;
}

/** A mismatch as --json gives it; a field the node did not output is received as null. */
function mismatchPayload(mismatch: NodeMismatch): Record<string, unknown> {
  switch (mismatch.kind) {
  case 'not-run':
    return { node: mismatch.node, kind: mismatch.kind, path: null, expected: null, received: null };
  case 'count':
    return { node: mismatch.node, kind: mismatch.kind, path: null, expected: mismatch.expected, received: mismatch.received };
  case 'value':
    return { node: mismatch.node, kind: mismatch.kind, path: mismatch.path, expected: mismatch.expected, received: mismatch.received ?? null };
  }
}

/** What a smoke test gives in --json: its execution id, each mismatch, the error of a failed one, and the hook that failed. */
export function outcomePayload(result: SmokeResult): {
  executionId: string | null;
  mismatches: Record<string, unknown>[];
  error: SmokeError | null;
  hookError: SmokeHookError | null;
} {
  return {
    executionId: result.executionId,
    mismatches: result.outcome === 'failed' ? result.mismatches.map(mismatchPayload) : [],
    error: result.outcome === 'failed' && result.error !== undefined ? result.error : null,
    hookError: result.hookError,
  };
}

/** The warning of a smoke temp workflow left on the instance, with its link, then `nextRun`: what removes it. */
export function removalWarning(result: SmokeResult, target: TargetPlace, nextRun: string): string[] {
  const { removal } = result;
  if (removal.status !== 'failed') {
    return [];
  }
  return [
    warning(`${result.stableName}: the smoke temp workflow could not be removed  ${workflowLink(target.instance, removal.id)}`),
    ...cause(removal.call, removal.detail).map((line) => `  ${line}`),
    `  ${nextRun}`,
  ];
}

/** The warning of a smoke temp workflow an earlier run left, that the sweep could not remove. */
export function leftoverWarning(leftover: LeftoverSweep['failed'][number], target: TargetPlace, nextRun: string): string[] {
  return [
    warning(`${leftover.name}: a smoke temp workflow left by an earlier run could not be removed  ${workflowLink(target.instance, leftover.id)}`),
    ...cause(leftover.call, leftover.detail).map((line) => `  ${line}`),
    `  ${nextRun}`,
  ];
}

export function removalPayload(removal: TempRemoval, target: TargetPlace): Record<string, unknown> {
  switch (removal.status) {
  case 'removed':
  case 'not-created':
    return { status: removal.status };
  case 'failed':
    return { status: removal.status, id: removal.id, url: workflowLink(target.instance, removal.id), call: removal.call, detail: removal.detail };
  }
}

export function leftoversPayload(sweep: LeftoverSweep, target: TargetPlace): Record<string, unknown> {
  return {
    removed: sweep.removed,
    failed: sweep.failed.map((leftover) => ({ ...leftover, url: workflowLink(target.instance, leftover.id) })),
  };
}
