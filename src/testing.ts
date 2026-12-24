// Package subpath 'boilerlift/testing': what the author's own tests import. Apart from index.ts, since it reads the
// project files and reaches n8n. It wires the use case of core/temporary-test/ to this Node process, and is the one
// place that throws an expected failure (ADR 0028).
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { CONFIG_FILE } from '#src/core/config/project-config';
import { runTemporaryTest } from '#src/core/temporary-test/run-temporary-test';
import { TemporaryWorkflowErrorKind, TemporaryWorkflowOptions, TemporaryWorkflowRun } from '#src/core/temporary-test/temporary-test.model';
import { loadCredentialsFiles, loadProjectConfig, loadWorkflowFile } from '#src/services/fs/project-files';
import { createN8nClient } from '#src/services/n8n/n8n-client';

export type {
  TemporaryWorkflowErrorKind,
  TemporaryWorkflowFailure,
  TemporaryWorkflowItem,
  TemporaryWorkflowNode,
  TemporaryWorkflowOptions,
  TemporaryWorkflowRun,
} from '#src/core/temporary-test/temporary-test.model';

/** What `runTemporaryWorkflow` throws when there is no finished run. `kind` tells the cases apart. */
export class TemporaryWorkflowError extends Error {
  override readonly name = 'TemporaryWorkflowError';
  readonly kind: TemporaryWorkflowErrorKind;

  constructor(kind: TemporaryWorkflowErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

/**
 * Runs the workflow file at `path` (from the project root, the current folder) on the n8n instance of a target, as a
 * temporary workflow built from the local file, and returns the data of the run, for the test to check. Every node
 * without a mock runs for real. The temporary workflow is removed after the run; the draft and the published version
 * never change.
 *
 * A run that failed is returned, with `status: 'failed'`. With no finished run, it throws a `TemporaryWorkflowError`.
 */
export async function runTemporaryWorkflow(path: string, options: TemporaryWorkflowOptions): Promise<TemporaryWorkflowRun> {
  const cwd = process.cwd();
  const result = await runTemporaryTest(path, options, {
    cwd,
    loadProjectConfig: () => loadProjectConfig(join(cwd, CONFIG_FILE), join(cwd, '.env'), process.env),
    loadCredentialsFiles: (dir) => loadCredentialsFiles(cwd, dir),
    loadWorkflowFile: (file) => loadWorkflowFile(cwd, file),
    connect: (config) => createN8nClient({ config, fetch: globalThis.fetch }),
    clock: { now: () => Date.now(), sleep: (ms) => new Promise((done) => setTimeout(done, ms)) },
    runId: () => randomUUID().slice(0, 8),
    // eslint-disable-next-line no-console -- a test has no other output for a leftover that must not fail it
    warn: (message) => console.warn(message),
  });
  if (!result.ok) {
    throw new TemporaryWorkflowError(result.error.kind, result.error.message);
  }
  return result.value;
}
