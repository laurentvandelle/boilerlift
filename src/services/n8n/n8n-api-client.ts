import { Result, err, ok } from '#src/core/common/result';
import { API_PATH } from '#src/core/n8n/n8n-api';
import { ApiCallAnswer, ApiCallFailure, N8nApi } from '#src/core/n8n/n8n.model';
import { createHttp, textBody } from '#src/services/http/http';
import { N8nClientOptions } from '#src/services/n8n/n8n-client.model';

/**
 * The `N8nApi` port over the HTTP transport of `services/http/`: one request to `<url>/api/v1<path>` with the API key
 * header, the body sent as given, and the answer kept as text. It knows no endpoint and parses no body.
 */
export function createN8nApi({ config, fetch, timeoutMs }: N8nClientOptions): N8nApi {
  const http = createHttp({ fetch, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
  const api = `${config.url.value}${API_PATH}`;
  const headers = { 'X-N8N-API-KEY': config.apiKey.value };
  const send = {
    GET: http.getRequest,
    POST: http.postRequest,
    PUT: http.putRequest,
    PATCH: http.patchRequest,
    DELETE: http.deleteRequest,
  } as const;

  return {
    request: async ({ method, path, body }): Promise<Result<ApiCallAnswer, ApiCallFailure>> => {
      const options = body === undefined
        ? { headers, response: textBody }
        : { headers, rawBody: { text: body, contentType: 'application/json' }, response: textBody };
      const result = await send[method](`${api}${path}`, options);
      if (result.ok) {
        return ok(result.value);
      }
      const failure = result.error;
      switch (failure.kind) {
      case 'unreachable':
      case 'http-error':
        return err(failure);
      case 'invalid-response':
        // textBody accepts every body, so the transport never rejects one here.
        return ok({ call: failure.call, status: failure.status, body: '' });
      }
    },
  };
}
