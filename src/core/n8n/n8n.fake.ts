import { isRecord } from '#src/core/common/is-record';
import { API_PATH } from '#src/core/n8n/n8n-api';
import { isTagId, isWorkflowId } from '#src/core/n8n/n8n-ids';
import {
  ApiAnswer,
  ApiCallAnswer,
  ApiCallFailure,
  ApiFailure,
  ConnectedTarget,
  N8nApi,
  N8nClient,
  N8nCommunityPackage,
  N8nCredential,
  N8nExecution,
  N8nExecutionSummary,
  N8nListedWorkflow,
  N8nRunSource,
  N8nTag,
  N8nWorkflow,
  N8nWorkflowBody,
  ProbeAnswer,
  ProbeFailure,
  TagId,
  WorkflowId,
} from '#src/core/n8n/n8n.model';
import { Result, err, ok } from '#src/core/common/result';

/** An API spec that gives its n8n version and lists `publishIfActive`: the instance saves drafts (MIN_N8N_VERSION or later). */
const DRAFT_SPEC = 'info:\n  x-n8n-version: 2.50.20\npaths:\n  /workflows/{id}:\n    put:\n      parameters:\n        - name: publishIfActive\n';

/** A tag as a test writes it: plain string ids, which the fake turns into `TagId`s. */
export interface FakeTag {
  id: string;
  name: string;
}

/** What a test overrides on an instance workflow: plain string ids, which the fake turns into branded ids. */
export type FakeWorkflowOverrides = Partial<Omit<N8nWorkflow, 'id' | 'tags'>> & { id?: string; tags?: FakeTag[] };

export interface FakeN8nOptions {
  /**
   * The workflows on the instance (build them with fakeN8nWorkflow). `GET /workflows/{id}` returns each one, archived
   * ones included with `isArchived`, and answers 404 for any other id.
   */
  workflows?: N8nWorkflow[];
  /** More tags of the instance, that `GET /tags` lists. The tags of the seed workflows are listed too. */
  tags?: FakeTag[];
  /** The credentials of the instance, that `GET /credentials` lists (build them with fakeCredential). */
  credentials?: N8nCredential[];
  /** The community packages of the instance, that `GET /community-packages` lists (build them with fakeCommunityPackage). */
  communityPackages?: N8nCommunityPackage[];
  /** The API spec the instance serves. The default one supports drafts and gives n8n 2.50.20. */
  spec?: string;
  /**
   * Calls that fail every time they are made, each named by its `call` (build them with httpError, unreachable or
   * invalidResponse). Through `fetch`, an invalid response is a 2xx answer whose body is not JSON.
   */
  failures?: ApiFailure[];
  /** How each workflow called through its webhook runs (`callWebhook`). By default every node passes its input on. */
  execution?: FakeExecutionOptions;
  /** How many calls of a webhook answer 404 right after its workflow is published, as n8n does for a moment. */
  webhookWarmup?: number;
  /** The clock of the instance, in ms since the epoch: the `createdAt` of each workflow it creates. Default: 0. */
  now?: () => number;
}

/**
 * How the fake runs a workflow called through its webhook. It starts at the webhook node, which outputs one item, then
 * runs the nodes connected to it, output by output: a Code node whose code is `return <JSON list of items>;` outputs
 * those items, any other node outputs its input as it came.
 */
export interface FakeExecutionOptions {
  /** Node name → the items it outputs instead. */
  outputs?: Record<string, unknown[]>;
  /** Node name → the error it fails with: the execution ends there, with status `error`. */
  errors?: Record<string, string>;
  /** The execution never ends: it stays `running`. */
  running?: boolean;
}

/** An in-memory n8n instance with three doors onto one store: an `N8nClient`, an `N8nApi` and a `fetch`. */
export interface FakeN8n {
  /** The instance behind the `N8nClient` port, for core tests. */
  client: N8nClient;
  /** The same instance behind HTTP, answering like the n8n public API, for command tests (`ctx.fetch`). */
  fetch: typeof fetch;
  /** The same instance behind the `N8nApi` port, for core tests of an API call: it goes through `fetch`. */
  api: N8nApi;
  /** The workflows the instance holds now. */
  workflows: N8nWorkflow[];
  /** The tags the instance holds now. */
  tags: N8nTag[];
  /** The credentials the instance holds now: a test may change them between two calls. */
  credentials: N8nCredential[];
  /** Every call made through either door, named like `ApiFailure.call`: `PUT /api/v1/workflows/abc`. */
  calls: string[];
  /** Every request `fetch` received, as `METHOD URL` with the query string: `GET https://…/healthz`. */
  requests: string[];
  /** Every execution the instance ran, in order. */
  executions: N8nExecution[];
  /** The body of every workflow created, in order, as sent: what a test reads of a workflow already deleted. */
  created: N8nWorkflowBody[];
}

/** A call that the instance answers with an HTTP error, optionally with an n8n error message. */
export function httpError(call: string, status: number, message?: string): ApiFailure {
  return { kind: 'http-error', call, status, ...(message === undefined ? {} : { message }) };
}

/** A call that never reaches the instance. `reason` is what the client reports, for example `connection refused`. */
export function unreachable(call: string, reason: string): ApiFailure {
  return { kind: 'unreachable', call, reason };
}

/** A call that the instance answers with a success status and a body that is not what n8n sends. */
export function invalidResponse(call: string, detail = 'the body is not JSON'): ApiFailure {
  return { kind: 'invalid-response', call, status: 200, detail };
}

/** `value` as a workflow id, through the same guard as the client's response parsing. Throws on an empty string. */
export function fakeWorkflowId(value: string): WorkflowId {
  if (!isWorkflowId(value)) {
    throw new Error(`"${value}" is not a workflow id`);
  }
  return value;
}

/** `value` as a tag id, through the same guard as the client's response parsing. Throws on an empty string. */
export function fakeTagId(value: string): TagId {
  if (!isTagId(value)) {
    throw new Error(`"${value}" is not a tag id`);
  }
  return value;
}

/** A credential of the instance: its type defaults to `httpHeaderAuth`, its id to `<name>-id`. */
export function fakeCredential(name: string, overrides: Partial<N8nCredential> = {}): N8nCredential {
  return { id: `${name}-id`, name, type: 'httpHeaderAuth', ...overrides };
}

/** An installed community package that loaded, with its nodes by name and the latest version of each: `{ pdf: 2 }` is `<packageName>.pdf`. */
export function fakeCommunityPackage(packageName: string, nodes: Record<string, number>, overrides: Partial<N8nCommunityPackage> = {}): N8nCommunityPackage {
  const installedNodes = Object.entries(nodes).map(([name, latestVersion]) => ({ type: `${packageName}.${name}`, latestVersion }));
  return { packageName, failedLoading: false, installedNodes, ...overrides };
}

/** A tag as the instance holds it. */
export function fakeTag({ id, name }: FakeTag): N8nTag {
  return { id: fakeTagId(id), name };
}

/**
 * The instance's copy of a delivered local workflow: the same content, with server-side node ids and a server
 * default setting. It carries no tag unless the test gives some, and its draft is the published version
 * (`<stableName>-v1`) unless the test gives other version ids.
 */
export function fakeN8nWorkflow(
  workflow: N8nWorkflowBody & { stableName: string },
  { id, tags, ...overrides }: FakeWorkflowOverrides = {},
): N8nWorkflow {
  return {
    id: fakeWorkflowId(id ?? `${workflow.stableName}-id`),
    name: workflow.name,
    nodes: workflow.nodes.map((node, index) => (isRecord(node) ? { ...node, id: `server-${index + 1}` } : node)),
    connections: structuredClone(workflow.connections),
    settings: { ...workflow.settings, redactionPolicy: 'none' },
    ...(workflow.pinData === undefined ? {} : { pinData: structuredClone(workflow.pinData) }),
    tags: (tags ?? []).map(fakeTag),
    isArchived: false,
    versionId: `${workflow.stableName}-v1`,
    activeVersionId: `${workflow.stableName}-v1`,
    ...overrides,
  };
}

export function fakeN8n({
  workflows: seed = [],
  tags: tagSeed = [],
  credentials: credentialSeed = [],
  communityPackages = [],
  spec = DRAFT_SPEC,
  failures = [],
  execution = {},
  webhookWarmup = 0,
  now = (): number => 0,
}: FakeN8nOptions = {}): FakeN8n {
  const workflows = structuredClone(seed);
  const credentials = structuredClone(credentialSeed);
  const tags: N8nTag[] = [];
  for (const tag of [...tagSeed.map(fakeTag), ...workflows.flatMap((workflow) => workflow.tags)]) {
    if (!tags.some(({ id }) => id === tag.id)) {
      tags.push(structuredClone(tag));
    }
  }
  const calls: string[] = [];
  const requests: string[] = [];
  const executions: N8nExecution[] = [];
  const created: N8nWorkflowBody[] = [];
  const webhookCalls = new Map<WorkflowId, number>();
  let lastId = 0;
  let lastVersion = 0;
  const newId = (prefix: string): string => `${prefix}${(lastId += 1)}`;
  const newVersion = (): string => `v${(lastVersion += 1)}`;
  const failureOf = (call: string): ApiFailure | undefined => failures.find((failure) => failure.call === call);

  /** Records the call, then answers it with its configured failure, or with what `perform` returns. */
  const answer = <T>(call: string, perform: (call: string) => Result<ApiAnswer<T>, ApiFailure>): Promise<Result<ApiAnswer<T>, ApiFailure>> => {
    calls.push(call);
    const failure = failureOf(call);
    return Promise.resolve(failure === undefined ? perform(call) : err(failure));
  };
  const onWorkflow = <T>(call: string, id: WorkflowId, perform: (workflow: N8nWorkflow) => T): Promise<Result<ApiAnswer<T>, ApiFailure>> =>
    answer(call, () => {
      const workflow = workflows.find((candidate) => candidate.id === id);
      return workflow === undefined ? err(httpError(call, 404, 'Not Found')) : answered(call, perform(workflow));
    });
  const probe = (call: string): Promise<Result<ProbeAnswer, ProbeFailure>> => {
    calls.push(call);
    const failure = failureOf(call);
    switch (failure?.kind) {
    case undefined:
    case 'invalid-response':
      // A probe never reads the body.
      return Promise.resolve(ok({ call, status: 200 }));
    case 'http-error':
      return Promise.resolve(err({ kind: 'http-error', call, status: failure.status }));
    case 'unreachable':
      return Promise.resolve(err(failure));
    }
  };

  const client: N8nClient = {
    checkHealth: () => probe('GET /healthz'),
    checkApiKey: () => probe(`GET ${API_PATH}/workflows`),
    readApiSpec: () => answer(`GET ${API_PATH}/openapi.yml`, (call) => answered(call, spec)),
    listWorkflows: () => answer(`GET ${API_PATH}/workflows`, (call) => answered(call, workflows.map(listed))),
    getWorkflow: (id) => onWorkflow(`GET ${API_PATH}/workflows/${id}`, id, (workflow) => structuredClone(workflow)),
    createWorkflow: (body) =>
      answer(`POST ${API_PATH}/workflows`, (call) => {
        // A new workflow is never published.
        const workflow: N8nWorkflow = {
          ...structuredClone(body),
          id: fakeWorkflowId(newId('w')),
          tags: [],
          isArchived: false,
          createdAt: new Date(now()).toISOString(),
          versionId: newVersion(),
          activeVersionId: null,
        };
        workflows.push(workflow);
        created.push(structuredClone(body));
        return answered(call, structuredClone(workflow));
      }),
    updateWorkflow: (id, body) =>
      // The change lands as a new draft version: the published version stays as it was. The body replaces the draft
      // content, so a body without pinData leaves the draft with no pins: a test sees whether deploy sent them back.
      onWorkflow(`PUT ${API_PATH}/workflows/${id}`, id, (workflow) => {
        delete workflow.pinData;
        return structuredClone(Object.assign(workflow, structuredClone(body), { versionId: newVersion() }));
      }),
    publishWorkflow: (id) =>
      // The current draft becomes the published version.
      onWorkflow(`POST ${API_PATH}/workflows/${id}/activate`, id, (workflow) => {
        workflow.activeVersionId = workflow.versionId;
        return structuredClone(workflow);
      }),
    unpublishWorkflow: (id) =>
      // No version is published any more.
      onWorkflow(`POST ${API_PATH}/workflows/${id}/deactivate`, id, (workflow) => {
        workflow.activeVersionId = null;
        return structuredClone(workflow);
      }),
    archiveWorkflow: (id) =>
      onWorkflow(`POST ${API_PATH}/workflows/${id}/archive`, id, (workflow) => {
        workflow.isArchived = true;
        return structuredClone(workflow);
      }),
    unarchiveWorkflow: (id) =>
      onWorkflow(`POST ${API_PATH}/workflows/${id}/unarchive`, id, (workflow) => {
        workflow.isArchived = false;
        return structuredClone(workflow);
      }),
    deleteWorkflow: (id) =>
      // Gone for good: the next call on this id answers 404.
      onWorkflow(`DELETE ${API_PATH}/workflows/${id}`, id, (workflow) => {
        workflows.splice(workflows.indexOf(workflow), 1);
        return structuredClone(workflow);
      }),
    listCredentials: () => answer(`GET ${API_PATH}/credentials`, (call) => answered(call, structuredClone(credentials))),
    listCommunityPackages: () => answer(`GET ${API_PATH}/community-packages`, (call) => answered(call, structuredClone(communityPackages))),
    listTags: () => answer(`GET ${API_PATH}/tags`, (call) => answered(call, structuredClone(tags))),
    createTag: (name) =>
      answer(`POST ${API_PATH}/tags`, (call) => {
        if (tags.some((tag) => tag.name === name)) {
          return err(httpError(call, 409, 'Tag already exists'));
        }
        const tag: N8nTag = { id: fakeTagId(newId('t')), name };
        tags.push(tag);
        return answered(call, structuredClone(tag));
      }),
    updateWorkflowTags: (id, tagIds) => {
      const call = `PUT ${API_PATH}/workflows/${id}/tags`;
      return answer(call, () => {
        const workflow = workflows.find((candidate) => candidate.id === id);
        const chosen = tagIds.map((tagId) => tags.find((tag) => tag.id === tagId));
        if (workflow === undefined || chosen.some((tag) => tag === undefined)) {
          return err(httpError(call, 404, 'Not Found'));
        }
        workflow.tags = chosen.filter((tag): tag is N8nTag => tag !== undefined);
        return answered(call, structuredClone(workflow.tags));
      });
    },
    callWebhook: (path) =>
      // The published workflow with a webhook node on `path` runs, unless it is still warming up (404).
      answer(`POST /webhook/${path}`, (call) => {
        const workflow = workflows.find((candidate) => !candidate.isArchived && candidate.activeVersionId !== null && webhookNodeOn(candidate, path) !== undefined);
        const start = workflow === undefined ? undefined : webhookNodeOn(workflow, path);
        if (workflow === undefined || start === undefined) {
          return err(httpError(call, 404, `The requested webhook "POST ${path}" is not registered.`));
        }
        const count = (webhookCalls.get(workflow.id) ?? 0) + 1;
        webhookCalls.set(workflow.id, count);
        if (count <= webhookWarmup) {
          return err(httpError(call, 404, `The requested webhook "POST ${path}" is not registered.`));
        }
        executions.push(runWorkflow(String(executions.length + 1), workflow, start, execution));
        return answered(call, '{"message":"Workflow was started"}');
      }),
    listExecutions: (workflowId) =>
      answer(`GET ${API_PATH}/executions`, (call) =>
        answered(call, executions.filter((run) => run.workflowId === workflowId).reverse().map(({ id, workflowId: of, status }): N8nExecutionSummary => ({ id, workflowId: of, status }))),
      ),
    getExecution: (id) =>
      answer(`GET ${API_PATH}/executions/${id}`, (call) => {
        const run = executions.find((candidate) => candidate.id === id);
        return run === undefined ? err(httpError(call, 404, 'Not Found')) : answered(call, structuredClone(run));
      }),
  };

  /** Routes one HTTP request to the client door, then renders its answer as n8n would. */
  const answerHttp = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = init?.method ?? 'GET';
    requests.push(`${method} ${url.href}`);
    if (url.pathname === '/healthz') {
      return respondToProbe(await client.checkHealth());
    }
    if (url.pathname.startsWith('/webhook/') && method === 'POST') {
      const answer = await client.callWebhook(url.pathname.slice('/webhook/'.length).split('/').map(decodeURIComponent).join('/'));
      return answer.ok ? new Response(answer.value.body, { status: answer.value.status }) : respond(answer);
    }
    if (!url.pathname.startsWith(`${API_PATH}/`)) {
      return noRoute(method, url);
    }
    const [resource = '', rawId = '', sub = '', ...rest] = url.pathname.slice(API_PATH.length + 1).split('/').map(decodeURIComponent);
    if (rest.length > 0) {
      return noRoute(method, url);
    }
    const id = isWorkflowId(rawId) ? rawId : undefined;
    const body = parseBody(init);
    if (id === undefined) {
      return answerCollection(`${method} ${resource}${sub === '' ? '' : `/${sub}`}`, body, method, url);
    }
    switch (`${method} ${resource}/{id}${sub === '' ? '' : `/${sub}`}`) {
    case 'GET workflows/{id}':
      return respond(await client.getWorkflow(id));
    case 'PUT workflows/{id}':
      return isWorkflowBody(body) ? respond(await client.updateWorkflow(id, body)) : invalidBody();
    case 'POST workflows/{id}/activate':
      return respond(await client.publishWorkflow(id));
    case 'POST workflows/{id}/deactivate':
      return respond(await client.unpublishWorkflow(id));
    case 'GET executions/{id}': {
      const run = await client.getExecution(rawId);
      return run.ok ? new Response(JSON.stringify(executionBody(run.value.body)), { status: run.value.status }) : respond(run);
    }
    case 'POST workflows/{id}/archive':
      return respond(await client.archiveWorkflow(id));
    case 'POST workflows/{id}/unarchive':
      return respond(await client.unarchiveWorkflow(id));
    case 'DELETE workflows/{id}':
      return respond(await client.deleteWorkflow(id));
    case 'PUT workflows/{id}/tags':
      return isTagIdList(body) ? respond(await client.updateWorkflowTags(id, body.map((tag) => tag.id))) : invalidBody();
    default:
      return noRoute(method, url);
    }
  };

  /** Routes a request with no workflow id in its path. */
  const answerCollection = async (route: string, body: unknown, method: string, url: URL): Promise<Response> => {
    switch (route) {
    case 'GET openapi.yml': {
      const spec = await client.readApiSpec();
      return spec.ok ? new Response(spec.value.body, { status: spec.value.status }) : respond(spec);
    }
    case 'GET workflows':
      // The key check asks for one workflow and reads the status, never the body. Any other limit lists them.
      return url.searchParams.get('limit') === '1' ? respondToProbe(await client.checkApiKey()) : respondPage(await client.listWorkflows(), url);
    case 'POST workflows':
      return isWorkflowBody(body) ? respond(await client.createWorkflow(body)) : invalidBody();
    case 'GET credentials':
      return respondPage(await client.listCredentials(), url);
    case 'GET community-packages':
      return respond(await client.listCommunityPackages());
    case 'GET executions': {
      const workflowId = url.searchParams.get('workflowId') ?? '';
      if (!isWorkflowId(workflowId)) {
        return invalidBody();
      }
      const listed = await client.listExecutions(workflowId);
      return listed.ok
        ? new Response(JSON.stringify({ data: listed.value.body.map((run) => ({ ...run, id: Number(run.id) })), nextCursor: null }), { status: listed.value.status })
        : respond(listed);
    }
    case 'GET tags':
      // One page holds every tag: nextCursor is null.
      return respond(await client.listTags(), 'page');
    case 'POST tags':
      return isRecord(body) && typeof body.name === 'string' ? respond(await client.createTag(body.name)) : invalidBody();
    default:
      return noRoute(method, url);
    }
  };

  const api: N8nApi = {
    request: async ({ method, path, body }): Promise<Result<ApiCallAnswer, ApiCallFailure>> => {
      const url = new URL(`https://n8n.example.com${API_PATH}${path}`);
      const call = `${method} ${url.pathname}`;
      try {
        const response = await answerHttp(url, { method, ...(body === undefined ? {} : { body }) });
        const text = await response.text();
        if (response.ok) {
          return ok({ call, status: response.status, body: text });
        }
        const message = errorMessage(text);
        return err({ kind: 'http-error', call, status: response.status, body: text, ...(message === undefined ? {} : { message }) });
      } catch (error) {
        return err({ kind: 'unreachable', call, reason: error instanceof Error ? error.message : String(error) });
      }
    },
  };

  return { client, fetch: answerHttp, api, workflows, tags, credentials, calls, requests, executions, created };
}

/** The node of `workflow` that serves the webhook `path`: a webhook node whose `path` parameter is `path`. */
function webhookNodeOn(workflow: N8nWorkflow, path: string): string | undefined {
  for (const node of workflow.nodes) {
    if (isRecord(node) && node.type === 'n8n-nodes-base.webhook' && isRecord(node.parameters) && node.parameters.path === path && typeof node.name === 'string') {
      return node.name;
    }
  }
  return undefined;
}

/** Runs `workflow` from its node `start`, as `FakeExecutionOptions` describes, into execution `id`. */
function runWorkflow(id: string, workflow: N8nWorkflow, start: string, options: FakeExecutionOptions): N8nExecution {
  const base = { id, workflowId: workflow.id };
  if (options.running === true) {
    return { ...base, status: 'running', runs: {} };
  }
  const nodes = new Map(workflow.nodes.filter(isRecord).map((node) => [String(node.name), node]));
  const runs: N8nExecution['runs'] = {};
  // Every node puts all its items on its first output, so each edge reads output 0 of the run that fed it.
  const queue: { node: string; input: unknown[]; source: N8nRunSource[] }[] = [{ node: start, input: [{ headers: {}, params: {}, query: {}, body: {} }], source: [] }];
  for (let step = queue.shift(); step !== undefined; step = queue.shift()) {
    const { node, input, source } = step;
    const failure = options.errors?.[node];
    if (failure !== undefined) {
      runs[node] = [...(runs[node] ?? []), { outputs: [], source, error: failure }];
      return { ...base, status: 'error', runs, error: { message: failure, node } };
    }
    const output = options.outputs?.[node] ?? literalItems(nodes.get(node)) ?? input;
    runs[node] = [...(runs[node] ?? []), { outputs: [structuredClone(output)], source }];
    const from: N8nRunSource = { node, output: 0, run: (runs[node]?.length ?? 1) - 1 };
    const outputs = workflow.connections[node];
    const main: unknown = isRecord(outputs) ? outputs.main : undefined;
    for (const list of Array.isArray(main) ? main : []) {
      for (const edge of Array.isArray(list) ? list : []) {
        if (isRecord(edge) && typeof edge.node === 'string') {
          queue.push({ node: edge.node, input: output, source: [from] });
        }
      }
    }
  }
  return { ...base, status: 'success', runs };
}

/** The `json` of the items a Code node returns when its code is `return <JSON list of items>;`, else undefined. */
function literalItems(node: Record<string, unknown> | undefined): unknown[] | undefined {
  if (node?.type !== 'n8n-nodes-base.code' || !isRecord(node.parameters) || typeof node.parameters.jsCode !== 'string') {
    return undefined;
  }
  const literal = /^return ([\s\S]*);$/.exec(node.parameters.jsCode.trim());
  if (literal === null) {
    return undefined;
  }
  const value: unknown = JSON.parse(literal[1] ?? '[]');
  return Array.isArray(value) ? value.map((item: unknown) => (isRecord(item) ? item.json : item)) : undefined;
}

/** An execution as `GET /executions/{id}?includeData=true` sends it. */
function executionBody({ id, workflowId, status, runs, error }: N8nExecution): Record<string, unknown> {
  const runData = Object.fromEntries(
    Object.entries(runs).map(([node, list]) => [
      node,
      list.map((run) => ({
        data: { main: run.outputs.map((items) => items.map((json) => ({ json }))) },
        source: run.source.map(({ node: previousNode, output, run: index }) => ({ previousNode, previousNodeOutput: output, previousNodeRun: index })),
        ...(run.error === undefined ? {} : { error: { message: run.error } }),
      })),
    ]),
  );
  const failure = error === undefined ? {} : { error: { message: error.message, ...(error.node === undefined ? {} : { node: { name: error.node } }) } };
  return { id: Number(id), workflowId, status, finished: status === 'success', data: { resultData: { runData, ...failure } } };
}

function answered<T>(call: string, body: T): Result<ApiAnswer<T>, ApiFailure> {
  return ok({ call, status: 200, body });
}

/**
 * An answer as n8n sends it: JSON, or a `{ data, nextCursor }` page of one. Unreachable becomes a network error, and
 * an invalid response a body that is not JSON.
 */
function respond<T>(result: Result<ApiAnswer<T>, ApiFailure>, shape: 'json' | 'page' = 'json'): Response {
  if (result.ok) {
    const { body, status } = result.value;
    return new Response(JSON.stringify(shape === 'page' ? { data: body, nextCursor: null } : body), { status });
  }
  const failure = result.error;
  switch (failure.kind) {
  case 'http-error':
    return new Response(failure.message === undefined ? '' : JSON.stringify({ message: failure.message }), { status: failure.status });
  case 'invalid-response':
    return new Response('<html>not the n8n API</html>', { status: failure.status });
  case 'unreachable':
    // A plain Error: the client reports its message as the reason, so `reason` comes back unchanged.
    throw new Error(failure.reason);
  }
}

/** One page of a list, as n8n pages it: `limit` items from the offset in `cursor`, then the cursor of the next page. */
function respondPage<T>(result: Result<ApiAnswer<T[]>, ApiFailure>, url: URL): Response {
  if (!result.ok) {
    return respond(result);
  }
  const { body, status } = result.value;
  const limit = Number(url.searchParams.get('limit') ?? '100');
  const offset = Number(url.searchParams.get('cursor') ?? '0');
  const next = offset + limit;
  return new Response(JSON.stringify({ data: body.slice(offset, next), nextCursor: next < body.length ? String(next) : null }), { status });
}

/** A workflow as the list shows it: without its content. */
function listed({ id, name, tags, isArchived, createdAt, versionId, activeVersionId }: N8nWorkflow): N8nListedWorkflow {
  return structuredClone({ id, name, tags, isArchived, ...(createdAt === undefined ? {} : { createdAt }), versionId, activeVersionId });
}

function respondToProbe(result: Result<ProbeAnswer, ProbeFailure>): Response {
  if (result.ok) {
    return new Response('{"status":"ok"}', { status: result.value.status });
  }
  const failure = result.error;
  switch (failure.kind) {
  case 'http-error':
    return new Response('', { status: failure.status });
  case 'unreachable':
    throw new Error(failure.reason);
  }
}

/** The `message` of a JSON error body, as n8n writes it. */
function errorMessage(text: string): string | undefined {
  try {
    const body: unknown = JSON.parse(text);
    return isRecord(body) && typeof body.message === 'string' ? body.message : undefined;
  } catch {
    return undefined;
  }
}

function noRoute(method: string, url: URL): Response {
  return new Response(JSON.stringify({ message: `The fake n8n has no route for ${method} ${url.pathname}` }), { status: 404 });
}

function invalidBody(): Response {
  return new Response(JSON.stringify({ message: 'request/body is invalid' }), { status: 400 });
}

function parseBody(init: RequestInit | undefined): unknown {
  if (typeof init?.body !== 'string') {
    return undefined;
  }
  const parsed: unknown = JSON.parse(init.body);
  return parsed;
}

function isWorkflowBody(value: unknown): value is N8nWorkflowBody {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    Array.isArray(value.nodes) &&
    isRecord(value.connections) &&
    isRecord(value.settings)
  );
}

/** The body of `PUT /workflows/{id}/tags`: a list of `{ id }`. */
function isTagIdList(value: unknown): value is { id: TagId }[] {
  return Array.isArray(value) && value.every((entry: unknown) => isRecord(entry) && isTagId(entry.id));
}

/**
 * A `fetch` for several instances at once: each request goes to the `fakeN8n` of its origin (`https://dev.example.com`).
 * A request to another origin is a bug in the test, so it throws.
 */
export function fakeN8nByOrigin(instances: Record<string, FakeN8n>): typeof fetch {
  return (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const { origin } = new URL(input instanceof Request ? input.url : input);
    const instance = instances[origin];
    if (instance === undefined) {
      return Promise.reject(new Error(`no fake n8n instance at ${origin}`));
    }
    return instance.fetch(input, init);
  };
}

/**
 * A selected target, ready to run on, for the use cases of core: `name`, `client` (usually `fakeN8n().client`), the
 * instance at `url` (without trailing slash, as `parseProjectConfig` cleans it up) and the folder `workflows`.
 */
export function fakeConnectedTarget(
  name: string,
  client: N8nClient,
  { url = 'https://n8n.example.com', workflows = './workflows', tag = true }: { url?: string; workflows?: string; tag?: boolean } = {},
): ConnectedTarget {
  return { name, workflows, tag, client, connection: { url: { value: url, source: 'boilerlift.config.ts' }, apiKey: { value: 'secret', source: 'boilerlift.config.ts' } } };
}
