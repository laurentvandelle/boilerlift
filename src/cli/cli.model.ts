import { SmokeFile } from '#src/core/compile/smoke.model';
import { WorkflowFile } from '#src/core/compile/workflow.model';
import { ExitCode } from '#src/cli/exit-codes';
import { Progress } from '#src/core/common/progress.model';
import { Result } from '#src/core/common/result';
import { CredentialsFile } from '#src/core/compile/credential.model';
import {
  BoilerliftConfig,
  FileCreation,
  PathContents,
  ProjectConfig,
  ProjectConfigFile,
  TargetSelection,
  TemplateFetchError,
  TemplateFile,
} from '#src/core/config/config.model';
import { ConnectionConfig } from '#src/core/config/config.model';
import { ConnectedTarget, N8nApi } from '#src/core/n8n/n8n.model';
import { NativeNodeSource } from '#src/core/native-nodes/native-nodes.model';
import { Bounded } from '#src/core/smoke/smoke.model';

export type {
  BoilerliftConfig,
  ConnectedTarget,
  CredentialsFile,
  FileCreation,
  PathContents,
  ProjectConfigFile,
  SmokeFile,
  TargetSelection,
  TemplateFetchError,
  TemplateFile,
  WorkflowFile,
};

/** What a command prints when it ends. Its progress is shown apart, during the run (`ProgressOutput`). */
export interface CliResult {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
}

interface OptionBase {
  short?: string;
  /** What the help shows as the value of a string option, `--target <name>`. Defaults to the option name. */
  valueName?: string;
  description: string;
  /** Refused when given more than once: dispatch stops with a usage error. Without it, the last value wins. */
  single?: true;
}

/**
 * One option of a command, by its role:
 * - a plain value, read through `input.options` (`flag`, `text`);
 * - `format: true`: it changes how the result prints, and reaches `render` in `format`;
 * - `mode: true`: a boolean that picks the code to run, the handler of the same name in `modes`.
 *
 * An option is never both a mode and a format.
 */
export type CommandOption =
  | (OptionBase & { type: 'boolean' | 'string'; format?: true; mode?: never })
  | (OptionBase & { type: 'boolean'; mode: true; format?: never });

/** What runCli hands to every command: the positionals, and the option values `parseArgs` read, by option name. */
export interface CommandInput {
  positionals: string[];
  values: Record<string, string | boolean | undefined>;
}

/** The names of the options in `Options` whose type is `Type`. */
export type OptionNames<Options, Type extends CommandOption['type']> = {
  [Name in keyof Options]: Options[Name] extends { type: Type } ? Name : never;
}[keyof Options] &
  string;

/** The names of the mode options in `Options`: each one has its handler in `modes`. */
export type ModeNames<Options> = {
  [Name in keyof Options]: Options[Name] extends { mode: true } ? Name : never;
}[keyof Options] &
  string;

/** The values of the `format: true` options, by name: a boolean is true when given, a string is its value. */
export type FormatValues<Options> = {
  [Name in keyof Options as Options[Name] extends { format: true } ? Name : never]: Options[Name] extends {
    type: 'boolean';
  }
    ? boolean
    : string | undefined;
};

/** The option values of a command, read by name: a name that `Options` does not declare with that type is a type error. */
export interface OptionValues<Options> {
  /** A boolean option: true when it was given. */
  flag(name: OptionNames<Options, 'boolean'>): boolean;
  /** A string option: its value, or undefined when it was not given. */
  text(name: OptionNames<Options, 'string'>): string | undefined;
}

/** What `prepare`, the handlers and `render` read from the command line. */
export interface TypedCommandInput<Options> {
  positionals: string[];
  options: OptionValues<Options>;
  format: FormatValues<Options>;
  /** The mode option that was given, or `'default'`. */
  mode: ModeNames<Options> | 'default';
  /** The targets `--target` and `--all` select: `default` without them, and for a command that does not need targets. */
  target: TargetSelection;
}

/** The `'targets'` need: the project config, and the targets the command runs on, in the order it runs them. */
export interface SelectedTargets {
  config: ProjectConfig;
  selected: readonly ConnectedTarget[];
}

/**
 * Everything a command may declare in `needs`: a field of `CommandContext`, or `'targets'`, the targets of
 * `./boilerlift.config.ts` that `--target` and `--all` select, ready to connect to.
 */
export interface NeedSources extends CommandContext {
  targets: SelectedTargets;
  /**
   * Builds the `N8nApi` of a target's instance on `ctx.fetch`, for an API call of any method and path (`lift api`).
   * Every other command reaches n8n through the `N8nClient` of its targets.
   */
  n8nApi: (connection: ConnectionConfig, options: { timeoutMs: number }) => N8nApi;
  /** Where the native nodes of an n8n version are read, over `ctx.fetch`: one per command run, which keeps its answers. */
  nativeNodes: NativeNodeSource;
  /** The progress port: a command hands it to its use case, which reports each progress step. Silent with --json. */
  progress: Progress;
}

export type NeedName = keyof NeedSources;

/** What a command receives: only the needs it declares. Reading another one is a type error. */
export type Deps<Needs extends NeedName> = Pick<NeedSources, Needs>;

/** The help of a command, beyond its summary. The usage line, the options and the targets section are generated. */
export interface CommandHelp {
  /** Written after the usage line, as in `lift help [command]`. */
  positionals?: string;
  /**
   * The usage error reason when a positional is given to a command that takes none (`allowPositionals: false`), in
   * place of the parse error, as in a command that dropped its positional and names what replaces it.
   */
  noPositionals?: string;
  /** What the command does, in prose. */
  description?: string;
  /** Every exit code the command returns, with what it means. */
  exitCodes: readonly (readonly [ExitCode, string])[];
}

/** The code that runs for one mode option, or by default: it does the work and returns what `render` prints. */
export type CommandHandler<Options, Needs extends NeedName, Prepared, Output> = (
  prepared: Prepared,
  deps: Deps<Needs>,
  input: TypedCommandInput<Options>,
) => Promise<Output>;

/**
 * What defineCommand takes. It reads top to bottom, in the order it runs:
 * `help` → `options` → `needs` → `prepare` → `modes` / `default` → `render`.
 */
export interface CommandSpec<
  Options extends Readonly<Record<string, CommandOption>>,
  Needs extends NeedName,
  Prepared,
  Output,
> {
  name: string;
  summary: string;
  help: CommandHelp;
  allowPositionals: boolean;
  /**
   * The options of this command. Every command also takes `-h, --help`, which dispatch handles, and a command that
   * needs `'targets'` takes `--target` and `--all`: never declare them.
   */
  options: Options;
  /**
   * The context this command uses. `'targets'` resolves the targets `--target` and `--all` select, or exits 1 with the
   * config error (as JSON too when a `json` format option is given).
   */
  needs: readonly Needs[];
  /**
   * `false` for a command that needs `'targets'` but runs on one target only: it takes `--target`, not `--all`, and
   * its help leaves `--all` out. Leave it out otherwise.
   */
  allTargets?: false;
  /** The work every mode shares. An `err` is a render that ends the command early: no handler runs. */
  prepare?: (input: TypedCommandInput<Options>, deps: Deps<Needs>) => Promise<Result<Prepared, CliResult>>;
  /** One handler per mode option, by its name: it runs instead of `default` when its flag is given. `{}` without one. */
  modes: { readonly [Name in ModeNames<Options>]: CommandHandler<Options, Needs, Prepared, Output> };
  /** Runs when no mode option is given. */
  default: CommandHandler<Options, Needs, Prepared, Output>;
  /** Turns what the handler returned into the CliResult. Lives in `<name>.render.ts`. */
  render: (output: Output, view: RenderView<Options, Needs, Prepared>) => CliResult;
}

/** What `render` sees besides the output: the command line, what `prepare` returned, and the needs. */
export interface RenderView<Options, Needs extends NeedName, Prepared> {
  format: FormatValues<Options>;
  mode: ModeNames<Options> | 'default';
  target: TargetSelection;
  prepared: Prepared;
  deps: Deps<Needs>;
}

/** The text of a progress step, cut around the workflow name (`''` without one), which a narrow terminal shortens. */
export interface ProgressText {
  before: string;
  workflow: string;
  after: string;
}

/** Where progress is shown while a command runs: stderr, apart from the CliResult, which is written at the end. */
export interface ProgressOutput {
  /** Shows `text` as the current progress step, in place of the one before. */
  show(text: ProgressText): void;
  /** Leaves the screen as if nothing had been shown, until the next `show`. Plain lines, without a terminal, stay. */
  clear(): void;
}

export interface CommandContext {
  version: string;
  registry: readonly CommandDefinition[];
  /**
   * Imports `./boilerlift.config.ts` and returns its default export: `missing` when there is no file, `unreadable`
   * with the reason when it cannot be imported. The variables of `./.env` are in the environment first, so the file
   * can read them from `process.env`; a variable already set keeps its value.
   */
  loadProjectConfig(): Promise<ProjectConfigFile>;
  /** True when `path`, relative to the current folder, is an existing folder. */
  isDirectory(path: string): Promise<boolean>;
  nodeVersion: string;
  fetch: typeof fetch;
  /**
   * Reads every workflow file under `dir` (the `.workflow.ts` files `isWorkflowFilePath` accepts), recursively, skipping
   * `node_modules`, sorted by path. Paths are relative to the current folder. Resolves `[]` when `dir` does not
   * exist. A file that cannot be imported comes back with an `error` instead of `content`.
   */
  loadWorkflowFiles(dir: string): Promise<WorkflowFile[]>;
  /**
   * Reads every smoke file under `dir` (the `.workflow.smoke.ts` files `isSmokeFilePath` accepts), as
   * `loadWorkflowFiles` reads the workflow files.
   */
  loadSmokeFiles(dir: string): Promise<SmokeFile[]>;
  /** Raw text of the lock file at `path`, relative to the current folder, or `undefined` when there is no file. */
  readLockFile(path: string): Promise<string | undefined>;
  /**
   * Writes `text` as the whole lock file at `path`, relative to the current folder. A disk error comes back as a
   * failure with its `reason`, never a throw.
   */
  writeLockFile(path: string, text: string): Promise<Result<void, { reason: string }>>;
  /**
   * Imports every `.ts` file of `dir` (not its subfolders), relative to the current folder, sorted by path, and returns
   * its default export. Resolves `[]` when `dir` does not exist. A file that cannot be imported comes back with an
   * `error` instead of `content`. Call it before `loadWorkflowFiles`: the lists it imports give `credential()` its types.
   */
  loadCredentialsFiles(dir: string): Promise<CredentialsFile[]>;
  /**
   * Writes `text` as the whole file at `path`, relative to the current folder, creating its folder when needed. A disk
   * error comes back as a failure with its `reason`, never a throw.
   */
  writeCredentialsFile(path: string, text: string): Promise<Result<void, { reason: string }>>;
  /**
   * Writes `prompt` to stderr, as is, then reads one line of stdin, TTY or not, so a person and an agent answer the
   * same way. Resolves the line without its line break, or `undefined` when stdin closes first (EOF).
   */
  ask(prompt: string): Promise<string | undefined>;
  /**
   * What is at `path`, relative to the current folder: nothing, a file, or a folder with the names of its entries.
   */
  readPath(path: string): Promise<PathContents>;
  /**
   * Every file of the Project template of `version`, sorted by path: the tag `v<version>` of the boilerlift-template
   * repository, cloned with git into a temp folder that is removed afterwards. `.git/` is left out. git missing, no
   * such tag, or a failed clone comes back as a `TemplateFetchError`, never a throw.
   */
  fetchProjectTemplate(version: string): Promise<Result<TemplateFile[], TemplateFetchError>>;
  /**
   * Creates the file `path`, relative to the current folder, with `text`, creating its folders when needed. It never
   * overwrites: anything already at `path` leaves it untouched, as `exists`. A disk error comes back as `failed` with
   * its `reason`, never a throw.
   */
  createFile(path: string, text: string): Promise<FileCreation>;
  /**
   * Reads the whole of stdin, until it closes, as UTF-8 text. A command that reads a body from stdin (`lift api … -`)
   * checks `isInteractive` first: from a terminal, it would wait for a person to type it.
   */
  readStdin(): Promise<string>;
  /**
   * True when stdin is a terminal, so a person can answer a question. A command that must not ask a script or an agent
   * (clean, before it archives) checks it before `ask`.
   */
  isInteractive: boolean;
  /**
   * True when the human output is coloured: stdout and stderr are terminals, unless `NO_COLOR` turns it off.
   * `FORCE_COLOR` turns it on, and wins over `NO_COLOR` (`FORCE_COLOR=0` turns it off). A --json stdout is never
   * coloured. defineCommand applies it to every result and question (`paint`, `output.render.ts`): commands never read it.
   */
  color: boolean;
  /**
   * Shows the progress of the command on stderr: a live line on a terminal, else one plain line per progress step.
   * defineCommand drives it (`progress` in `NeedSources`): commands never read it.
   */
  progressOutput: ProgressOutput;
  /** The time now, in ms since the epoch: `Date.now()` for the real process. */
  now(): number;
  /** Resolves after `ms`: a `setTimeout` for the real process. A command that waits on n8n (smoke) pauses through it. */
  sleep(ms: number): Promise<void>;
  /** Waits for `promise` for `ms` at most: a `setTimeout` race for the real process. Smoke bounds each smoke hook with it. */
  within<T>(promise: Promise<T>, ms: number): Promise<Bounded<T>>;
  /** A new id, unique enough to name a temporary workflow on an instance: 8 hex characters of a random UUID. */
  newRunId(): string;
}

/** A command as the registry and runCli see it, its types erased. Build one with defineCommand. */
export interface CommandDefinition {
  name: string;
  summary: string;
  help: CommandHelp;
  allowPositionals: boolean;
  /** True when the command needs `'targets'`: it then takes `--target`, and `--all` unless `allTargets` is false. */
  targets: boolean;
  /** False for a command that runs on one target only: it takes `--target` but not `--all`. */
  allTargets: boolean;
  options: Readonly<Record<string, CommandOption>>;
  /** The names of the mode options: dispatch rejects more than one at a time. */
  modes: readonly string[];
  run(input: CommandInput, ctx: CommandContext): Promise<CliResult>;
}
