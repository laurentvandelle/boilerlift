import { LocalWorkflow } from '#src/core/compile/workflow.model';
import { Result, err, ok } from '#src/core/common/result';
import { describeFailure } from '#src/core/deliver/deploy-failure';
import { CommunityNode, MissingNode, MissingNodeReason, NodeCheck, NodeStop, WorkflowError } from '#src/core/deliver/deploy.model';
import { byStableName } from '#src/core/deliver/plan-deploy.rules';
import { COMMUNITY_PACKAGE_LIST_SCOPE } from '#src/core/n8n/n8n-api';
import { ApiAnswer, ApiFailure, N8nCommunityPackage, N8nInstalledNode } from '#src/core/n8n/n8n.model';

/**
 * What stands before the last dot of a node type that is not a community node: the packages n8n ships itself
 * (`@n8n/mcp-registry` holds the nodes n8n builds from its MCP registry), and `CUSTOM`, the private nodes loaded from a
 * folder of the server.
 */
const NOT_COMMUNITY: ReadonlySet<string> = new Set(['n8n-nodes-base', '@n8n/n8n-nodes-langchain', '@n8n/mcp-registry', 'CUSTOM']);

/** The endings n8n adds to the type of a node it also offers as an AI tool. The package lists the node without them. */
const TOOL_ENDINGS = ['HitlTool', 'Tool'] as const;

/** Every community node of the workflows, by stable name, then in the order of the file. A type with no package in it is left out. */
export function communityNodes(workflows: LocalWorkflow[]): CommunityNode[] {
  return byStableName(workflows).flatMap(({ stableName, nodes }) =>
    nodes.flatMap(({ name, type, typeVersion, disabled }): CommunityNode[] => {
      const packageName = type.slice(0, Math.max(0, type.lastIndexOf('.')));
      return packageName === '' || NOT_COMMUNITY.has(packageName)
        ? []
        : [{ workflow: stableName, node: name, type, typeVersion, packageName, disabled: disabled === true }];
    }),
  );
}

/**
 * What the installed packages mean for the community nodes of a target. A missing node that is not disabled stops the
 * run, and so does a list that fails because the instance is unreachable or rejects the key (401). Any other failed
 * list leaves the nodes `not-checked`, and the deploy goes on.
 */
export function decideNodeCheck(
  nodes: CommunityNode[],
  listed: Result<ApiAnswer<N8nCommunityPackage[]>, ApiFailure>,
  target: string,
): Result<NodeCheck, NodeStop> {
  if (!listed.ok) {
    const failure = listed.error;
    return failure.kind === 'unreachable' || (failure.kind === 'http-error' && failure.status === 401)
      ? err({ error: describeFailure(failure) })
      : ok({ status: 'not-checked', nodes, cause: describeUnreadable(failure) });
  }
  const packages = new Map(listed.value.body.map((installed) => [installed.packageName, installed]));
  const missing = nodes.flatMap((node): MissingNode[] => {
    const reason = missingReason(node, packages.get(node.packageName));
    return reason === undefined ? [] : [{ ...node, ...reason }];
  });
  const nodeCheck: NodeCheck = { status: 'checked', missing };
  const blocking = missing.filter(({ disabled }) => !disabled);
  if (blocking.length === 0) {
    return ok(nodeCheck);
  }
  const names = [...new Set(blocking.map(({ packageName }) => packageName))].join(', ');
  return err({
    nodeCheck,
    error: {
      kind: 'nodes-missing',
      call: listed.value.call,
      detail: `${blocking.length} community ${blocking.length === 1 ? 'node' : 'nodes'} missing on target ${target}, from ${names}`,
      hint: 'Install or update the package in n8n → Settings → Community nodes, then run deploy again, or use --skip-node-check if it was installed by hand on the server',
      missing: blocking,
    },
  });
}

/** Why the instance cannot run `node`, or nothing when it can. */
function missingReason({ type, typeVersion }: CommunityNode, installed: N8nCommunityPackage | undefined): MissingNodeReason | undefined {
  if (installed === undefined) {
    return { reason: 'package-not-installed' };
  }
  if (installed.failedLoading) {
    return { reason: 'package-not-loaded' };
  }
  const found = installedNode(type, installed);
  if (found === undefined) {
    return { reason: 'not-in-package' };
  }
  return typeVersion > found.latestVersion ? { reason: 'version-too-new', latestVersion: found.latestVersion } : undefined;
}

/** The node of the package under its exact type first, so a node whose own name ends in `Tool` matches, then without its AI tool ending. */
function installedNode(type: string, { installedNodes }: N8nCommunityPackage): N8nInstalledNode | undefined {
  const types = [type, ...TOOL_ENDINGS.filter((ending) => type.endsWith(ending)).map((ending) => type.slice(0, -ending.length))];
  return types.map((candidate) => installedNodes.find((node) => node.type === candidate)).find((node) => node !== undefined);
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
