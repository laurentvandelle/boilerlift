import { TargetProgress } from '#src/core/common/progress.model';
import { LocalWorkflow, StableName } from '#src/core/compile/workflow.model';
import { Result } from '#src/core/common/result';
import { describeFailure } from '#src/core/deliver/deploy-failure';
import { checkNodes } from '#src/core/deliver/check-nodes';
import { DeployInput, DeployPlan } from '#src/core/deliver/deploy.model';
import { byStableName, decideSpec, decideSteps, stoppedPlan, stopsReading } from '#src/core/deliver/plan-deploy.rules';
import { resolveCredentials } from '#src/core/deliver/resolve-credentials';
import { ApiAnswer, ApiFailure, N8nClient, N8nWorkflow, WorkflowId } from '#src/core/n8n/n8n.model';

/**
 * Computes what deploy would do, with reads only: the API spec, then the community packages of the instance and
 * the native nodes of its n8n version, when workflows use such nodes (`checkNodes`), then its credentials when they use `credential()`
 * (`resolveCredentials`), then one GET per workflow the lock file records (ADR 0009). A missing node or a missing
 * credential stops the plan before any workflow, and the first stop wins. A workflow on the instance that the lock file does not record is never
 * read. It never writes. The actions are decided by `decideSteps` (`plan-deploy.rules.ts`).
 */
export async function planDeploy(input: DeployInput): Promise<DeployPlan> {
  const { client, managed, progress } = input;
  progress.start('check-nodes');
  const spec = decideSpec(await client.readApiSpec());
  if (!spec.ok) {
    return stoppedPlan(spec.error);
  }
  const checked = await checkNodes(input, spec.value);
  if (!checked.ok) {
    const { error, ...checks } = checked.error;
    return { ...stoppedPlan(error), ...checks };
  }
  const resolved = await resolveCredentials({ ...input, command: 'deploy' });
  if (!resolved.ok) {
    const { error } = resolved;
    return { ...stoppedPlan(error.kind === 'list-failed' ? describeFailure(error.failure) : error), ...checked.value };
  }
  const drafts = await readDrafts(resolved.value, managed, client, progress);
  return { ...decideSteps(resolved.value, managed, drafts), ...checked.value };
}

/** One GET per recorded workflow, in stable-name order, until a read fails in a way that stops the run. */
async function readDrafts(
  workflows: LocalWorkflow[],
  managed: ReadonlyMap<StableName, WorkflowId>,
  client: N8nClient,
  progress: TargetProgress,
): Promise<Map<StableName, Result<ApiAnswer<N8nWorkflow>, ApiFailure>>> {
  const drafts = new Map<StableName, Result<ApiAnswer<N8nWorkflow>, ApiFailure>>();
  const starting = progress.pass('read-draft', workflows.filter(({ stableName }) => managed.has(stableName)).length);
  for (const workflow of byStableName(workflows)) {
    const id = managed.get(workflow.stableName);
    if (id === undefined) {
      continue;
    }
    starting(workflow.stableName);
    const draft = await client.getWorkflow(id);
    drafts.set(workflow.stableName, draft);
    if (!draft.ok && stopsReading(draft.error)) {
      break;
    }
  }
  return drafts;
}
