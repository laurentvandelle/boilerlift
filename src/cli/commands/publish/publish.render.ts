import { CliResult, ConnectedTarget, TargetSelection } from '#src/cli/cli.model';
import { PublishFormat, PublishTarget } from '#src/cli/commands/publish/publish.model';
import { ErrorFormat, expectedError } from '#src/cli/errors.render';
import { Row, SYMBOLS, cause, header, next, rows, sections, stopped } from '#src/cli/output.render';
import { failureLines, hookLines, leftoverWarning, leftoversPayload, outcomePayload, removalPayload, removalWarning, timeoutReason } from '#src/cli/smoke.render';
import { TargetRun, credentialStop, renderInvalidFiles, renderInvalidLockFile } from '#src/cli/targets.render';
import { EXIT_OK, EXIT_USAGE, FailureExitCode, outcomeExitCode, statusErrorExitCode } from '#src/cli/exit-codes';
import { isRecord } from '#src/core/common/is-record';
import { LOCK_FILE } from '#src/core/lock/lock-file';
import { API_KEY_HINT, workflowLink } from '#src/core/n8n/n8n-api';
import {
  BlockedPublish,
  PlannedPublish,
  PublishPlan,
  PublishReport,
  PublishResult,
  PublishSmoke,
  PublishSmokeRun,
  ReadyPublish,
  TargetPublishPlan,
  TargetPublished,
  TargetSmokeBlocked,
  UnknownName,
} from '#src/core/publish/publish.model';
import { StatusError, StatusReadError } from '#src/core/status/status.model';

const DECLINED = 'Nothing published.';

/** What removes a smoke temp workflow publish could not remove. */
const NEXT_RUN_REMOVES = 'the next lift publish or lift smoke removes it';

/** The line before the question when smoke tests will run. */
const SMOKE_WARNING = 'The smoke tests run their nodes for real, except the nodes with samples: they can send messages or write data.';

const SYMBOL_OF: Record<PublishResult['action'], Row['symbol']> = {
  published: SYMBOLS.published,
  'already-published': SYMBOLS.unchanged,
  refused: SYMBOLS.failed,
  differs: SYMBOLS.failed,
  failed: SYMBOLS.failed,
};

const LABELS: Record<PublishResult['action'], string> = {
  published: 'published',
  'already-published': 'already published',
  refused: 'not published',
  differs: 'not published',
  failed: 'failed',
};

/** `command`, with `--target <name>` when the command line named targets. */
function withTarget(command: string, target: PublishTarget, format: PublishFormat): string {
  return format.named ? `${command} --target ${target.name}` : command;
}

/** Where publish runs: the name, instance and folder of `target`. */
function placeOf(target: ConnectedTarget): PublishTarget {
  return { name: target.name, instance: target.connection.url.value, folder: target.workflows };
}

/**
 * The run of one target when another target, or this one, is not ready: its problem, or, for a ready target, that
 * nothing was published there either.
 */
export function renderHeldBackPlan(plan: TargetPublishPlan, format: PublishFormat): TargetRun {
  const target = placeOf(plan.target);
  switch (plan.kind) {
  case 'invalid-files':
    return renderInvalidFiles(target, plan.problems, { message: 'Invalid workflow files. Nothing was published.', outcome: 'invalid workflow files, nothing published' });
  case 'invalid-smoke-files':
    return withErrorKind(
      renderInvalidFiles(target, plan.problems, { message: 'Invalid smoke files. Nothing was published.', outcome: 'invalid smoke files, nothing published' }),
      'invalid-smoke-files',
    );
  case 'invalid-lock-file':
    return renderInvalidLockFile(target, plan.error, { message: `Invalid ${LOCK_FILE}. Nothing was published.`, outcome: `invalid ${LOCK_FILE}, nothing published`, rerun: 'publish' });
  case 'not-ready':
    return renderNotReady(target, plan.plan, format);
  case 'ready':
    return renderHeldBack(target);
  }
}

/** The run of a renderInvalidFiles stop with another `error.kind` in its --json payload. */
function withErrorKind(run: TargetRun, kind: string): TargetRun {
  const { error } = run.payload;
  return isRecord(error) ? { ...run, payload: { ...run.payload, error: { ...error, kind } } } : run;
}

/** A plan that is not ready: names that match no deployed workflow (exit 1), or a read that failed (exit 3 or 4). */
function renderNotReady(target: PublishTarget, plan: Exclude<PublishPlan, { kind: 'ready' }>, format: PublishFormat): TargetRun {
  switch (plan.kind) {
  case 'unknown-names':
    return renderUnknownNames(target, plan.unknown, format);
  case 'stopped': {
    const { error } = plan;
    const exitCode = statusErrorExitCode(error);
    const stop = stopOf(error, target, format);
    return {
      target: target.name,
      url: target.instance,
      text: { exitCode, stdout: '', stderr: sections(stopped(error.call, error.detail, stop.lines), ['Nothing was published.']) },
      payload: { instance: target.instance, error: stop.payload, exitCode },
      outcome: `stopped: ${error.call} : ${error.detail}`,
    };
  }
  }
}

/**
 * The lines under the stop and the --json `error`: a failed read points to `lift ping`; a credential error lists each
 * missing credential and its hint, as deploy does.
 */
function stopOf(error: StatusError, target: PublishTarget, format: PublishFormat): { lines: string[]; payload: Record<string, unknown> } {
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

function unknownDetail(unknown: UnknownName, target: PublishTarget): string {
  switch (unknown.reason) {
  case 'no-file':
    return `no workflow file with this name in ${target.folder}`;
  case 'not-deployed':
    return `not deployed to this instance: ${LOCK_FILE} records no id for it, or n8n no longer has that id`;
  case 'archived':
    return 'archived in n8n — deploy restores it as a draft';
  }
}

function unknownNext(unknown: UnknownName, target: PublishTarget, format: PublishFormat): string {
  switch (unknown.reason) {
  case 'no-file':
    return withTarget('lift status', target, format);
  case 'not-deployed':
  case 'archived':
    return withTarget('lift deploy', target, format);
  }
}

function renderUnknownNames(target: PublishTarget, unknown: UnknownName[], format: PublishFormat): TargetRun {
  const message = 'Unknown workflow names. Nothing was published.';
  const lines = rows(
    unknown.map((entry) => ({
      symbol: SYMBOLS.failed,
      name: entry.name,
      state: unknownDetail(entry, target),
      followUps: [next(unknownNext(entry, target, format))],
    })),
  );
  return {
    target: target.name,
    url: target.instance,
    text: { exitCode: EXIT_USAGE, stdout: '', stderr: sections(lines, [message]) },
    payload: {
      instance: target.instance,
      error: {
        kind: 'unknown-names',
        message,
        names: unknown.map((entry) => ({
          name: entry.name,
          reason: entry.reason,
          detail: unknownDetail(entry, target),
          next: unknownNext(entry, target, format),
        })),
      },
      exitCode: EXIT_USAGE,
    },
    outcome: `unknown names: ${unknown.map(({ name }) => name).join(', ')}`,
  };
}

/** A target that was ready, while another target was not: nothing was published there either. */
function renderHeldBack(target: PublishTarget): TargetRun {
  const message = 'Nothing published: another target has a problem.';
  return {
    target: target.name,
    url: target.instance,
    text: { exitCode: EXIT_OK, stdout: sections([header('lift publish', target.name, target.instance)], [message]), stderr: '' },
    payload: { instance: target.instance, message, results: [], exitCode: EXIT_OK },
    outcome: 'nothing published, another target has a problem',
  };
}

/**
 * The listing and the `[Y/n]` question, written to stderr before anything is published. Each draft says whether it is
 * smoke tested first; when one is, a line warns that the smoke tests run nodes for real.
 */
export function renderConfirmation(ready: readonly ReadyPublish[], format: PublishFormat): string {
  const blocks = ready
    .filter(({ workflows }) => workflows.length > 0)
    .map((plan) => {
      const target = placeOf(plan.target);
      const smoked = new Set(plan.smokes.map(({ workflow }) => workflow.stableName));
      const skipped = new Set(plan.skipped);
      const smokeOf = (workflow: PlannedPublish): PlannedSmoke => (smoked.has(workflow.stableName) ? 'planned' : skipped.has(workflow.stableName) ? 'skipped' : 'none');
      return [header('lift publish', target.name, target.instance), '', ...rows(plan.workflows.map((workflow) => planRow(workflow, smokeOf(workflow), target, format)))];
    });
  const count = ready.reduce((total, { workflows }) => total + workflows.filter(({ action }) => action === 'to-publish').length, 0);
  const targets = ready.filter(({ workflows }) => workflows.some(({ action }) => action === 'to-publish')).length;
  const where = targets > 1 ? ` on ${targets} targets` : '';
  const warning = ready.some(({ smokes }) => smokes.length > 0) ? [SMOKE_WARNING] : [];
  return [...blocks.map((block) => block.join('\n')), ...warning, `Publish ${count} ${count === 1 ? 'workflow' : 'workflows'}${where}? [Y/n] `].join('\n\n');
}

/** Whether a draft waiting to be published is smoke tested first, skipped by --skip-smoke, or has no smoke file. */
type PlannedSmoke = 'planned' | 'skipped' | 'none';

const PLANNED_SMOKE: Record<PlannedSmoke, string> = {
  planned: 'draft not yet published, will be smoke tested, then published',
  skipped: 'draft not yet published, will be published, smoke test skipped',
  none: 'draft not yet published, will be published, no smoke test',
};

function planRow(workflow: PlannedPublish, smoke: PlannedSmoke, target: PublishTarget, format: PublishFormat): Row {
  const name = workflow.stableName;
  switch (workflow.action) {
  case 'to-publish':
    return { symbol: SYMBOLS.published, name, state: PLANNED_SMOKE[smoke] };
  case 'already-published':
    return { symbol: SYMBOLS.unchanged, name, state: 'already published' };
  case 'refused':
  case 'differs':
    return { symbol: SYMBOLS.failed, name, state: 'differs from n8n, not published', followUps: [next(withTarget('lift deploy', target, format), 'first')] };
  }
}

/**
 * The answer was not yes (or stdin closed): exit 1, nothing was published. With --json, `next` is the same command
 * with `--yes`, which skips the question.
 */
export function renderDeclined(names: string[], selection: TargetSelection, format: ErrorFormat): CliResult {
  const target = selection.kind === 'one' ? ` --target ${selection.name}` : selection.kind === 'all' ? ' --all' : '';
  const next = ['lift publish', ...names].join(' ') + `${target} --yes`;
  return expectedError({ kind: 'declined', message: DECLINED, exitCode: EXIT_USAGE, payload: { published: false, message: DECLINED, next } }, format);
}

interface Summary {
  published: number;
  alreadyPublished: number;
  refused: number;
  differs: number;
  failed: number;
}

function summarize(results: PublishResult[]): Summary {
  const count = (action: PublishResult['action']): number => results.filter((result) => result.action === action).length;
  return { published: count('published'), alreadyPublished: count('already-published'), refused: count('refused'), differs: count('differs'), failed: count('failed') };
}

/**
 * The last line of a target. Without names, the run never holds an already published workflow, so that count shows
 * only when the command line named workflows, and `to deploy first` (the workflows that differ) only when one does.
 */
function summaryLine({ published, alreadyPublished, refused, differs, failed }: Summary, named: boolean): string {
  if (named) {
    return `${published} published, ${alreadyPublished} already published, ${refused} to deploy first, ${failed} failed.`;
  }
  return `${published} published, ${differs > 0 ? `${differs} to deploy first, ` : ''}${failed} failed.`;
}

/** The command to run next for one result, or null when there is nothing to run. */
function nextCommand(result: PublishResult, target: PublishTarget, format: PublishFormat): string | null {
  switch (result.action) {
  case 'published':
  case 'already-published':
    return null;
  case 'refused':
  case 'differs':
    return withTarget('lift deploy', target, format);
  case 'failed':
    switch (result.error.kind) {
    case 'unreachable':
      return withTarget('lift ping', target, format);
    case 'key-rejected':
      return null;
    case 'rejected':
      return withTarget('lift deploy', target, format);
    }
  }
}

/** The step under a result line, for a person. */
function hintOf(result: PublishResult, target: PublishTarget, format: PublishFormat): string | undefined {
  switch (result.action) {
  case 'published':
  case 'already-published':
    return undefined;
  case 'refused':
  case 'differs':
    return `Run ${withTarget('lift deploy', target, format)} first (it replaces any change made in the n8n editor), then ${withTarget(`lift publish ${result.stableName}`, target, format)}`;
  case 'failed':
    switch (result.error.kind) {
    case 'unreachable':
      return `Check the instance with ${withTarget('lift ping', target, format)}, then run publish again`;
    case 'key-rejected':
      return API_KEY_HINT;
    case 'rejected':
      return `Fix the workflow file, run ${withTarget('lift deploy', target, format)}, then ${withTarget(`lift publish ${result.stableName}`, target, format)}`;
    }
  }
}

/** The workflow link of a result: every result but a failure. */
function linkOf(result: PublishResult, target: PublishTarget): string | null {
  return result.action === 'failed' ? null : workflowLink(target.instance, result.id);
}

/** The detail after the label of a result, with its workflow link. A failure has its cause under its line instead. */
function detailOf(result: PublishResult, target: PublishTarget): string {
  const link = workflowLink(target.instance, result.id);
  switch (result.action) {
  case 'published':
    return `${link} (the workflow now runs this version)`;
  case 'already-published':
    return `the published version holds the local file  ${link}`;
  case 'refused':
  case 'differs':
    return `differs from n8n: the local file and the n8n draft differ  ${link}`;
  case 'failed':
    return '';
  }
}

/** One result as a row: its label and detail, then the cause of a failure (every line of it) and the next step. */
function resultRow(result: PublishResult, target: PublishTarget, format: PublishFormat): Row {
  const detail = detailOf(result, target);
  const hint = hintOf(result, target, format);
  const label = LABELS[result.action];
  return {
    symbol: SYMBOL_OF[result.action],
    name: result.stableName,
    state: detail === '' ? label : `${label}  ${detail}`,
    followUps: [
      ...(result.action === 'failed' ? cause(result.error.call, result.error.detail) : []),
      ...(result.smoke === null ? [] : [smokeText(result.smoke)]),
      ...(hint === undefined ? [] : [next(hint)]),
    ],
  };
}

/**
 * The message of a run without names where nothing was published: no workflow at all reads "Nothing to publish";
 * only workflows that differ from n8n reads how many, above them. Undefined when a workflow was published or failed.
 */
function nothingMessage(results: PublishResult[]): string | undefined {
  if (!results.every(({ action }) => action === 'differs')) {
    return undefined;
  }
  const differs = results.length;
  if (differs === 0) {
    return 'Nothing to publish: no draft is waiting to be published.';
  }
  return `Nothing published: ${differs} ${differs === 1 ? 'workflow differs' : 'workflows differ'} from n8n.`;
}

/**
 * What publish did on one target: its text, its JSON payload and its recap. `named`: the command line named workflows;
 * without names, a plan with no draft waiting reads "Nothing to publish", or how many workflows differ from n8n.
 */
export function renderReport({ target: connected, report, smoke }: TargetPublished, format: PublishFormat, named: boolean): TargetRun {
  const target = placeOf(connected);
  const summary = summarize(report.results);
  const message = named ? undefined : nothingMessage(report.results);
  return {
    target: target.name,
    url: target.instance,
    text: renderText(target, report, smoke, format, message, named),
    payload: {
      instance: target.instance,
      message: message ?? null,
      results: report.results.map((result) => ({
        stableName: result.stableName,
        path: result.path,
        name: result.name,
        id: result.id,
        url: linkOf(result, target),
        action: result.action,
        ...(result.action === 'failed' ? { error: result.error } : {}),
        smoke: smokePayload(result.smoke, target),
        next: nextCommand(result, target, format),
      })),
      summary,
      leftovers: leftoversPayload(smoke.leftovers, target),
      exitCode: outcomeExitCode(report.outcome),
    },
    outcome: message ?? summaryLine(summary, named),
  };
}

function renderText(target: PublishTarget, report: PublishReport, smoke: PublishSmokeRun, format: PublishFormat, message: string | undefined, named: boolean): CliResult {
  const top = [header('lift publish', target.name, target.instance)];
  // A message of several lines (n8n lists the issues of each node) goes under the result, every line at the name column.
  const list = rows(report.results.map((result) => resultRow(result, target, format)));
  const summary = message ?? summaryLine(summarize(report.results), named);
  const notPublished = report.results.filter((result) => result.action === 'refused' || result.action === 'failed').map((result) => result.stableName);
  const stderr =
    notPublished.length === 0 ? '' : sections([`Not published: ${notPublished.join(', ')}.`], [next('lift publish', 'once the step under each line is done')]);
  return { exitCode: outcomeExitCode(report.outcome), stdout: sections(top, list, smokeWarnings(report.results.map(({ smoke: entry }) => entry), smoke, target), [summary]), stderr };
}

/** The smoke test of a draft publish was to publish, in a few words: `smoke test passed (execution 12)`. */
function smokeText(smoke: PublishSmoke): string {
  switch (smoke.outcome) {
  case 'passed':
    return `smoke test passed (execution ${smoke.result.executionId})`;
  case 'failed': {
    const { result } = smoke;
    const execution = result.executionId === null ? '' : ` (execution ${result.executionId})`;
    return result.outcome === 'timed-out' ? `smoke test failed: ${timeoutReason(result)}${execution}` : `smoke test failed${execution}`;
  }
  case 'not-run':
    return 'smoke test not run';
  case 'skipped':
    return 'smoke test skipped';
  case 'none':
    return 'no smoke test';
  }
}

/** The warnings of the smoke temp workflows left on the instance: by a smoke test of this run, or by an earlier run. */
function smokeWarnings(smokes: ReadonlyArray<PublishSmoke | null>, run: PublishSmokeRun, target: PublishTarget): string[] {
  return [
    ...smokes.flatMap((smoke) => (smoke?.outcome === 'passed' || smoke?.outcome === 'failed' ? removalWarning(smoke.result, target, NEXT_RUN_REMOVES) : [])),
    ...run.leftovers.failed.flatMap((leftover) => leftoverWarning(leftover, target, NEXT_RUN_REMOVES)),
  ];
}

/**
 * The smoke test of a result in --json: null when publish was not to publish it; else its `outcome`, and for one that
 * ran, its execution id, the reason of a timeout, each mismatch, the error and the removal of its smoke temp workflow,
 * as lift smoke --json gives them.
 */
function smokePayload(smoke: PublishSmoke | null, target: PublishTarget): Record<string, unknown> | null {
  if (smoke === null) {
    return null;
  }
  switch (smoke.outcome) {
  case 'passed':
  case 'failed': {
    const { result } = smoke;
    return {
      outcome: smoke.outcome,
      ...outcomePayload(result),
      reason: result.outcome === 'timed-out' ? timeoutReason(result) : null,
      removal: removalPayload(result.removal, target),
    };
  }
  case 'not-run':
  case 'skipped':
  case 'none':
    return { outcome: smoke.outcome, executionId: null, mismatches: [], error: null, hookError: null, reason: null, removal: null };
  }
}

/** The row of one workflow of a target where the smoke tests blocked publish. */
function blockedRow(workflow: BlockedPublish, target: PublishTarget, format: PublishFormat): Row {
  const name = workflow.stableName;
  const { smoke } = workflow;
  if (smoke === null) {
    return planRow(workflow, 'none', target, format);
  }
  const state = `not published  ${smokeText(smoke)}`;
  if (smoke.outcome !== 'failed') {
    return { symbol: SYMBOLS.skipped, name, state };
  }
  const { result } = smoke;
  return { symbol: SYMBOLS.failed, name, state, followUps: result.outcome === 'failed' ? failureLines(result) : hookLines(result.hookError) };
}

/**
 * A target where nothing was published because a smoke test failed or could not run, here or on another target. Every
 * target exits with `exitCode`, the code of the run (`publishSmokeExitCode`): 5 for a failure, the code of the stop
 * otherwise.
 */
export function renderSmokeBlocked(blocked: TargetSmokeBlocked, halted: boolean, exitCode: FailureExitCode, format: PublishFormat): TargetRun {
  const target = placeOf(blocked.target);
  const message = halted ? 'Nothing published: a smoke test could not run.' : 'Nothing published: publish was stopped by failed smoke tests.';
  const list = rows(blocked.workflows.map((workflow) => blockedRow(workflow, target, format)));
  const error = blocked.smoke.error;
  const stop = error === undefined ? undefined : smokeStop(error, target, format);
  const failed = blocked.workflows.filter(({ smoke }) => smoke?.outcome === 'failed').map(({ stableName }) => stableName);
  const stderr = [
    ...(error === undefined || stop === undefined ? [] : [stopped(error.call, error.detail, stop.lines)]),
    // A stop already says why on stderr: the failure of the smoke test it stopped is the same call.
    ...(halted || failed.length === 0 ? [] : [[`Smoke tests failed: ${failed.join(', ')}.`], [next('lift publish', 'once each smoke test passes: lift smoke <name> runs one again')]]),
  ];
  return {
    target: target.name,
    url: target.instance,
    text: {
      exitCode,
      stdout: sections([header('lift publish', target.name, target.instance)], list, smokeWarnings(blocked.workflows.map(({ smoke }) => smoke), blocked.smoke, target), [message]),
      stderr: stderr.length === 0 ? '' : sections(...stderr),
    },
    payload: {
      instance: target.instance,
      message,
      results: blocked.workflows.map((workflow) => ({
        stableName: workflow.stableName,
        path: workflow.path,
        name: workflow.name,
        id: workflow.id,
        url: workflowLink(target.instance, workflow.id),
        action: workflow.action === 'to-publish' ? 'not-published' : workflow.action,
        smoke: smokePayload(workflow.smoke, target),
        next: workflow.smoke?.outcome === 'failed' ? withTarget(`lift smoke ${workflow.stableName}`, target, format) : null,
      })),
      leftovers: leftoversPayload(blocked.smoke.leftovers, target),
      error: stop === undefined ? null : stop.payload,
      exitCode,
    },
    outcome: error === undefined ? message : `stopped: ${error.call} : ${error.detail}`,
  };
}

/** The lines under a call that stopped the smoke tests, and its --json `error`: lift ping next. */
function smokeStop(error: StatusReadError, target: PublishTarget, format: PublishFormat): { lines: string[]; payload: Record<string, unknown> } {
  const ping = withTarget('lift ping', target, format);
  return { lines: [next(ping)], payload: { kind: error.kind, call: error.call, detail: error.detail, next: ping } };
}
