import { describe, expect, test } from 'vitest';

import { n8nVersionOf, workflowLink } from '#src/core/n8n/n8n-api';

describe('workflowLink', () => {
  test('Should keep the path prefix of the target url when n8n is served under a path', () => {
    const link = workflowLink('https://example.com/n8n', 'w1');

    expect(link).toBe('https://example.com/n8n/workflow/w1');
  });
});

describe('n8nVersionOf', () => {
  test.each([
    ['is plain', 'x-n8n-version: 2.50.20', '2.50.20'],
    ['is quoted', "x-n8n-version: '3.4.4'", '3.4.4'],
    ['is a pre-release', 'x-n8n-version: 2.51.0-exp.1', '2.51.0-exp.1'],
    ['is not a version', 'x-n8n-version: ../../other', undefined],
    ['is missing', 'version: 1.1.1', undefined],
  ])('Should read the n8n version of the spec when it %s', (_case, line, version) => {
    expect(n8nVersionOf(`info:\n  title: n8n Public API\n  ${line}\npaths: {}\n`)).toBe(version);
  });
});
