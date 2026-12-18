import { SmokeAnyType, SmokeMatcher } from '#src/core/compile/smoke.model';
import { isRecord } from '#src/core/common/is-record';

/** The constructors `expect.any()` takes. */
type AnyConstructor = StringConstructor | NumberConstructor | BooleanConstructor | DateConstructor | ObjectConstructor | ArrayConstructor;

const ANY_TYPES = new Map<AnyConstructor, SmokeAnyType>([
  [String, 'String'],
  [Number, 'Number'],
  [Boolean, 'Boolean'],
  [Date, 'Date'],
  [Object, 'Object'],
  [Array, 'Array'],
]);

/**
 * The matchers of a smoke file, named as in Vitest: put one in an expected item in place of a value the smoke test
 * cannot know, such as a random id or the time of the run.
 *
 * ```ts
 * import { defineSmoke, expect } from 'boilerlift';
 * expected: { Hello: [{ id: expect.stringMatching(/^[0-9a-f-]{36}$/), at: expect.any(Date), user: expect.anything() }] },
 * ```
 */
export const expect = {
  /** Any value but `null` or a missing field. */
  anything(): SmokeMatcher {
    return { boilerlift: 'matcher', kind: 'anything' };
  },
  /**
   * A value of `type`: `String`, `Number`, `Boolean`, `Object` (not a list) or `Array`. `Date` is a text a date parses
   * from, since n8n output is JSON.
   */
  any(type: AnyConstructor): SmokeMatcher {
    const name = ANY_TYPES.get(type);
    if (name === undefined) {
      throw new Error('expect.any() takes String, Number, Boolean, Date, Object or Array.');
    }
    return { boilerlift: 'matcher', kind: 'any', type: name };
  },
  /** A text that `pattern` matches. */
  stringMatching(pattern: RegExp): SmokeMatcher {
    return { boilerlift: 'matcher', kind: 'string-matching', source: pattern.source, flags: pattern.flags };
  },
  /** A text that holds `text`. */
  stringContaining(text: string): SmokeMatcher {
    return { boilerlift: 'matcher', kind: 'string-containing', text };
  },
};

/** True when `value` is what one of the `expect` matchers returns. */
export function isSmokeMatcher(value: unknown): value is SmokeMatcher {
  if (!isRecord(value) || value.boilerlift !== 'matcher') {
    return false;
  }
  switch (value.kind) {
  case 'anything':
    return true;
  case 'any':
    return typeof value.type === 'string' && [...ANY_TYPES.values()].some((type) => type === value.type);
  case 'string-matching':
    return typeof value.source === 'string' && typeof value.flags === 'string';
  case 'string-containing':
    return typeof value.text === 'string';
  default:
    return false;
  }
}

/** True when `received` matches `matcher`. */
export function matches(matcher: SmokeMatcher, received: unknown): boolean {
  switch (matcher.kind) {
  case 'anything':
    return received !== undefined && received !== null;
  case 'any':
    return isOfType(matcher.type, received);
  case 'string-matching':
    return typeof received === 'string' && new RegExp(matcher.source, matcher.flags).test(received);
  case 'string-containing':
    return typeof received === 'string' && received.includes(matcher.text);
  }
}

function isOfType(type: SmokeAnyType, received: unknown): boolean {
  switch (type) {
  case 'String':
    return typeof received === 'string';
  case 'Number':
    return typeof received === 'number';
  case 'Boolean':
    return typeof received === 'boolean';
  case 'Date':
    return typeof received === 'string' && !Number.isNaN(Date.parse(received));
  case 'Object':
    return isRecord(received);
  case 'Array':
    return Array.isArray(received);
  }
}

/** The matcher as the smoke file writes it: `expect.any(String)`. */
export function matcherText(matcher: SmokeMatcher): string {
  switch (matcher.kind) {
  case 'anything':
    return 'expect.anything()';
  case 'any':
    return `expect.any(${matcher.type})`;
  case 'string-matching':
    return `expect.stringMatching(/${matcher.source}/${matcher.flags})`;
  case 'string-containing':
    return `expect.stringContaining(${JSON.stringify(matcher.text)})`;
  }
}
