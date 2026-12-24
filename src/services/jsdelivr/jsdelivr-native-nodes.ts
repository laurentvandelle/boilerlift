import { isRecord } from '#src/core/common/is-record';
import { Result, err, ok } from '#src/core/common/result';
import { NATIVE_PACKAGES } from '#src/core/native-nodes/native-nodes';
import { NativeNodeSource, NativeNodeType, NativeNodesFailure, NativePackage } from '#src/core/native-nodes/native-nodes.model';
import { createHttp, jsonBody } from '#src/services/http/http';
import { BodyReader, HttpAnswer, HttpFailure, JsonParser } from '#src/services/http/http.model';

const JSDELIVR = 'https://cdn.jsdelivr.net';

/** The header in which jsDelivr gives the package version it served, when the URL asks for a range such as `2.50`. */
const SERVED_VERSION = 'x-jsd-version';

export interface NativeNodeSourceOptions {
  fetch: typeof fetch;
  timeoutMs?: number;
}

/** The list a request returned: the version jsDelivr served, when it says so, and the versions of each node by name. */
interface NodeList {
  served: string | undefined;
  versions: ReadonlyMap<string, readonly number[]>;
}

/**
 * The `NativeNodeSource` port over jsDelivr (ADR 0027): the `dist/types/nodes.json` of each native package, read in
 * parallel. A package that has no version `n8nVersion` (404) is read in the newest patch of the same minor. Build one
 * per run: it keeps the answer of each version, a failure too.
 */
export function createNativeNodeSource({ fetch, timeoutMs }: NativeNodeSourceOptions): NativeNodeSource {
  const http = createHttp({ fetch, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
  const answers = new Map<string, Promise<Result<readonly NativePackage[], NativeNodesFailure>>>();

  const request = (packageName: string, version: string): Promise<Result<HttpAnswer<NodeList>, HttpFailure>> =>
    http.getRequest(listUrl(packageName, version), { response: nodeListBody });

  const readPackage = async (packageName: string, n8nVersion: string): Promise<Result<NativePackage, NativeNodesFailure>> => {
    const exact = await request(packageName, n8nVersion);
    if (exact.ok) {
      return ok(nativePackage(packageName, n8nVersion, exact.value.body));
    }
    if (!isNotFound(exact.error)) {
      return err(failureOf(exact.error, callOf(packageName, n8nVersion)));
    }
    const minor = n8nVersion.split('.').slice(0, 2).join('.');
    const nearest = await request(packageName, minor);
    if (nearest.ok) {
      return ok(nativePackage(packageName, nearest.value.body.served ?? minor, nearest.value.body));
    }
    const call = callOf(packageName, minor);
    return err(isNotFound(nearest.error) ? { kind: 'not-published', call, packageName, minor } : failureOf(nearest.error, call));
  };

  const readAll = async (n8nVersion: string): Promise<Result<readonly NativePackage[], NativeNodesFailure>> => {
    const packages: NativePackage[] = [];
    for (const read of await Promise.all(NATIVE_PACKAGES.map((packageName) => readPackage(packageName, n8nVersion)))) {
      if (!read.ok) {
        return read;
      }
      packages.push(read.value);
    }
    return ok(packages);
  };

  return {
    listNativeNodes: (n8nVersion): Promise<Result<readonly NativePackage[], NativeNodesFailure>> => {
      const answer = answers.get(n8nVersion) ?? readAll(n8nVersion);
      answers.set(n8nVersion, answer);
      return answer;
    },
  };
}

function listUrl(packageName: string, version: string): string {
  return `${JSDELIVR}/npm/${packageName}@${encodeURIComponent(version)}/dist/types/nodes.json`;
}

/** The request as a failure names it: with its host, since it does not go to the instance. */
function callOf(packageName: string, version: string): string {
  return `GET ${listUrl(packageName, version)}`;
}

function isNotFound(failure: HttpFailure): boolean {
  return failure.kind === 'http-error' && failure.status === 404;
}

function failureOf(failure: HttpFailure, call: string): NativeNodesFailure {
  switch (failure.kind) {
  case 'unreachable':
    return { kind: 'unreachable', call, reason: failure.reason };
  case 'http-error':
    return { kind: 'http-error', call, status: failure.status };
  case 'invalid-response':
    return { kind: 'invalid-response', call, status: failure.status, detail: failure.detail };
  }
}

function nativePackage(packageName: string, version: string, { versions }: NodeList): NativePackage {
  return { packageName, version, nodes: [...versions].map(([name, known]): NativeNodeType => ({ type: `${packageName}.${name}`, versions: known })) };
}

/** Reads the list, and the version jsDelivr served from the headers. */
const nodeListBody: BodyReader<NodeList> = (text, headers) => {
  const versions = jsonBody(nodeListParser)(text, headers);
  return versions.ok ? ok({ served: headers.get(SERVED_VERSION) ?? undefined, versions: versions.value }) : versions;
};

/**
 * `nodes.json`: a list where one node has one or several entries, each with its `name`, without the package, and its
 * `version`, a number or a list. The versions of a node are those of all its entries. One entry of another shape, or an
 * empty list, rejects the whole body: a list with holes would report nodes that exist as missing.
 */
const nodeListParser: JsonParser<ReadonlyMap<string, readonly number[]>> = {
  expected: 'a list of n8n nodes',
  parse: (value) => {
    if (!Array.isArray(value) || value.length === 0) {
      return undefined;
    }
    const entries: unknown[] = value;
    const versions = new Map<string, number[]>();
    for (const entry of entries) {
      const known = isRecord(entry) ? versionsOf(entry.version) : undefined;
      if (!isRecord(entry) || typeof entry.name !== 'string' || known === undefined) {
        return undefined;
      }
      versions.set(entry.name, [...new Set([...(versions.get(entry.name) ?? []), ...known])].sort((a, b) => a - b));
    }
    return versions;
  },
};

function versionsOf(value: unknown): number[] | undefined {
  const list: unknown[] = Array.isArray(value) ? value : [value];
  const versions = list.filter((version) => typeof version === 'number');
  return versions.length === list.length && versions.length > 0 ? versions : undefined;
}
