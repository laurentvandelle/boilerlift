import { describe, expect, test } from 'vitest';
import { expect as smokeExpect, isSmokeMatcher, matcherText, matches } from '#src/core/compile/smoke-matchers';

const UUID = '5f0c2a1e-9d3b-4c6a-8e7f-1a2b3c4d5e6f';

describe('matches', () => {
  test.each([
    ['expect.anything()', smokeExpect.anything(), 'x', true],
    ['expect.anything()', smokeExpect.anything(), 0, true],
    ['expect.anything()', smokeExpect.anything(), null, false],
    ['expect.anything()', smokeExpect.anything(), undefined, false],
    ['expect.any(String)', smokeExpect.any(String), 'x', true],
    ['expect.any(String)', smokeExpect.any(String), 1, false],
    ['expect.any(Number)', smokeExpect.any(Number), 1, true],
    ['expect.any(Number)', smokeExpect.any(Number), '1', false],
    ['expect.any(Boolean)', smokeExpect.any(Boolean), false, true],
    ['expect.any(Date)', smokeExpect.any(Date), '2026-12-18T09:00:00.000Z', true],
    ['expect.any(Date)', smokeExpect.any(Date), 'tomorrow', false],
    ['expect.any(Object)', smokeExpect.any(Object), { a: 1 }, true],
    ['expect.any(Object)', smokeExpect.any(Object), [1], false],
    ['expect.any(Array)', smokeExpect.any(Array), [1], true],
    ['expect.stringMatching', smokeExpect.stringMatching(/^[0-9a-f-]{36}$/), UUID, true],
    ['expect.stringMatching', smokeExpect.stringMatching(/^[0-9a-f-]{36}$/), 'not an id', false],
    ['expect.stringMatching', smokeExpect.stringMatching(/^HELLO/i), 'hello there', true],
    ['expect.stringContaining', smokeExpect.stringContaining('Hello'), 'Hello from prod', true],
    ['expect.stringContaining', smokeExpect.stringContaining('Hello'), 42, false],
  ])('Should match as Vitest does when %s meets %j', (_name, matcher, received, expected) => {
    const result = matches(matcher, received);

    expect(result).toBe(expected);
  });
});

describe('isSmokeMatcher', () => {
  test('Should take what a matcher returns as a matcher when it comes from expect', () => {
    const matcher = smokeExpect.stringContaining('Hello');

    expect(isSmokeMatcher(matcher)).toBe(true);
  });

  test('Should not take a plain object as a matcher when its kind is unknown', () => {
    const value = { boilerlift: 'matcher', kind: 'close-to' };

    expect(isSmokeMatcher(value)).toBe(false);
  });
});

describe('matcherText', () => {
  test('Should write a matcher as the smoke file does when it is shown in a mismatch', () => {
    const texts = [smokeExpect.anything(), smokeExpect.any(Date), smokeExpect.stringMatching(/^a+$/i), smokeExpect.stringContaining('Hello')].map(matcherText);

    expect(texts).toEqual(['expect.anything()', 'expect.any(Date)', 'expect.stringMatching(/^a+$/i)', 'expect.stringContaining("Hello")']);
  });
});
