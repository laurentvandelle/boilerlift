import { TargetRun } from '#src/cli/targets.render';

/** The target a report is about: its name and the url of its instance. */
export interface SyncTarget {
  name: string;
  instance: string;
}

/** What creds sync prints: the sync of each target. */
export type CredsSyncOutput = TargetRun[];
