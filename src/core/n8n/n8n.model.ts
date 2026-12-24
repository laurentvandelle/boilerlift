import { Result } from '#src/core/common/result';
import { Target } from '#src/core/config/config.model';

/** A workflow id on the instance. Only the client's response parsing (isWorkflowId in n8n-ids.ts) produces one. */
export type WorkflowId = string & { readonly __brand: 'WorkflowId' };

/** A tag id on the instance. Only the client's response parsing (isTagId in n8n-ids.ts) produces one. */
export type TagId = string & { readonly __brand: 'TagId' };

/** A read-only check that went through. `call` names it, for example `GET /healthz`. */
export interface ProbeAnswer {
  call: string;
  status: number;
}

export type ProbeFailure =
  | { kind: 'unreachable'; call: string; reason: string }
  | { kind: 'http-error'; call: string; status: number };

/** A public API call that went through, with its parsed body. `call` names it, for example `PUT /api/v1/workflows/abc`. */
export interface ApiAnswer<T> {
  call: string;
  status: number;
  body: T;
}

/**
 * Why a public API call failed.
 * - `unreachable`: no answer, or a network error.
 * - `http-error`: an error status, with the n8n `message` when the body has one.
 * - `invalid-response`: a success status whose body is not what the n8n public API sends (not JSON, or another shape).
 */
export type ApiFailure =
  | { kind: 'unreachable'; call: string; reason: string }
  | { kind: 'http-error'; call: string; status: number; message?: string }
  | { kind: 'invalid-response'; call: string; status: number; detail: string };

export interface N8nTag {
  id: TagId;
  name: string;
}

/** A workflow as the public API returns it. The client defaults omitted `tags` to `[]` and `isArchived` to false. */
export interface N8nWorkflowSummary {
  id: WorkflowId;
  name: string;
  tags: N8nTag[];
  /** A workflow deleted in the editor is only archived: `GET /workflows/{id}` still returns it. */
  isArchived: boolean;
  /** When the workflow was created, as n8n writes it (ISO 8601). Left out when the instance omits it. */
  createdAt?: string;
}

/**
 * The two versions of a workflow (n8n 2.35.0 or later): `versionId` is its current draft, `activeVersionId` the version
 * that is published, null when none is. The draft is not live while the two differ. The client defaults omitted ids to
 * null.
 */
export interface N8nWorkflowVersions {
  versionId: string | null;
  activeVersionId: string | null;
}

/** A workflow as `GET /api/v1/workflows` lists it: a summary and its versions, without its content. */
export interface N8nListedWorkflow extends N8nWorkflowSummary, N8nWorkflowVersions {}

/**
 * A workflow as `GET /api/v1/workflows/{id}` returns it: the top-level fields are the current draft. Omitted `settings`
 * default to `{}`; `pinData` is left out when the instance omits it or sends `null`.
 */
export interface N8nWorkflow extends N8nWorkflowSummary, N8nWorkflowVersions {
  nodes: unknown[];
  connections: Record<string, unknown>;
  settings: Record<string, unknown>;
  pinData?: Record<string, unknown>;
}

/** The fields Boilerlift writes on create and update. `pinData` is sent only when it is set. */
export interface N8nWorkflowBody {
  name: string;
  nodes: unknown[];
  connections: Record<string, unknown>;
  settings: Record<string, unknown>;
  pinData?: Record<string, unknown>;
}

/**
 * A credential as `GET /api/v1/credentials` lists it: its id, name and type. The client never reads its data, so no
 * secret ever reaches Boilerlift.
 */
export interface N8nCredential {
  id: string;
  name: string;
  type: string;
}

/**
 * Where an execution stands, as n8n names it: `success`, `error`, `crashed` and `canceled` are ended; `new`, `running`
 * and `waiting` (a Wait node) are not. Another value is kept as sent.
 */
export type N8nExecutionStatus = string;

/** An execution as `GET /api/v1/executions` lists it, without its data. */
export interface N8nExecutionSummary {
  /** n8n sends a number: the client keeps it as text. */
  id: string;
  workflowId: string;
  status: N8nExecutionStatus;
}

/**
 * One run of one node in an execution: the `json` of the items of each of its outputs, in order, where its input came
 * from (`source`; `[]` for a trigger), and its error.
 */
export interface N8nNodeRun {
  outputs: unknown[][];
  source: N8nRunSource[];
  error?: string;
}

/** Where one input of a node run came from: the upstream node, which of its outputs, and which of its runs. */
export interface N8nRunSource {
  node: string;
  output: number;
  run: number;
}

/**
 * An execution as `GET /api/v1/executions/{id}?includeData=true` returns it: the runs of each node that ran, by node
 * name, and the error that ended it, when one did.
 */
export interface N8nExecution extends N8nExecutionSummary {
  runs: Record<string, N8nNodeRun[]>;
  error?: { message: string; node?: string };
}

/** A node of an installed community package: its full type (`<package>.<node>`), and the one version of it the instance gives. */
export interface N8nInstalledNode {
  type: string;
  latestVersion: number;
}

/** An npm package installed on the instance from its community nodes settings. The client defaults an omitted `failedLoading` to false. */
export interface N8nCommunityPackage {
  packageName: string;
  /** The package is recorded as installed, but the instance could not load it: none of its nodes run. */
  failedLoading: boolean;
  installedNodes: N8nInstalledNode[];
}

export interface N8nClient {
  /** `GET /healthz`: is the instance up and reachable? */
  checkHealth(): Promise<Result<ProbeAnswer, ProbeFailure>>;
  /** `GET /api/v1/workflows?limit=1` with `X-N8N-API-KEY`: does the public API accept the key? */
  checkApiKey(): Promise<Result<ProbeAnswer, ProbeFailure>>;
  /** `GET /api/v1/openapi.yml`, without the API key: the public API spec the instance serves, as text. */
  readApiSpec(): Promise<Result<ApiAnswer<string>, ApiFailure>>;
  /** `GET /api/v1/workflows/{id}`: the workflow and its current draft. An id the instance does not know answers 404. */
  getWorkflow(id: WorkflowId): Promise<Result<ApiAnswer<N8nWorkflow>, ApiFailure>>;
  /**
   * `GET /api/v1/workflows`, every page: every workflow of the instance the API key can see, archived ones included
   * (`isArchived`).
   */
  listWorkflows(): Promise<Result<ApiAnswer<N8nListedWorkflow[]>, ApiFailure>>;
  /** `POST /api/v1/workflows`: the new workflow is never published. */
  createWorkflow(body: N8nWorkflowBody): Promise<Result<ApiAnswer<N8nWorkflowSummary>, ApiFailure>>;
  /** `PUT /api/v1/workflows/{id}?publishIfActive=false`: the change lands as a draft. */
  updateWorkflow(id: WorkflowId, body: N8nWorkflowBody): Promise<Result<ApiAnswer<N8nWorkflowSummary>, ApiFailure>>;
  /**
   * `POST /api/v1/workflows/{id}/activate`, without a body: the current draft becomes the published version
   * (`activeVersionId` = `versionId`), and the workflow runs it on its triggers.
   */
  publishWorkflow(id: WorkflowId): Promise<Result<ApiAnswer<N8nWorkflowSummary>, ApiFailure>>;
  /** `POST /api/v1/workflows/{id}/deactivate`: no version is published any more, and the triggers stop. */
  unpublishWorkflow(id: WorkflowId): Promise<Result<ApiAnswer<N8nWorkflowSummary>, ApiFailure>>;
  /**
   * `POST /api/v1/workflows/{id}/archive`: archives the workflow, as a delete in the n8n editor does. It stays on the
   * instance with its id, and can be unarchived. Needs the `workflow:delete` scope.
   */
  archiveWorkflow(id: WorkflowId): Promise<Result<ApiAnswer<N8nWorkflowSummary>, ApiFailure>>;
  /** `POST /api/v1/workflows/{id}/unarchive`: brings back an archived workflow. Needs the `workflow:delete` scope. */
  unarchiveWorkflow(id: WorkflowId): Promise<Result<ApiAnswer<N8nWorkflowSummary>, ApiFailure>>;
  /**
   * `DELETE /api/v1/workflows/{id}`: deletes the workflow for good. No id of it is left on the instance, and it cannot be
   * brought back. Some n8n versions refuse to delete a workflow that is not archived: archive it first. Needs the
   * `workflow:delete` scope.
   */
  deleteWorkflow(id: WorkflowId): Promise<Result<ApiAnswer<N8nWorkflowSummary>, ApiFailure>>;
  /**
   * `GET /api/v1/credentials`, every page: the credentials of the instance the API key can see. Needs the
   * `credential:list` scope: a key without it answers 403.
   */
  listCredentials(): Promise<Result<ApiAnswer<N8nCredential[]>, ApiFailure>>;
  /**
   * `GET /api/v1/community-packages`, not paged: the community packages installed on the instance. A package installed by
   * hand on the server is not listed. Needs the `communityPackage:list` scope: a key without it answers 403.
   */
  listCommunityPackages(): Promise<Result<ApiAnswer<N8nCommunityPackage[]>, ApiFailure>>;
  /** `GET /api/v1/tags`, every page: the tags of the instance. */
  listTags(): Promise<Result<ApiAnswer<N8nTag[]>, ApiFailure>>;
  /** `POST /api/v1/tags`: a new tag. A name the instance already has answers 409. */
  createTag(name: string): Promise<Result<ApiAnswer<N8nTag>, ApiFailure>>;
  /**
   * `PUT /api/v1/workflows/{id}/tags`: the workflow's tags become exactly `tags`, so pass the ones it keeps too. Returns
   * the new list.
   */
  updateWorkflowTags(id: WorkflowId, tags: TagId[]): Promise<Result<ApiAnswer<N8nTag[]>, ApiFailure>>;
  /**
   * `POST /webhook/{path}`, without the API key: calls the production webhook `path` of a published workflow, with an
   * empty JSON body, and keeps the answer as text. Right after a publish, n8n may answer 404 for a moment.
   */
  callWebhook(path: string): Promise<Result<ApiAnswer<string>, ApiFailure>>;
  /**
   * `GET /api/v1/executions?workflowId={id}`, first page: the latest executions of the workflow, newest first, without
   * their data. Some n8n versions leave out the executions still running.
   */
  listExecutions(workflowId: WorkflowId): Promise<Result<ApiAnswer<N8nExecutionSummary[]>, ApiFailure>>;
  /** `GET /api/v1/executions/{id}?includeData=true`: the execution with the output of each node that ran. */
  getExecution(id: string): Promise<Result<ApiAnswer<N8nExecution>, ApiFailure>>;
}

/** A selected target, with the client of its n8n instance. The use cases of `core/` run on these. */
export interface ConnectedTarget extends Target {
  client: N8nClient;
}

/** The methods an API call may use. */
export type ApiMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** An API call: its method, its path after `/api/v1` (query string included), and the JSON text to send as given. */
export interface ApiRequest {
  method: ApiMethod;
  path: string;
  body?: string;
}

/** An API call that got a success status, with the body as received. `call` names it, `GET /api/v1/workflows`. */
export interface ApiCallAnswer {
  call: string;
  status: number;
  body: string;
}

/**
 * Why an API call failed.
 * - `unreachable`: no answer, or a network error, described for a person in `reason`.
 * - `http-error`: an error status, with the body as received, and the n8n `message` when the body has one.
 */
export type ApiCallFailure =
  | { kind: 'unreachable'; call: string; reason: string }
  | { kind: 'http-error'; call: string; status: number; body: string; message?: string };

/**
 * The public API of an instance, for an API call of any method and path (`lift api`). Its answer is never parsed:
 * the per-endpoint `N8nClient` stays the port of every other command (ADR 0021).
 */
export interface N8nApi {
  /** Sends `request` to `<url>/api/v1<path>` with `X-N8N-API-KEY`, and returns the body as received. */
  request(request: ApiRequest): Promise<Result<ApiCallAnswer, ApiCallFailure>>;
}
