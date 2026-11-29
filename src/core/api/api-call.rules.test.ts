import { describe, expect, test } from 'vitest';
import { formatBody, parseApiArguments, redact } from '#src/core/api/api-call.rules';

describe('parseApiArguments', () => {
  test('Should send the method in capitals when it is given in another case', () => {
    expect(parseApiArguments(['get', '/workflows'])).toEqual({ ok: true, value: { method: 'GET', path: '/workflows', body: { kind: 'none' } } });
  });

  test('Should keep the query string in the path when the path has one', () => {
    expect(parseApiArguments(['GET', '/workflows?limit=5&cursor=abc'])).toEqual({
      ok: true,
      value: { method: 'GET', path: '/workflows?limit=5&cursor=abc', body: { kind: 'none' } },
    });
  });

  test('Should keep the body as given when it is valid JSON', () => {
    expect(parseApiArguments(['patch', '/workflows/abc', '{ "name": "A" }'])).toEqual({
      ok: true,
      value: { method: 'PATCH', path: '/workflows/abc', body: { kind: 'given', text: '{ "name": "A" }' } },
    });
  });

  test('Should read the body from stdin when the body is -', () => {
    expect(parseApiArguments(['POST', '/tags', '-'])).toEqual({ ok: true, value: { method: 'POST', path: '/tags', body: { kind: 'stdin' } } });
  });

  test.each([['POST'], ['PUT'], ['PATCH'], ['DELETE']])('Should accept no body when the method is %s', (method) => {
    expect(parseApiArguments([method, '/workflows/abc'])).toEqual({ ok: true, value: { method, path: '/workflows/abc', body: { kind: 'none' } } });
  });

  test.each([[[]], [['GET']]])('Should report missing arguments when there are only %j', (positionals) => {
    expect(parseApiArguments(positionals)).toEqual({ ok: false, error: { kind: 'missing-arguments' } });
  });

  test('Should report the extra arguments when there are more than three', () => {
    expect(parseApiArguments(['POST', '/tags', '{"name":', '"x"}'])).toEqual({ ok: false, error: { kind: 'too-many-arguments', extra: ['"x"}'] } });
  });

  test('Should report an unknown method when the method is not in the list', () => {
    expect(parseApiArguments(['HEAD', '/workflows'])).toEqual({ ok: false, error: { kind: 'unknown-method', method: 'HEAD' } });
  });

  test.each([['workflows'], ['//evil.example.com/x'], ['']])('Should report an invalid path when the path is %j', (path) => {
    expect(parseApiArguments(['GET', path])).toEqual({ ok: false, error: { kind: 'invalid-path', path } });
  });

  test.each([['{}'], ['-']])('Should report a body with GET when GET gets the body %j', (body) => {
    expect(parseApiArguments(['GET', '/workflows', body])).toEqual({ ok: false, error: { kind: 'body-with-get' } });
  });

  test('Should report invalid JSON when the body does not parse', () => {
    expect(parseApiArguments(['POST', '/tags', '{name: x}'])).toMatchObject({ ok: false, error: { kind: 'invalid-json' } });
  });
});

describe('formatBody', () => {
  test('Should pretty-print the body when it is JSON', () => {
    expect(formatBody('{"data":[{"id":"a"}],"nextCursor":null}')).toBe('{\n  "data": [\n    {\n      "id": "a"\n    }\n  ],\n  "nextCursor": null\n}\n');
  });

  test('Should keep the body as received when it is not JSON', () => {
    expect(formatBody('<html>ok</html>')).toBe('<html>ok</html>');
  });

  test('Should print nothing when the body is empty', () => {
    expect(formatBody('')).toBe('');
  });
});

describe('redact', () => {
  test('Should replace every occurrence of the secret when the text holds it', () => {
    expect(redact('key s3cr3t, again s3cr3t', 's3cr3t')).toBe('key ••••, again ••••');
  });

  test('Should replace the secret escaped in a JSON string when it has characters JSON escapes', () => {
    expect(redact('{"key":"a\\"b"}', 'a"b')).toBe('{"key":"••••"}');
  });
});
