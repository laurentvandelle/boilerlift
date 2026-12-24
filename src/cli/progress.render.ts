import { ProgressText } from '#src/cli/cli.model';
import { ProgressStep, SinglePhase, WorkflowPhase } from '#src/core/common/progress.model';

/** What each phase reads as. A step on one workflow adds its name and its place in the pass. */
const PHASE_LABELS: Record<SinglePhase | WorkflowPhase, string> = {
  'load-project': 'Loading the project',
  'plan-smoke': 'Planning smoke tests',
  smoke: 'Smoke testing',
  'read-workflow': 'Reading workflows',
  publish: 'Publishing',
  'check-nodes': 'Checking nodes',
  'read-draft': 'Reading drafts',
  deploy: 'Deploying',
  tag: 'Tagging',
  'list-workflows': 'Listing workflows',
  remove: 'Removing',
  'read-credentials': 'Reading credentials',
  'check-connection': 'Checking the connection',
  'call-api': 'Calling n8n',
  'fetch-template': 'Downloading the project template',
  'create-files': 'Creating files',
};

/**
 * The text of a progress step: `Smoke testing orders (2/5)`, or `Smoke testing orders on staging (2/5)` when the
 * command runs on several targets (`severalTargets`).
 */
export function progressText(step: ProgressStep, { severalTargets }: { severalTargets: boolean }): ProgressText {
  const label = PHASE_LABELS[step.phase];
  const target = severalTargets && step.target !== undefined ? ` on ${step.target}` : '';
  if ('workflow' in step) {
    return { before: `${label} `, workflow: step.workflow, after: `${target} (${step.index}/${step.total})` };
  }
  return { before: `${label}${target}`, workflow: '', after: '' };
}
