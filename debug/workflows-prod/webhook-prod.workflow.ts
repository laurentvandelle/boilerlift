// The workflow of the prod target. Its webhook picks the credential of key
// 'global-apikey-for-webhook-node' with credential(): deploy sends the id and name that
// credentials/prod.ts gives that key. Run `npm start -- creds sync --target prod` first, then
// `npm start -- deploy --target prod`. Without the list, or with a key the instance lacks,
// deploy stops before writing and names the missing credential.
// The Hello node is a Code node: its code lives in hello.code.js, read here into jsCode.
import { readFileSync } from 'node:fs';
import { credential, defineWorkflow } from 'boilerlift';

const helloCode = readFileSync(new URL('./hello.code.js', import.meta.url), 'utf8');

export default defineWorkflow({
  name: 'Boilerlift webhook (prod)',
  nodes: [
    {
      parameters: {
        httpMethod: 'POST',
        path: 'boilerlift-webhook-prod',
        authentication: 'headerAuth',
        options: {},
      },
      id: '3b7d9e10-5c2a-4f6e-8d1b-7a9c0e2f4b01',
      name: 'Webhook',
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2,
      position: [0, 0],
      webhookId: '3b7d9e10-5c2a-4f6e-8d1b-7a9c0e2f4b02',
      credentials: credential('global-apikey-for-webhook-node'),
    },
    {
      parameters: {
        mode: 'runOnceForAllItems',
        jsCode: helloCode,
      },
      id: '3b7d9e10-5c2a-4f6e-8d1b-7a9c0e2f4b03',
      name: 'Hello',
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [220, 0],
    },
  ],
  connections: {
    Webhook: {
      main: [[{ node: 'Hello', type: 'main', index: 0 }]],
    },
  },
  settings: { executionOrder: 'v1' },
});
