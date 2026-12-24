import { fakeNode, fakeLocalWorkflow, fakeWorkflowFile } from '#src/core/compile/workflow.fake';
import { LocalWorkflow } from '#src/core/compile/workflow.model';
import { N8nClient } from '#src/core/n8n/n8n.model';
import { fakeClock } from '#src/core/smoke/smoke.fake';
import { TemporaryTestPorts } from '#src/core/temporary-test/temporary-test.model';

/** The ports of a temporary workflow test on target `dev` of `client`, with the messages it warned about. */
export interface FakeTemporaryTestPorts extends TemporaryTestPorts {
  warnings: string[];
}

/** A target of the project config, on `https://n8n.example.com` unless `url` says otherwise. */
export function fakeTestTarget(url = 'https://n8n.example.com'): Record<string, unknown> {
  return { url, apiKey: 'secret', workflows: './workflows' };
}

/** The order workflow the tests run: `New order` → `Get customer` → `Send mail` → `Format`. */
export function fakeOrders(overrides: Partial<Omit<LocalWorkflow, 'stableName'>> = {}): LocalWorkflow {
  return fakeLocalWorkflow('orders', {
    name: 'Orders',
    nodes: [
      fakeNode({ id: 'a', name: 'New order', type: 'n8n-nodes-base.webhook' }),
      fakeNode({ id: 'b', name: 'Get customer', type: 'n8n-nodes-base.httpRequest', position: [200, 0] }),
      fakeNode({ id: 'c', name: 'Send mail', type: 'n8n-nodes-base.gmail', position: [400, 0] }),
      fakeNode({ id: 'd', name: 'Format', type: 'n8n-nodes-base.set', position: [600, 0] }),
    ],
    connections: {
      'New order': { main: [[{ node: 'Get customer', type: 'main', index: 0 }]] },
      'Get customer': { main: [[{ node: 'Send mail', type: 'main', index: 0 }]] },
      'Send mail': { main: [[{ node: 'Format', type: 'main', index: 0 }]] },
    },
    ...overrides,
  });
}

/** Ports over `client`: a project with the target `dev` and the workflow file of `fakeOrders`, a fake clock, and run ids `run1`, `run2`… */
export function fakeTemporaryTestPorts(client: N8nClient, overrides: Partial<TemporaryTestPorts> = {}): FakeTemporaryTestPorts {
  const warnings: string[] = [];
  let lastRun = 0;
  return {
    cwd: '/project',
    loadProjectConfig: () => Promise.resolve({ kind: 'loaded', content: { targets: { dev: fakeTestTarget() } } }),
    loadCredentialsFiles: () => Promise.resolve([]),
    loadWorkflowFile: (path) => Promise.resolve({ ...fakeWorkflowFile(fakeOrders()), path }),
    connect: () => client,
    clock: fakeClock(),
    runId: () => `run${(lastRun += 1)}`,
    warn: (message) => warnings.push(message),
    warnings,
    ...overrides,
  };
}
