import { isRecord } from '#src/core/common/is-record';
import { SmokeDefinition, SmokeFile, SmokeFileLoader } from '#src/core/compile/smoke.model';

/** The smoke file next to the workflow file at `workflowPath`, whose default export is `smoke`. */
export function fakeSmokeFile(workflowPath: string, smoke: SmokeDefinition | Record<string, unknown>): SmokeFile {
  return { path: workflowPath.replace(/\.workflow\.ts$/, '.workflow.smoke.ts'), content: smoke };
}

/**
 * A `SmokeFileLoader` over the smoke files of each folder, by folder; a folder it does not list reads as empty. Each
 * file is a copy, but its hooks (`before`, `after`) are the functions given, which a copy cannot hold.
 */
export function fakeSmokeLoader(byFolder: Record<string, SmokeFile[]>): SmokeFileLoader {
  return (folder) => Promise.resolve((byFolder[folder] ?? []).map(copyFile));
}

function copyFile(file: SmokeFile): SmokeFile {
  if (!('content' in file) || !isRecord(file.content)) {
    return structuredClone(file);
  }
  const content = Object.fromEntries(Object.entries(file.content).map(([key, value]) => [key, typeof value === 'function' ? value : structuredClone(value)]));
  return { path: file.path, content };
}
