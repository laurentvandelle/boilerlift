import { Result, ok } from '#src/core/common/result';
import { decideMissingNodes, decideNativeNodeCheck, decideNodeCheck, n8nVersionUnknown, usedNodes } from '#src/core/deliver/check-nodes.rules';
import { ApiSpec, CommunityNode, DeployInput, NativeNode, NativeNodeCheck, NodeCheck, NodeChecks, NodeStop } from '#src/core/deliver/deploy.model';

/**
 * The node check: whether the instance can run every community and native node the workflows use. Reads only: the
 * installed packages when a workflow uses a community node, and the native nodes of the n8n version `spec` gives when
 * one uses a native node. Neither is read when `skipNodeCheck` is on. What they mean is decided by
 * `check-nodes.rules.ts`; both checks run before missing nodes of either kind stop the target.
 */
export async function checkNodes(input: DeployInput, spec: ApiSpec): Promise<Result<NodeChecks, NodeStop>> {
  const { community, native } = usedNodes(input.workflows);
  const nodeCheck = await checkCommunityNodes(community, input);
  if (!nodeCheck.ok) {
    return nodeCheck;
  }
  const nativeNodeCheck = await checkNativeNodes(native, spec, input);
  return decideMissingNodes({ nodeCheck: nodeCheck.value, nativeNodeCheck }, input.target);
}

async function checkCommunityNodes(nodes: CommunityNode[], { client, skipNodeCheck = false }: DeployInput): Promise<Result<NodeCheck, NodeStop>> {
  if (nodes.length === 0) {
    return ok({ status: 'not-needed' });
  }
  return skipNodeCheck ? ok({ status: 'skipped', nodes }) : decideNodeCheck(nodes, await client.listCommunityPackages());
}

async function checkNativeNodes(nodes: NativeNode[], { call, n8nVersion }: ApiSpec, { nativeNodes, skipNodeCheck = false }: DeployInput): Promise<NativeNodeCheck> {
  if (nodes.length === 0) {
    return { status: 'not-needed' };
  }
  if (skipNodeCheck) {
    return { status: 'skipped' };
  }
  return n8nVersion === undefined ? n8nVersionUnknown(call) : decideNativeNodeCheck(nodes, { call, n8nVersion }, await nativeNodes.listNativeNodes(n8nVersion));
}
