import { CliResult } from '#src/cli/cli.model';
import { ApiOutput } from '#src/cli/commands/api/api.model';
import { TEXT_ONLY, expectedError } from '#src/cli/errors.render';
import { apiCallExitCode, EXIT_USAGE } from '#src/cli/exit-codes';
import { next, sections, stopped } from '#src/cli/output.render';
import { ApiUsageProblem } from '#src/core/api/api-call.model';
import { API_METHODS, STDIN_BODY } from '#src/core/api/api-call.rules';
import { CONFIG_FILE } from '#src/core/config/project-config';
import { API_KEY_HINT, API_PATH } from '#src/core/n8n/n8n-api';

/** The positionals of `lift api`, as its usage line shows them. */
export const API_POSITIONALS = '<METHOD> <path> [body | -]';

const USAGE = `Usage: lift api ${API_POSITIONALS} [--target <name>]`;

/** Arguments that make no API call: exit 1, the reason, its fix and the usage line on stderr. Nothing was sent. */
export function renderUsageProblem(problem: ApiUsageProblem): CliResult {
  const [reason = '', ...fix] = usageLines(problem);
  return expectedError({ kind: problem.kind, message: reason, text: sections([reason, ...fix], [USAGE]), exitCode: EXIT_USAGE }, TEXT_ONLY);
}

function usageLines(problem: ApiUsageProblem): string[] {
  const methods = API_METHODS.join(', ');
  switch (problem.kind) {
  case 'missing-arguments':
    return ['lift api needs a method and a path.', next('lift api GET /workflows')];
  case 'too-many-arguments':
    return [`Too many arguments: ${problem.extra.join(' ')}`, next('Quote the JSON body, so that it stays one argument')];
  case 'unknown-method':
    return [`Unknown method "${problem.method}": use one of ${methods}.`];
  case 'invalid-path':
    return [`Invalid path "${problem.path}": write the part after ${API_PATH}, starting with one /.`, next('lift api GET /workflows')];
  case 'body-with-get':
    return ['GET takes no body.', next('Leave the body out, or use POST, PUT, PATCH or DELETE')];
  case 'invalid-json':
    return [`The body is not valid JSON: ${problem.detail}`];
  case 'stdin-is-terminal':
    return [
      `The body is ${STDIN_BODY}, but stdin is a terminal: nothing pipes the JSON in.`,
      next(`cat body.json | lift api POST /workflows ${STDIN_BODY}`),
    ];
  }
}

/**
 * The API call on `target`: n8n's body on stdout whenever it answered, and on stderr the failed call with its status,
 * or the instance it could not reach. Every text is already redacted by `callApi`.
 */
export function renderApiCall({ target, outcome }: ApiOutput): CliResult {
  const exitCode = apiCallExitCode(outcome);
  switch (outcome.kind) {
  case 'answered':
    return { exitCode, stdout: outcome.body, stderr: '' };
  case 'key-rejected':
    return {
      exitCode,
      stdout: outcome.body,
      stderr: sections(stopped(outcome.call, `HTTP ${outcome.status}: the API key is rejected`, [next(API_KEY_HINT)])),
    };
  case 'http-error':
    return {
      exitCode,
      stdout: outcome.body,
      stderr: sections(stopped(outcome.call, `HTTP ${outcome.status}${outcome.message === undefined ? '' : `: ${outcome.message}`}`)),
    };
  case 'unreachable':
    return {
      exitCode,
      stdout: '',
      stderr: sections(
        stopped(outcome.call, `cannot reach ${target.connection.url.value}: ${outcome.reason}`, [
          next(`Check that the instance is up, and the url of target "${target.name}" in ${CONFIG_FILE}`),
        ]),
      ),
    };
  }
}
