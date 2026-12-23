import {
  AllItemsContext,
  AllItemsOptions,
  CodeParameters,
  EachItemContext,
  EachItemOptions,
  Item,
  MaybePromise,
  ModuleKeys,
} from '#src/core/compile/code.model';
import { tidy } from '#src/core/compile/tidy.rules';

// code() turns a named TypeScript function into the parameters of an n8n Code node: the function's source text, its
// types stripped by Node.js, becomes the node's jsCode, followed by a call to it with the Code node context.
// It throws instead of returning a Result: it runs while a workflow file is imported, and the loader reports the throw
// as an unreadable file.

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
 *
 * ```ts
 * import { code, defineWorkflow } from 'boilerlift';
 * nodes: [{ name: 'Say hello', type: 'n8n-nodes-base.code', …, parameters: { ...code(sayHello) } }]
 * ```
 *
 * It throws on a function that is not a named function declaration, so the workflow file that calls it is unreadable.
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
