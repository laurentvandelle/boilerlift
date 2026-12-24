import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { dirname, join } from 'node:path';
import { describe, expect, onTestFinished, test } from 'vitest';
import { loadWorkflows } from '#src/core/compile/load-workflows';
import {
  createFile,
  isDirectory,
  isFile,
  loadCredentialsFiles,
  loadProjectConfig,
  loadSmokeFiles,
  loadWorkflowFile,
  loadWorkflowFiles,
  readLockFile,
  readPath,
  readStream,
  writeTextFile,
  writeTextFileInFolder,
} from '#src/services/fs/project-files';

const WORKFLOW = { name: 'Invoice sync', nodes: [], connections: {} };

/** The text of a `.workflow.ts` file whose default export is `content`. */
function workflowModule(content: object): string {
  return `const workflow: object = ${JSON.stringify(content)};\nexport default workflow;\n`;
}

/** A new empty folder in the system temp folder, deleted when the test ends. */
async function tempFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'boilerlift-project-files-'));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

/** Writes `content` to `path` under `folder`, creating the folders on the way. */
async function write(folder: string, path: string, content: string): Promise<void> {
  const file = join(folder, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

describe('loadSmokeFiles', () => {
  test('Should read only the smoke files of every subfolder, sorted, when the folder holds workflow and smoke files', async () => {
    const cwd = await tempFolder();
    const smoke = { trigger: 'Start', input: [{}], expected: {} };
    await write(cwd, 'workflows/crm/import.workflow.ts', workflowModule(WORKFLOW));
    await write(cwd, 'workflows/crm/import.workflow.smoke.ts', workflowModule(smoke));
    await write(cwd, 'workflows/billing.workflow.smoke.ts', workflowModule(smoke));

    const files = await loadSmokeFiles(cwd, 'workflows');

    expect(files).toEqual([
      { path: 'workflows/billing.workflow.smoke.ts', content: smoke },
      { path: 'workflows/crm/import.workflow.smoke.ts', content: smoke },
    ]);
  });
});

describe('loadWorkflowFile', () => {
  test('Should read only that file, with its path from the folder, when another workflow file is broken', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'workflows/crm/import.workflow.ts', workflowModule(WORKFLOW));
    await write(cwd, 'workflows/broken.workflow.ts', "throw new Error('boom');\n");

    const file = await loadWorkflowFile(cwd, './workflows/crm/import.workflow.ts');

    expect(file).toEqual({ path: 'workflows/crm/import.workflow.ts', content: WORKFLOW });
  });

  test('Should return an error of the file when it does not exist', async () => {
    const cwd = await tempFolder();

    const file = await loadWorkflowFile(cwd, 'workflows/nope.workflow.ts');

    expect(file).toEqual({ path: 'workflows/nope.workflow.ts', error: 'no such file' });
  });
});

describe('loadWorkflowFiles', () => {
  test('Should read the files of every subfolder, sorted, with paths from the folder when the workflows are nested', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'workflows/zeta.workflow.ts', workflowModule(WORKFLOW));
    await write(cwd, 'workflows/crm/import.workflow.ts', workflowModule(WORKFLOW));
    await write(cwd, 'workflows/billing/invoice.workflow.ts', workflowModule(WORKFLOW));

    const files = await loadWorkflowFiles(cwd, 'workflows');

    expect(files).toEqual([
      { path: 'workflows/billing/invoice.workflow.ts', content: WORKFLOW },
      { path: 'workflows/crm/import.workflow.ts', content: WORKFLOW },
      { path: 'workflows/zeta.workflow.ts', content: WORKFLOW },
    ]);
  });

  test('Should skip every file under node_modules when the folder holds one', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'workflows/a.workflow.ts', workflowModule(WORKFLOW));
    await write(cwd, 'workflows/node_modules/some-package/package.json', '{"name":"some-package"}');
    await write(cwd, 'workflows/crm/node_modules/b.workflow.ts', workflowModule(WORKFLOW));

    const files = await loadWorkflowFiles(cwd, 'workflows');

    expect(files.map((file) => file.path)).toEqual(['workflows/a.workflow.ts']);
  });

  test('Should skip the other files when the folder holds files that are not .workflow.ts', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'workflows/a.workflow.ts', workflowModule(WORKFLOW));
    await write(cwd, 'workflows/notes.md', '# Notes\n');
    await write(cwd, 'workflows/helper.ts', 'export const helper = 1;\n');
    await write(cwd, 'workflows/export.json', JSON.stringify(WORKFLOW));

    const files = await loadWorkflowFiles(cwd, 'workflows');

    expect(files.map((file) => file.path)).toEqual(['workflows/a.workflow.ts']);
  });

  test('Should load only orders when the folder holds orders.workflow.ts and invoices.json', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'workflows/orders.workflow.ts', workflowModule(WORKFLOW));
    await write(cwd, 'workflows/invoices.json', JSON.stringify(WORKFLOW));

    const loaded = loadWorkflows(await loadWorkflowFiles(cwd, 'workflows'));

    expect(loaded).toMatchObject({ ok: true, value: [{ stableName: 'orders', path: 'workflows/orders.workflow.ts' }] });
  });

  test('Should report no duplicate stable name when the folder holds orders.workflow.ts and orders.json', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'workflows/orders.workflow.ts', workflowModule(WORKFLOW));
    await write(cwd, 'workflows/orders.json', JSON.stringify(WORKFLOW));

    const loaded = loadWorkflows(await loadWorkflowFiles(cwd, 'workflows'));

    expect(loaded).toMatchObject({ ok: true, value: [{ stableName: 'orders', path: 'workflows/orders.workflow.ts' }] });
  });

  test('Should give no workflow and no problem when the only file of the folder is an invalid .json', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'workflows/broken.json', '{ not json');

    const loaded = loadWorkflows(await loadWorkflowFiles(cwd, 'workflows'));

    expect(loaded).toEqual({ ok: true, value: [] });
  });

  test('Should return the error of that file when a .workflow.ts file throws on import', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'workflows/throws.workflow.ts', "throw new Error('boom');\n");

    const files = await loadWorkflowFiles(cwd, 'workflows');

    expect(files).toEqual([{ path: 'workflows/throws.workflow.ts', error: 'boom' }]);
  });

  test('Should resolve [] when the folder does not exist', async () => {
    const cwd = await tempFolder();

    const files = await loadWorkflowFiles(cwd, 'workflows');

    expect(files).toEqual([]);
  });

  test('Should reject when the folder cannot be read for another reason than being missing', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'workflows', 'a file, not a folder');

    const loading = loadWorkflowFiles(cwd, 'workflows');

    await expect(loading).rejects.toMatchObject({ code: 'ENOTDIR' });
  });
});

describe('readLockFile and writeTextFile', () => {
  test('Should read the text of the lock file when the folder has one', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'boilerlift.lock.json', '{"version":1,"instances":{}}\n');

    const text = await readLockFile(join(cwd, 'boilerlift.lock.json'));

    expect(text).toBe('{"version":1,"instances":{}}\n');
  });

  test('Should read undefined when the folder has no lock file', async () => {
    const cwd = await tempFolder();

    const text = await readLockFile(join(cwd, 'boilerlift.lock.json'));

    expect(text).toBeUndefined();
  });

  test('Should write the whole lock file under the folder when it writes the lock file', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'boilerlift.lock.json', 'old text that is longer than the new one\n');

    const written = await writeTextFile(join(cwd, 'boilerlift.lock.json'), '{}\n');

    expect({ written, text: await readFile(join(cwd, 'boilerlift.lock.json'), 'utf8') }).toEqual({ written: { ok: true, value: undefined }, text: '{}\n' });
  });

  test('Should return the reason when the lock file cannot be written', async () => {
    const cwd = await tempFolder();
    await mkdir(join(cwd, 'boilerlift.lock.json'));

    const written = await writeTextFile(join(cwd, 'boilerlift.lock.json'), '{}\n');

    expect({ ok: written.ok, namesTheFile: !written.ok && written.error.reason.includes('boilerlift.lock.json') }).toEqual({
      ok: false,
      namesTheFile: true,
    });
  });
});

describe('loadProjectConfig and isDirectory', () => {
  test('Should return the default export of boilerlift.config.ts when the folder has one', async () => {
    const cwd = await tempFolder();
    const config = { targets: { dev: { url: 'https://n8n.example.com', apiKey: 'secret', workflows: './workflows' } } };
    await write(cwd, 'boilerlift.config.ts', `const config: object = ${JSON.stringify(config)};\nexport default config;\n`);

    const file = await loadProjectConfig(join(cwd, 'boilerlift.config.ts'), join(cwd, '.env'), process.env);

    expect(file).toEqual({ kind: 'loaded', content: config });
  });

  test('Should return missing when the folder has no boilerlift.config.ts', async () => {
    const cwd = await tempFolder();

    const file = await loadProjectConfig(join(cwd, 'boilerlift.config.ts'), join(cwd, '.env'), process.env);

    expect(file).toEqual({ kind: 'missing' });
  });

  test('Should let boilerlift.config.ts read a variable of .env from process.env when the environment does not set it', async () => {
    const cwd = await tempFolder();
    onTestFinished(() => {
      delete process.env.BOILERLIFT_TEST_FROM_FILE;
    });
    await write(cwd, '.env', 'BOILERLIFT_TEST_FROM_FILE=from-file\n');
    await write(cwd, 'boilerlift.config.ts', 'export default { key: process.env.BOILERLIFT_TEST_FROM_FILE };\n');

    const file = await loadProjectConfig(join(cwd, 'boilerlift.config.ts'), join(cwd, '.env'), process.env);

    expect(file).toEqual({ kind: 'loaded', content: { key: 'from-file' } });
  });

  test('Should keep the value of the environment when .env sets the same variable', async () => {
    const cwd = await tempFolder();
    process.env.BOILERLIFT_TEST_IN_BOTH = 'from-env';
    onTestFinished(() => {
      delete process.env.BOILERLIFT_TEST_IN_BOTH;
    });
    await write(cwd, '.env', 'BOILERLIFT_TEST_IN_BOTH=from-file\n');
    await write(cwd, 'boilerlift.config.ts', 'export default { key: process.env.BOILERLIFT_TEST_IN_BOTH };\n');

    const file = await loadProjectConfig(join(cwd, 'boilerlift.config.ts'), join(cwd, '.env'), process.env);

    expect(file).toEqual({ kind: 'loaded', content: { key: 'from-env' } });
  });

  test('Should return the reason when boilerlift.config.ts throws on import', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'boilerlift.config.ts', "throw new Error('bad config');\n");

    const file = await loadProjectConfig(join(cwd, 'boilerlift.config.ts'), join(cwd, '.env'), process.env);

    expect(file).toEqual({ kind: 'unreadable', reason: 'bad config' });
  });

  test.each([
    ['an existing folder', 'workflows/a.json', true],
    ['a file', 'workflows', false],
    ['a missing path', 'other/a.json', false],
  ])('Should tell whether the path is a folder when it is %s', async (_condition, written, expected) => {
    const cwd = await tempFolder();
    await write(cwd, written, '{}');

    const isFolder = await isDirectory(join(cwd, 'workflows'));

    expect(isFolder).toBe(expected);
  });
});

describe('loadCredentialsFiles', () => {
  test('Should import the default export of each .ts file of the folder, sorted, when the folder has lists', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'credentials/prod.ts', 'export default [{ key: "b" }];\n');
    await write(cwd, 'credentials/dev.ts', 'export default [{ key: "a" }];\n');
    await write(cwd, 'credentials/notes.md', 'not a list');

    const files = await loadCredentialsFiles(cwd, 'credentials');

    expect(files).toEqual([
      { path: 'credentials/dev.ts', content: [{ key: 'a' }] },
      { path: 'credentials/prod.ts', content: [{ key: 'b' }] },
    ]);
  });

  test('Should resolve [] when the folder does not exist', async () => {
    const cwd = await tempFolder();

    const files = await loadCredentialsFiles(cwd, 'credentials');

    expect(files).toEqual([]);
  });

  test('Should return the error of that file when a list throws on import', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'credentials/dev.ts', 'throw new Error("broken list");\n');

    const files = await loadCredentialsFiles(cwd, 'credentials');

    expect(files).toEqual([{ path: 'credentials/dev.ts', error: 'broken list' }]);
  });
});

describe('writeTextFileInFolder', () => {
  test('Should create the folder and write the whole file when the folder does not exist', async () => {
    const cwd = await tempFolder();

    const result = await writeTextFileInFolder(join(cwd, 'credentials/dev.ts'), 'export default [];\n');

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await readFile(join(cwd, 'credentials/dev.ts'), 'utf8')).toBe('export default [];\n');
  });

  test('Should return the reason when a file stands where the folder goes', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'credentials', 'a file, not a folder');

    const result = await writeTextFileInFolder(join(cwd, 'credentials/dev.ts'), 'export default [];\n');

    expect(result.ok).toBe(false);
  });
});

describe('createFile', () => {
  test('Should create the file and its folders when nothing is at the path', async () => {
    const cwd = await tempFolder();

    const creation = await createFile(join(cwd, 'my-app/workflows/hello.workflow.ts'), 'export default {};\n');

    expect([creation, await readFile(join(cwd, 'my-app/workflows/hello.workflow.ts'), 'utf8')]).toEqual([
      { status: 'created' },
      'export default {};\n',
    ]);
  });

  test('Should leave the file untouched and return exists when a file is already at the path', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'AGENTS.md', '# Mine\n');

    const creation = await createFile(join(cwd, 'AGENTS.md'), '# Template\n');

    expect([creation, await readFile(join(cwd, 'AGENTS.md'), 'utf8')]).toEqual([{ status: 'exists' }, '# Mine\n']);
  });

  test('Should return the reason, not throw, when the file cannot be written', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'notes.txt', 'a file\n');

    const creation = await createFile(join(cwd, 'notes.txt/README.md'), '# Project\n');

    expect(creation.status === 'failed' && creation.reason.includes('notes.txt')).toBe(true);
  });
});

describe('readPath', () => {
  test('Should return missing when nothing is at the path', async () => {
    const cwd = await tempFolder();

    expect(await readPath(join(cwd, 'my-app'))).toEqual({ kind: 'missing' });
  });

  test('Should return file when the path is a file', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'notes.txt', 'a file\n');

    expect(await readPath(join(cwd, 'notes.txt'))).toEqual({ kind: 'file' });
  });

  test('Should return the sorted names of its entries, files and folders, when the path is a folder', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'my-app/README.md', '# Project\n');
    await write(cwd, 'my-app/.git/HEAD', 'ref\n');

    expect(await readPath(join(cwd, 'my-app'))).toEqual({ kind: 'folder', entries: ['.git', 'README.md'] });
  });
});

describe('isFile', () => {
  test('Should tell a file from a folder and a missing path when it checks each', async () => {
    const cwd = await tempFolder();
    await write(cwd, 'notes.txt', 'a file\n');

    const checks = [await isFile(join(cwd, 'notes.txt')), await isFile(cwd), await isFile(join(cwd, 'missing'))];

    expect(checks).toEqual([true, false, false]);
  });
});

describe('readStream', () => {
  test('Should return every chunk as one UTF-8 text when the stream ends', async () => {
    const input = Readable.from([Buffer.from('{"name":'), Buffer.from('"café"}\n')]);

    await expect(readStream(input)).resolves.toBe('{"name":"café"}\n');
  });

  test('Should return an empty text when the stream ends without data', async () => {
    await expect(readStream(Readable.from([]))).resolves.toBe('');
  });
});
