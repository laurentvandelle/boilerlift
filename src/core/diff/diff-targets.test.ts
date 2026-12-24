import { describe, expect, test } from 'vitest';
import { fakeProgress } from '#src/core/common/progress.fake';
import { CredentialsFile } from '#src/core/compile/credential.model';
import { fakeWorkflowFileUsing } from '#src/core/compile/credential.fake';
import { fakeLocalWorkflow, fakeNode, fakeWorkflowFile, fakeWorkflowLoader } from '#src/core/compile/workflow.fake';
import { readDiffTargets } from '#src/core/diff/diff-targets';
import { fakeLockStore, fakeLockText } from '#src/core/lock/lock-file.fake';
import { fakeConnectedTarget, fakeN8n, fakeN8nWorkflow } from '#src/core/n8n/n8n.fake';

const NO_LISTS = (): Promise<CredentialsFile[]> => Promise.resolve([]);
const CRM = fakeLocalWorkflow('crm', { path: 'workflows/crm.workflow.ts' });
const REPORT = fakeLocalWorkflow('report', { path: 'workflows/report.workflow.ts' });
const FILES = fakeWorkflowLoader({ './workflows': [CRM, REPORT].map(fakeWorkflowFile) });
const LOCK = fakeLockText({ crm: 'crm1', report: 'rep1' });

function instance(): ReturnType<typeof fakeN8n> {
  return fakeN8n({
    workflows: [fakeN8nWorkflow(CRM, { id: 'crm1', nodes: [fakeNode({ parameters: { changed: true } })] }), fakeN8nWorkflow(REPORT, { id: 'rep1' })],
  });
}

describe('readDiffTargets', () => {
  test('Should diff every workflow of the target with GET calls only when no name is given', async () => {
    const n8n = instance();

    const [diff] = await readDiffTargets(
      { targets: [fakeConnectedTarget('dev', n8n.client)] },
      { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles: FILES, lock: fakeLockStore({ text: LOCK }).store, progress: fakeProgress().progress },
    );

    expect([diff?.kind === 'report' ? diff.report.workflows.map(({ state }) => state) : diff?.kind, n8n.calls.every((call) => call.startsWith('GET '))]).toEqual([['differs', 'identical'], true]);
  });

  test('Should read only the named workflow when a name is given', async () => {
    const n8n = instance();

    const [diff] = await readDiffTargets(
      { targets: [fakeConnectedTarget('dev', n8n.client)], name: 'rep1' },
      { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles: FILES, lock: fakeLockStore({ text: LOCK }).store, progress: fakeProgress().progress },
    );

    expect(diff?.kind === 'report' ? diff.report.workflows.map(({ stableName }) => stableName) : diff?.kind).toEqual(['report']);
  });

  test('Should read nothing on the instance and list the workflows when the name is unknown', async () => {
    const n8n = instance();

    const [diff] = await readDiffTargets(
      { targets: [fakeConnectedTarget('dev', n8n.client)], name: 'nope' },
      { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles: FILES, lock: fakeLockStore({ text: LOCK }).store, progress: fakeProgress().progress },
    );

    expect([diff?.kind === 'unknown-workflow' ? diff.available : diff?.kind, n8n.calls]).toEqual([['crm', 'report'], []]);
  });

  test('Should stop with the credential error when a credential() marker does not resolve on the target', async () => {
    const n8n = instance();

    const [diff] = await readDiffTargets(
      { targets: [fakeConnectedTarget('dev', n8n.client)] },
      { loadCredentialsFiles: NO_LISTS, loadWorkflowFiles: fakeWorkflowLoader({ './workflows': [fakeWorkflowFileUsing('workflows/crm.workflow.ts', ['gmail'])] }), lock: fakeLockStore({ text: LOCK }).store, progress: fakeProgress().progress },
    );

    expect(diff?.kind === 'report' ? diff.report.error?.kind : diff?.kind).toBe('credentials-missing');
  });
});
