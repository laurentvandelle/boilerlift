import { PresentMarker, SmokeDefinition } from '#src/core/compile/smoke.model';
import { isRecord } from '#src/core/common/is-record';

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

/**
 * An expected field that only has to have a value, whatever it is: an id, a date or a random value the smoke test
 * cannot know. A field that is missing, `undefined` or `null` does not pass.
 *
 * ```ts
 * expected: { Hello: [{ message: 'Hello', id: present() }] },
 * ```
 */
export function present(): PresentMarker {
  return { boilerlift: 'present' };
}

/** True when `value` is what `present()` returns. */
export function isPresentMarker(value: unknown): value is PresentMarker {
  return isRecord(value) && value.boilerlift === 'present' && Object.keys(value).length === 1;
}
