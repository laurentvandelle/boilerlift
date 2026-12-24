import { targetProgress } from '#src/core/common/progress';
import { loadOnce } from '#src/core/common/load-once';
import { CREDENTIALS_DIR, targetCredentials } from '#src/core/compile/credential-lists';
import { CredentialsFile } from '#src/core/compile/credential.model';
import { loadSmokes, workflowPathOf } from '#src/core/compile/load-smokes';
import { loadWorkflows } from '#src/core/compile/load-workflows';
import { LocalWorkflow } from '#src/core/compile/workflow.model';
import { everyTargetReady } from '#src/core/common/every-target-ready';
import { managedIds, readLock } from '#src/core/lock/lock-file';
import { ConnectedTarget } from '#src/core/n8n/n8n.model';
import { applyPublish, planPublish } from '#src/core/publish/publish';
import {
  PublishApplied,
  PublishPorts,
  PublishRun,
  PublishTargetsInput,
  ReadyPublish,
  TargetPublishPlan,
  TargetPublished,
} from '#src/core/publish/publish.model';
import { decidePublishSmokes, isSmokeBlocking } from '#src/core/publish/publish.rules';
import { planSmokeTests, runSmokeTargets } from '#src/core/smoke/smoke-targets';
import { ReadyPlan, SmokeReport, SmokeRunOptions } from '#src/core/smoke/smoke.model';
import { pairSmokes } from '#src/core/smoke/smoke.rules';

/**
 * Reads every selected target, then says what publish does next. Every target is read before anything is published:
 * if one is not ready, nothing is published on any target (`held-back`). Publish asks for a confirmation only when a
 * draft is waiting somewhere (`needs-confirmation`). Reads only. Each ready target also carries the smoke tests of its
 * drafts waiting to be published that have a smoke file (ADR 0026), or, with `skipSmoke`, the ones it skips.
 */
export async function planPublishTargets({ targets, names, skipSmoke }: PublishTargetsInput, ports: PublishPorts): Promise<PublishRun> {
  // Read once, before the workflow files: the lists give `credential()` its types.
  const credentials = await ports.loadCredentialsFiles(CREDENTIALS_DIR);
  const folders = targets.map(({ workflows }) => workflows);
  const loadWorkflowFiles = await loadOnce(folders, ports.loadWorkflowFiles);
  const loadSmokeFiles = await loadOnce(folders, ports.loadSmokeFiles);
  const plans: TargetPublishPlan[] = [];
  for (const target of targets) {
    plans.push(await planTarget(target, names, skipSmoke, credentials, { ...ports, loadWorkflowFiles, loadSmokeFiles }));
  }
  const ready = everyTargetReady(plans);
  if (!ready.ok) {
    return { kind: 'held-back', plans: ready.error };
  }
  const waiting = ready.value.some(({ workflows }) => workflows.some(({ action }) => action === 'to-publish'));
  return { kind: waiting ? 'needs-confirmation' : 'ready', ready: ready.value };
}

/**
 * Runs the smoke tests of every ready target, one after another, then publishes the plan of each target, in order. A
 * smoke test that fails or times out lets the others run, so every failure shows; one that cannot run (the instance
 * is unreachable, rejects the API key, or does not create the smoke temp workflow) stops every smoke test at once.
 * Either way nothing is published, on any target (`smoke-blocked`). `options` are those of `lift smoke` but
 * `haltOnStop`, which publish always sets.
 */
export async function applyPublishTargets(ready: readonly ReadyPublish[], options: Omit<SmokeRunOptions, 'haltOnStop'>): Promise<PublishApplied> {
  const plans: ReadyPlan[] = ready.filter(({ smokes }) => smokes.length > 0).map(({ target, smokes }) => ({ kind: 'ready', target, smokes, untested: [] }));
  const ran = plans.length === 0 ? [] : await runSmokeTargets(plans, { ...options, haltOnStop: true });
  const reports = new Map(ran.map(({ target, report }) => [target.name, report]));
  const smokesOf = (plan: ReadyPublish): ReturnType<typeof decidePublishSmokes> =>
    decidePublishSmokes(
      plan.workflows,
      new Set(plan.smokes.map(({ workflow }) => workflow.stableName)),
      new Set(plan.skipped),
      reports.get(plan.target.name),
    );
  const runOf = (plan: ReadyPublish): TargetPublished['smoke'] => smokeRunOf(reports.get(plan.target.name));
  if (isSmokeBlocking([...reports.values()])) {
    return {
      kind: 'smoke-blocked',
      targets: ready.map((plan) => {
        const smokes = smokesOf(plan);
        return { target: plan.target, workflows: plan.workflows.map((workflow) => ({ ...workflow, smoke: smokes.get(workflow.stableName) ?? null })), smoke: runOf(plan) };
      }),
    };
  }
  const published: TargetPublished[] = [];
  for (const plan of ready) {
    published.push({ target: plan.target, report: await applyPublish(plan.workflows, plan.target.client, smokesOf(plan), targetProgress(options.progress, plan.target.name)), smoke: runOf(plan) });
  }
  return { kind: 'published', targets: published };
}

function smokeRunOf(report: SmokeReport | undefined): TargetPublished['smoke'] {
  if (report === undefined) {
    return { leftovers: { removed: [], failed: [] } };
  }
  return { leftovers: report.leftovers, ...(report.error === undefined ? {} : { error: report.error }) };
}

/**
 * The confirmation rule of publish: Enter (an empty answer), `y` or `yes`, in any case, publishes. Any other answer, or a
 * closed stdin (`undefined`), is a no. The default is yes, since publish only makes reviewed drafts run.
 */
export function isPublishConfirmed(answer: string | undefined): boolean {
  const word = answer?.trim().toLowerCase();
  return word === '' || word === 'y' || word === 'yes';
}

/** Reads the files, the lock file and the instance of one target, and works out what publish would do there. */
async function planTarget(
  target: ConnectedTarget,
  names: string[],
  skipSmoke: boolean,
  credentials: readonly CredentialsFile[],
  { loadWorkflowFiles, loadSmokeFiles, lock: store, progress }: PublishPorts,
): Promise<TargetPublishPlan> {
  const loaded = loadWorkflows(await loadWorkflowFiles(target.workflows));
  if (!loaded.ok) {
    return { kind: 'invalid-files', target, problems: loaded.error };
  }
  const smokeFiles = await loadSmokeFiles(target.workflows);
  const smokes = skipSmoke ? undefined : loadSmokes(smokeFiles);
  const paired = smokes === undefined ? undefined : smokes.ok ? pairSmokes(loaded.value, smokes.value) : smokes;
  if (paired !== undefined && !paired.ok) {
    return { kind: 'invalid-smoke-files', target, problems: paired.error };
  }
  const lock = await readLock(store);
  if (!lock.ok) {
    return { kind: 'invalid-lock-file', target, error: lock.error };
  }
  const plan = await planPublish({
    workflows: loaded.value,
    client: target.client,
    managed: managedIds(lock.value, target.connection.url.value),
    names,
    target: target.name,
    credentials: targetCredentials(credentials, target.name),
    progress: targetProgress(progress, target.name),
  });
  if (plan.kind !== 'ready') {
    return { kind: 'not-ready', target, plan };
  }
  const waiting = new Set(plan.workflows.flatMap(({ stableName, action }) => (action === 'to-publish' ? [stableName] : [])));
  const toPublish: LocalWorkflow[] = loaded.value.filter(({ stableName }) => waiting.has(stableName));
  if (paired === undefined) {
    // --skip-smoke: a smoke file is only looked for, never loaded, so a broken one does not stop publish.
    const withFile = new Set(smokeFiles.map(({ path }) => workflowPathOf(path)));
    return { kind: 'ready', target, workflows: plan.workflows, smokes: [], skipped: toPublish.filter(({ path }) => withFile.has(path)).map(({ stableName }) => stableName) };
  }
  const planned = await planSmokeTests(target, toPublish, paired.value, credentials, targetProgress(progress, target.name));
  if (!planned.ok) {
    return { kind: 'not-ready', target, plan: { kind: 'stopped', error: planned.error } };
  }
  return { kind: 'ready', target, workflows: plan.workflows, smokes: planned.value, skipped: [] };
}
