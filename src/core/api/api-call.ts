import { Progress } from '#src/core/common/progress.model';
import { ApiCallOutcome } from '#src/core/api/api-call.model';
import { formatBody, redact } from '#src/core/api/api-call.rules';
import { Target } from '#src/core/config/config.model';
import { ApiRequest, N8nApi } from '#src/core/n8n/n8n.model';

/**
 * Sends one API call to the instance of `target`, as given, and says what it came to: the answer body, the rejected API
 * key (401), another error status, or no answer. The API key of the target is redacted from every text it returns.
 */
export async function callApi(target: Target, api: N8nApi, request: ApiRequest, progress: Progress): Promise<ApiCallOutcome> {
  const secret = target.connection.apiKey.value;
  const hide = (text: string): string => redact(text, secret);
  progress({ phase: 'call-api', target: target.name });
  const result = await api.request(request);
  if (result.ok) {
    const { call, status, body } = result.value;
    return { kind: 'answered', call: hide(call), status, body: hide(formatBody(body)) };
  }
  const failure = result.error;
  switch (failure.kind) {
  case 'unreachable':
    return { kind: 'unreachable', call: hide(failure.call), reason: hide(failure.reason) };
  case 'http-error': {
    const { call, status, body, message } = failure;
    return {
      kind: status === 401 ? 'key-rejected' : 'http-error',
      call: hide(call),
      status,
      body: hide(formatBody(body)),
      ...(message === undefined ? {} : { message: hide(message) }),
    };
  }
  }
}
