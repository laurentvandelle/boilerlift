// A workflow with two triggers, a manual one and a webhook, both going to Set message. Its stable name is the file
// name: `demo`. Built with the n8n Workflow SDK, as in a project made from boilerlift-template: node() and trigger()
// describe the nodes, .add() and .to() connect them, and sdkWorkflow() adds the settings. Edit a parameter, then
// deploy again to get a draft.
import { node, trigger, workflow } from '@n8n/workflow-sdk';
import { sdkWorkflow } from '../../common/workflow.ts';

const manual = trigger({
  type: 'n8n-nodes-base.manualTrigger',
  version: 1,
  config: { name: 'When clicking ‘Execute workflow’', parameters: {} },
});

const webhook = trigger({
  type: 'n8n-nodes-base.webhook',
  version: 2,
  config: {
    name: 'Webhook',
    parameters: { httpMethod: 'POST', path: 'boilerlift-demo', authentication: 'headerAuth', options: {} },
    webhookId: '8f2c1a52-1d7e-4b0e-9a8a-0d6f3c2b1a04',
  },
});

const setMessage = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'Set message',
    parameters: {
      assignments: { assignments: [{ id: 'a1', name: 'message', value: 'Hello from Boilerlift', type: 'string' }] },
      options: {},
    },
  },
});

export default sdkWorkflow(workflow('demo', 'Boilerlift demo').add(manual).to(setMessage).add(webhook).to(setMessage), {
  settings: { executionOrder: 'v1' },
});
