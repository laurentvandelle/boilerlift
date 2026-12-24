import { isStableName } from '#src/core/compile/load-workflows';
import { LocalSmoke, SmokeFile, SmokeItem } from '#src/core/compile/smoke.model';
import { LoadProblem } from '#src/core/compile/workflow.model';
import { isRecord } from '#src/core/common/is-record';
import { Result, err, ok } from '#src/core/common/result';

const SMOKE_SUFFIX = '.workflow.smoke.ts';

/** True when `path` names a smoke file: a `.workflow.smoke.ts` module. It is never a workflow file. */
export function isSmokeFilePath(path: string): boolean {
  return path.endsWith(SMOKE_SUFFIX);
}

/** The path of the workflow file a smoke file pairs with: the same folder and base name, `.workflow.ts`. */
export function workflowPathOf(path: string): string {
  return `${path.slice(0, -SMOKE_SUFFIX.length)}.workflow.ts`;
}

/**
 * Turns the smoke files found next to the workflow files into smoke tests. Pure, no I/O. Any problem (a base name that
 * breaks the stable-name rule, a file that cannot be imported, a default export that is not a `defineSmoke` object)
 * fails the whole load, so nothing runs while one smoke file is wrong. The node names are checked against the workflow
 * later, by `lift smoke`.
 */
export function loadSmokes(files: readonly SmokeFile[]): Result<LocalSmoke[], LoadProblem[]> {
  const problems: LoadProblem[] = [];
  const smokes: LocalSmoke[] = [];
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    const base = (file.path.split(/[\\/]/).pop() ?? file.path).slice(0, -SMOKE_SUFFIX.length);
    if (!isStableName(base)) {
      problems.push({
        kind: 'invalid-name',
        path: file.path,
        detail: `stable name "${base}" must be 1 to 64 lowercase letters, digits or dashes; rename the file`,
      });
      continue;
    }
    if ('error' in file) {
      problems.push({ kind: 'unreadable', path: file.path, detail: `cannot be read: ${file.error}` });
      continue;
    }
    const smoke = toSmoke(file.content);
    if (!smoke.ok) {
      problems.push({ kind: 'invalid-shape', path: file.path, detail: smoke.error });
      continue;
    }
    smokes.push({ stableName: base, path: file.path, workflowPath: workflowPathOf(file.path), ...smoke.value });
  }
  return problems.length > 0 ? err(problems) : ok(smokes);
}

type SmokeFields = Pick<LocalSmoke, 'trigger' | 'input' | 'mocks' | 'expected' | 'timeoutMs' | 'before' | 'after'>;

/** The fields of a smoke test, or a sentence saying what is missing. */
function toSmoke(content: unknown): Result<SmokeFields, string> {
  if (!isRecord(content)) {
    return err('must export a smoke test: export default defineSmoke({ trigger, input, expected })');
  }
  // `samples` is the former name of `mocks`: ignored in silence, its nodes would run for real.
  if ('samples' in content) {
    return err('samples is now called mocks: rename samples to mocks');
  }
  const trigger = typeof content.trigger === 'string' && content.trigger.trim() !== '' ? content.trigger : undefined;
  const before = content.before === undefined ? undefined : hookOf(content.before);
  const after = content.after === undefined ? undefined : hookOf(content.after);
  // With `before`, `input` may be left out: the one `before` returns is checked when it runs.
  const input = content.input === undefined && before !== undefined ? undefined : itemList(content.input);
  const mocks = content.mocks === undefined ? {} : itemsByNode(content.mocks);
  const expected = itemsByNode(content.expected);
  const timeout = content.timeout;
  const timeoutValid = timeout === undefined || (typeof timeout === 'number' && Number.isFinite(timeout) && timeout > 0);
  if (
    trigger === undefined ||
    (input === undefined && before === undefined) ||
    mocks === undefined ||
    expected === undefined ||
    !timeoutValid ||
    before === null ||
    after === null
  ) {
    const missing = [
      trigger === undefined && 'trigger (a node name)',
      input === undefined && before === undefined && 'input (a list of items)',
      mocks === undefined && 'mocks (node names to lists of items, when set)',
      expected === undefined && 'expected (node names to lists of items)',
      !timeoutValid && 'timeout (a number of seconds above 0, when set)',
      before === null && 'before (a function, when set)',
      after === null && 'after (a function, when set)',
    ].filter((label) => label !== false);
    return err(`missing or invalid ${missing.join(', ')}`);
  }
  return ok({
    trigger,
    ...(input === undefined ? {} : { input }),
    mocks,
    expected,
    ...(typeof timeout === 'number' ? { timeoutMs: timeout * 1_000 } : {}),
    ...(before === undefined ? {} : { before }),
    ...(after === undefined ? {} : { after }),
  });
}

/**
 * A hook of a smoke file as a function that returns a promise, whether it is `async` or not; `null` when `value` is
 * not a function. A hook that throws at once rejects the promise.
 */
function hookOf(value: unknown): ((...args: unknown[]) => Promise<unknown>) | null {
  if (typeof value !== 'function') {
    return null;
  }
  return (...args: unknown[]): Promise<unknown> => Promise.resolve().then((): unknown => Reflect.apply(value, undefined, args));
}

/** True when `value` is a list of items, each an object, as `input` must be. */
export function isItemList(value: unknown): value is SmokeItem[] {
  return itemList(value) !== undefined;
}

/** A list of items, each an object; `undefined` for anything else. */
function itemList(value: unknown): SmokeItem[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const entries: unknown[] = value;
  const items: SmokeItem[] = [];
  for (const entry of entries) {
    if (!isRecord(entry)) {
      return undefined;
    }
    items.push(entry);
  }
  return items;
}

/** An object of node name → list of items; `undefined` for anything else. */
function itemsByNode(value: unknown): Record<string, SmokeItem[]> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const byNode: Record<string, SmokeItem[]> = {};
  for (const [node, items] of Object.entries(value)) {
    const list = itemList(items);
    if (list === undefined) {
      return undefined;
    }
    byNode[node] = list;
  }
  return byNode;
}
