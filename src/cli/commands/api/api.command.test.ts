import { describe, expect, test } from 'vitest';
import { CommandContext } from '#src/cli/cli.model';
import {
  FAKE_DEV_URL as DEV_URL,
  FAKE_PROD_URL as PROD_URL,
  FakeLockFile,
  fakeContext,
  fakeLockFile,
  fakeSingleTarget,
  fakeTwoTargets,
  fakeProgressOutput,
} from '#src/cli/cli.fake';
import { apiCommand } from '#src/cli/commands/api/api.command';
import { FakeN8n, fakeN8n, fakeN8nByOrigin, httpError, unreachable } from '#src/core/n8n/n8n.fake';
import { runCli } from '#src/cli/run-cli';

const API_KEY = 'super-secret-key';

/** An api context on the single target `dev` at https://n8n.example.com, with API_KEY. */
function context(overrides: Partial<CommandContext>): CommandContext {
  return fakeContext({ registry: [apiCommand], loadProjectConfig: fakeSingleTarget('https://n8n.example.com', API_KEY), ...overrides });
}

function args(...positionals: string[]): { positionals: string[]; values: Record<string, string> } {
  return { positionals, values: {} };
}

describe('apiCommand', () => {
  test('Should print the answer pretty-printed and exit 0 when n8n answers with JSON', async () => {
    const n8n = fakeN8n({ tags: [{ id: 't1', name: 'billing' }] });

    const result = await apiCommand.run(args('get', '/tags'), context({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: '{\n  "data": [\n    {\n      "id": "t1",\n      "name": "billing"\n    }\n  ],\n  "nextCursor": null\n}\n',
      stderr: '',
    });
    expect(n8n.requests).toEqual(['GET https://n8n.example.com/api/v1/tags']);
  });

  test('Should send the body given as the third argument when the method takes one', async () => {
    const n8n = fakeN8n();

    const result = await apiCommand.run(args('POST', '/tags', '{"name":"billing"}'), context({ fetch: n8n.fetch }));

    expect(result.exitCode).toBe(0);
    expect(n8n.tags.map((tag) => tag.name)).toEqual(['billing']);
  });

  test('Should send the whole of stdin as the body when the body is -', async () => {
    const n8n = fakeN8n();
    const ctx = context({ fetch: n8n.fetch, readStdin: () => Promise.resolve('{"name":"from-stdin"}\n') });

    const result = await apiCommand.run(args('POST', '/tags', '-'), ctx);

    expect(result.exitCode).toBe(0);
    expect(n8n.tags.map((tag) => tag.name)).toEqual(['from-stdin']);
  });

  test('Should exit 1 with a hint to pipe the JSON and send nothing when the body is - and stdin is a terminal', async () => {
    const n8n = fakeN8n();

    const result = await apiCommand.run(args('POST', '/tags', '-'), context({ fetch: n8n.fetch, isInteractive: true }));

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr:
        'The body is -, but stdin is a terminal: nothing pipes the JSON in.\n' +
        '→ cat body.json | lift api POST /workflows -\n\n' +
        'Usage: lift api <METHOD> <path> [body | -] [--target <name>]\n',
    });
    expect(n8n.requests).toEqual([]);
  });

  test('Should exit 1 and send nothing when stdin is not valid JSON', async () => {
    const n8n = fakeN8n();
    const ctx = context({ fetch: n8n.fetch, readStdin: () => Promise.resolve('name=x') });

    const result = await apiCommand.run(args('PUT', '/tags/t1', '-'), ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^The body is not valid JSON: /);
    expect(n8n.requests).toEqual([]);
  });

  test.each([
    [['GET'], 'lift api needs a method and a path.'],
    [['HEAD', '/tags'], 'Unknown method "HEAD": use one of GET, POST, PUT, PATCH, DELETE.'],
    [['GET', 'tags'], 'Invalid path "tags": write the part after /api/v1, starting with one /.'],
    [['GET', '//tags'], 'Invalid path "//tags": write the part after /api/v1, starting with one /.'],
    [['GET', '/tags', '{}'], 'GET takes no body.'],
    [['POST', '/tags', '{name}'], 'The body is not valid JSON: '],
    [['POST', '/tags', '{}', 'extra'], 'Too many arguments: extra'],
  ])('Should exit 1 with a usage error and send nothing when the arguments are %j', async (positionals, reason) => {
    const n8n = fakeN8n();

    const result = await apiCommand.run(args(...positionals), context({ fetch: n8n.fetch }));

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(reason);
    expect(result.stderr).toContain('Usage: lift api <METHOD> <path> [body | -] [--target <name>]\n');
    expect(n8n.requests).toEqual([]);
  });

  test('Should exit 4 with the API key hint when n8n answers 401', async () => {
    const n8n = fakeN8n({ failures: [httpError('GET /api/v1/tags', 401, 'unauthorized')] });

    const result = await apiCommand.run(args('GET', '/tags'), context({ fetch: n8n.fetch }));

    expect(result.exitCode).toBe(4);
    expect(result.stderr).toBe(
      '✗ GET /api/v1/tags : HTTP 401: the API key is rejected\n' +
        '  → Create a key in n8n → Settings → n8n API, then set it as the apiKey of the target in boilerlift.config.ts, through the environment variable it reads\n',
    );
  });

  test("Should exit 14 with n8n's body on stdout and the status on stderr when n8n answers 403", async () => {
    const n8n = fakeN8n({ failures: [httpError('GET /api/v1/credentials', 403, 'Forbidden')] });

    const result = await apiCommand.run(args('GET', '/credentials'), context({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 14,
      stdout: '{\n  "message": "Forbidden"\n}\n',
      stderr: '✗ GET /api/v1/credentials : HTTP 403: Forbidden\n',
    });
  });

  test('Should never print the API key when n8n echoes it back', async () => {
    const n8n = fakeN8n();

    const result = await apiCommand.run(args('GET', `/nothing/${API_KEY}`), context({ fetch: n8n.fetch }));

    expect(result.exitCode).toBe(14);
    expect(`${result.stdout}${result.stderr}`).not.toContain(API_KEY);
    expect(result.stdout).toContain('/api/v1/nothing/••••');
  });

  test('Should send the API key of the target when it makes the call', async () => {
    const calls: RequestInit[] = [];
    const n8n = fakeN8n();
    const fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      calls.push(init ?? {});
      return n8n.fetch(input, init);
    };

    await apiCommand.run(args('GET', '/tags'), context({ fetch }));

    expect(calls[0]?.headers).toEqual(expect.objectContaining({ 'X-N8N-API-KEY': API_KEY }));
  });

  test('Should call the instance of the named target when --target names one of several', async () => {
    const dev = fakeN8n();
    const prod = fakeN8n();
    const ctx = context({ loadProjectConfig: fakeTwoTargets(), fetch: fakeN8nByOrigin({ [DEV_URL]: dev, [PROD_URL]: prod }) });

    const result = await apiCommand.run({ positionals: ['GET', '/tags'], values: { target: 'prod' } }, ctx);

    expect(result.exitCode).toBe(0);
    expect(prod.requests).toEqual([`GET ${PROD_URL}/api/v1/tags`]);
    expect(dev.requests).toEqual([]);
  });

  test('Should exit 1 and name --target alone as the fix when several targets are declared and none is named', async () => {
    const result = await apiCommand.run(args('GET', '/tags'), context({ loadProjectConfig: fakeTwoTargets() }));

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'boilerlift.config.ts declares several targets, and the command names none.\nAvailable targets: dev, prod\nName one with --target <name>.\n',
    });
  });

  test('Should exit 1 without reading any workflow folder when there is no boilerlift.config.ts', async () => {
    const ctx = context({ loadProjectConfig: () => Promise.resolve({ kind: 'missing' }), isDirectory: () => Promise.resolve(false) });

    const result = await apiCommand.run(args('GET', '/tags'), ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('No boilerlift.config.ts in this folder.');
  });
});

describe('lift api progress', () => {
  test('Should show no progress step while it reads stdin, only once the request starts, when the body is -', async () => {
    const progress = fakeProgressOutput();
    const readStdin = (): Promise<string> => Promise.resolve('{"name":"billing"}').finally(() => progress.events.push('(stdin read)'));
    const ctx = context({ fetch: fakeN8n().fetch, readStdin, progressOutput: progress.output });

    await apiCommand.run(args('POST', '/tags', '-'), ctx);

    expect(progress.events).toEqual([
      'Loading the project',
      '(clear)',
      '(stdin read)',
      'Calling n8n',
      '(clear)',
    ]);
  });
});

// The whole output through runCli: exit code, stdout and stderr, byte for byte.

const REFUSED = 'connect ECONNREFUSED 127.0.0.1:5678';

/** A context of apiCommand on the single target `dev` at https://n8n.example.com, with an empty lock file. */
function runCliContext(overrides: Partial<CommandContext> = {}, lock: FakeLockFile = fakeLockFile()): CommandContext {
  return fakeContext({ registry: [apiCommand], loadProjectConfig: fakeSingleTarget(), ...lock.context, ...overrides });
}

/** An instance that cannot be reached on `call`, the first call of the command. */
function unreachableOn(call: string): FakeN8n {
  return fakeN8n({ failures: [unreachable(call, REFUSED)] });
}

describe('lift api, whole output through runCli', () => {
  test('Should print the answer of n8n when the call succeeds', async () => {
    const n8n = fakeN8n({ tags: [{ id: 't1', name: 'billing' }] });

    const result = await runCli(['api', 'GET', '/tags'], runCliContext({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `{
  "data": [
    {
      "id": "t1",
      "name": "billing"
    }
  ],
  "nextCursor": null
}
`,
      stderr: '',
    });
  });

  test('Should print the reason and the usage line when the method is unknown', async () => {
    const ctx = runCliContext();

    const result = await runCli(['api', 'FOO', '/workflows'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `Unknown method "FOO": use one of GET, POST, PUT, PATCH, DELETE.

Usage: lift api <METHOD> <path> [body | -] [--target <name>]
`,
    });
  });

  test('Should print the reason, its fix and the usage line when the body is read from a terminal', async () => {
    const ctx = runCliContext({ isInteractive: true });

    const result = await runCli(['api', 'POST', '/workflows', '-'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `The body is -, but stdin is a terminal: nothing pipes the JSON in.
→ cat body.json | lift api POST /workflows -

Usage: lift api <METHOD> <path> [body | -] [--target <name>]
`,
    });
  });

  test('Should stop on the call when the instance cannot be reached', async () => {
    const n8n = unreachableOn('GET /api/v1/tags');

    const result = await runCli(['api', 'GET', '/tags'], runCliContext({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 3,
      stdout: '',
      stderr: `✗ GET /api/v1/tags : cannot reach https://n8n.example.com: connect ECONNREFUSED 127.0.0.1:5678
  → Check that the instance is up, and the url of target "dev" in boilerlift.config.ts
`,
    });
  });
});
