import { LocalWorkflow } from '#src/core/compile/workflow.model';
import { isRecord } from '#src/core/common/is-record';
import { N8nWorkflow } from '#src/core/n8n/n8n.model';

/**
 * What one change between a workflow file and its n8n draft is about: the workflow `name`, a `node` (added, removed, or
 * one changed field), the `connection`s, a `settings` key the file sets, the `pinData` of the file, or the `credential`
 * a node picks under one type.
 */
export type ChangeKind = 'name' | 'node' | 'connection' | 'settings' | 'pinData' | 'credential';

/**
 * One change between a workflow file and its n8n draft. `node` is the node it applies to (for a connection, the node
 * it leaves from; for pin data, the node pinned), or null. `path` is the JSON path of the changed field inside its
 * kind (`parameters.options.url` in a node, `Hook.main.0.0.node` in the connections, `executionOrder` in the settings,
 * `credentials.slackApi` for a credential), `''` for a whole node. `draft` is the value on n8n, `file` the value of
 * the file: an `added` change has only `file`, a `removed` change only `draft`.
 */
export type WorkflowChange = { kind: ChangeKind; node: string | null; path: string } & (
  | { change: 'added'; file: unknown }
  | { change: 'removed'; draft: unknown }
  | { change: 'changed'; draft: unknown; file: unknown }
);

type ChangeBase = Pick<WorkflowChange, 'kind' | 'node'>;

/**
 * Every change of the content deploy compares, file against draft, in a stable order: the name, the nodes by name
 * (each one's fields by path), the connections, then the settings. Node `id` and `webhookId` are left out; credentials
 * keep only their id and name per type (a credential recreated under the same name has a new id, so it counts as a
 * change); settings keep only the keys the file sets, so server defaults (for example `redactionPolicy`) never count.
 * Nodes are matched by name: a node renamed in the editor is one removed and one added.
 */
export function contentChanges(local: LocalWorkflow, draft: N8nWorkflow): WorkflowChange[] {
  const changes: WorkflowChange[] = [];
  if (local.name !== draft.name) {
    changes.push({ kind: 'name', node: null, path: 'name', change: 'changed', draft: draft.name, file: local.name });
  }
  changes.push(...nodeChanges(local.nodes, draft.nodes));
  changes.push(...valueChanges({ kind: 'connection', node: null }, '', draft.connections, local.connections, true));
  const keys = Object.keys(local.settings).filter((key) => local.settings[key] !== undefined);
  const settings = Object.fromEntries(keys.filter((key) => key in draft.settings).map((key) => [key, draft.settings[key]]));
  changes.push(...valueChanges({ kind: 'settings', node: null }, '', settings, local.settings));
  return changes;
}

/**
 * The changes of the pin data, as deploy sends it: a file with no `pinData` key leaves the pins of the instance alone,
 * so it has none; `{}` and a draft with no pins are the same.
 */
export function pinDataChanges(local: LocalWorkflow, draft: N8nWorkflow): WorkflowChange[] {
  if (local.pinData === undefined) {
    return [];
  }
  return valueChanges({ kind: 'pinData', node: null }, '', draft.pinData ?? {}, local.pinData, true);
}

/** Every change between the file and the draft: its content, then its pin data. None: the next deploy skips it. */
export function workflowChanges(local: LocalWorkflow, draft: N8nWorkflow): WorkflowChange[] {
  return [...contentChanges(local, draft), ...pinDataChanges(local, draft)];
}

/** True when the instance's current draft already holds the local workflow: no change of content. */
export function isSameContent(local: LocalWorkflow, draft: N8nWorkflow): boolean {
  return contentChanges(local, draft).length === 0;
}

/** True when the draft already holds the pin data of the local workflow: no pin data change. */
export function isSamePinData(local: LocalWorkflow, draft: N8nWorkflow): boolean {
  return pinDataChanges(local, draft).length === 0;
}

/** The node changes, by node name: a whole node added or removed, else one change per changed field and credential. */
function nodeChanges(fileNodes: readonly unknown[], draftNodes: readonly unknown[]): WorkflowChange[] {
  const file = byName(fileNodes);
  const draft = byName(draftNodes);
  const names = [...new Set([...file.keys(), ...draft.keys()])].sort(compare);
  return names.flatMap((name): WorkflowChange[] => {
    const inFile = file.get(name);
    const inDraft = draft.get(name);
    if (inDraft === undefined) {
      return inFile === undefined ? [] : [{ kind: 'node', node: name, path: '', change: 'added', file: inFile }];
    }
    if (inFile === undefined) {
      return [{ kind: 'node', node: name, path: '', change: 'removed', draft: inDraft }];
    }
    const { credentials: fileCredentials, ...fileRest } = inFile;
    const { credentials: draftCredentials, ...draftRest } = inDraft;
    const fields = valueChanges({ kind: 'node', node: name }, '', draftRest, fileRest);
    const before = fields.filter(({ path }) => compare(topKey(path), 'credentials') < 0);
    const after = fields.filter(({ path }) => compare(topKey(path), 'credentials') > 0);
    return [...before, ...credentialChanges(name, draftCredentials, fileCredentials), ...after];
  });
}

/** The first key of a path: the field of the node it is in. */
function topKey(path: string): string {
  return path.split('.')[0] ?? '';
}

/** The credential changes of one node, one per type whose `{ id, name }` differs. */
function credentialChanges(node: string, draft: unknown, file: unknown): WorkflowChange[] {
  const inDraft = isRecord(draft) ? draft : {};
  const inFile = isRecord(file) ? file : {};
  const types = [...new Set([...Object.keys(inDraft), ...Object.keys(inFile)])].sort(compare);
  return types.flatMap((type) => valueChanges({ kind: 'credential', node }, `credentials.${type}`, inDraft[type], inFile[type], false, true));
}

/** The nodes by name, each one normalized: no `id` or `webhookId`, credentials reduced to `{ id, name }` per type. */
function byName(nodes: readonly unknown[]): Map<string, Record<string, unknown>> {
  const named = new Map<string, Record<string, unknown>>();
  for (const node of nodes) {
    if (isRecord(node)) {
      named.set(typeof node.name === 'string' ? node.name : '', normalizeNode(node));
    }
  }
  return named;
}

function normalizeNode(node: Record<string, unknown>): Record<string, unknown> {
  const { id: _id, webhookId: _webhookId, credentials, ...rest } = node;
  if (!isRecord(credentials)) {
    return rest;
  }
  const reduced = Object.fromEntries(
    Object.entries(credentials).map(([type, value]) => [type, isRecord(value) ? { id: value.id, name: value.name } : {}]),
  );
  return { ...rest, credentials: reduced };
}

/**
 * The changes between two values at `path`, one per changed leaf. Objects are walked key by key, in sorted order; a key
 * on one side only is added or removed whole. Arrays of the same length are compared index by index; arrays of
 * another length change whole. `nodeFromKey`: the first key under `path` names the node (connections, pin data).
 * `whole`: the value is compared as one leaf (a credential).
 */
function valueChanges(base: ChangeBase, path: string, draft: unknown, file: unknown, nodeFromKey = false, whole = false): WorkflowChange[] {
  if (draft === undefined && file === undefined) {
    return [];
  }
  if (draft === undefined) {
    return [{ ...base, path, change: 'added', file }];
  }
  if (file === undefined) {
    return [{ ...base, path, change: 'removed', draft }];
  }
  if (!whole && isRecord(draft) && isRecord(file)) {
    const keys = [...new Set([...Object.keys(draft), ...Object.keys(file)])].sort(compare);
    return keys.flatMap((key) => valueChanges(nodeFromKey ? { ...base, node: key } : base, join(path, key), draft[key], file[key]));
  }
  if (!whole && Array.isArray(draft) && Array.isArray(file) && draft.length === file.length) {
    return draft.flatMap((item: unknown, index) => valueChanges(base, join(path, String(index)), item, file[index]));
  }
  return stableStringify(draft) === stableStringify(file) ? [] : [{ ...base, path, change: 'changed', draft, file }];
}

function join(path: string, key: string): string {
  return path === '' ? key : `${path}.${key}`;
}

/** A comparison that does not depend on the locale, so the diff reads the same on every machine. */
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** JSON with object keys sorted, so key order never counts as a change. */
function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value)) ?? 'undefined';
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys(value[key])]),
    );
  }
  return value;
}
