import { StableName } from '#src/core/compile/workflow.model';

/**
 * One item of n8n data, as a smoke file writes it: the `json` of the item, `{ email: 'ada@example.com' }`. Binary data
 * is not written.
 */
export type SmokeItem = Readonly<Record<string, unknown>>;

/**
 * What `defineSmoke` takes: the one smoke test of a workflow, in its smoke file `<stable name>.workflow.smoke.ts`.
 * Every key names a node of the workflow by its name. `Context` is what `before` hands to `after`: `defineSmoke` infers
 * it from what `before` returns.
 */
export interface SmokeDefinition<Context = undefined> {
  /** The trigger node the smoke test starts from. Its output is `input`, so `$json` and `$('Trigger')` read it. */
  trigger: string;
  /**
   * The items the trigger outputs, in the shape the real trigger gives. Optional when `before` is set: the `input` it
   * returns replaces this one.
   */
  input?: readonly SmokeItem[];
  /** Node name → the items it outputs instead of running: those nodes never run. */
  samples?: Readonly<Record<string, readonly SmokeItem[]>>;
  /**
   * Node name → the items it must output: the same number of items, and each field listed equal to the one received
   * (fields not listed are ignored, nested objects too). A field set to an `expect` matcher only has to match it.
   */
  expected: Readonly<Record<string, readonly SmokeItem[]>>;
  /**
   * The maximum wait of this smoke test, in seconds: a positive number. Past it, the smoke test has timed out. Without
   * it, `lift smoke` waits its `--timeout` (5 minutes by default) and `lift publish` 5 minutes.
   */
  timeout?: number;
  /**
   * Runs on your machine before the smoke temp workflow is created, to prepare test data. Its `input` replaces the
   * static `input`; its `context` goes to `after`. A throw, or a wait past the maximum wait of the smoke test, fails
   * it: nothing runs on n8n, and `after` does not run.
   */
  before?: () => SmokeSetup<Context> | void | Promise<SmokeSetup<Context> | void>;
  /**
   * Runs on your machine once the run is over, whatever its outcome (unless `before` failed), to check real effects
   * and clean up. A throw, or a wait past the maximum wait of the smoke test, fails a passed one.
   */
  after?: (run: SmokeRunReport<Context>) => void | Promise<void>;
}

/** What `before` may return: the items the trigger outputs, in place of the static `input`, and a context for `after`. */
export interface SmokeSetup<Context> {
  input?: readonly SmokeItem[];
  context?: Context;
}

/** The outcome of a smoke test, as `after` receives it. */
export type SmokeOutcome = 'passed' | 'failed' | 'timed-out';

/** The items one node received and output during the execution: every run of the node, flattened in order. */
export interface SmokeNodeItems {
  input: SmokeItem[];
  output: SmokeItem[];
}

/** What `after` receives: how the run ended, its execution (`null` and `nodes: {}` when there is none), and the context of `before`. */
export interface SmokeRunReport<Context> {
  outcome: SmokeOutcome;
  executionId: string | null;
  /** Node name → the items it received and output, for each node that ran. */
  nodes: Record<string, SmokeNodeItems>;
  context: Context;
}

/** The types `expect.any()` takes, by name: n8n output is JSON, so a `Date` is a text a date parses from. */
export type SmokeAnyType = 'String' | 'Number' | 'Boolean' | 'Date' | 'Object' | 'Array';

/**
 * What an `expect` matcher stores in an expected item, in place of a value: the field must match it. Plain data, so a
 * smoke file loads it as is and `--json` shows it.
 */
export type SmokeMatcher =
  | { boilerlift: 'matcher'; kind: 'anything' }
  | { boilerlift: 'matcher'; kind: 'any'; type: SmokeAnyType }
  | { boilerlift: 'matcher'; kind: 'string-matching'; source: string; flags: string }
  | { boilerlift: 'matcher'; kind: 'string-containing'; text: string };

/** One file found next to the workflow files: the default export of a `.workflow.smoke.ts` module, or why it could not be read. */
export type SmokeFile = { path: string; content: unknown } | { path: string; error: string };

/**
 * Reads every smoke file under `folder`, sorted by path; `[]` when the folder does not exist. A port: the CLI fills it
 * with `CommandContext.loadSmokeFiles`.
 */
export type SmokeFileLoader = (folder: string) => Promise<SmokeFile[]>;

/** A smoke file that loaded, with the path of the workflow file it pairs with. */
export interface LocalSmoke {
  /** The stable name of the workflow it tests: its file base name without `.workflow.smoke.ts`. */
  stableName: StableName;
  path: string;
  /** The workflow file it pairs with: the same folder and base name, `<stable name>.workflow.ts`. */
  workflowPath: string;
  trigger: string;
  /** The static input; undefined only when `before` is set, which then has to return one. */
  input?: SmokeItem[];
  samples: Record<string, SmokeItem[]>;
  expected: Record<string, SmokeItem[]>;
  /** The maximum wait of this smoke test, in ms, from the `timeout` of its smoke file; undefined when it sets none. */
  timeoutMs?: number;
  /** The `before` hook of the smoke file, when it has one. What it returns is checked when it runs. */
  before?: () => Promise<unknown>;
  /** The `after` hook of the smoke file, when it has one. */
  after?: (run: SmokeRunReport<unknown>) => Promise<unknown>;
}
