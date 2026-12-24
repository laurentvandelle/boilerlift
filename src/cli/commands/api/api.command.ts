import { CommandDefinition } from '#src/cli/cli.model';
import { ApiOutput } from '#src/cli/commands/api/api.model';
import { API_POSITIONALS, renderApiCall, renderUsageProblem } from '#src/cli/commands/api/api.render';
import { defineCommand } from '#src/cli/define-command';
import {
  EXIT_API_CALL_FAILED,
  EXIT_API_KEY_REJECTED,
  EXIT_OK,
  EXIT_UNREACHABLE,
  EXIT_USAGE,
} from '#src/cli/exit-codes';
import { callApi } from '#src/core/api/api-call';
import { checkJsonBody, parseApiArguments } from '#src/core/api/api-call.rules';
import { err, ok } from '#src/core/common/result';
import { CONFIG_FILE } from '#src/core/config/project-config';
import { API_PATH } from '#src/core/n8n/n8n-api';
import { ApiRequest } from '#src/core/n8n/n8n.model';

/** How long `lift api` waits for an answer: longer than the other commands, for a large list or a slow write. */
export const API_CALL_TIMEOUT_MS = 60_000;

export const apiCommand: CommandDefinition = defineCommand({
  name: 'api',
  summary: 'Make one call to the n8n public API of a target',
  help: {
    positionals: API_POSITIONALS,
    description: `Sends one API call to the public API of the target's instance, with its API key, as given:
no check of its own, no confirmation before a write. METHOD is GET, POST, PUT, PATCH or
DELETE, in any case. path is the part after ${API_PATH}, query string included, and starts
with one /. body is the JSON to send; - reads it from stdin. GET takes no body.
stdout is n8n's answer: pretty-printed when it is JSON, as received otherwise. The API key
never shows. A list answers one page: pass ?cursor= with its nextCursor for the next one.`,
    exitCodes: [
      [EXIT_OK, 'n8n answered with a success status'],
      [EXIT_USAGE, `Usage error, missing or invalid ${CONFIG_FILE}, unknown target or missing API key`],
      [EXIT_UNREACHABLE, 'The n8n instance cannot be reached, or does not answer in time'],
      [EXIT_API_KEY_REJECTED, 'The API key is rejected (401)'],
      [EXIT_API_CALL_FAILED, "n8n answered with another error status: its body is on stdout"],
    ],
  },
  allowPositionals: true,
  options: {},
  needs: ['targets', 'n8nApi', 'readStdin', 'isInteractive', 'progress'],
  allTargets: false,
  prepare: async (input, { readStdin, isInteractive }) => {
    const parsed = parseApiArguments(input.positionals);
    if (!parsed.ok) {
      return err(renderUsageProblem(parsed.error));
    }
    const { method, path, body } = parsed.value;
    switch (body.kind) {
    case 'none':
      return ok<ApiRequest>({ method, path });
    case 'given':
      return ok<ApiRequest>({ method, path, body: body.text });
    case 'stdin': {
      if (isInteractive) {
        return err(renderUsageProblem({ kind: 'stdin-is-terminal' }));
      }
      const text = checkJsonBody(await readStdin());
      return text.ok ? ok<ApiRequest>({ method, path, body: text.value }) : err(renderUsageProblem(text.error));
    }
    }
  },
  modes: {},
  default: async (request, { targets, n8nApi, progress }): Promise<ApiOutput> => {
    const [target] = targets.selected;
    if (target === undefined) {
      throw new Error('lift api runs on one target, and the targets need selected none');
    }
    const outcome = await callApi(target, n8nApi(target.connection, { timeoutMs: API_CALL_TIMEOUT_MS }), request, progress);
    return { target, outcome };
  },
  render: renderApiCall,
});
