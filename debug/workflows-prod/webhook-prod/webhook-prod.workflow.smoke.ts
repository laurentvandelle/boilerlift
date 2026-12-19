// The smoke test of webhook-prod.workflow.ts. `npm start -- smoke --target prod` runs the workflow on
// a smoke temp workflow built from that file, with the input `before` returns as what Webhook outputs, then
// checks the output of Hello: its message, and that its id is a UUID, whatever its value (it is random).
// The real workflow, its draft and its published version are never touched, and the temp workflow
// is removed after the run.
// `before` and `after` are smoke hooks: they run on this machine, around the run. Here they touch nothing
// outside: `before` tags the run, and `after` checks what Hello received and output, then logs the run.
import { defineSmoke, expect } from 'boilerlift';

export default defineSmoke({
  trigger: 'Webhook',
  before: () => {
    const runTag = `smoke-${Date.now()}`;
    return {
      input: [{ headers: { 'content-type': 'application/json' }, body: { source: 'lift smoke', runTag } }],
      context: { runTag },
    };
  },
  expected: {
    Hello: [{ message: 'Hello from the prod target', id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/) }],
  },
  after: ({ outcome, executionId, nodes, context }) => {
    const hello = nodes['Hello'];
    console.error(`[after] ${context.runTag}: ${outcome}, execution ${executionId ?? 'none'}`);
    if (outcome !== 'passed' || hello === undefined) {
      return;
    }
    const received = hello.input[0]?.['body'];
    if (JSON.stringify(received) !== JSON.stringify({ source: 'lift smoke', runTag: context.runTag })) {
      throw new Error(`Hello did not receive the body of run ${context.runTag}`);
    }
  },
});
