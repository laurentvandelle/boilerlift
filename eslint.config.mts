
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import vitest from '@vitest/eslint-plugin';
import boundaries from 'eslint-plugin-boundaries';
import stylistic from '@stylistic/eslint-plugin';
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments';

const noBarrelOrRelative = {
  patterns: [
    {
      group: ['./*', '../*', '../**', './**', '#/*', '#/**'],
      message: 'No relative import: use the #src/ alias (#src/cli/…, #src/core/…).',
    },
  ],
};

/** The core/ folders: cli/ and the commands may import any of them (src/AGENTS.md). */
const CORE = ['compile', 'deliver', 'status', 'diff', 'smoke', 'publish', 'clean', 'reset', 'removal', 'lock', 'credentials', 'api', 'config', 'n8n', 'native-nodes', 'connection', 'common'];

/**
 * The src/services/ folders: adapters to the outside world. In cli/, only targets-need.ts imports services/n8n/ and services/jsdelivr/, and only
 * node-context.ts imports services/fs/ and services/git/. testing.ts imports services/fs/ and services/n8n/ (src/services/AGENTS.md).
 */
const SERVICES = ['services-http', 'services-n8n', 'services-jsdelivr', 'services-fs', 'services-git'];

/** File, network and process modules: core/, services/ and the commands get them through a parameter or a port. */
const IO_MODULES = ['fs', 'http', 'https', 'http2', 'net', 'tls', 'dgram', 'dns', 'child_process', 'process', 'console'];

/** The hidden-dependency import ban: no relative import, and no module of `modules`. */
function ioImportBan(modules: readonly string[]): unknown[] {
  return [
    'error',
    {
      patterns: [
        ...noBarrelOrRelative.patterns,
        {
          regex: `^(node:)?(${modules.join('|')})(/.*)?$`,
          message: 'No file, network or process access here: it comes through CommandContext or a port.',
        },
      ],
    },
  ];
}

const testTitle = ['^Should .+ when .+', 'Titles read "Should {outcome} when {condition}" (docs/testing.md).'];
const noSleep = 'No sleeps in tests: use fake timers or await the event.';

/** One way per job: `typeof x === 'object'` is written once, in isRecord. */
const inlineRecordCheck = {
  selector: "BinaryExpression:matches([left.operator='typeof'][right.value='object'], [right.operator='typeof'][left.value='object'])",
  message: 'Use isRecord from #src/core/common/is-record: the object check is written once, there.',
};

/** A function's return type spells out `Result<T, E>`: no alias such as `ConfigResult` hides it. */
const resultAlias = {
  selector: "TSTypeAliasDeclaration > TSTypeReference.typeAnnotation[typeName.name='Result']",
  message: 'Write Result<T, E> in the signature: do not alias it (no FooResult type).',
};

/** Time and randomness come through parameters in core/, services/ and the commands (src/AGENTS.md). */
const hiddenDependencySyntax = [
  { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'Inject a Clock.' },
  {
    selector: "MemberExpression[object.property.name='crypto'][property.name='randomUUID']",
    message: 'Inject an IdGenerator.',
  },
  {
    selector: "ImportDeclaration[source.value=/^(node:)?crypto$/] ImportSpecifier[imported.name='randomUUID']",
    message: 'Inject an IdGenerator.',
  },
];

/** A command file returns what its <name>.render.ts builds: it never writes stdout or stderr itself. */
const outputInCommand = {
  selector: "Property[key.name=/^(stdout|stderr)$/]",
  message: 'Build the CliResult in <name>.render.ts, next to this command (src/cli/AGENTS.md).',
};

export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/coverage/**', 'debug/**', 'eslint.config.mts'],
  },
  eslint.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['vitest.config.mts'] },
        tsconfigRootDir: new URL('.', import.meta.url).pathname,
      },
    },
    plugins: { '@stylistic': stylistic },
    rules: {
      // Folded from the former .eslintrc.json. SwitchCase 0 keeps the core indent rule's default.
      '@stylistic/indent': ['error', 2, { SwitchCase: 0 }],
      '@stylistic/semi': ['warn', 'always'],
      'no-console': 'warn',
      'no-throw-literal': 'error',
      'no-warning-comments': 'off',
      'no-else-return': 'error',
      '@typescript-eslint/explicit-function-return-type': 'warn',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // A directive comment names its rules and gives its reason after `--`. Boundaries and the import rule
    // are never disabled inline: an exception goes in this file.
    plugins: { '@eslint-community/eslint-comments': eslintComments },
    rules: {
      '@eslint-community/eslint-comments/require-description': ['error', { ignore: ['eslint-enable'] }],
      '@eslint-community/eslint-comments/no-unlimited-disable': 'error',
      '@eslint-community/eslint-comments/no-restricted-disable': [
        'error',
        'boundaries/dependencies',
        'no-restricted-imports',
      ],
    },
  },
  {
    // Test lint and the hidden-dependency bans set no-restricted-syntax on their own files further down, and the
    // later block wins, so both repeat inlineRecordCheck and resultAlias. This block covers the rest of src/.
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', inlineRecordCheck, resultAlias],
    },
  },
  {
    // Strict types: no explicit any, no type assertion but `as const`, no non-null `!`. Parse untrusted input with a
    // type guard instead (isRecord from core/common/). A switch over a union handles every member.
    files: ['src/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      // 'never' still allows `as const`.
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
    },
  },
  {
    // Test lint. *.test-d.ts files hold type tests, which Vitest checks with tsc (vitest.config.mts).
    files: ['src/**/*.test.ts', 'src/**/*.test-d.ts'],
    ...vitest.configs.recommended,
    // Lets expect-expect count assertType and expectTypeOf as assertions.
    settings: { vitest: { typecheck: true } },
    rules: {
      ...vitest.configs.recommended.rules,
      'vitest/no-focused-tests': 'error',
      'vitest/no-disabled-tests': 'error',
      'vitest/no-identical-title': 'error',
      'vitest/expect-expect': ['error', { assertFunctionNames: ['expect', 'assert'] }],
      'vitest/valid-title': ['error', { mustMatch: { it: testTitle, test: testTitle } }],
      'no-restricted-syntax': [
        'error',
        { selector: "NewExpression[callee.name='Promise'] CallExpression[callee.name='setTimeout']", message: noSleep },
        { selector: 'AwaitExpression > CallExpression[callee.name=/^(setTimeout|sleep|delay|wait)$/]', message: noSleep },
        {
          selector: "MemberExpression[object.name=/^(it|test|describe)$/][property.name='todo']",
          message: 'No placeholder tests: write the test or leave it out.',
        },
        {
          selector:
            "CallExpression[callee.object.name=/^(vi|jest)$/][callee.property.name=/^(mock|doMock)$/][arguments.0.value=/^(\\.|@\\/|#|~)/]",
          message: 'Mock only third-party services: use the real code, a fake (*.fake.ts) or an in-memory adapter.',
        },
        inlineRecordCheck,
        resultAlias,
      ],
      // Blank lines separate given, when and then; no comment labels them.
      'no-warning-comments': ['error', { terms: ['given', 'when', 'then', 'arrange', 'act', 'assert'], location: 'start' }],
    },
  },
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', noBarrelOrRelative],
    },
  },
  {
    files: ['src/**/*.ts'],
    plugins: { boundaries },
    settings: {
      'import/resolver': {
        typescript: { alwaysTryTypes: true },
      },
      // One element per folder with rules of its own. A file in no element and no file category fails
      // boundaries/no-unknown-files, so a new folder under src/ needs its element here and its allow below.
      'boundaries/elements': [
        { type: 'cli-command', pattern: 'src/cli/commands/*', capture: ['name'] },
        { type: 'cli', pattern: 'src/cli' },
        { type: 'compile', pattern: 'src/core/compile' },
        { type: 'deliver', pattern: 'src/core/deliver' },
        { type: 'status', pattern: 'src/core/status' },
        { type: 'diff', pattern: 'src/core/diff' },
        { type: 'smoke', pattern: 'src/core/smoke' },
        { type: 'publish', pattern: 'src/core/publish' },
        { type: 'temporary-test', pattern: 'src/core/temporary-test' },
        { type: 'clean', pattern: 'src/core/clean' },
        { type: 'reset', pattern: 'src/core/reset' },
        { type: 'removal', pattern: 'src/core/removal' },
        { type: 'lock', pattern: 'src/core/lock' },
        { type: 'credentials', pattern: 'src/core/credentials' },
        { type: 'api', pattern: 'src/core/api' },
        { type: 'config', pattern: 'src/core/config' },
        { type: 'n8n', pattern: 'src/core/n8n' },
        { type: 'native-nodes', pattern: 'src/core/native-nodes' },
        { type: 'connection', pattern: 'src/core/connection' },
        { type: 'common', pattern: 'src/core/common' },
        { type: 'services-http', pattern: 'src/services/http' },
        { type: 'services-n8n', pattern: 'src/services/n8n' },
        { type: 'services-jsdelivr', pattern: 'src/services/jsdelivr' },
        { type: 'services-fs', pattern: 'src/services/fs' },
        { type: 'services-git', pattern: 'src/services/git' },
      ],
      'boundaries/files': [
        { category: 'test', pattern: '**/*.{test,test-d}.ts' },
        { category: 'cli-model', pattern: 'src/cli/*.model.ts' },
        { category: 'define-command', pattern: 'src/cli/define-command.ts' },
        { category: 'targets-render', pattern: 'src/cli/targets.render.ts' },
        { category: 'errors-render', pattern: 'src/cli/errors.render.ts' },
        { category: 'cli-options', pattern: 'src/cli/options.ts' },
        { category: 'output-render', pattern: 'src/cli/output.render.ts' },
        { category: 'smoke-render', pattern: 'src/cli/smoke.render.ts' },
        { category: 'exit-codes', pattern: 'src/cli/exit-codes.ts' },
        { category: 'targets-need', pattern: 'src/cli/targets-need.ts' },
        { category: 'node-context', pattern: 'src/cli/node-context.ts' },
        { category: 'run-cli', pattern: 'src/cli/run-cli.ts' },
        { category: 'fake', pattern: 'src/**/*.fake.ts' },
        { category: 'n8n-client', pattern: 'src/services/n8n/n8n-client.ts' },
        { category: 'bin', pattern: 'src/bin.ts' },
        { category: 'index', pattern: 'src/index.ts' },
        { category: 'testing', pattern: 'src/{testing,testing.test}.ts' },
      ],
    },
    rules: {
      'boundaries/no-unknown-files': 'error',
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          checkAllOrigins: true,
          checkUnknownLocals: true,
          // Also check imports inside one element, so the fake and n8n-client fences below hold there too.
          checkInternals: true,
          policies: [
            // 1. npm packages and Node core: allowed unless a later policy says otherwise.
            { allow: { to: { module: { origin: ['external', 'core'] } } } },
            // 2. core/common/ holds what several folders use: the one Result type, the shared type guards (isRecord), the Progress port.
            // Every folder may import it.
            { allow: { to: { element: { type: 'common' } } } },
            // 3. One allow per layer: itself plus the layers it may use (src/core/AGENTS.md).
            // compile/ reads and validates workflow files, with no network. deliver/ sends them to n8n and may
            // read what compile/ produces. config/ and n8n/ are shared folders that know neither stage; n8n/ builds
            // its client from the ConnectionConfig of config/. connection/ holds the checks behind ping.
            {
              from: { element: { type: 'compile' } },
              allow: { to: { element: { type: ['compile', 'config'] } } },
            },
            {
              from: { element: { type: 'deliver' } },
              allow: { to: { element: { type: ['deliver', 'lock', 'compile', 'config', 'n8n', 'native-nodes'] } } },
            },
            {
              // status/ reads where each workflow stands: the lock file and the comparison of deliver/, never its writes.
              from: { element: { type: 'status' } },
              allow: { to: { element: { type: ['status', 'deliver', 'lock', 'compile', 'config', 'n8n'] } } },
            },
            {
              // A status test deploys through deliver/ first, which takes the native nodes: it gives it their fake.
              from: { element: { type: 'status' }, file: { categories: 'test' } },
              allow: { to: { element: { type: 'native-nodes' }, file: { categories: 'fake' } } },
            },
            {
              // diff/ compares each workflow file with its draft through the differ of deliver/, and reads and stops
              // as status/ does. It never writes.
              from: { element: { type: 'diff' } },
              allow: { to: { element: { type: ['diff', 'status', 'deliver', 'lock', 'compile', 'config', 'n8n'] } } },
            },
            {
              // smoke/ selects the workflows and reads where each draft stands as status/ does, resolves the credential
              // markers and compares contents through deliver/, then runs smoke temp workflows through the n8n/ port.
              from: { element: { type: 'smoke' } },
              allow: { to: { element: { type: ['smoke', 'status', 'deliver', 'lock', 'compile', 'config', 'n8n'] } } },
            },
            {
              // publish/ plans from what status/ reads, runs the smoke tests of its drafts through smoke/ (ADR 0026),
              // then publishes the drafts through the n8n/ port.
              from: { element: { type: 'publish' } },
              allow: { to: { element: { type: ['publish', 'smoke', 'status', 'lock', 'compile', 'config', 'n8n'] } } },
            },
            {
              // temporary-test/ is runTemporaryWorkflow of boilerlift/testing: it resolves the credential markers through
              // deliver/, then builds, runs and removes a temporary workflow through smoke/ (ADR 0028).
              from: { element: { type: 'temporary-test' } },
              allow: { to: { element: { type: ['temporary-test', 'smoke', 'status', 'deliver', 'compile', 'config', 'n8n'] } } },
            },
            {
              // clean/ works out the removed workflows by the ids of the lock file; removal/ reads and removes them.
              from: { element: { type: 'clean' } },
              allow: { to: { element: { type: ['clean', 'removal', 'lock', 'compile', 'config', 'n8n'] } } },
            },
            {
              // reset/ works out every workflow deployed for a target's folder, plus the orphans; removal/ reads and
              // removes them.
              from: { element: { type: 'reset' } },
              allow: { to: { element: { type: ['reset', 'removal', 'lock', 'compile', 'config', 'n8n'] } } },
            },
            {
              // removal/ is what clean and reset share: it reads managed workflows by their recorded ids, archives or
              // deletes them through the n8n/ port, and drops their entries through the lock remover of lock/.
              from: { element: { type: 'removal' } },
              allow: { to: { element: { type: ['removal', 'lock', 'compile', 'n8n'] } } },
            },
            {
              // lock/ reads and writes boilerlift.lock.json, the n8n id of each stable name per instance, for every
              // command that finds its workflows by that record. It knows the ids (n8n/) and stable names (compile/), no stage.
              from: { element: { type: 'lock' } },
              allow: { to: { element: { type: ['lock', 'compile', 'n8n'] } } },
            },
            {
              // credentials/ is creds sync: it lists the credentials of an instance, writes them through a port, and
              // reads the credential() uses that compile/ finds in the workflow files.
              from: { element: { type: 'credentials' } },
              allow: { to: { element: { type: ['credentials', 'compile', 'config', 'n8n'] } } },
            },
            {
              // api/ is lift api: it checks the arguments of an API call, sends it through the N8nApi port of n8n/ and
              // redacts the API key of the target from what comes back.
              from: { element: { type: 'api' } },
              allow: { to: { element: { type: ['api', 'config', 'n8n'] } } },
            },
            {
              from: { element: { type: 'config' } },
              allow: { to: { element: { type: 'config' } } },
            },
            {
              from: { element: { type: 'n8n' } },
              allow: { to: { element: { type: ['n8n', 'config'] } } },
            },
            {
              // native-nodes/ is the port deploy reads the native nodes of an n8n version through (ADR 0027).
              from: { element: { type: 'native-nodes' } },
              allow: { to: { element: { type: 'native-nodes' } } },
            },
            {
              from: { element: { type: 'connection' } },
              allow: { to: { element: { type: ['connection', 'config', 'n8n'] } } },
            },
            // services/ adapts the outside world to the core ports. http/ is the generic transport and knows no
            // service. n8n/ implements the N8nClient port of core/n8n/ over http/.
            {
              from: { element: { type: 'services-http' } },
              allow: { to: { element: { type: 'services-http' } } },
            },
            {
              from: { element: { type: 'services-n8n' } },
              allow: { to: { element: { type: ['services-n8n', 'services-http', 'n8n', 'config'] } } },
            },
            {
              // jsdelivr/ implements the NativeNodeSource port of core/native-nodes/ over http/ (ADR 0027).
              from: { element: { type: 'services-jsdelivr' } },
              allow: { to: { element: { type: ['services-jsdelivr', 'services-http', 'native-nodes'] } } },
            },
            {
              // fs/ reads and writes the files of the project for CommandContext: the config with its .env, the workflow
              // and credentials files, the lock file, the template. It returns the file shapes of compile/ and config/.
              from: { element: { type: 'services-fs' } },
              allow: { to: { element: { type: ['services-fs', 'compile', 'config'] } } },
            },
            {
              // git/ fetches the Project template of a version with git, for lift init. It returns the template file
              // shapes of config/.
              from: { element: { type: 'services-git' } },
              allow: { to: { element: { type: ['services-git', 'config'] } } },
            },
            {
              // A command sees only itself, the CLI contracts (cli/*.model.ts and defineCommand) and core. Never another command.
              from: { element: { type: 'cli-command' } },
              allow: { to: { element: { type: CORE } } },
            },
            {
              // defineCommand builds each command's CommandDefinition, with option values typed by its options.
              // targets.render.ts lays out the output of a command that runs on targets (--target, --all).
              // output.render.ts holds the style every human output follows: sections, rows, symbols and colour.
              // errors.render.ts builds every usage error and expected error a command stops on.
              // options.ts holds the global options (the command aliases and the target options) dispatch and help read.
              // exit-codes.ts holds every exit code, and maps what core returns to one.
              // smoke.render.ts holds the smoke rendering lift smoke and lift publish share.
              from: { element: { type: 'cli-command' } },
              allow: { to: { file: { categories: ['cli-model', 'define-command', 'targets-render', 'errors-render', 'cli-options', 'output-render', 'exit-codes', 'smoke-render'] } } },
            },
            {
              from: { element: { type: 'cli-command' } },
              allow: {
                to: { element: { type: 'cli-command', captured: { name: '{{ from.element.captured.name }}' } } },
              },
            },
            {
              from: { element: { type: 'cli' } },
              allow: { to: { element: { type: ['cli', 'cli-command', ...CORE] } } },
            },
            // 4. Entry points: bin runs the CLI. index (the package entry) re-exports what workflow files and
            // boilerlift.config.ts import from 'boilerlift': defineWorkflow and the workflow types from compile,
            // defineConfig and its types from config.
            {
              from: { file: { categories: 'bin' } },
              allow: { to: { element: { type: 'cli' } } },
            },
            {
              from: { file: { categories: 'index' } },
              allow: { to: { element: { type: ['compile', 'config'] } } },
            },
            {
              // testing (the package subpath boilerlift/testing) wires core/temporary-test/ to the process, as
              // node-context.ts and targets-need.ts do for the CLI, which it never imports.
              from: { file: { categories: 'testing' } },
              allow: { to: { element: { type: ['temporary-test', 'compile', 'config', 'services-fs', 'services-n8n'] } } },
            },
            {
              // Its test imports it, and runs it on the shared n8n fake.
              from: { file: { categories: 'testing' } },
              allow: { to: [{ file: { categories: 'testing' } }, { element: { type: 'n8n' }, file: { categories: 'fake' } }] },
            },
            // 5. The allowlist already blocks these edges. These policies only name the rule in the error.
            {
              from: { element: { type: 'compile' } },
              disallow: { to: { element: { type: ['deliver', 'status', 'diff', 'smoke', 'publish', 'temporary-test', 'clean', 'reset', 'removal', 'lock', 'credentials', 'n8n', 'connection'] } } },
              message: 'compile/ imports only compile/, config/ and common/: it never imports deliver/ and makes no network call (src/core/AGENTS.md).',
            },
            {
              from: { element: { type: ['config', 'n8n', 'native-nodes', 'common'] } },
              disallow: { to: { element: { type: ['compile', 'deliver', 'status', 'diff', 'smoke', 'publish', 'temporary-test', 'clean', 'reset', 'removal', 'lock', 'credentials', 'api'] } } },
              message: 'A shared core/ folder imports neither compile/, deliver/, status/, diff/, smoke/, publish/, clean/, reset/, removal/, lock/, credentials/ nor api/ (src/core/AGENTS.md).',
            },
            {
              from: { element: { type: 'lock' } },
              disallow: { to: { element: { type: ['deliver', 'status', 'diff', 'smoke', 'publish', 'temporary-test', 'clean', 'reset', 'removal', 'credentials', 'config', 'connection'] } } },
              message: 'lock/ imports only compile/, n8n/ and common/: every command reads the lock file, so it knows no stage (src/core/AGENTS.md).',
            },
            {
              from: { element: { type: 'deliver' } },
              disallow: { to: { element: { type: 'connection' } } },
              message: 'deliver/ does not import connection/, the checks behind ping.',
            },
            // 6. n8n-client.ts is the fetch adapter. Only services/n8n/, cli/targets-need.ts, which builds the client of each
            // target from ctx.fetch, and testing.ts import it. Every other folder uses the N8nClient port.
            {
              disallow: { to: { file: { categories: 'n8n-client' } } },
              message: 'Import the N8nClient port from #src/core/n8n/n8n.model: only services/n8n/, cli/targets-need.ts and testing.ts import n8n-client.ts.',
            },
            {
              from: { element: { type: 'services-n8n' } },
              allow: { to: { file: { categories: 'n8n-client' } } },
            },
            {
              from: { file: { categories: 'testing' } },
              allow: { to: { file: { categories: 'n8n-client' } } },
            },
            // 7. Test runner: nobody, then tests.
            {
              disallow: { to: { module: { source: 'vitest' } } },
              message: 'Production source does not import vitest.',
            },
            {
              from: { file: { categories: 'test' } },
              allow: { to: { module: { source: 'vitest' } } },
            },
            // 8. Fakes (*.fake.ts) are test code: production source never imports one. Tests and fakes
            // reach them through the layer allows above, so a core/ test cannot use the CLI fake.
            {
              // Production source: a file in no category, or in neither the test nor the fake category.
              from: [{ file: { isUnknown: true } }, { file: { categories: { noneOf: ['test', 'fake'] } } }],
              disallow: { to: { file: { categories: 'fake' } } },
              message: 'Production source does not import the fakes (*.fake.ts): only tests do.',
            },
            {
              // Command tests build their context with fakeContext() from cli/cli.fake.ts (src/cli/AGENTS.md).
              from: { element: { type: 'cli-command' }, file: { categories: 'test' } },
              allow: { to: { element: { type: 'cli' }, file: { categories: 'fake' } } },
            },
            {
              // Command tests pin the whole output of their command through runCli, dispatch included (src/cli/AGENTS.md).
              from: { element: { type: 'cli-command' }, file: { categories: 'test' } },
              allow: { to: { element: { type: 'cli' }, file: { categories: 'run-cli' } } },
            },
            {
              // The allowlist already blocks this edge. This policy only names the rule in the error.
              from: { file: { path: 'src/core/**' } },
              disallow: { to: { file: { path: 'src/cli/**' } } },
              message: 'core/ never imports cli/, tests included (src/AGENTS.md).',
            },
            {
              // The allowlist already blocks these edges. These policies only name the rule in the error.
              from: { file: { path: 'src/core/**' } },
              disallow: { to: { file: { path: 'src/services/**' } } },
              message: 'core/ never imports services/: it declares ports, services/ implements them (src/services/AGENTS.md).',
            },
            {
              from: { element: { type: 'cli' } },
              disallow: { to: { element: { type: SERVICES } } },
              message: "Only cli/targets-need.ts and cli/node-context.ts import services/: the n8n client of each target, and the project file adapters (src/cli/AGENTS.md).",
            },
            {
              // The 'targets' need builds the client of each target from ctx.fetch, and the 'nativeNodes' need its source. After
              // the disallow above.
              from: { file: { categories: 'targets-need' } },
              allow: { to: [{ element: { type: ['services-n8n', 'services-jsdelivr'] } }, { file: { categories: 'n8n-client' } }] },
            },
            {
              // The composition root wires the project file adapters of services/fs/ and the Project template fetch of
              // services/git/ into the CommandContext. After the disallow above.
              from: { file: { categories: 'node-context' } },
              allow: { to: { element: { type: ['services-fs', 'services-git'] } } },
            },
          ],
        },
      ],
    },
  },
  {
    // Hidden-dependency bans. core/, services/ and the commands take configuration, I/O, time and randomness through
    // their parameters (CommandContext, the N8nClient port, an injected fetch), so a test controls them (src/AGENTS.md).
    // Tests keep the Test lint no-restricted-syntax, which this block would replace, and fakes are test code too.
    files: ['src/core/**/*.ts', 'src/services/**/*.ts', 'src/cli/commands/**/*.ts'],
    ignores: ['src/**/*.test.ts', 'src/**/*.test-d.ts', 'src/**/*.fake.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          globals: [
            { name: 'process', message: 'Read configuration and versions from CommandContext or a parameter.' },
            { name: 'fetch', message: 'Reach n8n through the N8nClient port: a command builds it from ctx.fetch, and services/ receive fetch as a parameter.' },
            { name: 'console', message: 'Return the output in the CliResult: bin.ts writes it.' },
          ],
          // Also reports globalThis.process, global.fetch and the like.
          checkGlobalObject: true,
          globalObjects: ['global'],
        },
      ],
      // Replaces the block above for these files, so it repeats the relative-import patterns.
      'no-restricted-imports': ioImportBan(IO_MODULES),
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'Inject a Clock.' },
        { object: 'Math', property: 'random', message: 'Inject a random source or an IdGenerator.' },
        { object: 'crypto', property: 'randomUUID', message: 'Inject an IdGenerator.' },
      ],
      'no-restricted-syntax': ['error', ...hiddenDependencySyntax, inlineRecordCheck, resultAlias],
    },
  },
  {
    // services/fs/ is the file adapter behind CommandContext: it alone may import node:fs. The environment and the
    // prompt streams still come in as parameters, so the process ban holds. Replaces the import ban above.
    files: ['src/services/fs/**/*.ts'],
    ignores: ['src/**/*.test.ts', 'src/**/*.test-d.ts', 'src/**/*.fake.ts'],
    rules: {
      'no-restricted-imports': ioImportBan(IO_MODULES.filter((module) => module !== 'fs')),
    },
  },
  {
    // services/git/ runs git to fetch the Project template into a temp folder, then reads it: it alone may import
    // node:child_process, and node:fs too. The environment and the temp folder still come in as parameters, so the
    // process ban holds. Replaces the import ban above.
    files: ['src/services/git/**/*.ts'],
    ignores: ['src/**/*.test.ts', 'src/**/*.test-d.ts', 'src/**/*.fake.ts'],
    rules: {
      'no-restricted-imports': ioImportBan(IO_MODULES.filter((module) => module !== 'fs' && module !== 'child_process')),
    },
  },
  {
    // A command file defines the command and runs core; its <name>.render.ts builds the CliResult (src/cli/AGENTS.md).
    // Replaces the block above for these files, so it repeats its syntax bans.
    files: ['src/cli/commands/*/*.command.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...hiddenDependencySyntax, inlineRecordCheck, resultAlias, outputInCommand],
    },
  },
);
