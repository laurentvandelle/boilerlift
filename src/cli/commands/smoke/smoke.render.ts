import { CliResult, ConnectedTarget } from '#src/cli/cli.model';
import { SmokeFormat } from '#src/cli/commands/smoke/smoke.model';
import { ErrorFormat, expectedError } from '#src/cli/errors.render';
import { Row, SYMBOLS, cause, header, next, rows, sections, stopped, warning } from '#src/cli/output.render';
import { TargetPlace, TargetRun, credentialStop, renderInvalidFiles, renderInvalidLockFile } from '#src/cli/targets.render';
import { EXIT_OK, EXIT_USAGE, smokeExitCode, statusErrorExitCode } from '#src/cli/exit-codes';
import { isSmokeMatcher, matcherText } from '#src/core/compile/smoke-matchers';
import { isRecord } from '#src/core/common/is-record';
import { LOCK_FILE } from '#src/core/lock/lock-file';
import { workflowLink } from '#src/core/n8n/n8n-api';
import {
  LeftoverSweep,
  NodeMismatch,
  ReadyPlan,
  SmokeError,
  SmokeHookError,
  SmokeReport,
  SmokeResult,
  SmokeWorkflow,
  TargetSmokePlan,
  TargetSmokeReport,
  TempRemoval,
} from '#src/core/smoke/smoke.model';
import { hookTimedOutMessage } from '#src/core/smoke/smoke.rules';
import { StatusError } from '#src/core/status/status.model';

/** The note next to a smoke result when the n8n draft differs from the local file. */
export const DIFFERS_NOTE = 'draft differs from the local file: lift deploy before lift publish';

/** The line under each smoke temp workflow smoke could not remove. */
const NEXT_RUN_REMOVES = 'the next lift smoke removes it';

/** `command`, with `--target <name>` when the command line named targets. */
function withTarget(command: string, target: TargetPlace, format: SmokeFormat): string {
  return format.named ? `${command} --target ${target.name}` : command;
}

function placeOf(target: ConnectedTarget): TargetPlace {
  return { name: target.name, instance: target.connection.url.value };
}

/** More than one name on the command line: exit 1. With --json, the error on stdout too. */
export function renderTooManyNames(names: readonly string[], format: ErrorFormat): CliResult {
  return expectedError(
    { kind: 'too-many-names', message: `lift smoke takes at most one workflow name or id, found ${names.length}: ${names.join(', ')}.`, exitCode: EXIT_USAGE },
    format,
  );
}

/** A --timeout that is not a whole number of seconds above 0: exit 1. */
export function renderInvalidTimeout(value: string, format: ErrorFormat): CliResult {
  return expectedError(
    { kind: 'invalid-timeout', message: `--timeout takes a whole number of seconds above 0, found "${value}".`, exitCode: EXIT_USAGE },
    format,
  );
}

/** The run of one target before anything ran, from its plan: a stop, or what it would run, held back by another target. */
export function renderPlan(plan: TargetSmokePlan, format: SmokeFormat): TargetRun {
  const target = placeOf(plan.target);
  switch (plan.kind) {
  case 'invalid-files':
    return renderInvalidFiles(target, plan.problems, { message: 'Invalid workflow files. Smoke runs nothing.', outcome: 'invalid workflow files' });
  case 'invalid-smoke-files':
    return withErrorKind(
      renderInvalidFiles(target, plan.problems, { message: 'Invalid smoke files. Smoke runs nothing.', outcome: 'invalid smoke files' }),
      'invalid-smoke-files',
    );
  case 'invalid-lock-file':
    return renderInvalidLockFile(target, plan.error, {
      message: `Invalid ${LOCK_FILE}. Smoke cannot tell which workflows are yours.`,
      outcome: `invalid ${LOCK_FILE}`,
      rerun: 'smoke',
    });
  case 'unknown-workflow':
    return renderUnknownWorkflow(target, plan.name, plan.available, plan.target.workflows);
  case 'no-smoke-file':
    return renderNoSmokeFile(target, plan.workflow);
  case 'stopped':
    return renderStop(target, plan.error, format);
  case 'ready':
    return renderHeldBack(target, plan);
  }
}

/** The run of a renderInvalidFiles stop with another `error.kind` in its --json payload. */
function withErrorKind(run: TargetRun, kind: string): TargetRun {
  const { error } = run.payload;
  return isRecord(error) ? { ...run, payload: { ...run.payload, error: { ...error, kind } } } : run;
}

/** A name that matches no workflow of the target: exit 1, then the workflows of the target. */
function renderUnknownWorkflow(target: TargetPlace, name: string, available: readonly string[], folder: string): TargetRun {
  const message = `Unknown workflow "${name}" on target ${target.name}: no workflow file has that name, and ${LOCK_FILE} records no such id for one.`;
  const list = available.length === 0 ? [`No workflow yet in ${folder}.`] : [`Workflows of target ${target.name}:`, ...available.map((stableName) => `  ${stableName}`)];
  return {
    target: target.name,
    url: target.instance,
    text: { exitCode: EXIT_USAGE, stdout: '', stderr: sections([message], list) },
    payload: { instance: target.instance, error: { kind: 'unknown-workflow', message, name, available }, exitCode: EXIT_USAGE },
    outcome: `unknown workflow ${name}`,
  };
}

/** The path of the smoke file of a workflow file: next to it, `<stable name>.workflow.smoke.ts`. */
function smokePathOf(workflowPath: string): string {
  return workflowPath.replace(/\.workflow\.ts$/, '.workflow.smoke.ts');
}

/** The workflow named has no smoke file: exit 1, nothing ran. */
function renderNoSmokeFile(target: TargetPlace, workflow: SmokeWorkflow): TargetRun {
  const file = smokePathOf(workflow.path);
  const message = `Workflow ${workflow.stableName} has no smoke file on target ${target.name}: write ${file} with defineSmoke.`;
  return {
    target: target.name,
    url: target.instance,
    text: { exitCode: EXIT_USAGE, stdout: '', stderr: `${message}\n` },
    payload: { instance: target.instance, error: { kind: 'no-smoke-file', message, stableName: workflow.stableName, smokeFile: file }, exitCode: EXIT_USAGE },
    outcome: `no smoke file for ${workflow.stableName}`,
  };
}

/** The lines under a stop and its --json `error`: the credential error, or a failed read with lift ping next. */
function stopOf(error: StatusError, target: TargetPlace, format: SmokeFormat): { lines: string[]; payload: Record<string, unknown> } {
  switch (error.kind) {
  case 'credential-scope-missing':
  case 'credentials-missing':
    return credentialStop(target.name, error);
  case 'unreachable':
  case 'key-rejected':
  case 'read-failed': {
    const ping = withTarget('lift ping', target, format);
    return { lines: [next(ping)], payload: { kind: error.kind, call: error.call, detail: error.detail, next: ping } };
  }
  }
}

/** A target that stopped before anything ran: its credential error or its failed read, nothing ran. */
function renderStop(target: TargetPlace, error: StatusError, format: SmokeFormat): TargetRun {
  const stop = stopOf(error, target, format);
  const exitCode = statusErrorExitCode(error);
  return {
    target: target.name,
    url: target.instance,
    text: { exitCode, stdout: sections([header('lift smoke', target.name, target.instance)]), stderr: sections(stopped(error.call, error.detail, stop.lines)) },
    payload: { instance: target.instance, workflows: [], summary: summarize([], []), leftovers: leftoversPayload({ removed: [], failed: [] }, target), error: stop.payload, exitCode },
    outcome: `stopped: ${error.call} : ${error.detail}`,
  };
}

/** A ready target held back because another target has a problem: what it would run, and that nothing ran. */
function renderHeldBack(target: TargetPlace, plan: ReadyPlan): TargetRun {
  const list = rows([...plan.smokes.map(({ workflow }) => ({ symbol: SYMBOLS.skipped, name: workflow.stableName, state: `not run  ${workflow.path}` })), ...plan.untested.map(untestedRow)]);
  const note = ['Nothing ran: another target has a problem.'];
  return {
    target: target.name,
    url: target.instance,
    text: { exitCode: EXIT_OK, stdout: sections([header('lift smoke', target.name, target.instance)], list, note), stderr: '' },
    payload: {
      instance: target.instance,
      workflows: [...plan.smokes.map(({ workflow }) => ({ ...workflowPayload(workflow), outcome: 'not-run' })), ...plan.untested.map(untestedPayload)],
      summary: summarize([], plan.untested),
      leftovers: leftoversPayload({ removed: [], failed: [] }, target),
      error: null,
      exitCode: EXIT_OK,
    },
    outcome: 'held back: another target has a problem',
  };
}

/** A target with no smoke test to run: its workflows, none smoke tested. Exit 0. */
export function renderNothingToRun(plan: ReadyPlan): TargetRun {
  return renderTargetReport({ target: plan.target, report: { results: [], untested: plan.untested, leftovers: { removed: [], failed: [] } } }, { named: false, timeoutSeconds: 0 });
}

/** The question before anything runs: what will run on each target, then `[y/N]`. */
export function renderConfirmation(plans: readonly ReadyPlan[]): string {
  const withSmokes = plans.filter((plan) => plan.smokes.length > 0);
  const count = withSmokes.reduce((total, plan) => total + plan.smokes.length, 0);
  return [
    'lift smoke runs these workflows on n8n, each as a smoke temp workflow built from its local file:',
    ...withSmokes.map(confirmationList),
    `Their nodes run for real, except the nodes with samples: they can send messages or write data. Run ${count === 1 ? '1 smoke test' : `${count} smoke tests`}? [y/N] `,
  ].join('\n\n');
}

function confirmationList(plan: ReadyPlan): string {
  const target = placeOf(plan.target);
  return [`${target.name} (${target.instance})`, ...rows(plan.smokes.map(({ workflow }) => ({ symbol: SYMBOLS.skipped, name: workflow.stableName, state: workflow.path })))].join('\n');
}

/** The answer was not yes, or stdin closed: exit 1, nothing ran. */
export function renderDeclined(format: ErrorFormat): CliResult {
  return expectedError({ kind: 'not-confirmed', message: 'Nothing ran: the answer was not yes.', exitCode: EXIT_USAGE }, format);
}

/**
 * No terminal, or --json, to ask, and no --yes: exit 1, the list of what would run, and `rerun` next: the same command
 * line with --yes.
 */
export function renderConfirmationNeeded(plans: readonly ReadyPlan[], format: ErrorFormat, rerun: string): CliResult {
  const message = 'Nothing ran: lift smoke runs workflows for real and needs a yes, but there is no terminal to ask. Run it again with --yes.';
  const lists = plans.filter((plan) => plan.smokes.length > 0).map(confirmationList);
  return expectedError(
    {
      kind: 'confirmation-needed',
      message,
      text: sections(...lists.map((list) => [list]), [message], [next(rerun)]),
      exitCode: EXIT_USAGE,
      fields: {
        targets: plans.map((plan) => ({ target: plan.target.name, workflows: plan.smokes.map(({ workflow }) => workflow.stableName) })),
        next: rerun,
      },
    },
    format,
  );
}

/** The run of one target, from what `runSmokeTargets` did there: its text, its --json payload and its recap. */
export function renderTargetReport({ target: connected, report }: TargetSmokeReport, format: SmokeFormat): TargetRun {
  const target = placeOf(connected);
  const exitCode = smokeExitCode(report);
  const summary = summarize(report.results, report.untested);
  const stop = report.error === undefined ? undefined : stopOf(report.error, target, format);
  const top = [header('lift smoke', target.name, target.instance)];
  const list = rows([...report.results.map((result) => rowOf(result, format)), ...report.untested.map(untestedRow)]);
  const warnings = [...report.results.flatMap((result) => removalWarning(result, target)), ...report.leftovers.failed.flatMap((leftover) => leftoverWarning(leftover, target))];
  return {
    target: target.name,
    url: target.instance,
    text: {
      exitCode,
      stdout: sections(top, list, warnings, [summaryLine(summary)]),
      stderr: report.error === undefined || stop === undefined ? '' : sections(stopped(report.error.call, report.error.detail, stop.lines)),
    },
    payload: {
      instance: target.instance,
      workflows: [...report.results.map((result) => resultPayload(result, target)), ...report.untested.map(untestedPayload)],
      summary,
      leftovers: leftoversPayload(report.leftovers, target),
      error: stop === undefined ? null : stop.payload,
      exitCode,
    },
    outcome: report.error === undefined ? summaryLine(summary) : `stopped: ${report.error.call} : ${report.error.detail}`,
  };
}

function untestedRow(workflow: SmokeWorkflow): Row {
  return { symbol: SYMBOLS.skipped, name: workflow.stableName, state: `not smoke tested  ${workflow.path} (no smoke file)` };
}

/** One smoke result: its row, then the differs note, then what failed. */
function rowOf(result: SmokeResult, format: SmokeFormat): Row {
  const note = result.differs ? [DIFFERS_NOTE] : [];
  const execution = result.executionId === null ? '' : `  (execution ${result.executionId})`;
  switch (result.outcome) {
  case 'passed':
    return { symbol: SYMBOLS.ok, name: result.stableName, state: `passed  ${result.path}${execution}`, followUps: note };
  case 'failed':
    return {
      symbol: SYMBOLS.failed,
      name: result.stableName,
      state: `failed  ${result.path}${execution}`,
      followUps: [...note, ...(result.error === undefined ? [] : errorLines(result.error)), ...hookLines(result.hookError), ...result.mismatches.flatMap(mismatchLines)],
    };
  case 'timed-out': {
    const timedOut = hookTimedOutMessage(format.timeoutSeconds);
    // A hook that ran past the wait times the smoke test out itself; otherwise the execution did not end.
    const hookTimedOut = result.hookError !== null && result.hookError.message === timedOut;
    return {
      symbol: SYMBOLS.failed,
      name: result.stableName,
      state: `timed out after ${format.timeoutSeconds} s  ${result.path}${execution}`,
      followUps: [...note, ...(hookTimedOut ? [] : [`the execution ${timedOut}`]), ...hookLines(result.hookError)],
    };
  }
  }
}

/** The smoke hook that failed, on one line: `after hook: <message>`. */
function hookLines(hookError: SmokeHookError | null): string[] {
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

/** The warning of a smoke temp workflow left on the instance, with its link: the next run removes it. */
function removalWarning(result: SmokeResult, target: TargetPlace): string[] {
  const { removal } = result;
  if (removal.status !== 'failed') {
    return [];
  }
  return [
    warning(`${result.stableName}: the smoke temp workflow could not be removed  ${workflowLink(target.instance, removal.id)}`),
    ...cause(removal.call, removal.detail).map((line) => `  ${line}`),
    `  ${NEXT_RUN_REMOVES}`,
  ];
}

function leftoverWarning(leftover: LeftoverSweep['failed'][number], target: TargetPlace): string[] {
  return [
    warning(`${leftover.name}: a smoke temp workflow left by an earlier run could not be removed  ${workflowLink(target.instance, leftover.id)}`),
    ...cause(leftover.call, leftover.detail).map((line) => `  ${line}`),
    `  ${NEXT_RUN_REMOVES}`,
  ];
}

function workflowPayload({ stableName, path, name }: SmokeWorkflow): Record<string, unknown> {
  return { stableName, path, name };
}

function untestedPayload(workflow: SmokeWorkflow): Record<string, unknown> {
  return {
    ...workflowPayload(workflow),
    outcome: 'not-smoke-tested',
    executionId: null,
    differs: false,
    note: null,
    mismatches: [],
    error: null,
    hookError: null,
    removal: null,
  };
}

/** A smoke result as --json gives it: the outcome, the execution id, each mismatch, the error, and the removal. */
function resultPayload(result: SmokeResult, target: TargetPlace): Record<string, unknown> {
  return {
    ...workflowPayload(result),
    outcome: result.outcome,
    executionId: result.executionId,
    differs: result.differs,
    note: result.differs ? DIFFERS_NOTE : null,
    mismatches: result.outcome === 'failed' ? result.mismatches.map(mismatchPayload) : [],
    error: result.outcome === 'failed' && result.error !== undefined ? result.error : null,
    hookError: result.hookError,
    removal: removalPayload(result.removal, target),
  };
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

function removalPayload(removal: TempRemoval, target: TargetPlace): Record<string, unknown> {
  switch (removal.status) {
  case 'removed':
  case 'not-created':
    return { status: removal.status };
  case 'failed':
    return { status: removal.status, id: removal.id, url: workflowLink(target.instance, removal.id), call: removal.call, detail: removal.detail };
  }
}

function leftoversPayload(sweep: LeftoverSweep, target: TargetPlace): Record<string, unknown> {
  return {
    removed: sweep.removed,
    failed: sweep.failed.map((leftover) => ({ ...leftover, url: workflowLink(target.instance, leftover.id) })),
  };
}

interface Summary {
  passed: number;
  failed: number;
  timedOut: number;
  notSmokeTested: number;
}

function summarize(results: SmokeReport['results'], untested: readonly SmokeWorkflow[]): Summary {
  const count = (outcome: SmokeResult['outcome']): number => results.filter((result) => result.outcome === outcome).length;
  return { passed: count('passed'), failed: count('failed'), timedOut: count('timed-out'), notSmokeTested: untested.length };
}

function summaryLine({ passed, failed, timedOut, notSmokeTested }: Summary): string {
  return `${passed} passed, ${failed} failed, ${timedOut} timed out, ${notSmokeTested} not smoke tested`;
}
