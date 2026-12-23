import { compileFunction, runInThisContext } from 'node:vm';
import { describe, expect, test } from 'vitest';
import { code } from '#src/core/compile/code';
import { AllItemsContext, CodeParameters, EachItemContext, Item } from '#src/core/compile/code.model';

type Globals = Record<string, unknown>;
type AllItemsFunction = (context: AllItemsContext) => Item[];

/** Runs the jsCode the way an n8n Code node does: as a function body, with the context as globals and require. */
function runInN8n(parameters: CodeParameters, globals: Globals, modules: Record<string, unknown> = {}): unknown {
  const body = compileFunction(parameters.jsCode, [...Object.keys(globals), 'require']);
  return Reflect.apply(body, undefined, [...Object.values(globals), (name: string): unknown => modules[name]]);
}

function isFunction(value: unknown): value is AllItemsFunction {
  return typeof value === 'function';
}

/** A function from its exact source text, as Node.js gives it once the types are stripped. */
function fromSource(source: string): AllItemsFunction {
  const fn: unknown = runInThisContext(`(${source})`);
  if (!isFunction(fn)) {
    throw new Error(`Not a function: ${source}`);
  }
  return fn;
}

function allItemsGlobals(items: Item[]): Globals {
  return { $input: { all: () => items }, $: undefined, $now: undefined, $today: undefined, DateTime: undefined };
}

function eachItemGlobals(item: Item): Globals {
  return { ...allItemsGlobals([item]), $input: { item }, $json: item.json };
}

function tagAll({ $input }: AllItemsContext): Item[] {
  return $input.all().map((item) => ({ json: { ...item.json, tagged: true } }));
}

function tagOne({ $json }: EachItemContext): Item {
  return { json: { ...$json, tagged: true } };
}

describe('code', () => {
  test('Should run the node once for all items when no mode is given', () => {
    const parameters = code(tagAll);

    expect(parameters.mode).toBe('runOnceForAllItems');
  });

  test('Should return the output items of the function when n8n runs the jsCode for all items', () => {
    const parameters = code(tagAll);

    const result = runInN8n(parameters, allItemsGlobals([{ json: { id: 1 } }, { json: { id: 2 } }]));

    expect(result).toEqual([{ json: { id: 1, tagged: true } }, { json: { id: 2, tagged: true } }]);
  });

  test('Should run the node once for each item when the mode is each', () => {
    const parameters = code(tagOne, { mode: 'each' });

    expect(parameters.mode).toBe('runOnceForEachItem');
  });

  test('Should return the output item of the function when n8n runs the jsCode for one item', () => {
    const parameters = code(tagOne, { mode: 'each' });

    const result = runInN8n(parameters, eachItemGlobals({ json: { id: 1 } }));

    expect(result).toEqual({ json: { id: 1, tagged: true } });
  });

  test('Should write the function then its call when it converts it', () => {
    const fn = fromSource('function first({ $input }) {\n  return [$input.first()];\n}');

    const parameters = code(fn);

    expect(parameters.jsCode).toBe(
      'function first({ $input }) {\n  return [$input.first()];\n}\n\nreturn first({ $input, $, $now, $today, DateTime });\n',
    );
  });

  test('Should require each module and pass it in the context when modules names it', () => {
    function withClock({ $input, clock }: AllItemsContext & { clock: { now(): number } }): Item[] {
      return $input.all().map((item) => ({ json: { ...item.json, at: clock.now() } }));
    }
    const parameters = code(withClock, { modules: { clock: 'node:clock' } });

    const result = runInN8n(parameters, allItemsGlobals([{ json: {} }]), { 'node:clock': { now: () => 42 } });

    expect(result).toEqual([{ json: { at: 42 } }]);
  });

  test('Should write the require line of a module when modules names it', () => {
    function withCrypto({ $input }: AllItemsContext & { crypto: unknown }): Item[] {
      return $input.all();
    }

    const parameters = code(withCrypto, { modules: { crypto: 'crypto' } });

    expect(parameters.jsCode).toContain("const crypto = require('crypto');");
  });

  test('Should remove the gaps of stripped types when it converts the function', () => {
    const fn = fromSource(
      ['function gaps({ $input }     )         {', '  const items = $input.all()          ;', '  return items;', '}'].join('\n'),
    );

    const parameters = code(fn);

    expect(parameters.jsCode).toContain(
      ['function gaps({ $input }) {', '  const items = $input.all();', '  return items;', '}'].join('\n'),
    );
  });

  test('Should keep the spaces inside strings, regular expressions and comments when it removes gaps', () => {
    const fn = fromSource(
      ['function spaces(_context)   {', "  return [{ json: { a: 'x   y', b: `x   ${1}   y`, c: /x   y/.source } }]; // x   y", '}'].join('\n'),
    );

    const parameters = code(fn);

    expect(parameters.jsCode).toContain("  return [{ json: { a: 'x   y', b: `x   ${1}   y`, c: /x   y/.source } }]; // x   y");
  });

  test('Should keep the spaces of a template literal when an object literal is nested in it', () => {
    const fn = fromSource('function nested(_context)   {\n  return [{ json: { a: `${{ b: { c: 1 } }.b.c}   end` } }];\n}');

    const parameters = code(fn);

    expect(parameters.jsCode).toContain('function nested(_context) {\n  return [{ json: { a: `${{ b: { c: 1 } }.b.c}   end` } }];\n}');
  });

  test.each([
    ['an arrow function', '() => []', 'anonymous'],
    ['an anonymous function', 'function () { return []; }', 'anonymous'],
    ['a class', 'class Tagger {}', 'Tagger'],
    ['a native function', 'Array.prototype.map', 'map'],
  ])('Should throw when the function is %s', (_kind, source, name) => {
    const fn = fromSource(source);

    const convert = (): CodeParameters => code(fn);

    expect(convert).toThrow(
      new Error(
        `code(${name}): only a named function declaration converts to a Code node ` +
          '(`export function name(context) {...}`): not an arrow function, an anonymous function, a class or a native function.',
      ),
    );
  });

  test('Should throw when a module key is a name of the context', () => {
    function withInput({ $input }: AllItemsContext): Item[] {
      return $input.all();
    }

    const convert = (): CodeParameters => code(withInput, { modules: { $input: 'crypto' } });

    expect(convert).toThrow(new Error('code(withInput): the module key "$input" must be a free identifier of the context.'));
  });

  test('Should throw when a module is not a module name', () => {
    function withCrypto({ $input }: AllItemsContext & { crypto: unknown }): Item[] {
      return $input.all();
    }

    const convert = (): CodeParameters => code(withCrypto, { modules: { crypto: "crypto'); steal('" } });

    expect(convert).toThrow(new Error('code(withCrypto): the module of "crypto" must be a module name, such as \'crypto\'.'));
  });
});
