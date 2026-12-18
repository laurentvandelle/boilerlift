// The code of the Hello node of webhook-prod.workflow.ts, read into its jsCode on deploy.
// require('crypto') needs NODE_FUNCTION_ALLOW_BUILTIN=crypto on a self-hosted n8n.
const crypto = require('crypto');

return [{ json: { message: 'Hello from the prod target', id: crypto.randomUUID() } }];
