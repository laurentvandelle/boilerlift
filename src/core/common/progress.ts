import { Progress, TargetProgress } from '#src/core/common/progress.model';

/** The progress of one target, reported through `progress`. */
export function targetProgress(progress: Progress, target: string): TargetProgress {
  return {
    start: (phase): void => progress({ phase, target }),
    pass: (phase, total): ((workflow: string) => void) => {
      let index = 0;
      return (workflow) => {
        index += 1;
        progress({ phase, target, workflow, index, total });
      };
    },
  };
}

/** Reports nothing: a run that shows no progress (`runTemporaryWorkflow`). */
export const NO_PROGRESS: TargetProgress = targetProgress(() => undefined, '');
