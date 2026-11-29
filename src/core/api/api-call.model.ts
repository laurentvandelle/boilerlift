import { ApiMethod } from '#src/core/n8n/n8n.model';

/** Where the body of an API call comes from: none, the third argument, or the whole of stdin (`-`). */
export type ApiBodySource = { kind: 'none' } | { kind: 'given'; text: string } | { kind: 'stdin' };

/** The arguments of `lift api`, checked: the method in capitals, the path after `/api/v1`, and where the body comes from. */
export interface ApiArguments {
  method: ApiMethod;
  path: string;
  body: ApiBodySource;
}

/**
 * Why the arguments of `lift api` cannot make an API call. Nothing is sent.
 * - `missing-arguments`: no method, or no path.
 * - `too-many-arguments`: more than the method, the path and the body; `extra` holds the rest.
 * - `unknown-method`: a method outside GET, POST, PUT, PATCH and DELETE.
 * - `invalid-path`: a path that does not start with exactly one `/`.
 * - `body-with-get`: a GET with a body.
 * - `invalid-json`: a body that is not JSON, with the reason of the parser.
 * - `stdin-is-terminal`: the body is `-`, but stdin is a terminal, so nothing pipes the JSON in.
 */
export type ApiUsageProblem =
  | { kind: 'missing-arguments' }
  | { kind: 'too-many-arguments'; extra: string[] }
  | { kind: 'unknown-method'; method: string }
  | { kind: 'invalid-path'; path: string }
  | { kind: 'body-with-get' }
  | { kind: 'invalid-json'; detail: string }
  | { kind: 'stdin-is-terminal' };

/**
 * What an API call came to. Every text is redacted: the API key of the target never shows in it. `body` is the body of
 * the answer as `lift api` prints it: pretty-printed when it is JSON, as received otherwise, empty when there is none.
 * - `answered`: a success status.
 * - `key-rejected`: 401, the instance rejects the API key.
 * - `http-error`: any other error status, with the n8n `message` when the body has one.
 * - `unreachable`: no answer, timeout included.
 */
export type ApiCallOutcome =
  | { kind: 'answered'; call: string; status: number; body: string }
  | { kind: 'key-rejected'; call: string; status: number; body: string; message?: string }
  | { kind: 'http-error'; call: string; status: number; body: string; message?: string }
  | { kind: 'unreachable'; call: string; reason: string };
