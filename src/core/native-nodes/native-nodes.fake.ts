import { Result, err, ok } from '#src/core/common/result';
import { NATIVE_PACKAGES } from '#src/core/native-nodes/native-nodes';
import { NativeNodeSource, NativeNodesFailure, NativePackage } from '#src/core/native-nodes/native-nodes.model';

/** The native nodes the fakes know unless a test gives others, by full type, with their versions. */
const DEFAULT_NODES: Record<string, number[]> = {
  'n8n-nodes-base.code': [1, 2],
  'n8n-nodes-base.gmail': [1, 2, 2.1],
  'n8n-nodes-base.httpRequest': [1, 2, 3, 4, 4.1, 4.2],
  'n8n-nodes-base.manualTrigger': [1],
  'n8n-nodes-base.noOp': [1],
  'n8n-nodes-base.scheduleTrigger': [1, 1.1, 1.2],
  'n8n-nodes-base.set': [1, 2, 3, 3.1, 3.2, 3.3, 3.4],
  'n8n-nodes-base.slack': [1, 2, 2.1, 2.2, 2.3],
  'n8n-nodes-base.webhook': [1, 1.1, 2],
  '@n8n/n8n-nodes-langchain.agent': [1, 2, 3],
  '@n8n/n8n-nodes-langchain.agentTool': [2.2, 3],
};

/** The version both packages have in the fakes: the n8n version `fakeN8n` gives in its API spec. */
const FAKE_VERSION = '2.50.20';

export interface FakeNativeNodesOptions {
  /** The native nodes of every n8n version, by full type, with their versions. */
  nodes?: Record<string, number[]>;
  /** The version of the lists: `fetch` answers 404 for another one, and serves it for its minor (`2.50`). */
  version?: string;
  /** When set, every read fails with it. */
  failure?: NativeNodesFailure;
}

/** The native nodes of every n8n version, in memory, with two doors: the port, and a `fetch` answering like jsDelivr. */
export interface FakeNativeNodes {
  /** The `NativeNodeSource` port, for core tests. */
  source: NativeNodeSource;
  /** The n8n versions asked through `source`, in order. */
  reads: string[];
  /** A `fetch` that answers the requests to jsDelivr, and passes any other to `inner`, for command tests. */
  over: (inner: typeof fetch) => typeof fetch;
  /** The url of every request to jsDelivr, in order. */
  requests: string[];
}

/** One package per entry of `NATIVE_PACKAGES`, with its nodes among `nodes`. */
export function fakeNativePackages(nodes: Record<string, number[]> = DEFAULT_NODES, version = FAKE_VERSION): NativePackage[] {
  return NATIVE_PACKAGES.map((packageName) => ({
    packageName,
    version,
    nodes: Object.entries(nodes)
      .filter(([type]) => type.startsWith(`${packageName}.`))
      .map(([type, versions]) => ({ type, versions })),
  }));
}

export function fakeNativeNodes({ nodes, version = FAKE_VERSION, failure }: FakeNativeNodesOptions = {}): FakeNativeNodes {
  const packages = fakeNativePackages(nodes, version);
  const reads: string[] = [];
  const requests: string[] = [];
  const answer = (url: URL): Promise<Response> => {
    requests.push(url.href);
    if (failure?.kind === 'unreachable') {
      return Promise.reject(new Error(failure.reason));
    }
    if (failure !== undefined) {
      return Promise.resolve(new Response('', { status: failure.kind === 'not-published' ? 404 : failure.status }));
    }
    const listed = packages.find(({ packageName }) => url.pathname.startsWith(`/npm/${packageName}@`));
    const asked = /@([\d.]+)\//.exec(url.pathname)?.[1] ?? '';
    if (asked !== version && !version.startsWith(`${asked}.`)) {
      return Promise.resolve(new Response(`Couldn't find the requested release version ${asked}.`, { status: 404 }));
    }
    const body = listed?.nodes.map(({ type, versions }) => ({ name: type.slice(listed.packageName.length + 1), version: versions }));
    return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'x-jsd-version': version } }));
  };
  return {
    source: {
      listNativeNodes: (n8nVersion): Promise<Result<readonly NativePackage[], NativeNodesFailure>> => {
        reads.push(n8nVersion);
        return Promise.resolve(failure === undefined ? ok(packages) : err(failure));
      },
    },
    reads,
    over: (inner) => (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      return url.host === 'cdn.jsdelivr.net' ? answer(url) : inner(input, init);
    },
    requests,
  };
}
