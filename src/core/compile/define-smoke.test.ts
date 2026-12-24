import { describe, expect, test } from 'vitest';
import { defineSmoke } from '#src/core/compile/define-smoke';

describe('defineSmoke', () => {
  test('Should return the smoke test unchanged when it is valid', () => {
    const smoke = { trigger: 'Start', input: [{}], mocks: { 'Get orders': [{ id: 1 }] }, expected: { Format: [{ text: 'Order 1' }] } };

    const result = defineSmoke(smoke);

    expect(result).toBe(smoke);
  });

});
