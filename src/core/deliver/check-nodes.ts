import { Result, ok } from '#src/core/common/result';
import { communityNodes, decideNodeCheck } from '#src/core/deliver/check-nodes.rules';
import { DeployInput, NodeCheck, NodeStop } from '#src/core/deliver/deploy.model';

/**
 * The node check: whether the instance can run every community node the workflows use. Reads only: it lists the
 * installed packages once, and only when a workflow uses a community node and `skipNodeCheck` is off. What the list
 * means is decided by `decideNodeCheck` (`check-nodes.rules.ts`).
 */
export async function checkNodes({ workflows, client, target, skipNodeCheck = false }: DeployInput): Promise<Result<NodeCheck, NodeStop>> {
  const nodes = communityNodes(workflows);
  if (nodes.length === 0) {
    return ok({ status: 'not-needed' });
  }
  if (skipNodeCheck) {
    return ok({ status: 'skipped', nodes });
  }
  return decideNodeCheck(nodes, await client.listCommunityPackages(), target);
}
