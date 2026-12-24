// Parsers for the bodies the n8n public API sends. The client reads each body through one of them once, with jsonBody,
// so past the client the types are trusted. A parser returns `undefined` when the body does not have the expected shape.
import { isRecord } from '#src/core/common/is-record';
import { isTagId, isWorkflowId } from '#src/core/n8n/n8n-ids';
import {
  N8nCommunityPackage,
  N8nCredential,
  N8nExecution,
  N8nExecutionSummary,
  N8nInstalledNode,
  N8nListedWorkflow,
  N8nNodeRun,
  N8nRunSource,
  N8nTag,
  N8nWorkflow,
  N8nWorkflowSummary,
  N8nWorkflowVersions,
} from '#src/core/n8n/n8n.model';
import { JsonParser } from '#src/services/http/http.model';

export const workflowSummaryParser: JsonParser<N8nWorkflowSummary> = {
  expected: 'a workflow (id, name)',
  parse: parseWorkflowSummary,
};

export const workflowParser: JsonParser<N8nWorkflow> = {
  expected: 'a workflow (id, name, nodes, connections)',
  parse: parseWorkflow,
};

/** One page of `GET /api/v1/workflows`: its workflows, and the cursor of the next page, null on the last one. */
export interface WorkflowPage {
  data: N8nListedWorkflow[];
  nextCursor: string | null;
}

export const workflowPageParser: JsonParser<WorkflowPage> = {
  expected: 'a page of workflows (data, nextCursor)',
  parse: parseWorkflowPage,
};

export const tagParser: JsonParser<N8nTag> = {
  expected: 'a tag (id, name)',
  parse: parseTag,
};

export const tagListParser: JsonParser<N8nTag[]> = {
  expected: 'a list of tags (id, name)',
  parse: (value) => parseList(value, parseTag),
};

/** One page of `GET /tags`: its tags, and the cursor of the next page (`null` on the last one). */
export interface TagPage {
  data: N8nTag[];
  nextCursor: string | null;
}

export const tagPageParser: JsonParser<TagPage> = {
  expected: 'a page of tags (data, nextCursor)',
  parse: parseTagPage,
};

/** One page of `GET /credentials`: its credentials, and the cursor of the next page (`null` on the last one). */
export interface CredentialPage {
  data: N8nCredential[];
  nextCursor: string | null;
}

export const credentialPageParser: JsonParser<CredentialPage> = {
  expected: 'a page of credentials (data, nextCursor)',
  parse: (value) => parsePage(value, parseCredential),
};

export const communityPackageListParser: JsonParser<N8nCommunityPackage[]> = {
  expected: 'a list of community packages (packageName, installedNodes)',
  parse: (value) => parseList(value, parseCommunityPackage),
};

/** One page of `GET /executions`: its executions, and the cursor of the next page (`null` on the last one). */
export interface ExecutionPage {
  data: N8nExecutionSummary[];
  nextCursor: string | null;
}

export const executionPageParser: JsonParser<ExecutionPage> = {
  expected: 'a page of executions (data, nextCursor)',
  parse: (value) => parsePage(value, parseExecutionSummary),
};

export const executionParser: JsonParser<N8nExecution> = {
  expected: 'an execution (id, workflowId, status, data)',
  parse: parseExecution,
};

/**
 * The id (a number or a text), the workflow id and the status. An omitted status is read from `finished`: `success`
 * when it is true, `running` otherwise, as older instances send it.
 */
function parseExecutionSummary(value: unknown): N8nExecutionSummary | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const id = typeof value.id === 'number' ? String(value.id) : value.id;
  const workflowId = typeof value.workflowId === 'number' ? String(value.workflowId) : value.workflowId;
  const status = value.status ?? (value.finished === true ? 'success' : 'running');
  if (typeof id !== 'string' || id === '' || typeof workflowId !== 'string' || typeof status !== 'string') {
    return undefined;
  }
  return { id, workflowId, status };
}

/**
 * A summary, plus `data.resultData`: the runs of each node in `runData` and the `error` that ended it. An execution
 * without data (not saved, or still running) has no run.
 */
function parseExecution(value: unknown): N8nExecution | undefined {
  const summary = parseExecutionSummary(value);
  if (summary === undefined || !isRecord(value)) {
    return undefined;
  }
  const result = isRecord(value.data) && isRecord(value.data.resultData) ? value.data.resultData : {};
  const runData = result.runData ?? {};
  if (!isRecord(runData)) {
    return undefined;
  }
  const runs: Record<string, N8nNodeRun[]> = {};
  for (const [node, list] of Object.entries(runData)) {
    const parsed = parseList(list, parseNodeRun);
    if (parsed === undefined) {
      return undefined;
    }
    runs[node] = parsed;
  }
  const error = parseExecutionError(result.error);
  return { ...summary, runs, ...(error === undefined ? {} : { error }) };
}

/**
 * One run of a node: the `json` of each item of each `main` output, in order, where its input came from (`source`,
 * `previousNode` with its output and run, both 0 when n8n leaves them out), and the message of its error.
 */
function parseNodeRun(value: unknown): N8nNodeRun | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const main: unknown = isRecord(value.data) ? value.data.main : undefined;
  const lists: unknown[] = Array.isArray(main) ? main : [];
  const outputs = lists.map((list) => {
    const entries: unknown[] = Array.isArray(list) ? list : [];
    return entries.map((item) => (isRecord(item) && 'json' in item ? item.json : item));
  });
  const sources: unknown[] = Array.isArray(value.source) ? value.source : [];
  const source: N8nRunSource[] = [];
  for (const entry of sources) {
    if (isRecord(entry) && typeof entry.previousNode === 'string') {
      source.push({ node: entry.previousNode, output: indexOf(entry.previousNodeOutput), run: indexOf(entry.previousNodeRun) });
    }
  }
  const error = parseExecutionError(value.error);
  return { outputs, source, ...(error === undefined ? {} : { error: error.message }) };
}

/** An output or run index of a `source`: 0 when n8n leaves it out. */
function indexOf(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0;
}

/** The `message` of an n8n error, and the name of its `node` when it names one. */
function parseExecutionError(value: unknown): { message: string; node?: string } | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const message = typeof value.message === 'string' ? value.message : 'the execution failed';
  const node = isRecord(value.node) && typeof value.node.name === 'string' ? value.node.name : undefined;
  return { message, ...(node === undefined ? {} : { node }) };
}

/** Only the id, name and type are read: any other field, data included, is dropped here. */
function parseCredential(value: unknown): N8nCredential | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { id, name, type } = value;
  return typeof id === 'string' && id !== '' && typeof name === 'string' && typeof type === 'string' && type !== ''
    ? { id, name, type }
    : undefined;
}

/** The name, the nodes and `failedLoading`, which n8n leaves out of a package that loaded. */
function parseCommunityPackage(value: unknown): N8nCommunityPackage | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { packageName } = value;
  const failedLoading = value.failedLoading ?? false;
  const installedNodes = parseList(value.installedNodes, parseInstalledNode);
  return typeof packageName === 'string' && packageName !== '' && typeof failedLoading === 'boolean' && installedNodes !== undefined
    ? { packageName, failedLoading, installedNodes }
    : undefined;
}

function parseInstalledNode(value: unknown): N8nInstalledNode | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { type, latestVersion } = value;
  return typeof type === 'string' && typeof latestVersion === 'number' ? { type, latestVersion } : undefined;
}

/** A `{ data, nextCursor }` page of `parse` items. An omitted or empty `nextCursor` reads as the last page. */
function parsePage<T>(value: unknown, parse: (item: unknown) => T | undefined): { data: T[]; nextCursor: string | null } | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const data = parseList(value.data, parse);
  const nextCursor = value.nextCursor ?? null;
  if (data === undefined || (nextCursor !== null && typeof nextCursor !== 'string')) {
    return undefined;
  }
  return { data, nextCursor: nextCursor === '' ? null : nextCursor };
}

/** An omitted `nextCursor` reads as the last page. */
function parseTagPage(value: unknown): TagPage | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const data = parseList(value.data, parseTag);
  const nextCursor = value.nextCursor ?? null;
  if (data === undefined || (nextCursor !== null && typeof nextCursor !== 'string')) {
    return undefined;
  }
  return { data, nextCursor: nextCursor === '' ? null : nextCursor };
}

function parseTag(value: unknown): N8nTag | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { id, name } = value;
  return isTagId(id) && typeof name === 'string' ? { id, name } : undefined;
}

/**
 * Omitted `tags` default to `[]` and omitted `isArchived` to false: older instances leave them out. `createdAt` is kept
 * when it is a text.
 */
function parseWorkflowSummary(value: unknown): N8nWorkflowSummary | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { id, name } = value;
  const tags = value.tags === undefined ? [] : parseList(value.tags, parseTag);
  const isArchived = value.isArchived ?? false;
  if (!isWorkflowId(id) || typeof name !== 'string' || tags === undefined || typeof isArchived !== 'boolean') {
    return undefined;
  }
  const { createdAt } = value;
  return { id, name, tags, isArchived, ...(typeof createdAt === 'string' ? { createdAt } : {}) };
}

/** Omitted version ids default to null: older instances leave them out. */
function parseVersions(value: Record<string, unknown>): N8nWorkflowVersions | undefined {
  const versionId = value.versionId ?? null;
  const activeVersionId = value.activeVersionId ?? null;
  if ((versionId !== null && typeof versionId !== 'string') || (activeVersionId !== null && typeof activeVersionId !== 'string')) {
    return undefined;
  }
  return { versionId, activeVersionId };
}

/** A summary and its versions. */
function parseListedWorkflow(value: unknown): N8nListedWorkflow | undefined {
  const summary = parseWorkflowSummary(value);
  const versions = isRecord(value) ? parseVersions(value) : undefined;
  return summary === undefined || versions === undefined ? undefined : { ...summary, ...versions };
}

function parseWorkflowPage(value: unknown): WorkflowPage | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const data = parseList(value.data, parseListedWorkflow);
  const nextCursor = value.nextCursor ?? null;
  if (data === undefined || (nextCursor !== null && typeof nextCursor !== 'string')) {
    return undefined;
  }
  return { data, nextCursor: nextCursor === '' ? null : nextCursor };
}

/**
 * A summary and its versions, plus the draft content. Omitted `settings` default to `{}`; an omitted or `null`
 * `pinData` is left out.
 */
function parseWorkflow(value: unknown): N8nWorkflow | undefined {
  const summary = parseListedWorkflow(value);
  if (summary === undefined || !isRecord(value)) {
    return undefined;
  }
  const { nodes, connections } = value;
  const settings = value.settings ?? {};
  const pinData = value.pinData ?? undefined;
  if (!Array.isArray(nodes) || !isRecord(connections) || !isRecord(settings) || (pinData !== undefined && !isRecord(pinData))) {
    return undefined;
  }
  const list: unknown[] = nodes;
  return { ...summary, nodes: list, connections, settings, ...(pinData === undefined ? {} : { pinData }) };
}

function parseList<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const entries: unknown[] = value;
  const items: T[] = [];
  for (const entry of entries) {
    const item = parse(entry);
    if (item === undefined) {
      return undefined;
    }
    items.push(item);
  }
  return items;
}
