# Temporary workflow tests are a public function that throws

A workflow author wants many cases per workflow, checked with the assertions of their own test runner, so Boilerlift exposes `runTemporaryWorkflow` in a package subpath, `boilerlift/testing`, and returns the data of the run instead of checking it. The subpath keeps `import 'boilerlift'` pure: a workflow file never loads the n8n client or the file adapters.

Three choices differ from the rest of the code:

- **It throws, only at that public boundary.** Inside Boilerlift an expected failure stays a returned `Result` (ADR 0006), and `src/testing.ts` turns it into a `TemporaryWorkflowError` with a `kind`. A test runner reports a thrown error, while a returned one that the test forgets to check would pass. A workflow that ran and failed is data, not an error: it is returned.
- **It asks nothing**, unlike `lift smoke` (ADR 0025): the author wrote the call in a test, which is the consent, and a test has nobody to answer.
- **It cleans up by the expiry in the name.** A temporary workflow is named `[lift test] … expires <time>`, and each call removes only the ones whose expiry has passed.

## Considered options

- Sweep by age, as smoke does with its own maximum wait: a test with a short wait would delete the live run of a parallel test with a longer one, since it cannot know that wait.
- Accept an imported `defineWorkflow` value: the credential lists must load before the workflow file, which only a path allows.

## Consequences

`TemporaryWorkflowError`, its `kind` values and the shape of the returned data are public API. An interrupted test leaves its temporary workflow until a later test runs after its expiry: `lift smoke` and `lift publish` never remove it.
