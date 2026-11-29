import { describe, expect, test } from 'vitest';
import { ConnectionConfig } from '#src/core/config/config.model';
import { createN8nApi } from '#src/services/n8n/n8n-api-client';

const CONFIG: ConnectionConfig = {
  url: { value: 'https://n8n.example.com/n8n', source: 'boilerlift.config.ts' },
  apiKey: { value: 'secret', source: 'boilerlift.config.ts' },
};

interface Call {
  url: string;
  init: RequestInit | undefined;
}

function answering(body: string, status = 200): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    calls.push({ url: input instanceof Request ? input.url : input.toString(), init });
    return Promise.resolve(new Response(body, { status }));
  };
  return { fetch, calls };
}

describe('createN8nApi', () => {
  test('Should call the path under /api/v1 with the API key when it sends a GET', async () => {
    const { fetch, calls } = answering('{"data":[]}');

    const result = await createN8nApi({ config: CONFIG, fetch }).request({ method: 'GET', path: '/workflows?limit=5' });

    expect(result).toEqual({ ok: true, value: { call: 'GET /n8n/api/v1/workflows', status: 200, body: '{"data":[]}' } });
    expect(calls[0]?.url).toBe('https://n8n.example.com/n8n/api/v1/workflows?limit=5');
    expect(calls[0]?.init?.headers).toEqual({ accept: 'application/json', 'X-N8N-API-KEY': 'secret' });
    expect(calls[0]?.init?.body).toBeUndefined();
  });

  test.each([['POST'], ['PUT'], ['PATCH'], ['DELETE']] as const)('Should send the body as given as JSON when a %s has one', async (method) => {
    const { fetch, calls } = answering('');

    await createN8nApi({ config: CONFIG, fetch }).request({ method, path: '/tags/t1', body: '{ "name" : "x" }' });

    expect(calls[0]?.init?.method).toBe(method);
    expect(calls[0]?.init?.body).toBe('{ "name" : "x" }');
    expect(calls[0]?.init?.headers).toEqual({ accept: 'application/json', 'X-N8N-API-KEY': 'secret', 'content-type': 'application/json' });
  });

  test('Should keep a body that is not JSON when a success answer has one', async () => {
    const { fetch } = answering('openapi: 3.0.0');

    const result = await createN8nApi({ config: CONFIG, fetch }).request({ method: 'GET', path: '/openapi.yml' });

    expect(result).toEqual({ ok: true, value: { call: 'GET /n8n/api/v1/openapi.yml', status: 200, body: 'openapi: 3.0.0' } });
  });

  test('Should keep the body of the answer when n8n answers an error status', async () => {
    const { fetch } = answering('{"message":"Forbidden"}', 403);

    const result = await createN8nApi({ config: CONFIG, fetch }).request({ method: 'DELETE', path: '/workflows/abc' });

    expect(result).toEqual({
      ok: false,
      error: { kind: 'http-error', call: 'DELETE /n8n/api/v1/workflows/abc', status: 403, body: '{"message":"Forbidden"}', message: 'Forbidden' },
    });
  });

  test('Should report the instance unreachable when no answer comes before its timeout', async () => {
    const fetch = (_input: string | URL | Request, init?: RequestInit): Promise<Response> =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const reason: unknown = init.signal?.reason;
          reject(reason instanceof Error ? reason : new Error(String(reason)));
        });
      });

    const result = await createN8nApi({ config: CONFIG, fetch, timeoutMs: 5 }).request({ method: 'GET', path: '/tags' });

    expect(result).toEqual({ ok: false, error: { kind: 'unreachable', call: 'GET /n8n/api/v1/tags', reason: 'no answer after 0.005 s (timeout)' } });
  });
});
