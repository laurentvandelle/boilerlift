import { stripTypeScriptTypes } from 'node:module';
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

/** A function from its TypeScript source, with the gaps Node.js leaves where it strips the types. */
function fromTypeScript(source: string): AllItemsFunction {
  return fromSource(stripTypeScriptTypes(source));
}

/** The text code() writes for the function itself, before the call. */
function writtenFunction(parameters: CodeParameters): string {
  return parameters.jsCode.slice(0, parameters.jsCode.lastIndexOf('\n\nreturn '));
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

type EdgeCase = { name: string; source: string; written: string };

/** The items every edge case runs on. */
const EDGE_ITEMS: Item[] = [{ json: { text: 'a   b', count: 8 } }, { json: { text: 'a b', count: 3 } }];

/** An edge case from the lines of its body: what the author writes, and what code() writes when it differs. */
function edgeCase(name: string, body: string[], writtenBody: string[] = body): EdgeCase {
  return {
    name,
    source: ['function edge({ $input }: AllItemsContext): Item[] {', ...body, '}'].join('\n'),
    written: ['function edge({ $input }) {', ...writtenBody, '}'].join('\n'),
  };
}

const EDGE_CASES: EdgeCase[] = [
  edgeCase('quoted strings', [`  return [{ json: { a: 'x   "  )', b: "y   '  ;" } }];`]),
  edgeCase('escaped quotes and backslashes', [`  return [{ json: { a: 'it\\'s   )', b: "\\"   ;", c: '\\\\' } }];`]),
  edgeCase('a line continuation in a string', ["  const a = 'x   \\", "      y   )';", '  return [{ json: { a } }];']),
  edgeCase('a comment opener in a string', ["  const url: string = 'https://n8n.io/*   x';", '  return [{ json: { url } }];'], [
    "  const url = 'https://n8n.io/*   x';",
    '  return [{ json: { url } }];',
  ]),
  edgeCase('a template literal over several lines', ['  const a = `x   )', '', '', '      y   ;   ', '  z`;', '  return [{ json: { a } }];']),
  edgeCase(
    'nested template literals',
    ['  const a = (n: number): string => `<   ${n > 1 ? `[   ${{ n }.n   as number}   ]` : `}   `}   >`;', '  return [{ json: { a: a(1), b: a(2) } }];'],
    ['  const a = (n) => `<   ${n > 1 ? `[   ${{ n }.n }   ]` : `}   `}   >`;', '  return [{ json: { a: a(1), b: a(2) } }];'],
  ),
  edgeCase('escapes in a template literal', ['  return [{ json: { a: `\\`   \\${   $   {   $`, b: `$${1}   )` } }];']),
  edgeCase('line comments', ["  // don't   touch `   (", '  return $input.all(); // x   )']),
  edgeCase('trailing spaces after a line comment', ['  // x   y   ', '  return $input.all();'], ['  // x   y', '  return $input.all();']),
  edgeCase('block comments', ["  /* don't   touch `   ( */", '  return $input.all(/* x   ) */);']),
  edgeCase('an indented block comment', ['  /**', '   * x   y   ', '        z', '   */', '  return $input.all();']),
  edgeCase('a regular expression with a class and an escaped slash', [
    "  return $input.all().filter((item) => /[/\\]]?a   b|\\/   '/.test(String(item.json.text)));",
  ]),
  edgeCase('a regular expression after a keyword', [
    '  const has = (text: unknown): boolean => { return /a   b/.test(String(text)); };',
    '  return $input.all().filter((item) => has(item.json.text));',
  ], [
    '  const has = (text) => { return /a   b/.test(String(text)); };',
    '  return $input.all().filter((item) => has(item.json.text));',
  ]),
  edgeCase('divisions', [
    "  const half = (n: number): string => (n) / 2 + 'a/b   c';",
    "  const list: number[] = [8]; const n = list[0]! / 2 / 2; const s = 'a/b   c';",
    '  return [{ json: { a: half(4), n, s } }];',
  ], [
    "  const half = (n) => (n) / 2 + 'a/b   c';",
    "  const list = [8]; const n = list[0] / 2 / 2; const s = 'a/b   c';",
    '  return [{ json: { a: half(4), n, s } }];',
  ]),
  edgeCase('removed type annotations', [
    '  type Row = { count: number };',
    '  const rows = $input.all() as unknown as { json: Row }[];',
    '  const max: number | undefined = Math.max(...rows.map((row: { json: Row }): number => row.json.count!));',
    '  const total = rows.reduce<number>((sum: number, row): number => sum + row.json.count, 0) satisfies number;',
    '  return [{ json: { max, total } as Record<string, unknown> }];',
  ], [
    '',
    '  const rows = $input.all();',
    '  const max = Math.max(...rows.map((row) => row.json.count ));',
    '  const total = rows.reduce((sum, row) => sum + row.json.count, 0);',
    '  return [{ json: { max, total } }];',
  ]),
  edgeCase('a gap before a spread', ['  const all: Item[] = [   ...$input.all()];', '  return all;'], [
    '  const all = [ ...$input.all()];',
    '  return all;',
  ]),
  edgeCase('several blank lines', ['  const a = 1;', '', '   ', '', '  return [{ json: { a } }];'], [
    '  const a = 1;',
    '',
    '  return [{ json: { a } }];',
  ]),
  edgeCase('a tab gap', ['  const a =\t\t1\t\t;', '  return [{ json: { a } }];'], ['  const a = 1;', '  return [{ json: { a } }];']),
  edgeCase('decimal numbers before a member', ['  return [{ json: { a: 1.5   .toFixed(2), b: 0x1f   .toString(), c: 1e3   .toFixed(1) } }];'], [
    '  return [{ json: { a: 1.5.toFixed(2), b: 0x1f.toString(), c: 1e3.toFixed(1) } }];',
  ]),
  edgeCase('a regular expression after the parenthesis of an if, a while or a for', [
    '  const found: string[] = [];',
    '  for (const { json } of $input.all()) {',
    "    if (json.count) /a   b/.test(String(json.text)) && found.push('if' + json.count);",
    "    for (const n of [1]) /a   b/.test(String(json.text)) && found.push('for' + n + json.count);",
    "    let n = 0; while (n++ < 1) /a   b/.test(String(json.text)) && found.push('while' + json.count);",
    '  }',
    '  return [{ json: { found } }];',
  ], [
    '  const found = [];',
    '  for (const { json } of $input.all()) {',
    "    if (json.count) /a   b/.test(String(json.text)) && found.push('if' + json.count);",
    "    for (const n of [1]) /a   b/.test(String(json.text)) && found.push('for' + n + json.count);",
    "    let n = 0; while (n++ < 1) /a   b/.test(String(json.text)) && found.push('while' + json.count);",
    '  }',
    '  return [{ json: { found } }];',
  ]),
  edgeCase('a regular expression after else or do', [
    '  let hit; const text = String($input.all()[0].json.text);',
    '  if (!text) hit = 0; else /a   b/.test(text) && (hit = 1);',
    '  let done; let n = 0; do /a   b/.test(text) && (done = 1); while (n++ < 1);',
    '  return [{ json: { hit, done } }];',
  ]),
  edgeCase('a regular expression on the line after a continue', [
    '  const found = [];',
    '  for (const { json } of $input.all()) {',
    '    if (json.count === 3) continue',
    '    /a   b/.test(json.text) && found.push(json.count)',
    '  }',
    '  return [{ json: { found } }];',
  ]),
  edgeCase('a regular expression after a comment', [
    '  const a = /* text */ /a   b/.source;',
    '  const b = // text',
    '    /a   b/.source;',
    '  return [{ json: { a, b } }];',
  ]),
  edgeCase('a regular expression after a spread or a division', [
    "  const a = [.../a   b/.exec('a   b')];",
    "  const b = 8 / /a   b/.exec('a   b').length;",
    '  return [{ json: { a, b } }];',
  ]),
  edgeCase('a division after ++ or --', [
    "  let i = 8; const a = i++ / 2; const s = 'a/b   c';",
    "  const b = i-- / 2; const t = 'a/b   c';",
    '  return [{ json: { a, s, b, t } }];',
  ]),
  edgeCase('a division after a name that ends or reads like a keyword', [
    "  const o = { return: 8, if: (n) => n }; const a = o.return / 2; const s = 'a/b   c';",
    "  const b = o?.return / 2; const t = 'a/b   c';",
    "  const c = o.if(8) / 2; const u = 'a/b   c';",
    "  const éof = 8; const d = éof / 2; const v = 'a/b   c';",
    '  return [{ json: { a, s, b, t, c, u, d, v } }];',
  ]),
  edgeCase('a division after a comment that ends like an operator', [
    '  const a = 8 // half =',
    "    / 2; const s = 'a/b   c';",
    '  return [{ json: { a, s } }];',
  ]),
  edgeCase('a whole number before a member', ['  return [{ json: { a: 1   .toFixed(2), b: [...1_0   .toString()], c: (8 as number).toFixed(1) } }];'], [
    '  return [{ json: { a: 1 .toFixed(2), b: [...1_0 .toString()], c: (8).toFixed(1) } }];',
  ]),
  edgeCase('a block comment that starts with a slash', ["  /*/ don't   touch */ const a = 'x   y';", '  return [{ json: { a } }];']),
  {
    name: 'an indented declaration',
    source: '  function edge({ $input }: AllItemsContext): Item[] {\n    if ($input) {\n      return $input.all();\n    }\n    return [];\n  }'.trimStart(),
    written: 'function edge({ $input }) {\n  if ($input) {\n    return $input.all();\n  }\n  return [];\n}',
  },
  {
    name: 'a template literal in an indented declaration',
    source: 'function edge(_context: AllItemsContext): Item[] {\n    const a = `x\n    y`;\n    return [{ json: { a } }];\n  }',
    written: 'function edge(_context) {\n  const a = `x\n    y`;\n  return [{ json: { a } }];\n}',
  },
  {
    name: 'a tab-indented declaration',
    source: 'function edge({ $input }: AllItemsContext): Item[] {\n\t\treturn $input.all();\n\t}',
    written: 'function edge({ $input }) {\n\t\treturn $input.all();\n\t}',
  },
  {
    name: 'CRLF line endings',
    source: 'function edge({ $input }) {\r\n  const a = 1   \r\n\r\n\r\n\r\n  return $input.all();\r\n}',
    written: 'function edge({ $input }) {\r\n  const a = 1 \r\n\r\n\r\n\r\n  return $input.all();\r\n}',
  },
  {
    name: 'a regular expression after the parenthesis of a for await',
    source: "async function edge() {\n  const a = [];\n  for await (const text of ['a   b']) /a   b/.test(text) && a.push(text);\n  return [{ json: { a } }];\n}",
    written: "async function edge() {\n  const a = [];\n  for await (const text of ['a   b']) /a   b/.test(text) && a.push(text);\n  return [{ json: { a } }];\n}",
  },
  {
    name: 'an async function',
    source: 'async function edge({ $input }: AllItemsContext): Promise<Item[]> {\n  const items: Item[] = await Promise.resolve($input.all());\n  return items;\n}',
    written: 'async function edge({ $input }) {\n  const items = await Promise.resolve($input.all());\n  return items;\n}',
  },
];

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

  test.each(EDGE_CASES)('Should write only the clean source when the function holds $name', ({ source, written }) => {
    const fn = fromTypeScript(source);

    const parameters = code(fn);

    expect(writtenFunction(parameters)).toBe(written);
  });

  test.each(EDGE_CASES)('Should return the items of the original function when it holds $name', async ({ source }) => {
    const fn = fromTypeScript(source);
    const original: unknown = await Reflect.apply(fn, undefined, [allItemsGlobals(EDGE_ITEMS)]);

    const result = await runInN8n(code(fn), allItemsGlobals(EDGE_ITEMS));

    expect(result).toEqual(original);
  });

  test('Should write the exact parameters when it converts the hello workflow of the project template', () => {
    const sayHello = fromTypeScript(
      [
        'function sayHello({ $input }: AllItemsContext): Item[] {',
        "  return $input.all().map((item) => ({ json: { ...item.json, message: 'Hello from Boilerlift' } }));",
        '}',
      ].join('\n'),
    );

    const parameters = code(sayHello);

    expect(parameters).toEqual({
      mode: 'runOnceForAllItems',
      jsCode: [
        'function sayHello({ $input }) {',
        "  return $input.all().map((item) => ({ json: { ...item.json, message: 'Hello from Boilerlift' } }));",
        '}',
        '',
        'return sayHello({ $input, $, $now, $today, DateTime });',
        '',
      ].join('\n'),
    });
  });

  test('Should await the output item when an async function runs once for each item', async () => {
    async function tagLater({ $json }: EachItemContext): Promise<Item> {
      return { json: await Promise.resolve({ ...$json, tagged: true }) };
    }
    const parameters = code(tagLater, { mode: 'each' });

    const result = await runInN8n(parameters, eachItemGlobals({ json: { id: 1 } }));

    expect(result).toEqual({ json: { id: 1, tagged: true } });
  });

  test('Should require every module when modules names several and the mode is each', () => {
    function sign({ $json, hash, clock }: EachItemContext & { hash: (text: string) => string; clock: { now(): number } }): Item {
      return { json: { sign: hash(String($json.id)), at: clock.now() } };
    }
    const parameters = code(sign, { mode: 'each', modules: { hash: '@scope/hash', clock: 'node:clock' } });

    const result = runInN8n(parameters, eachItemGlobals({ json: { id: 1 } }), {
      '@scope/hash': (text: string) => `#${text}`,
      'node:clock': { now: () => 42 },
    });

    expect(result).toEqual({ json: { sign: '#1', at: 42 } });
  });

  test('Should write one require line per module then the call when modules names several', () => {
    function pair({ $json }: EachItemContext & { a: unknown; b: unknown }): Item {
      return { json: $json };
    }

    const parameters = code(pair, { mode: 'each', modules: { a: 'module-a', b: 'module-b' } });

    expect(parameters.jsCode).toContain(
      [
        '}',
        '',
        "const a = require('module-a');",
        "const b = require('module-b');",
        '',
        'return pair({ $input, $json, $, $now, $today, DateTime, a, b });',
        '',
      ].join('\n'),
    );
  });

  test('Should throw when the value is not a function', () => {
    const convert = (): unknown => Reflect.apply(code, undefined, ['sayHello']);

    expect(convert).toThrow(new Error('code(): expected a named function declaration, got string.'));
  });

  test.each([
    ['is not an identifier', 'my-key'],
    ['is the name of the function', 'edge'],
  ])('Should throw when a module key %s', (_kind, key) => {
    const fn = fromSource('function edge() { return []; }');

    const convert = (): unknown => Reflect.apply(code, undefined, [fn, { modules: { [key]: 'crypto' } }]);

    expect(convert).toThrow(new Error(`code(edge): the module key "${key}" must be a free identifier of the context.`));
  });

  test('Should throw when the module key is $json and the mode is each', () => {
    const convert = (): unknown => Reflect.apply(code, undefined, [tagOne, { mode: 'each', modules: { $json: 'crypto' } }]);

    expect(convert).toThrow(new Error('code(tagOne): the module key "$json" must be a free identifier of the context.'));
  });

  test('Should throw when a module is not a string', () => {
    const convert = (): unknown => Reflect.apply(code, undefined, [tagAll, { modules: { crypto: 1 } }]);

    expect(convert).toThrow(new Error('code(tagAll): the module of "crypto" must be a module name, such as \'crypto\'.'));
  });

  test.each([
    ['an arrow function', '() => []', 'anonymous'],
    ['an anonymous function', 'function () { return []; }', 'anonymous'],
    ['a generator', 'function* items() {}', 'items'],
    ['a method', '({ run() { return []; } }).run', 'run'],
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
