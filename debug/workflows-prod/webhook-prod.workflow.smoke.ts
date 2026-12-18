// The smoke test of webhook-prod.workflow.ts. `npm start -- smoke --target prod` runs the workflow on
// a smoke temp workflow built from that file, with the input below as what Webhook outputs, then
// checks the output of Set message. The real workflow, its draft and its published version are
// never touched, and the temp workflow is removed after the run.
import { defineSmoke } from 'boilerlift';

export default defineSmoke({
  trigger: 'Webhook',
  input: [{ headers: { 'content-type': 'application/json' }, body: { source: 'lift smoke' } }],
  expected: {
    'Set message': [{ message: 'Hello from the prod target' }],
  },
});
