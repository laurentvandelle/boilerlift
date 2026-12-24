import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CommandContext, ProgressOutput } from '#src/cli/cli.model';
import { onProcessStop } from '#src/cli/process-stop';
import { liveProgress, plainProgress } from '#src/cli/progress-output';
import { COMMANDS } from '#src/cli/registry';
import { isRecord } from '#src/core/common/is-record';
import { CONFIG_FILE } from '#src/core/config/project-config';
import { Bounded } from '#src/core/smoke/smoke.model';
import {
  ask,
  createFile,
  isDirectory,
  loadCredentialsFiles,
  loadProjectConfig,
  loadSmokeFiles,
  loadWorkflowFiles,
  readLockFile,
  readPath,
  readStream,
  writeTextFile,
  writeTextFileInFolder,
} from '#src/services/fs/project-files';
import { fetchProjectTemplate, gitRunner } from '#src/services/git/project-template';

/**
 * The CommandContext of this Node process, which bin.ts hands to runCli: its environment, Node version, terminals and
 * `fetch`, the progress on stderr, the Boilerlift version, the file adapters of services/fs/ with every path resolved from `cwd`, the
 * Project template fetch of services/git/, and its clock and random run ids.
 */
export function nodeContext(cwd: string): CommandContext {
  return {
    version: packageVersion(),
    registry: COMMANDS,
    loadProjectConfig: () => loadProjectConfig(join(cwd, CONFIG_FILE), join(cwd, '.env'), process.env),
    isDirectory: (path) => isDirectory(resolve(cwd, path)),
    nodeVersion: process.versions.node,
    fetch: globalThis.fetch,
    loadWorkflowFiles: (dir) => loadWorkflowFiles(cwd, dir),
    loadSmokeFiles: (dir) => loadSmokeFiles(cwd, dir),
    readLockFile: (path) => readLockFile(resolve(cwd, path)),
    writeLockFile: (path, text) => writeTextFile(resolve(cwd, path), text),
    loadCredentialsFiles: (dir) => loadCredentialsFiles(cwd, dir),
    writeCredentialsFile: (path, text) => writeTextFileInFolder(resolve(cwd, path), text),
    ask: (prompt) => ask(prompt, { input: process.stdin, output: process.stderr }),
    readStdin: () => readStream(process.stdin),
    isInteractive: process.stdin.isTTY === true,
    color: outputColor(process.env, process.stdout.isTTY === true && process.stderr.isTTY === true),
    progressOutput: progressOutput(process.env),
    readPath: (path) => readPath(resolve(cwd, path)),
    fetchProjectTemplate: (version) => fetchProjectTemplate(version, { tempDir: tmpdir(), git: gitRunner(process.env) }),
    createFile: (path, text) => createFile(resolve(cwd, path), text),
    now: () => Date.now(),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    within: <T>(promise: Promise<T>, ms: number): Promise<Bounded<T>> => {
      let timer: NodeJS.Timeout | undefined;
      const timedOut = new Promise<Bounded<T>>((done) => {
        timer = setTimeout(() => done({ status: 'timed-out' }), ms);
      });
      const settled = promise.then((value): Bounded<T> => ({ status: 'settled', value }));
      return Promise.race([settled, timedOut]).finally(() => clearTimeout(timer));
    },
    newRunId: () => randomUUID().slice(0, 8),
  };
}

/**
 * `CommandContext.progressOutput`: a live line when stderr is a terminal that can erase a line, else plain lines. stdout
 * does not count, for its colour either: `lift status > out.txt` still shows the live line.
 */
function progressOutput(env: NodeJS.ProcessEnv): ProgressOutput {
  const { stdout, stderr } = process;
  if (stderr.isTTY !== true || env['TERM'] === 'dumb') {
    return plainProgress(stderr);
  }
  return liveProgress({ stdout, stderr, color: outputColor(env, true), now: () => Date.now(), onStop: onProcessStop });
}

/** `CommandContext.color`: `FORCE_COLOR` first (`0` or `false` turn colour off), then `NO_COLOR`, then the terminals. */
function outputColor(env: NodeJS.ProcessEnv, terminals: boolean): boolean {
  const force = env['FORCE_COLOR'];
  if (force !== undefined) {
    return force !== '0' && force !== 'false';
  }
  if ((env['NO_COLOR'] ?? '') !== '') {
    return false;
  }
  return terminals;
}

/** The version in the boilerlift package.json, two folders above this file (`src/cli/` or `dist/cli/`). */
function packageVersion(): string {
  const path = join(__dirname, '..', '..', 'package.json');
  const packageJson: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isRecord(packageJson) || typeof packageJson.version !== 'string') {
    throw new Error(`${path} has no version`);
  }
  return packageJson.version;
}
