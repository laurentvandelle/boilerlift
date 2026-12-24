import { describe, expect, test } from 'vitest';
import { createNativeNodeSource } from '#src/services/jsdelivr/jsdelivr-native-nodes';

const BASE = 'https://cdn.jsdelivr.net/npm/n8n-nodes-base';
const LANGCHAIN = 'https://cdn.jsdelivr.net/npm/@n8n/n8n-nodes-langchain';
const LIST = '/dist/types/nodes.json';
const SET = JSON.stringify([{ name: 'set', version: 1 }]);

/** A `fetch` that answers each url with what `answers` gives, and 404 for any other url. It records every request. */
function fakeFetch(answers: Record<string, () => Response | Promise<Response>>): { fetch: typeof fetch; calls: { url: string; init: RequestInit | undefined }[] } {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : input.toString();
    calls.push({ url, init });
    return (await answers[url]?.()) ?? new Response("Couldn't find the requested release version", { status: 404 });
  };
  return { fetch, calls };
}

/** Both lists published in 2.50.20: `base` is the body for n8n-nodes-base. */
function published(base: () => Response | Promise<Response>): ReturnType<typeof fakeFetch> {
  return fakeFetch({ [`${BASE}@2.50.20${LIST}`]: base, [`${LANGCHAIN}@2.50.20${LIST}`]: () => new Response(SET) });
}

describe('createNativeNodeSource', () => {
  test('Should read the list of both packages in the n8n version when it is published', async () => {
    const { fetch } = published(() => new Response(SET));

    const result = await createNativeNodeSource({ fetch }).listNativeNodes('2.50.20');

    expect(result).toEqual({
      ok: true,
      value: [
        { packageName: 'n8n-nodes-base', version: '2.50.20', nodes: [{ type: 'n8n-nodes-base.set', versions: [1] }] },
        { packageName: '@n8n/n8n-nodes-langchain', version: '2.50.20', nodes: [{ type: '@n8n/n8n-nodes-langchain.set', versions: [1] }] },
      ],
    });
  });

  test('Should send nothing but the package and the version when it reads a list', async () => {
    const { fetch, calls } = published(() => new Response(SET));

    await createNativeNodeSource({ fetch }).listNativeNodes('2.50.20');

    expect(calls.map(({ url, init }) => [url, init?.method, init?.headers, init?.body])).toEqual([
      [`${BASE}@2.50.20${LIST}`, 'GET', { accept: 'application/json' }, undefined],
      [`${LANGCHAIN}@2.50.20${LIST}`, 'GET', { accept: 'application/json' }, undefined],
    ]);
  });

  test('Should give every version of a node when it has several entries', async () => {
    const { fetch } = published(() => new Response(JSON.stringify([{ name: 'slack', version: [2, 2.1] }, { name: 'slack', version: 1 }])));

    const result = await createNativeNodeSource({ fetch }).listNativeNodes('2.50.20');

    expect(result).toMatchObject({ ok: true, value: [{ nodes: [{ type: 'n8n-nodes-base.slack', versions: [1, 2, 2.1] }] }, {}] });
  });

  test('Should read the newest patch of the same minor, for that package only, when the version is not published', async () => {
    const { fetch } = fakeFetch({
      [`${BASE}@2.50${LIST}`]: () => new Response(SET, { headers: { 'x-jsd-version': '2.50.18' } }),
      [`${LANGCHAIN}@2.50.20${LIST}`]: () => new Response(SET),
    });

    const result = await createNativeNodeSource({ fetch }).listNativeNodes('2.50.20');

    expect(result).toMatchObject({ ok: true, value: [{ version: '2.50.18' }, { version: '2.50.20' }] });
  });

  test('Should report the package not published when its minor has no version', async () => {
    const { fetch } = fakeFetch({});

    const result = await createNativeNodeSource({ fetch }).listNativeNodes('2.50.20');

    expect(result).toEqual({ ok: false, error: { kind: 'not-published', call: `GET ${BASE}@2.50${LIST}`, packageName: 'n8n-nodes-base', minor: '2.50' } });
  });

  test('Should report the HTTP error, without trying another version, when jsDelivr answers one', async () => {
    const { fetch, calls } = published(() => new Response('', { status: 503 }));

    const result = await createNativeNodeSource({ fetch }).listNativeNodes('2.50.20');

    expect(result).toEqual({ ok: false, error: { kind: 'http-error', call: `GET ${BASE}@2.50.20${LIST}`, status: 503 } });
    expect(calls).toHaveLength(2);
  });

  test('Should report jsDelivr unreachable when the connection is refused', async () => {
    const { fetch } = published(() => Promise.reject(new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) })));

    const result = await createNativeNodeSource({ fetch }).listNativeNodes('2.50.20');

    expect(result).toMatchObject({ ok: false, error: { kind: 'unreachable', reason: 'connection refused' } });
  });

  test('Should report jsDelivr unreachable when no answer comes before the timeout', async () => {
    const fetch = (_input: string | URL | Request, init?: RequestInit): Promise<Response> =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })));
      });

    const result = await createNativeNodeSource({ fetch, timeoutMs: 5 }).listNativeNodes('2.50.20');

    expect(result).toMatchObject({ ok: false, error: { kind: 'unreachable', reason: 'no answer after 0.005 s (timeout)' } });
  });

  test.each([
    ['is not JSON', '<html>'],
    ['is an empty list', '[]'],
    ['has a node without a name', '[{"version":1}]'],
    ['has a node without a version', '[{"name":"set"}]'],
    ['has a version that is not a number', '[{"name":"set","version":["1"]}]'],
  ])('Should reject the list when its body %s', async (_case, body) => {
    const { fetch } = published(() => new Response(body));

    const result = await createNativeNodeSource({ fetch }).listNativeNodes('2.50.20');

    expect(result).toMatchObject({ ok: false, error: { kind: 'invalid-response', status: 200 } });
  });

  test('Should download the lists once when the same n8n version is asked again', async () => {
    const { fetch, calls } = published(() => new Response(SET));
    const source = createNativeNodeSource({ fetch });

    await source.listNativeNodes('2.50.20');
    await source.listNativeNodes('2.50.20');

    expect(calls).toHaveLength(2);
  });

  test('Should not try again when the lists of the same n8n version failed', async () => {
    const { fetch, calls } = published(() => Promise.reject(new Error('down')));
    const source = createNativeNodeSource({ fetch });

    await source.listNativeNodes('2.50.20');
    await source.listNativeNodes('2.50.20');

    expect(calls).toHaveLength(2);
  });
});
