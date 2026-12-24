# AGENTS.md — src/services

## Prohibitions

- Each folder imports only what its `boundaries/dependencies` policy in `eslint.config.mts` allows. Lint enforces all of these:
  - `http/` imports only `http/` and `core/common/`. It knows no service: no n8n path, header or body shape.
  - `n8n/` may import `n8n/`, `http/`, `core/n8n/`, `core/config/` and `core/common/`.
  - `jsdelivr/` may import `jsdelivr/`, `http/`, `core/native-nodes/` and `core/common/`.
  - `fs/` may import `fs/`, `core/compile/`, `core/config/` and `core/common/`.
  - `git/` may import `git/`, `core/config/` and `core/common/`.
  - Only `cli/targets-need.ts` imports `n8n/`, for the commands that declare the `'targets'` need, and `jsdelivr/`, for the `'nativeNodes'` need, and only `cli/node-context.ts` imports `fs/` and `git/`. Outside `cli/`, `src/testing.ts` imports `n8n/` and `fs/`. `core/`, the commands and the rest of `cli/` never do.
- `fetch` comes in as a parameter (`HttpOptions`, `N8nClientOptions`), never the global one. The I/O, time and randomness bans of `src/AGENTS.md` hold here too, but `fs/` may import `node:fs`, and `git/` `node:fs` and `node:child_process`. They still get the environment, the prompt streams and the temp folder as parameters (`Environment`, `PromptStreams`, `ProjectTemplateOptions`): no `process`. Lint enforces it.
- A new folder needs its own element and policy in `eslint.config.mts`, and its type in `SERVICES`.

## Shape

- A service implements a port declared in `core/`. The port's types stay in `core/`; only what carries I/O (`fetch`, the options) lives here.
- `http/http.ts` is the one place that calls `fetch`: `getRequest`, `postRequest`, `putRequest`, `patchRequest` and `deleteRequest` take the URL, the headers, the body to send (`body`, a value sent as JSON, or `rawBody`, a text sent as given), and a `response` reader (`jsonBody(parser)` or `textBody`). They return the read body, an `http-error` with the body as received and the `message` of a JSON error body, an `invalid-response` when the reader rejects the body, or `unreachable` with a reason a person can act on.
- `fs/project-files.ts` holds the file adapters behind the file fields of `CommandContext` (`loadProjectConfig`, `loadWorkflowFiles`, `readLockFile`, `createFile`, `ask`…). They take absolute paths, or `cwd` where they return paths relative to it; `cli/node-context.ts` resolves the rest. They return the file shapes of `core/` (`WorkflowFile`, `CredentialsFile`, `ProjectConfigFile`, `TemplateFile`, `FileCreation`).
- `git/project-template.ts` fetches the Project template for `CommandContext.fetchProjectTemplate`: a shallow `git clone` of the tag `v<version>` of `PROJECT_TEMPLATE_URL` into a temp folder, read without `.git/`, then removed. git runs through the `GitRunner` it is given (`gitRunner` for the real process), and a failure comes back as a `TemplateFetchError` of `core/config/`.
- `n8n/n8n-client.ts` implements `N8nClient` by calling those methods directly, one per endpoint: the URLs, the API key header, paging, and one parser of `n8n/n8n-response.ts` per body. Add no request wrapper between the client and `http/`. Why: `docs/adr/0007-adapters-live-in-services.md`.
- `jsdelivr/jsdelivr-native-nodes.ts` implements `NativeNodeSource`, for deploy: the node lists of an n8n version, over `http/`, each version read once per run. Send nothing but the package name and version. Why: `docs/adr/0027-native-nodes-are-read-from-jsdelivr.md`.
- `n8n/n8n-api-client.ts` implements `N8nApi`, for `lift api`: one request of any method to `<url>/api/v1<path>` with the API key header, the body sent as given, the answer kept as text. Why a second adapter: `docs/adr/0021-api-calls-go-through-their-own-port.md`.

## Tests

- Each adapter is tested with a hand-written `fetch` stub in its own test, which records the calls. `http/http.test.ts` pins the transport (methods, headers, body, readers, error messages, timeout, network errors); `n8n/n8n-client.test.ts` pins the n8n calls (URLs, API key, paging, parsers). `fs/project-files.test.ts` runs the file adapters on a temp folder. `git/project-template.test.ts` runs `fetchProjectTemplate` with a hand-written `GitRunner` that writes the clone, and `gitRunner` with the real git, never the network.

## Example

- `src/services/http/http.ts` and `src/services/http/http.test.ts`
