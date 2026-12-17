import { SmokeDefinition, SmokeFile, SmokeFileLoader } from '#src/core/compile/smoke.model';

/** The smoke file next to the workflow file at `workflowPath`, whose default export is `smoke`. */
export function fakeSmokeFile(workflowPath: string, smoke: SmokeDefinition | Record<string, unknown>): SmokeFile {
  return { path: workflowPath.replace(/\.workflow\.ts$/, '.workflow.smoke.ts'), content: smoke };
}

/** A `SmokeFileLoader` over the smoke files of each folder, by folder; a folder it does not list reads as empty. */
export function fakeSmokeLoader(byFolder: Record<string, SmokeFile[]>): SmokeFileLoader {
  return (folder) => Promise.resolve(structuredClone(byFolder[folder] ?? []));
}
