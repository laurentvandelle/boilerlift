import { CliResult } from '#src/cli/cli.model';
import { EXIT_USAGE, FailureExitCode } from '#src/cli/exit-codes';

/** How an expected error prints: as text on stderr, and with `json` its payload on stdout too. */
export interface ErrorFormat {
  json: boolean;
}

/** The format of an error that has no --json form: a usage error, or a command without --json (`api`, `help`, `version`). */
export const TEXT_ONLY: ErrorFormat = { json: false };

/** An expected error a command stops on, as `expectedError` prints it. */
export interface ExpectedError {
  /** The `error.kind` of the --json payload. */
  kind: string;
  /** The `error.message` of the --json payload. stderr too, followed by a line break, unless `text` is given. */
  message: string;
  exitCode: FailureExitCode;
  /** stderr, as is, when it is not the message alone: hints under it, a layout of its own, its own final line break. */
  text?: string;
  /** Fields of the --json payload after `error`, before `exitCode`, such as `availableTargets`. */
  fields?: Record<string, unknown>;
  /** The --json payload in place of `{ error, ...fields }`, for a stop that is not reported as an error object. */
  payload?: Record<string, unknown>;
}

/**
 * The one builder of an expected error: the exit code, the text on stderr, and with --json the payload on stdout,
 * `{ error: { kind, message }, ...fields, exitCode }`, pretty-printed. Every command reports its stops through it.
 */
export function expectedError(error: ExpectedError, format: ErrorFormat): CliResult {
  const { kind, message, exitCode } = error;
  const stderr = error.text ?? `${message}\n`;
  if (!format.json) {
    return { exitCode, stdout: '', stderr };
  }
  const payload = { ...(error.payload ?? { error: { kind, message }, ...error.fields }), exitCode };
  return { exitCode, stdout: `${JSON.stringify(payload, null, 2)}\n`, stderr };
}

/** A usage error: exit 1, with the reason, then the help, on stderr. */
export function usageError(reason: string, help: string): CliResult {
  return expectedError({ kind: 'usage', message: reason, text: `${reason}\n\n${help}`, exitCode: EXIT_USAGE }, TEXT_ONLY);
}
