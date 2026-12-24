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
import { pingCommand } from '#src/cli/commands/ping/ping.command';
import { FakeN8n, fakeN8n, fakeN8nByOrigin, httpError, unreachable } from '#src/core/n8n/n8n.fake';
import { runCli } from '#src/cli/run-cli';

const INPUT = { positionals: [], values: {} };
const ALL = { positionals: [], values: { all: true } };
const API_KEY = 'super-secret-key';


/** A ping context on the single target `dev` at https://n8n.example.com, with API_KEY. */
function context(overrides: Partial<CommandContext>): CommandContext {
  return fakeContext({ registry: [pingCommand], nodeVersion: '24.1.0', loadProjectConfig: fakeSingleTarget('https://n8n.example.com', API_KEY), ...overrides });
}

describe('pingCommand', () => {
  test('Should exit 1 and print a starter config to copy when there is no boilerlift.config.ts', async () => {
    const ctx = context({ loadProjectConfig: () => Promise.resolve({ kind: 'missing' }) });

    const result = await pingCommand.run(INPUT, ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('export default defineConfig({\n  targets: {\n    dev: {\n      url: process.env.N8N_URL,');
  });

  test('Should exit 1 and name the target when its API key is missing', async () => {
    const ctx = context({ loadProjectConfig: fakeSingleTarget('https://n8n.example.com', '  ') });

    const result = await pingCommand.run(INPUT, ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr:
        'Missing the API key of target "dev": its "apiKey" in boilerlift.config.ts is empty.\n' +
        'Set the environment variable it reads, in your environment or in .env (for example N8N_API_KEY=your-n8n-api-key).\n',
    });
  });

  test('Should check the health, then the key, at the url of the target when it pings', async () => {
    const n8n = fakeN8n();
    const ctx = context({ fetch: n8n.fetch });

    await pingCommand.run(INPUT, ctx);

    expect(n8n.requests).toEqual(['GET https://n8n.example.com/healthz', 'GET https://n8n.example.com/api/v1/workflows?limit=1']);
  });

  test('Should never print the API key when the key is rejected', async () => {
    const n8n = fakeN8n({ failures: [httpError('GET /api/v1/workflows', 401)] });
    const ctx = context({ fetch: n8n.fetch });

    const result = await pingCommand.run(INPUT, ctx);

    expect(result.stdout).not.toContain(API_KEY);
    expect(result.stderr).not.toContain(API_KEY);
    expect(result.stdout).toContain('API key  •••• (set, from boilerlift.config.ts)');
  });

  test('Should exit 2 and show the failed Node check when Node is too old', async () => {
    const n8n = fakeN8n();
    const ctx = context({ fetch: n8n.fetch, nodeVersion: '20.11.0' });

    const result = await pingCommand.run(INPUT, ctx);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain('✗ Node     20.11.0 is too old (requires ≥ 22.18.0)');
  });

  test('Should skip the URL check without a call when Node is too old', async () => {
    const n8n = fakeN8n();
    const ctx = context({ fetch: n8n.fetch, nodeVersion: '20.11.0' });

    const result = await pingCommand.run(INPUT, ctx);

    expect(result.stdout).toContain('– URL      skipped because the Node check failed');
    expect(n8n.requests).toEqual([]);
  });

  test('Should skip the API key check when the URL is unreachable', async () => {
    const n8n = fakeN8n({ failures: [unreachable('GET /healthz', 'connection refused')] });
    const ctx = context({ fetch: n8n.fetch });

    const result = await pingCommand.run(INPUT, ctx);

    expect(result.stdout).toContain('– API key  skipped because the URL check failed');
  });

  test('Should warn about http:// when the url of the target uses it', async () => {
    const n8n = fakeN8n();
    const ctx = context({ loadProjectConfig: fakeSingleTarget('http://localhost:5678'), fetch: n8n.fetch });

    const result = await pingCommand.run(INPUT, ctx);

    expect(result.stdout).toContain('  ! The url uses http://');
  });

  test('Should exit 4 with a next step when the API key is rejected', async () => {
    const n8n = fakeN8n({ failures: [httpError('GET /api/v1/workflows', 401)] });
    const ctx = context({ fetch: n8n.fetch });

    const result = await pingCommand.run(INPUT, ctx);

    expect(result.exitCode).toBe(4);
    expect(result.stdout).toContain('✗ API key  rejected (GET /api/v1/workflows → 401)');
    expect(result.stdout).toContain(
      '  → Create a key in n8n → Settings → n8n API, then set it as the apiKey of the target in boilerlift.config.ts, through the environment variable it reads',
    );
    expect(result.stderr).toBe('1 check failed. Exit code 4.\n');
  });

  test('Should exit 1 with the problem, and call nothing, when the url of the target has no scheme', async () => {
    const ctx = context({ loadProjectConfig: fakeSingleTarget('n8n.example.com') });

    const result = await pingCommand.run(INPUT, ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'Invalid boilerlift.config.ts:\n  ✗ target "dev": "url" must be an http:// or https:// URL, found "n8n.example.com"\n',
    });
  });

  test('Should exit 1, call nothing and list the targets when several are declared and none is named', async () => {
    const n8n = fakeN8n();
    const ctx = context({ loadProjectConfig: fakeTwoTargets(), fetch: n8n.fetch });

    const result = await pingCommand.run(INPUT, ctx);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Available targets: dev, prod\n');
    expect(n8n.requests).toEqual([]);
  });

  test('Should ping only the target --target names when several are declared', async () => {
    const dev = fakeN8n();
    const prod = fakeN8n();
    const ctx = context({ loadProjectConfig: fakeTwoTargets(), fetch: fakeN8nByOrigin({ [DEV_URL]: dev, [PROD_URL]: prod }) });

    const result = await pingCommand.run({ positionals: [], values: { target: 'prod' } }, ctx);

    expect(result.stdout).toContain('lift ping · prod\n  URL      https://prod.example.com');
    expect(dev.requests).toEqual([]);
  });

  test('Should ping every target, recap each one and exit with the worst code when --all is set', async () => {
    const dev = fakeN8n();
    const prod = fakeN8n({ failures: [httpError('GET /api/v1/workflows', 401)] });
    const ctx = context({ loadProjectConfig: fakeTwoTargets(), fetch: fakeN8nByOrigin({ [DEV_URL]: dev, [PROD_URL]: prod }) });

    const result = await pingCommand.run(ALL, ctx);

    expect(result.exitCode).toBe(4);
    expect(result.stdout).toContain(
      'Targets:\n' +
        '  ✓ dev   https://dev.example.com   All checks passed.\n' +
        '  ✗ prod  https://prod.example.com  1 check failed. Exit code 4.\n',
    );
    expect(result.stderr).toBe('── prod (https://prod.example.com)\n1 check failed. Exit code 4.\n');
  });

  test('Should print one entry per target when --all --json is set', async () => {
    const ctx = context({
      loadProjectConfig: fakeTwoTargets(),
      fetch: fakeN8nByOrigin({ [DEV_URL]: fakeN8n(), [PROD_URL]: fakeN8n() }),
    });

    const result = await pingCommand.run({ positionals: [], values: { all: true, json: true } }, ctx);

    expect(JSON.parse(result.stdout)).toMatchObject({
      targets: [
        { target: 'dev', url: DEV_URL, exitCode: 0 },
        { target: 'prod', url: PROD_URL, exitCode: 0 },
      ],
      exitCode: 0,
    });
  });
});

describe('lift ping progress', () => {
  test('Should report the check of each target when it pings several', async () => {
    const progress = fakeProgressOutput();
    const fetch = fakeN8nByOrigin({ [DEV_URL]: fakeN8n(), [PROD_URL]: fakeN8n() });
    const ctx = context({ loadProjectConfig: fakeTwoTargets(), fetch, progressOutput: progress.output });

    await pingCommand.run(ALL, ctx);

    expect(progress.steps()).toEqual([
      'Loading the project',
      'Checking the connection on dev',
      'Checking the connection on prod',
    ]);
  });
});

// The whole output through runCli: exit code, stdout and stderr, byte for byte.

const REFUSED = 'connect ECONNREFUSED 127.0.0.1:5678';

/** A context of pingCommand on the single target `dev` at https://n8n.example.com, with an empty lock file. */
function runCliContext(overrides: Partial<CommandContext> = {}, lock: FakeLockFile = fakeLockFile()): CommandContext {
  return fakeContext({ registry: [pingCommand], loadProjectConfig: fakeSingleTarget(), ...lock.context, ...overrides });
}

/** An instance that cannot be reached on `call`, the first call of the command. */
function unreachableOn(call: string): FakeN8n {
  return fakeN8n({ failures: [unreachable(call, REFUSED)] });
}

describe('lift ping, whole output through runCli', () => {
  test('Should print every check when the instance accepts the key', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['ping'], runCliContext({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `lift ping · dev
  URL      https://n8n.example.com (from boilerlift.config.ts)
  API key  •••• (set, from boilerlift.config.ts)

✓ Node     24.0.0 (requires ≥ 22.18.0)
✓ URL      reachable (GET /healthz → 200)
✓ API key  accepted (GET /api/v1/workflows → 200)

All checks passed.
`,
      stderr: '',
    });
  });

  test('Should print every check as JSON when the instance accepts the key and --json is given', async () => {
    const n8n = fakeN8n();

    const result = await runCli(['ping', '--json'], runCliContext({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 0,
      stdout: `{
  "target": "dev",
  "url": "https://n8n.example.com",
  "apiKey": {
    "set": true,
    "source": "boilerlift.config.ts"
  },
  "checks": [
    {
      "name": "node",
      "status": "ok",
      "detail": "24.0.0 (requires ≥ 22.18.0)"
    },
    {
      "name": "url",
      "status": "ok",
      "detail": "reachable (GET /healthz → 200)"
    },
    {
      "name": "apiKey",
      "status": "ok",
      "detail": "accepted (GET /api/v1/workflows → 200)"
    }
  ],
  "warnings": [],
  "exitCode": 0
}
`,
      stderr: '',
    });
  });

  test('Should print the usage error when a positional is given', async () => {
    const ctx = runCliContext();

    const result = await runCli(['ping', 'extra'], ctx);

    expect(result).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: `Unexpected argument 'extra'. This command does not take positional arguments

Usage: lift ping [--target <name> | --all] [--json]

Check the connection to your n8n instance

Checks the connection to the n8n instance of each target it runs on: Node.js, the instance,
its public API and the API key.

Targets (declared in ./boilerlift.config.ts):
  url     Root URL of the n8n instance (Boilerlift adds /api/v1)
  apiKey  Its n8n API key (n8n → Settings → n8n API). Read it from the environment in the
          file, for example process.env.N8N_API_KEY: the variables of ./.env are loaded
          first, and a variable already set in the environment wins.
With one target declared, the command runs on it. With several, name one with --target,
or run on every one in turn with --all.

Options:
      --json           Print the report as JSON
  -t, --target <name>  Run on this target of boilerlift.config.ts
      --all            Run on every target, in the order boilerlift.config.ts declares them
  -h, --help           Show this help

Exit codes:
  0  Every check passed
  1  Usage error, missing or invalid boilerlift.config.ts, unknown target or missing API key
  2  Node.js is older than 22.18
  3  The n8n instance or its public API cannot be reached
  4  The API key is rejected
With --all, the exit code is the highest of the targets.
`,
    });
  });

  test('Should print the failed check when the instance cannot be reached', async () => {
    const n8n = unreachableOn('GET /healthz');

    const result = await runCli(['ping'], runCliContext({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 3,
      stdout: `lift ping · dev
  URL      https://n8n.example.com (from boilerlift.config.ts)
  API key  •••• (set, from boilerlift.config.ts)

✓ Node     24.0.0 (requires ≥ 22.18.0)
✗ URL      unreachable: connect ECONNREFUSED 127.0.0.1:5678
  → Check the url of the target in boilerlift.config.ts: it must be the root URL of your n8n instance, for example https://your-n8n.example.com
– API key  skipped because the URL check failed

1 check failed. Exit code 3.
`,
      stderr: '1 check failed. Exit code 3.\n',
    });
  });

  test('Should print the failed check as JSON when the instance cannot be reached and --json is given', async () => {
    const n8n = unreachableOn('GET /healthz');

    const result = await runCli(['ping', '--json'], runCliContext({ fetch: n8n.fetch }));

    expect(result).toEqual({
      exitCode: 3,
      stdout: `{
  "target": "dev",
  "url": "https://n8n.example.com",
  "apiKey": {
    "set": true,
    "source": "boilerlift.config.ts"
  },
  "checks": [
    {
      "name": "node",
      "status": "ok",
      "detail": "24.0.0 (requires ≥ 22.18.0)"
    },
    {
      "name": "url",
      "status": "failed",
      "detail": "unreachable: connect ECONNREFUSED 127.0.0.1:5678",
      "hint": "Check the url of the target in boilerlift.config.ts: it must be the root URL of your n8n instance, for example https://your-n8n.example.com"
    },
    {
      "name": "apiKey",
      "status": "skipped",
      "detail": "skipped because the URL check failed"
    }
  ],
  "warnings": [],
  "exitCode": 3
}
`,
      stderr: '',
    });
  });
});
