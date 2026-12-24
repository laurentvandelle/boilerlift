import { LocalWorkflow } from '#src/core/compile/workflow.model';
import { Result, err, ok } from '#src/core/common/result';
import { describeFailure } from '#src/core/deliver/deploy-failure';
import {
  ApiSpec,
  CommunityNode,
  MissingCommunityNode,
  MissingNativeNode,
  MissingNativeNodeReason,
  MissingNode,
  MissingNodeReason,
  NativeNode,
  NativeNodeCheck,
  NodeCheck,
  NodeChecks,
  NodeStop,
  WorkflowError,
} from '#src/core/deliver/deploy.model';
import { byStableName } from '#src/core/deliver/plan-deploy.rules';
import { COMMUNITY_PACKAGE_LIST_SCOPE } from '#src/core/n8n/n8n-api';
import { ApiAnswer, ApiFailure, N8nCommunityPackage } from '#src/core/n8n/n8n.model';
import { NATIVE_PACKAGES } from '#src/core/native-nodes/native-nodes';
import { NativeNodesFailure, NativePackage } from '#src/core/native-nodes/native-nodes.model';

const NATIVE: ReadonlySet<string> = new Set(NATIVE_PACKAGES);

/**
 * What stands before the last dot of a node type that is never checked: `@n8n/mcp-registry`, the nodes n8n builds from
 * its MCP registry, and `CUSTOM`, the private nodes loaded from a folder of the server.
 */
const NEVER_CHECKED: ReadonlySet<string> = new Set(['@n8n/mcp-registry', 'CUSTOM']);

/** The endings n8n adds to the type of a node it also offers as an AI tool. The package lists the node without them. */
const TOOL_ENDINGS = ['HitlTool', 'Tool'] as const;

const COMMUNITY_HINT =
  'Install or update the package in n8n → Settings → Community nodes, then run deploy again, or use --skip-node-check if it was installed by hand on the server';
const NATIVE_HINT = 'Fix the type or typeVersion of the native node in the workflow file, or upgrade n8n on the target, then run deploy again';

/** The checked nodes of the workflows, by kind. */
export interface UsedNodes {
  community: CommunityNode[];
  native: NativeNode[];
}

/** Every community and native node of the workflows, by stable name, then in the order of the file. A type with no package in it is left out. */
export function usedNodes(workflows: LocalWorkflow[]): UsedNodes {
  const nodes = byStableName(workflows).flatMap(({ stableName, nodes: ofWorkflow }) =>
    ofWorkflow.flatMap(({ name, type, typeVersion, disabled }) => {
      const packageName = type.slice(0, Math.max(0, type.lastIndexOf('.')));
      return packageName === '' || NEVER_CHECKED.has(packageName)
        ? []
        : [{ workflow: stableName, node: name, type, typeVersion, packageName, disabled: disabled === true }];
    }),
  );
  return { community: nodes.filter(({ packageName }) => !NATIVE.has(packageName)), native: nodes.filter(({ packageName }) => NATIVE.has(packageName)) };
}

/**
 * What the installed packages mean for the community nodes of a target. A list that fails because the instance is
 * unreachable or rejects the key (401) stops the run. Any other failed list leaves the nodes `not-checked`, and the
 * deploy goes on.
 */
export function decideNodeCheck(nodes: CommunityNode[], listed: Result<ApiAnswer<N8nCommunityPackage[]>, ApiFailure>): Result<NodeCheck, NodeStop> {
  if (!listed.ok) {
    const failure = listed.error;
    return failure.kind === 'unreachable' || (failure.kind === 'http-error' && failure.status === 401)
      ? err({ error: describeFailure(failure) })
      : ok({ status: 'not-checked', nodes, cause: describeUnreadable(failure) });
  }
  const { call, body } = listed.value;
  const packages = new Map(body.map((installed) => [installed.packageName, installed]));
  const missing = nodes.flatMap((node): MissingCommunityNode[] => {
    const reason = missingReason(node, packages.get(node.packageName));
    return reason === undefined ? [] : [{ ...node, ...reason }];
  });
  return ok({ status: 'checked', call, missing });
}

/** An instance whose API spec does not give its n8n version: its native nodes are not checked, and the deploy goes on. */
export function n8nVersionUnknown(call: string): NativeNodeCheck {
  return {
    status: 'not-checked',
    cause: {
      call,
      detail: 'the API spec does not give the n8n version',
      hint: 'Check in the n8n editor that every node loads, or upgrade n8n to a version that gives it',
    },
  };
}

/**
 * What the native nodes of `n8nVersion` mean for those of a target. A `typeVersion` is known only when the node lists
 * it. A list that could not be read leaves the nodes `not-checked`: it never stops a deploy.
 */
export function decideNativeNodeCheck(
  nodes: NativeNode[],
  { call, n8nVersion }: ApiSpec & { n8nVersion: string },
  listed: Result<readonly NativePackage[], NativeNodesFailure>,
): NativeNodeCheck {
  if (!listed.ok) {
    return { status: 'not-checked', n8nVersion, cause: describeUnread(listed.error) };
  }
  const packages = new Map(listed.value.map((native) => [native.packageName, native]));
  const missing = nodes.flatMap((node): MissingNativeNode[] => {
    const native = packages.get(node.packageName);
    const reason = native === undefined ? undefined : missingNativeReason(node, native);
    return native === undefined || reason === undefined ? [] : [{ ...node, ...reason, n8nVersion, listVersion: native.version }];
  });
  return { status: 'checked', call, n8nVersion, missing };
}

/** Stops the run when a node of either kind is missing and not disabled, with every one of them in one error. */
export function decideMissingNodes(checks: NodeChecks, target: string): Result<NodeChecks, NodeStop> {
  const { nodeCheck, nativeNodeCheck } = checks;
  const stops = [
    ...(nodeCheck.status === 'checked' ? [{ kind: 'community', call: nodeCheck.call, hint: COMMUNITY_HINT, missing: blocking(nodeCheck.missing) }] : []),
    ...(nativeNodeCheck.status === 'checked' ? [{ kind: 'native', call: nativeNodeCheck.call, hint: NATIVE_HINT, missing: blocking(nativeNodeCheck.missing) }] : []),
  ].filter(({ missing }) => missing.length > 0);
  if (stops.length === 0) {
    return ok(checks);
  }
  const hints = stops.map(({ hint }) => hint);
  return err({
    ...checks,
    error: {
      kind: 'nodes-missing',
      call: stops.map(({ call }) => call).join(', '),
      detail: stops.map(({ kind, missing }) => `${missing.length} ${kind} ${missing.length === 1 ? 'node' : 'nodes'} missing on target ${target}${origin(missing)}`).join('; '),
      hint: hints.join('. '),
      hints,
      missing: stops.flatMap(({ missing }) => missing),
    },
  });
}

/** What missing nodes of one kind were looked for in: the n8n version for native ones, their packages for community ones. */
function origin(missing: readonly MissingNode[]): string {
  const [first] = missing;
  return first !== undefined && 'n8nVersion' in first ? ` (n8n ${first.n8nVersion})` : `, from ${[...new Set(missing.map(({ packageName }) => packageName))].join(', ')}`;
}

/** The missing nodes that stop the target: a disabled one is only a warning. */
function blocking(missing: readonly MissingNode[]): MissingNode[] {
  return missing.filter(({ disabled }) => !disabled);
}

/** Why the instance cannot run the community node, or nothing when it can. */
function missingReason({ type, typeVersion }: CommunityNode, installed: N8nCommunityPackage | undefined): MissingNodeReason | undefined {
  if (installed === undefined) {
    return { reason: 'package-not-installed' };
  }
  if (installed.failedLoading) {
    return { reason: 'package-not-loaded' };
  }
  const found = findNode(type, installed.installedNodes);
  if (found === undefined) {
    return { reason: 'not-in-package' };
  }
  return typeVersion > found.latestVersion ? { reason: 'version-too-new', latestVersion: found.latestVersion } : undefined;
}

/** Why the n8n version of the list cannot run the native node, or nothing when it can. */
function missingNativeReason({ type, typeVersion }: NativeNode, { nodes }: NativePackage): MissingNativeNodeReason | undefined {
  const found = findNode(type, nodes);
  if (found === undefined) {
    return { reason: 'unknown-type' };
  }
  return found.versions.includes(typeVersion) ? undefined : { reason: 'unknown-version', availableVersions: found.versions };
}

/** The listed node under its exact type first, so a node whose own name ends in `Tool` matches, then without its AI tool ending. */
function findNode<Listed extends { type: string }>(type: string, nodes: readonly Listed[]): Listed | undefined {
  const types = [type, ...TOOL_ENDINGS.filter((ending) => type.endsWith(ending)).map((ending) => type.slice(0, -ending.length))];
  return types.map((candidate) => nodes.find((node) => node.type === candidate)).find((node) => node !== undefined);
}

/** Why the native nodes of the n8n version could not be read, and the fix. */
function describeUnread(failure: NativeNodesFailure): WorkflowError {
  const { call } = failure;
  const hint = 'Check that this machine can reach https://cdn.jsdelivr.net, where the native nodes of each n8n version are read';
  switch (failure.kind) {
  case 'unreachable':
    return { call, detail: failure.reason, hint };
  case 'http-error':
    return { call, detail: `HTTP ${failure.status}`, hint };
  case 'invalid-response':
    return { call, detail: `unexpected answer (HTTP ${failure.status}): ${failure.detail}`, hint };
  case 'not-published':
    return { call, detail: `${failure.packageName} has no published version for n8n ${failure.minor}`, hint: 'Check in the n8n editor that every node loads' };
  }
}

/** Why the packages could not be read, and the fix, for a failure that lets the deploy go on. */
function describeUnreadable(failure: Exclude<ApiFailure, { kind: 'unreachable' }>): WorkflowError {
  const { call } = failure;
  if (failure.kind === 'invalid-response') {
    return { call, detail: `unexpected answer (HTTP ${failure.status}): ${failure.detail}`, hint: 'Check the n8n instance and what stands in front of it' };
  }
  const detail = `HTTP ${failure.status}${failure.message === undefined ? '' : `: ${failure.message}`}`;
  switch (failure.status) {
  case 403:
    return {
      call,
      detail: `${detail}: the API key lacks the ${COMMUNITY_PACKAGE_LIST_SCOPE} scope`,
      hint: `Give the API key of the target the ${COMMUNITY_PACKAGE_LIST_SCOPE} scope in n8n → Settings → n8n API, or create a key that has it`,
    };
  case 404:
    return { call, detail, hint: 'Check that community packages are enabled on the instance (N8N_COMMUNITY_PACKAGES_ENABLED)' };
  default:
    return { call, detail, hint: 'Check the logs of the n8n instance' };
  }
}
