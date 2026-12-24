import { describe, expect, test } from 'vitest';
import { fakeProgress } from '#src/core/common/progress.fake';
import { callApi } from '#src/core/api/api-call';
import { fakeConnectedTarget, fakeN8n, fakeN8nWorkflow, httpError, unreachable } from '#src/core/n8n/n8n.fake';

/** The API key of `fakeConnectedTarget`. */
const SECRET = 'secret';

describe('callApi', () => {
  test('Should return the answer body pretty-printed when n8n answers with JSON', async () => {
    const n8n = fakeN8n({ workflows: [fakeN8nWorkflow({ stableName: 'crm', name: 'CRM', nodes: [], connections: {}, settings: {} }, { id: 'abc' })] });

    const outcome = await callApi(fakeConnectedTarget('dev', n8n.client), n8n.api, { method: 'GET', path: '/workflows/abc' }, fakeProgress().progress);

    expect(outcome).toMatchObject({ kind: 'answered', call: 'GET /api/v1/workflows/abc', status: 200 });
    expect(outcome.kind === 'answered' ? outcome.body : '').toContain('\n  "id": "abc",\n');
  });

  test('Should send the body as given when the call has one', async () => {
    const n8n = fakeN8n();

    const outcome = await callApi(fakeConnectedTarget('dev', n8n.client), n8n.api, { method: 'POST', path: '/tags', body: '{"name":"billing"}' }, fakeProgress().progress);

    expect(outcome).toEqual(expect.objectContaining({ kind: 'answered', status: 200 }));
    expect(n8n.tags.map((tag) => tag.name)).toEqual(['billing']);
  });

  test('Should report the key rejected when n8n answers 401', async () => {
    const n8n = fakeN8n({ failures: [httpError('GET /api/v1/tags', 401, 'unauthorized')] });

    const outcome = await callApi(fakeConnectedTarget('dev', n8n.client), n8n.api, { method: 'GET', path: '/tags' }, fakeProgress().progress);

    expect(outcome).toEqual({ kind: 'key-rejected', call: 'GET /api/v1/tags', status: 401, body: '{\n  "message": "unauthorized"\n}\n', message: 'unauthorized' });
  });

  test('Should report an http-error with its body when n8n answers 403', async () => {
    const n8n = fakeN8n({ failures: [httpError('GET /api/v1/credentials', 403, 'Forbidden')] });

    const outcome = await callApi(fakeConnectedTarget('dev', n8n.client), n8n.api, { method: 'GET', path: '/credentials' }, fakeProgress().progress);

    expect(outcome).toEqual({ kind: 'http-error', call: 'GET /api/v1/credentials', status: 403, body: '{\n  "message": "Forbidden"\n}\n', message: 'Forbidden' });
  });

  test('Should redact the API key from the body and the message when n8n echoes it back', async () => {
    const n8n = fakeN8n({ failures: [httpError('GET /api/v1/tags', 400, `bad key ${SECRET}`)] });

    const outcome = await callApi(fakeConnectedTarget('dev', n8n.client), n8n.api, { method: 'GET', path: '/tags' }, fakeProgress().progress);

    expect(JSON.stringify(outcome)).not.toContain(SECRET);
    expect(outcome).toEqual(expect.objectContaining({ body: '{\n  "message": "bad key ••••"\n}\n', message: 'bad key ••••' }));
  });

  test('Should redact the API key from the reason when the instance cannot be reached', async () => {
    const n8n = fakeN8n({ failures: [unreachable('GET /api/v1/tags', `refused for ${SECRET}`)] });

    const outcome = await callApi(fakeConnectedTarget('dev', n8n.client), n8n.api, { method: 'GET', path: '/tags' }, fakeProgress().progress);

    expect(outcome).toEqual({ kind: 'unreachable', call: 'GET /api/v1/tags', reason: 'refused for ••••' });
  });
});
