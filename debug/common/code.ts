// Copied from boilerlift-template (src/common/code.ts), so the debug workflows build their Code nodes as a new project does.
// code(): turns a named TypeScript function into the parameters of an n8n Code node.
// The function's source text, its types stripped by Node, becomes the node's jsCode, followed by a call to it with the
// Code node context. A workflow file spreads the result into the node: `parameters: { ...code(sayHello) }`.

/** The JSON of one item. */
export type Json = Record<string, unknown>;

/** One item passed between nodes. */
export type Item<T extends Json = Json> = { json: T; binary?: Record<string, unknown> };

/** A Luxon DateTime, as n8n gives it in `$now`, `$today` and `DateTime`: the methods a Code node uses most. */
export interface DateTime {
  toISO(): string | null;
  toISODate(): string | null;
  toFormat(format: string): string;
  toMillis(): number;
  plus(duration: Record<string, number>): DateTime;
  minus(duration: Record<string, number>): DateTime;
  startOf(unit: string): DateTime;
  endOf(unit: string): DateTime;
}

/** The Luxon DateTime class, as n8n gives it in `DateTime`. */
export interface DateTimeClass {
  now(): DateTime;
  fromISO(text: string): DateTime;
  fromMillis(milliseconds: number): DateTime;
}

/** The output of another node, as `$('Node name')` gives it. */
export interface NodeOutput {
  all(): Item[];
  first(): Item;
  last(): Item;
  item: Item;
}

/** What a Code node gives its function in both run modes. */
export interface SharedContext {
  $: (nodeName: string) => NodeOutput;
  $now: DateTime;
  $today: DateTime;
  DateTime: DateTimeClass;
}

/** The context of a Code node that runs once for all items (the default mode): it returns the output items. */
export interface AllItemsContext extends SharedContext {
  $input: { all(): Item[]; first(): Item; last(): Item };
}

/** The context of a Code node that runs once for each item (`mode: 'each'`): it returns that item's output item. */
export interface EachItemContext extends SharedContext {
  $input: { item: Item };
  $json: Json;
}

/** The parameters `code()` returns, spread into the Code node's `parameters`. */
export type CodeParameters = {
  mode: 'runOnceForAllItems' | 'runOnceForEachItem';
  jsCode: string;
};

type MaybePromise<T> = T | Promise<T>;

/** The keys a function's context adds to the base context: the modules it requires. */
type ModuleKeys<C, Base> = Exclude<keyof C, keyof Base>;

/** `modules` is required, and names every module, when the context adds keys; otherwise it is optional and empty. */
type ModulesOption<C, Base> = [ModuleKeys<C, Base>] extends [never]
  ? { modules?: Record<never, string> }
  : { modules: { [K in ModuleKeys<C, Base>]: string } };

type AllItemsOptions<C> = { mode?: 'all' } & ModulesOption<C, AllItemsContext>;
type EachItemOptions<C> = { mode: 'each' } & ModulesOption<C, EachItemContext>;

const CONTEXT_NAMES = {
  all: ['$input', '$', '$now', '$today', 'DateTime'],
  each: ['$input', '$json', '$', '$now', '$today', 'DateTime'],
} as const;

const N8N_MODES = { all: 'runOnceForAllItems', each: 'runOnceForEachItem' } as const;

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const MODULE_NAME = /^[@\w][\w./@:-]*$/;
const NAMED_FUNCTION = /^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/;
const NATIVE_CODE = /\{\s*\[native code\]\s*\}$/;

/**
 * The parameters of a Code node that runs `fn` once for each item. `fn` takes the item's context and returns its
 * output item. `modules` maps each context key the function adds to the module n8n requires for it.
 */
export function code<C extends EachItemContext>(
  fn: (context: C) => MaybePromise<Item>,
  options: EachItemOptions<C>,
): CodeParameters;
/**
 * The parameters of a Code node that runs `fn` once for all items (the default). `fn` takes the node's context and
 * returns the output items. `modules` maps each context key the function adds to the module n8n requires for it.
 */
export function code<C extends AllItemsContext>(
  fn: (context: C) => MaybePromise<Item[]>,
  ...options: [ModuleKeys<C, AllItemsContext>] extends [never] ? [options?: AllItemsOptions<C>] : [options: AllItemsOptions<C>]
): CodeParameters;
export function code(
  fn: (context: never) => unknown,
  options: { mode?: 'all' | 'each'; modules?: Record<string, string> } = {},
): CodeParameters {
  const mode = options.mode ?? 'all';
  const name = functionName(fn);
  const contextNames: string[] = [...CONTEXT_NAMES[mode]];
  const requires: string[] = [];
  for (const [key, moduleName] of Object.entries(options.modules ?? {})) {
    if (!IDENTIFIER.test(key) || contextNames.includes(key) || key === name) {
      throw new Error(`code(${name}): the module key "${key}" must be a free identifier of the context.`);
    }
    if (typeof moduleName !== 'string' || !MODULE_NAME.test(moduleName)) {
      throw new Error(`code(${name}): the module of "${key}" must be a module name, such as 'crypto'.`);
    }
    requires.push(`const ${key} = require('${moduleName}');\n`);
    contextNames.push(key);
  }
  const call = `return ${name}({ ${contextNames.join(', ')} });`;
  const jsCode = `${tidy(fn.toString())}\n\n${requires.length > 0 ? `${requires.join('')}\n` : ''}${call}\n`;
  return { mode: N8N_MODES[mode], jsCode };
}

/** The name of `fn`, when it is a named function declaration; otherwise a plain error, so the workflow fails to load. */
function functionName(fn: unknown): string {
  if (typeof fn !== 'function') {
    throw new Error(`code(): expected a named function declaration, got ${typeof fn}.`);
  }
  const source = Function.prototype.toString.call(fn);
  const match = NAMED_FUNCTION.exec(source);
  if (match?.[1] === undefined || NATIVE_CODE.test(source)) {
    throw new Error(
      `code(${fn.name || 'anonymous'}): only a named function declaration converts to a Code node ` +
        '(`export function name(context) {...}`): not an arrow function, an anonymous function, a class or a native function.',
    );
  }
  return match[1];
}

type State = 'code' | 'single' | 'double' | 'template' | 'line' | 'block' | 'regex';

const DROP_BEFORE = new Set([')', ',', ';', ']', '(', '.']);
const REGEX_AFTER = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
const REGEX_AFTER_WORD = /(?:^|[^\w$])(?:return|typeof|case|in|of|delete|void|throw|new|yield|await)$/;

/**
 * The source of a function as Node gives it, made to read well in n8n. Node strips types by blanking them, which leaves
 * gaps of spaces: a gap before `)`, `,`, `;`, `]`, `(`, `.` or the end of a line goes, any other gap becomes one space.
 * Blank runs of lines become one blank line, and the body is dedented to the closing brace. Strings, template
 * literals, comments and regular expressions are kept as they are.
 */
function tidy(source: string): string {
  const lastLine = source.slice(source.lastIndexOf('\n') + 1);
  const indent = lastLine.length - lastLine.trimStart().length;
  const templateBraces: number[] = [];
  let state: State = 'code';
  let inClass = false;
  let out = '';
  let i = 0;

  const lineSoFar = (): string => out.slice(out.lastIndexOf('\n') + 1);
  const lastSignificant = (): string => out.trimEnd().slice(-1);

  const newline = (): void => {
    out = out.replace(/[ \t]+$/, '');
    if (!out.endsWith('\n\n')) {
      out += '\n';
    }
    i += 1;
    let skipped = 0;
    while (skipped < indent && source[i] === ' ') {
      i += 1;
      skipped += 1;
    }
  };

  while (i < source.length) {
    const char = source[i] ?? '';
    const next = source[i + 1] ?? '';

    if (state === 'code') {
      if (char === '\n') {
        newline();
        continue;
      }
      if (char === ' ' || char === '\t') {
        let end = i;
        while (source[end] === ' ' || source[end] === '\t') {
          end += 1;
        }
        const length = end - i;
        const following = source[end] ?? '\n';
        if (lineSoFar().trim() === '' || length < 2) {
          out += source.slice(i, end);
        } else if (following === '\n' || (DROP_BEFORE.has(following) && !source.startsWith('...', end))) {
          // The gap of a stripped type before a closing token: nothing remains.
        } else {
          out += ' ';
        }
        i = end;
        continue;
      }
      if (char === "'" || char === '"') {
        state = char === "'" ? 'single' : 'double';
      } else if (char === '`') {
        state = 'template';
      } else if (char === '/' && next === '/') {
        state = 'line';
      } else if (char === '/' && next === '*') {
        state = 'block';
      } else if (char === '/' && (REGEX_AFTER.has(lastSignificant()) || REGEX_AFTER_WORD.test(out.trimEnd()))) {
        state = 'regex';
        inClass = false;
      } else if (char === '{' && templateBraces.length > 0) {
        templateBraces[templateBraces.length - 1] += 1;
      } else if (char === '}' && templateBraces.length > 0) {
        if (templateBraces[templateBraces.length - 1] === 0) {
          templateBraces.pop();
          state = 'template';
        } else {
          templateBraces[templateBraces.length - 1] -= 1;
        }
      }
      out += char;
      i += 1;
      continue;
    }

    if (state === 'line') {
      if (char === '\n') {
        state = 'code';
        newline();
        continue;
      }
      out += char;
      i += 1;
      continue;
    }

    if (state === 'block') {
      if (char === '*' && next === '/') {
        out += '*/';
        i += 2;
        state = 'code';
        continue;
      }
      out += char;
      i += 1;
      continue;
    }

    // A string, a template literal or a regular expression: copied as is, escapes included.
    if (char === '\\') {
      out += char + next;
      i += 2;
      continue;
    }
    if (state === 'template' && char === '$' && next === '{') {
      out += '${';
      i += 2;
      templateBraces.push(0);
      state = 'code';
      continue;
    }
    if (state === 'regex') {
      if (char === '[') {
        inClass = true;
      } else if (char === ']') {
        inClass = false;
      } else if (char === '/' && !inClass) {
        state = 'code';
      }
    } else if (
      (state === 'single' && char === "'") ||
      (state === 'double' && char === '"') ||
      (state === 'template' && char === '`')
    ) {
      state = 'code';
    }
    out += char;
    i += 1;
  }

  return out;
}
