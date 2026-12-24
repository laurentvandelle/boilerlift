import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { FakeN8nOptions, fakeN8n, httpError } from '#src/core/n8n/n8n.fake';
import { TemporaryWorkflowError, runTemporaryWorkflow } from '#src/testing';

const PATH = 'workflows/orders.workflow.ts';
const OPTIONS = { trigger: 'Start', input: [{ id: 1 }] };

const CONFIG = "export default { targets: { dev: { url: 'https://n8n.example.com', apiKey: 'secret', workflows: './workflows' } } };\n";

/** The module of an `orders` workflow named `name`: `Start` → `Format`. */
function workflowModule(name: string): string {
  const nodes = [
    { name: 'Start', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
    { name: 'Format', type: 'n8n-nodes-base.set', typeVersion: 3, position: [200, 0], parameters: {} },
  ];
  const connections = { Start: { main: [[{ node: 'Format', type: 'main', index: 0 }]] } };
  return `export default ${JSON.stringify({ name, nodes, connections })};\n`;
}

/** Makes a new temp folder the current folder of one test, with `files` in it. */
async function project(files: Record<string, string>): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'boilerlift-testing-'));
  await mkdir(join(folder, 'workflows'));
  for (const [path, content] of Object.entries(files)) {
    await writeFile(join(folder, path), content);
  }
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(folder);
  onTestFinished(async () => {
    cwd.mockRestore();
    await rm(folder, { recursive: true, force: true });
  });
  return folder;
}

/** Answers the global `fetch` of one test with a fake instance. */
function instance(options: FakeN8nOptions = {}): ReturnType<typeof fakeN8n> {
  const n8n = fakeN8n(options);
  vi.stubGlobal('fetch', n8n.fetch);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return n8n;
}

describe('runTemporaryWorkflow', () => {
  test('Should return the data of the run and leave nothing on the instance when the run succeeds', async () => {
    await project({ 'boilerlift.config.ts': CONFIG, [PATH]: workflowModule('Orders') });
    const n8n = instance();

    const run = await runTemporaryWorkflow(PATH, OPTIONS);

    expect([run, n8n.workflows]).toEqual([
      { status: 'success', executionId: '1', nodes: { Start: { input: [], output: [{ id: 1 }] }, Format: { input: [{ id: 1 }], output: [{ id: 1 }] } } },
      [],
    ]);
  });

  test('Should return the failure instead of throwing when the run failed', async () => {
    await project({ 'boilerlift.config.ts': CONFIG, [PATH]: workflowModule('Orders') });
    instance({ execution: { errors: { Format: 'boom' } } });

    const run = await runTemporaryWorkflow(PATH, OPTIONS);

    expect([run.status, run.error]).toEqual(['failed', { message: 'boom', node: 'Format' }]);
  });

  test('Should throw a TemporaryWorkflowError that names the folder when the current folder has no config', async () => {
    const folder = await project({});

    const run = runTemporaryWorkflow(PATH, OPTIONS);

    await expect(run).rejects.toThrow(folder);
    await expect(run).rejects.toMatchObject({ name: 'TemporaryWorkflowError', kind: 'no-config-file' });
    await expect(run).rejects.toBeInstanceOf(TemporaryWorkflowError);
  });

  test('Should throw invalid-workflow when the workflow file does not exist', async () => {
    await project({ 'boilerlift.config.ts': CONFIG });

    const run = runTemporaryWorkflow(PATH, OPTIONS);

    await expect(run).rejects.toThrow('no such file');
    await expect(run).rejects.toMatchObject({ kind: 'invalid-workflow' });
  });

  test('Should warn on the console when the temporary workflow cannot be removed', async () => {
    await project({ 'boilerlift.config.ts': CONFIG, [PATH]: workflowModule('Orders') });
    instance({ failures: [httpError('DELETE /api/v1/workflows/w1', 500)] });
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    onTestFinished(() => warn.mockRestore());

    await runTemporaryWorkflow(PATH, OPTIONS);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('https://n8n.example.com/workflow/w1'));
  });
});
