import { describe, expectTypeOf, test } from 'vitest';
import { defineSmoke } from '#src/core/compile/define-smoke';

describe('defineSmoke', () => {
  test('Should type the context of after from what before returns when nothing is annotated', () => {
    defineSmoke({
      trigger: 'Start',
      expected: {},
      before: () => Promise.resolve({ input: [{ id: 1 }], context: { orderId: 'o-1', count: 2 } }),
      after: ({ context, outcome, nodes }) => {
        expectTypeOf(context).toEqualTypeOf<{ orderId: string; count: number }>();
        expectTypeOf(outcome).toEqualTypeOf<'passed' | 'failed' | 'timed-out'>();
        expectTypeOf(nodes).toEqualTypeOf<Record<string, { input: Readonly<Record<string, unknown>>[]; output: Readonly<Record<string, unknown>>[] }>>();
      },
    });
  });

  test('Should type the context of after as undefined when there is no before', () => {
    defineSmoke({
      trigger: 'Start',
      input: [{}],
      expected: {},
      after: ({ context }) => {
        expectTypeOf(context).toEqualTypeOf<undefined>();
      },
    });
  });
});
