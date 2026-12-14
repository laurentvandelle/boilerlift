import { describe, expect, test } from 'vitest';

import { workflowLink } from '#src/core/n8n/n8n-api';

describe('workflowLink', () => {
  test('Should keep the path prefix of the target url when n8n is served under a path', () => {
    const link = workflowLink('https://example.com/n8n', 'w1');

    expect(link).toBe('https://example.com/n8n/workflow/w1');
  });
});
