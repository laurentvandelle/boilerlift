import { describe, expect, test } from 'vitest';
import { fakeCredentialEntry } from '#src/core/compile/credential.fake';
import { fakeLocalWorkflow, fakeNode } from '#src/core/compile/workflow.fake';
import { Result, err, ok } from '#src/core/common/result';
import { decideDiff, selectWorkflows } from '#src/core/diff/diff.rules';
import { fakeManaged } from '#src/core/lock/lock-file.fake';
import { fakeN8nWorkflow, fakeWorkflowId, httpError } from '#src/core/n8n/n8n.fake';
import { ApiAnswer, ApiFailure, N8nWorkflow } from '#src/core/n8n/n8n.model';

const CRM = fakeLocalWorkflow('crm');
const REPORT = fakeLocalWorkflow('report');
const ID = fakeWorkflowId('crm1');

function answer(body: N8nWorkflow): Result<ApiAnswer<N8nWorkflow>, ApiFailure> {
  return ok({ call: 'GET /api/v1/workflows/crm1', status: 200, body });
}

describe('selectWorkflows', () => {
  test('Should give every workflow by stable name when no name is given', () => {
    const selected = selectWorkflows([REPORT, CRM], fakeManaged(), undefined);

    expect(selected).toEqual(ok([CRM, REPORT]));
  });

  test('Should give the workflow whose stable name is the name when a stable name is given', () => {
    const selected = selectWorkflows([REPORT, CRM], fakeManaged(), 'report');

    expect(selected).toEqual(ok([REPORT]));
  });

  test('Should give the workflow the lock file records under that id when an id is given', () => {
    const selected = selectWorkflows([REPORT, CRM], fakeManaged({ crm: 'crm1' }), 'crm1');

    expect(selected).toEqual(ok([CRM]));
  });

  test('Should list the workflows of the target when the name matches no file and no recorded id', () => {
    const selected = selectWorkflows([REPORT, CRM], fakeManaged({ crm: 'crm1' }), 'nope');

    expect(selected).toEqual(err(['crm', 'report']));
  });
});

describe('decideDiff', () => {
  test('Should show the workflow as missing when the lock file records no id for it', () => {
    const report = decideDiff([{ workflow: CRM }], []);

    expect(report.workflows.map(({ state }) => state)).toEqual(['missing']);
  });

  test('Should show the workflow as missing with the recorded id when that id answers 404', () => {
    const report = decideDiff([{ workflow: CRM, id: ID, draft: err(httpError('GET /api/v1/workflows/crm1', 404)) }], []);

    expect(report.workflows).toEqual([expect.objectContaining({ state: 'missing', previousId: 'crm1' })]);
  });

  test('Should stop with the read error when a read fails with another status than 404', () => {
    const report = decideDiff([{ workflow: CRM, id: ID, draft: err(httpError('GET /api/v1/workflows/crm1', 401)) }], []);

    expect(report).toEqual({ workflows: [], error: { kind: 'key-rejected', call: 'GET /api/v1/workflows/crm1', detail: 'HTTP 401' } });
  });

  test('Should show the workflow as identical and published when the draft holds the file and is the published version', () => {
    const report = decideDiff([{ workflow: CRM, id: ID, draft: answer(fakeN8nWorkflow(CRM, { id: 'crm1' })) }], []);

    expect(report.workflows).toEqual([expect.objectContaining({ state: 'identical', published: true })]);
  });

  test('Should show the published version as not matching when the draft holds the file but is not published', () => {
    const report = decideDiff([{ workflow: CRM, id: ID, draft: answer(fakeN8nWorkflow(CRM, { id: 'crm1', versionId: 'v2', activeVersionId: 'v1' })) }], []);

    expect(report.workflows).toEqual([expect.objectContaining({ state: 'identical', published: false })]);
  });

  test('Should count an archived draft as differing when its content is the same as the file', () => {
    const report = decideDiff([{ workflow: CRM, id: ID, draft: answer(fakeN8nWorkflow(CRM, { id: 'crm1', isArchived: true })) }], []);

    expect(report.workflows).toEqual([expect.objectContaining({ state: 'differs', archived: true, changes: [] })]);
  });

  test('Should show a credential by its key in the list of the target when the list has its id', () => {
    const local = fakeLocalWorkflow('crm', { nodes: [fakeNode({ credentials: { slackApi: { id: 'c1', name: 'Bot' } } })] });
    const draft = fakeN8nWorkflow(local, { id: 'crm1', nodes: [fakeNode({ credentials: { slackApi: { id: 'c9', name: 'Stray' } } })] });

    const report = decideDiff([{ workflow: local, id: ID, draft: answer(draft) }], [fakeCredentialEntry('Bot', { key: 'bot', id: 'c1', type: 'slackApi' })]);

    expect(report.workflows).toEqual([
      expect.objectContaining({
        state: 'differs',
        changes: [expect.objectContaining({ kind: 'credential', draft: { key: null, id: 'c9', name: 'Stray' }, file: { key: 'bot', id: 'c1', name: 'Bot' } })],
      }),
    ]);
  });
});
