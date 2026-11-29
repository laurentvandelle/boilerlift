import { Result, err, ok } from '#src/core/common/result';
import { ApiArguments, ApiUsageProblem } from '#src/core/api/api-call.model';
import { ApiMethod } from '#src/core/n8n/n8n.model';

/** The methods an API call may use, as sent. */
export const API_METHODS: readonly ApiMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

/** The body argument that reads the body from stdin. */
export const STDIN_BODY = '-';

/** What stands for the API key wherever it would show. */
export const REDACTED = '••••';

/**
 * Checks the positionals of `lift api`: `<METHOD> <path> [body | -]`. The method is accepted in any case and comes back
 * in capitals; the path must start with exactly one `/`; a body given inline must be JSON, and GET takes none.
 */
export function parseApiArguments(positionals: readonly string[]): Result<ApiArguments, ApiUsageProblem> {
  const [given, path, body, ...extra] = positionals;
  if (given === undefined || path === undefined) {
    return err({ kind: 'missing-arguments' });
  }
  if (extra.length > 0) {
    return err({ kind: 'too-many-arguments', extra });
  }
  const method = API_METHODS.find((candidate) => candidate === given.toUpperCase());
  if (method === undefined) {
    return err({ kind: 'unknown-method', method: given });
  }
  if (!path.startsWith('/') || path.startsWith('//')) {
    return err({ kind: 'invalid-path', path });
  }
  if (body === undefined) {
    return ok({ method, path, body: { kind: 'none' } });
  }
  if (method === 'GET') {
    return err({ kind: 'body-with-get' });
  }
  if (body === STDIN_BODY) {
    return ok({ method, path, body: { kind: 'stdin' } });
  }
  const checked = checkJsonBody(body);
  return checked.ok ? ok({ method, path, body: { kind: 'given', text: body } }) : checked;
}

/** The body as given when it is JSON, or `invalid-json` with the reason of the parser. */
export function checkJsonBody(text: string): Result<string, ApiUsageProblem> {
  try {
    JSON.parse(text);
    return ok(text);
  } catch (error) {
    return err({ kind: 'invalid-json', detail: error instanceof Error ? error.message : String(error) });
  }
}

/** The body of an answer as `lift api` prints it: JSON pretty-printed with a final newline, any other text as received. */
export function formatBody(text: string): string {
  if (text === '') {
    return '';
  }
  try {
    const value: unknown = JSON.parse(text);
    return `${JSON.stringify(value, null, 2)}\n`;
  } catch {
    return text;
  }
}

/** `text` with every occurrence of `secret`, as is or escaped in a JSON string, replaced by REDACTED. */
export function redact(text: string, secret: string): string {
  if (secret === '') {
    return text;
  }
  const escaped = JSON.stringify(secret).slice(1, -1);
  return [secret, escaped].reduce((redacted, form) => redacted.split(form).join(REDACTED), text);
}
