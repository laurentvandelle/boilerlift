// The functions of the Code nodes of webhook-prod.workflow.ts. Each one runs inside n8n from its source text: it
// imports no value and uses nothing outside its own body. A module comes in through the context: n8n requires it
// only when the instance allows it (NODE_FUNCTION_ALLOW_BUILTIN=crypto).
import type * as Crypto from 'node:crypto';
import type { AllItemsContext, Item } from '../../common/workflow.ts';

export function sayHello({ crypto }: AllItemsContext & { crypto: typeof Crypto }): Item[] {
  return [{ json: { message: 'Hello from the prod target', id: crypto.randomUUID() } }];
}
