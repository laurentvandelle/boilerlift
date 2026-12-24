// The workflow of the prod target, built with the n8n Workflow SDK: a manual trigger, to run it from the n8n editor, and
// a webhook, both going to Hello. The webhook picks the credential of key 'global-apikey-for-webhook-node' with
// credential(): deploy sends the id and name that credentials/prod.ts gives that key. Run
// `npm start -- creds sync --target prod` first, then `npm start -- deploy --target prod`. Without the list, or with a
// key the instance lacks, deploy stops before writing and names the missing credential.
// The Hello node is a Code node: code() turns sayHello of webhook-prod.code.ts into its jsCode, with crypto required.
import { node, trigger, workflow } from '@n8n/workflow-sdk';
import { code, credential, sdkWorkflow } from '#common/workflow';
import { sayHello } from '#workflows-prod/webhook-prod/webhook-prod.code';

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
    parameters: { httpMethod: 'POST', path: 'boilerlift-webhook-prod', authentication: 'headerAuth', options: {} },
    webhookId: '3b7d9e10-5c2a-4f6e-8d1b-7a9c0e2f4b02',
    credentials: credential('global-apikey-for-webhook-node'),
  },
});

const hello = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  // sayHello from webhook-prod.code.ts, run once for all the node's input items, with Node's crypto in its context.
  config: { name: 'Hello', parameters: { ...code(sayHello, { modules: { crypto: 'crypto' } }) } },
});

export default sdkWorkflow(workflow('webhook-prod', 'Boilerlift webhook (prod)').add(manual).to(hello).add(webhook).to(hello), {
  settings: { executionOrder: 'v1' },
});
