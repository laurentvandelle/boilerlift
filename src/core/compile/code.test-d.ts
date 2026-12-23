import { describe, expectTypeOf, test } from 'vitest';
import { code } from '#src/core/compile/code';
import { AllItemsContext, CodeParameters, EachItemContext, Item } from '#src/core/compile/code.model';

declare function forAll(context: AllItemsContext): Item[];
declare function forAllAsync(context: AllItemsContext): Promise<Item[]>;
declare function forAllWithClock(context: AllItemsContext & { clock: { now(): number } }): Item[];
declare function forEach(context: EachItemContext): Item;
declare function forEachWithClock(context: EachItemContext & { clock: { now(): number } }): Item;

describe('code for all items', () => {
  test('Should return the Code node parameters when the function returns items', () => {
    expectTypeOf(code(forAll)).toEqualTypeOf<CodeParameters>();
  });

  test('Should accept the function when it returns a promise of items', () => {
    expectTypeOf(code(forAllAsync, { mode: 'all' })).toEqualTypeOf<CodeParameters>();
  });

  test('Should accept the modules when they name each key the context adds', () => {
    expectTypeOf(code(forAllWithClock, { modules: { clock: 'node:clock' } })).toEqualTypeOf<CodeParameters>();
  });

  test('Should reject the call when a module of the context is not named', () => {
    // @ts-expect-error -- the context adds clock, so modules is required.
    expectTypeOf(code(forAllWithClock)).toBeObject();
  });

  test('Should reject the function when it returns one item', () => {
    // @ts-expect-error -- a function that runs for all items returns a list.
    expectTypeOf(code((_context: AllItemsContext): Item => ({ json: {} }))).toBeObject();
  });
});

describe('code for each item', () => {
  test('Should return the Code node parameters when the mode is each', () => {
    expectTypeOf(code(forEach, { mode: 'each' })).toEqualTypeOf<CodeParameters>();
  });

  test('Should reject the function when the mode is left out', () => {
    // @ts-expect-error -- an EachItemContext function needs mode: 'each'.
    expectTypeOf(code(forEach)).toBeObject();
  });

  test('Should accept the modules when they name each key the item context adds', () => {
    expectTypeOf(code(forEachWithClock, { mode: 'each', modules: { clock: 'node:clock' } })).toEqualTypeOf<CodeParameters>();
  });

  test('Should reject the call when a module of the item context is not named', () => {
    // @ts-expect-error -- the context adds clock, so modules is required.
    expectTypeOf(code(forEachWithClock, { mode: 'each' })).toBeObject();
  });
});
