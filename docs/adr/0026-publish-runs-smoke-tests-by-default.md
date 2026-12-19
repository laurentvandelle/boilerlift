# Publish runs smoke tests by default

`lift publish` runs the smoke test of every workflow it is about to publish that has a smoke file, on every selected target, before it publishes anything, and publishes nothing, on any target, when one fails or cannot run. `--skip-smoke` opts out. A draft that breaks its smoke test must not go live by mistake, and a separate `lift smoke` before `lift publish` is easy to forget; the cost is that every publish runs those nodes for real (ADR 0025), and takes as long as its smoke tests.

## Considered options

- Keep smoke tests opt-in (`lift smoke --json --yes && lift publish`): nothing stops a person who forgets it.
- Publish the targets whose smoke tests passed: one target would then run a version the others refused, the split `everyTargetReady` already prevents for reads.

## Consequences

The one `[Y/n]` question of publish covers its smoke tests too: Enter is yes, unlike the `[y/N]` of `lift smoke`, so the listing marks each workflow it smoke tests first and warns that their nodes run for real. A failure lets the other smoke tests run, so every failure shows at once (exit 5); a smoke test that cannot run (an unreachable instance, a smoke temp workflow not created) stops them all, with the code of that error. The `timeout` of a smoke file wins over the default wait of both commands.
