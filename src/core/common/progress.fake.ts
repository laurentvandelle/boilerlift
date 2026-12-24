import { Progress, ProgressStep } from '#src/core/common/progress.model';

/** A progress port that records every step, in order. */
export interface FakeProgress {
  progress: Progress;
  steps: ProgressStep[];
}

export function fakeProgress(): FakeProgress {
  const steps: ProgressStep[] = [];
  return { progress: (step): void => void steps.push(step), steps };
}
