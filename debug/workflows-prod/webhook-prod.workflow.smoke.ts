// The smoke test of webhook-prod.workflow.ts. `npm start -- smoke --target prod` runs the workflow on
// a smoke temp workflow built from that file, with the input below as what Webhook outputs, then
// checks the output of Hello: its message, and that it has an id, whatever its value (it is random).
// The real workflow, its draft and its published version are never touched, and the temp workflow
// is removed after the run.
import { defineSmoke, present } from 'boilerlift';

export default defineSmoke({
  trigger: 'Webhook',
  input: [{ headers: { 'content-type': 'application/json' }, body: { source: 'lift smoke' } }],
  expected: {
    Hello: [{ message: 'Hello from the prod target', id: present() }],
  },
});
