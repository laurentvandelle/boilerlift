import { ApiCallOutcome } from '#src/core/api/api-call.model';
import { Target } from '#src/core/config/config.model';

/** What lift api prints: the outcome of its one call, and the target it was sent to. */
export interface ApiOutput {
  target: Target;
  outcome: ApiCallOutcome;
}
