import { SmokeDefinition } from '#src/core/compile/smoke.model';

/**
 * Types the smoke test of a workflow, in its smoke file `<stable name>.workflow.smoke.ts`, and returns it unchanged.
 * `lift smoke`, and `lift publish` before it publishes, run the workflow from its trigger with `input`, replace the
 * nodes of `samples` by their sample output, and check the output of the nodes of `expected`, waiting `timeout`
 * seconds at most when it is set. `before` and `after` run on your machine around the run: `after` gets the `context`
 * that `before` returns, typed from it with no annotation.
 *
 * ```ts
 * import { defineSmoke } from 'boilerlift';
 * export default defineSmoke({
 *   trigger: 'Every morning',
 *   input: [{}],
 *   samples: { 'Get orders': [{ id: 1, total: 30 }] },
 *   expected: { 'Format': [{ text: 'Order 1: 30 EUR' }] },
 * });
 * ```
 */
export function defineSmoke<Context = undefined>(smoke: SmokeDefinition<Context>): SmokeDefinition<Context> {
  return smoke;
}

