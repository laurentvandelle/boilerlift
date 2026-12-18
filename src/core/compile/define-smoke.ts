import { SmokeDefinition } from '#src/core/compile/smoke.model';

/**
 * Types the smoke test of a workflow, in its smoke file `<stable name>.workflow.smoke.ts`, and returns it unchanged.
 * `lift smoke` runs the workflow from its trigger with `input`, replaces the nodes of `samples` by their sample
 * output, and checks the output of the nodes of `expected`.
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
export function defineSmoke<const Smoke extends SmokeDefinition>(smoke: Smoke): Smoke {
  return smoke;
}

