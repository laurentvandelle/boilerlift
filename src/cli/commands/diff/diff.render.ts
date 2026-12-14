import { CliResult, ConnectedTarget } from '#src/cli/cli.model';
import { DiffFormat, DiffTarget } from '#src/cli/commands/diff/diff.model';
import { ErrorFormat, expectedError } from '#src/cli/errors.render';
import { Row, SYMBOLS, header, next, rows, sections, stopped } from '#src/cli/output.render';
import { TargetRun, credentialStop, renderInvalidFiles, renderInvalidLockFile } from '#src/cli/targets.render';
import { EXIT_USAGE, diffExitCode } from '#src/cli/exit-codes';
import { isRecord } from '#src/core/common/is-record';
import { WorkflowChange } from '#src/core/deliver/normalize';
import { DiffReport, TargetDiff, WorkflowDiff } from '#src/core/diff/diff.model';
import { LOCK_FILE } from '#src/core/lock/lock-file';
import { workflowLink } from '#src/core/n8n/n8n-api';
import { StatusError } from '#src/core/status/status.model';

/** The line before the changes of an archived draft. */
const ARCHIVED_NOTE = 'archived on the instance; lift deploy restores it';

/** `command`, with `--target <name>` when the command line named targets. */
function withTarget(command: string, target: DiffTarget, format: DiffFormat): string {
  return format.named ? `${command} --target ${target.name}` : command;
}

/** More than one name on the command line: exit 1. With --json, the error on stdout too. */
export function renderTooManyNames(names: readonly string[], format: ErrorFormat): CliResult {
  return expectedError(
    { kind: 'too-many-names', message: `lift diff takes at most one workflow name or id, found ${names.length}: ${names.join(', ')}.`, exitCode: EXIT_USAGE },
    format,
  );
}

/** The run of one target, from what `readDiffTargets` read there. */
export function renderTargetDiff(diff: TargetDiff, format: DiffFormat): TargetRun {
  const target = placeOf(diff.target);
  switch (diff.kind) {
  case 'invalid-files':
    return renderInvalidFiles(target, diff.problems, { message: 'Invalid workflow files. Diff cannot compare them.', outcome: 'invalid workflow files' });
  case 'invalid-lock-file':
    return renderInvalidLockFile(target, diff.error, {
      message: `Invalid ${LOCK_FILE}. Diff cannot tell which workflows are yours.`,
      outcome: `invalid ${LOCK_FILE}`,
      rerun: 'diff',
    });
  case 'unknown-workflow':
    return renderUnknownWorkflow(target, diff.name, diff.available);
  case 'report':
    return renderReport(target, diff.report, format, diff.named);
  }
}

function placeOf(target: ConnectedTarget): DiffTarget {
  return { name: target.name, instance: target.connection.url.value, folder: target.workflows };
}

/** A name that matches no workflow of the target: exit 1, then the workflows of the target. */
function renderUnknownWorkflow(target: DiffTarget, name: string, available: readonly string[]): TargetRun {
  const message = `Unknown workflow "${name}" on target ${target.name}: no workflow file has that name, and ${LOCK_FILE} records no such id for one.`;
  const list = available.length === 0 ? [`No workflow yet in ${target.folder}.`] : [`Workflows of target ${target.name}:`, ...available.map((stableName) => `  ${stableName}`)];
  return {
    target: target.name,
    url: target.instance,
    text: { exitCode: EXIT_USAGE, stdout: '', stderr: sections([message], list) },
    payload: { instance: target.instance, error: { kind: 'unknown-workflow', message, name, available }, exitCode: EXIT_USAGE },
    outcome: `unknown workflow ${name}`,
  };
}

/** The diff of one target: its text, its JSON payload and its recap. `named`: one workflow was asked for. */
function renderReport(target: DiffTarget, report: DiffReport, format: DiffFormat, named: boolean): TargetRun {
  const { error } = report;
  const summary = summarize(report.workflows);
  return {
    target: target.name,
    url: target.instance,
    text: renderText(target, report, format, named),
    payload: {
      instance: target.instance,
      workflows: report.workflows.map((diff) => workflowPayload(diff, target, format)),
      summary,
      error: error === undefined ? null : stopOf(error, target, format).payload,
      exitCode: diffExitCode(report),
    },
    outcome: error === undefined ? summaryLine(summary) : `stopped: ${error.call} : ${error.detail}`,
  };
}

function renderText(target: DiffTarget, report: DiffReport, format: DiffFormat, named: boolean): CliResult {
  const top = [header('lift diff', target.name, target.instance)];
  const exitCode = diffExitCode(report);
  const { error } = report;
  if (error !== undefined) {
    return { exitCode, stdout: sections(top), stderr: sections(stopped(error.call, error.detail, stopOf(error, target, format).lines)) };
  }
  const shown = named ? report.workflows : report.workflows.filter((diff) => diff.state !== 'identical');
  const list = rows(shown.map((diff) => rowOf(diff, target, format)));
  const summary = named ? [] : [summaryLine(summarize(report.workflows))];
  return { exitCode, stdout: sections(top, list, summary), stderr: '' };
}

/** The command to run next for one workflow, or null when there is nothing to run. */
function nextCommand(diff: WorkflowDiff, target: DiffTarget, format: DiffFormat): string | null {
  switch (diff.state) {
  case 'missing':
  case 'differs':
    return withTarget('lift deploy', target, format);
  case 'identical':
    return diff.published ? null : withTarget(`lift publish ${diff.stableName}`, target, format);
  }
}

function rowOf(diff: WorkflowDiff, target: DiffTarget, format: DiffFormat): Row {
  const command = nextCommand(diff, target, format);
  const then = command === null ? [] : [next(command)];
  switch (diff.state) {
  case 'missing': {
    const detail = diff.previousId === undefined ? diff.path : `${diff.path}; n8n no longer has the recorded workflow ${diff.previousId}`;
    return { symbol: SYMBOLS.created, name: diff.stableName, state: `missing on the instance (${detail})`, followUps: then };
  }
  case 'differs':
    return {
      symbol: diff.archived ? SYMBOLS.restored : SYMBOLS.updated,
      name: diff.stableName,
      state: `differs from the n8n draft  ${workflowLink(target.instance, diff.id)}`,
      followUps: [...(diff.archived ? [ARCHIVED_NOTE] : []), ...diff.changes.flatMap(changeLines), publishedLine(false), ...then],
    };
  case 'identical':
    return {
      symbol: SYMBOLS.unchanged,
      name: diff.stableName,
      state: `identical to the n8n draft  ${workflowLink(target.instance, diff.id)}`,
      followUps: [publishedLine(diff.published), ...then],
    };
  }
}

/** Whether the published version holds the file, as the version ids tell it. */
function publishedLine(published: boolean): string {
  return published ? 'published version matches the file' : 'published version does not match the file';
}

/** One change: where it is, then the draft value after `-` and the file value after `+`. A whole node is its heading only. */
function changeLines(change: WorkflowChange): string[] {
  if (change.kind === 'node' && change.path === '') {
    return [`node ${change.node ?? ''}: ${change.change}`];
  }
  const heading = headingOf(change);
  switch (change.change) {
  case 'added':
    return [heading, `  + ${valueText(change, change.file)}`];
  case 'removed':
    return [heading, `  - ${valueText(change, change.draft)}`];
  case 'changed':
    return [heading, `  - ${valueText(change, change.draft)}`, `  + ${valueText(change, change.file)}`];
  }
}

function headingOf(change: WorkflowChange): string {
  switch (change.kind) {
  case 'name':
    return 'name';
  case 'node':
  case 'credential':
    return `node ${change.node ?? ''}: ${change.path}`;
  case 'connection':
    return `connections: ${change.path}`;
  case 'settings':
    return `settings: ${change.path}`;
  case 'pinData':
    return `pinData: ${change.path}`;
  }
}

/** A value on one line, as JSON; a credential by its key, or by its name and id when the list of the target has none. */
function valueText(change: WorkflowChange, value: unknown): string {
  if (change.kind === 'credential' && isRecord(value)) {
    return typeof value.key === 'string' ? value.key : `${JSON.stringify(value.name) ?? 'null'} (id ${String(value.id)})`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

function workflowPayload(diff: WorkflowDiff, target: DiffTarget, format: DiffFormat): Record<string, unknown> {
  const local = { state: diff.state, stableName: diff.stableName, path: diff.path, name: diff.name };
  const nextStep = nextCommand(diff, target, format);
  switch (diff.state) {
  case 'missing':
    return { ...local, id: null, url: null, ...(diff.previousId === undefined ? {} : { previousId: diff.previousId }), archived: false, published: false, changes: [], next: nextStep };
  case 'identical':
    return { ...local, id: diff.id, url: workflowLink(target.instance, diff.id), archived: false, published: diff.published, changes: [], next: nextStep };
  case 'differs':
    return {
      ...local,
      id: diff.id,
      url: workflowLink(target.instance, diff.id),
      archived: diff.archived,
      published: diff.published,
      changes: diff.changes.map(changePayload),
      next: nextStep,
    };
  }
}

/** A change as --json gives it: the side it does not have is null. */
function changePayload(change: WorkflowChange): Record<string, unknown> {
  const base = { kind: change.kind, change: change.change, node: change.node, path: change.path };
  switch (change.change) {
  case 'added':
    return { ...base, draft: null, file: change.file };
  case 'removed':
    return { ...base, draft: change.draft, file: null };
  case 'changed':
    return { ...base, draft: change.draft, file: change.file };
  }
}

/** The lines under the stop and the --json `error`, as status gives them. */
function stopOf(error: StatusError, target: DiffTarget, format: DiffFormat): { lines: string[]; payload: Record<string, unknown> } {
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

interface Summary {
  identical: number;
  differs: number;
  missing: number;
}

function summarize(diffs: readonly WorkflowDiff[]): Summary {
  const count = (state: WorkflowDiff['state']): number => diffs.filter((diff) => diff.state === state).length;
  return { identical: count('identical'), differs: count('differs'), missing: count('missing') };
}

function summaryLine({ identical, differs, missing }: Summary): string {
  return `${identical} identical, ${differs} differ, ${missing} missing`;
}
