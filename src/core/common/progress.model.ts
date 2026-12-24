/** A pass over workflows, one progress step per workflow: what the command does to each one. */
export type WorkflowPhase =
  | 'plan-smoke'
  | 'smoke'
  | 'read-workflow'
  | 'publish'
  | 'read-draft'
  | 'deploy'
  | 'tag'
  | 'remove';

/** A wait that is not about one workflow. */
export type SinglePhase =
  | 'load-project'
  | 'check-nodes'
  | 'list-workflows'
  | 'read-credentials'
  | 'check-connection'
  | 'call-api'
  | 'fetch-template'
  | 'create-files';

/**
 * One thing a command is doing while it runs, tagged by `phase`. A step of a pass over workflows names its workflow (a
 * stable name), its target, and its place in the pass: `index` starts at 1, and `total` counts the workflows that pass
 * handles on that target. `target` is absent for a wait that belongs to no target. The CLI writes the words.
 */
export type ProgressStep =
  | { phase: SinglePhase; target?: string }
  | { phase: WorkflowPhase; target: string; workflow: string; index: number; total: number };

/**
 * The progress port: a use case calls it when a progress step starts. The step lasts until the next one, or the end of
 * the command. It returns nothing and never fails, so progress cannot change what a command does.
 */
export type Progress = (step: ProgressStep) => void;

/** The progress port of one target: every step it reports names that target. */
export interface TargetProgress {
  /** Starts a step that is not about one workflow. */
  start: (phase: SinglePhase) => void;
  /** Opens a pass over `total` workflows. Call what it returns as each workflow starts: it counts them. */
  pass: (phase: WorkflowPhase, total: number) => (workflow: string) => void;
}
