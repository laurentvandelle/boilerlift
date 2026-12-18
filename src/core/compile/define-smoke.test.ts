import { describe, expect, test } from 'vitest';
import { defineSmoke, isPresentMarker, present } from '#src/core/compile/define-smoke';

describe('defineSmoke', () => {
  test('Should return the smoke test unchanged when it is valid', () => {
    const smoke = { trigger: 'Start', input: [{}], samples: { 'Get orders': [{ id: 1 }] }, expected: { Format: [{ text: 'Order 1' }] } };

    const result = defineSmoke(smoke);

    expect(result).toBe(smoke);
  });

  test('Should mark a field as present when present() is called', () => {
    const marker = present();

    expect(isPresentMarker(marker)).toBe(true);
  });

  test('Should not take a plain object as a present() marker when it has other keys', () => {
    const value = { boilerlift: 'present', id: 1 };

    expect(isPresentMarker(value)).toBe(false);
  });
});
