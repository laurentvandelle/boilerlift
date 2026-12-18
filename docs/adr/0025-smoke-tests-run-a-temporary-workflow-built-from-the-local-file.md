# Smoke tests run a temporary workflow built from the local file

`lift smoke` must run a workflow before it is published, but n8n runs only the published version on its triggers, so the draft cannot be run as it is, and the public API has no way to run a workflow on demand. Each smoke test therefore creates a smoke temp workflow from the local file (credential markers resolved for the target, as deploy does), whose triggers are replaced by a webhook that answers at once, publishes it, calls the webhook, reads the result from the execution through the public API, never from the webhook answer, then removes it. This worked in 18 trials on a real instance (#157): the webhook answer is not reliable (it returned early with a Wait node, and gave one item of one branch), and n8n answers 404 for a moment right after the publish, so the call is retried.

## Considered options

- Run the draft itself through the n8n MCP server's `execute_workflow`: it needs the MCP server enabled on the instance and on each workflow.
- Read the result from a webhook that answers at the end: incomplete in the trials, and n8n rejects it when the workflow holds a Respond to Webhook node.

## Consequences

The smoke test has real side effects and writes on the instance: every node but the sampled ones runs for real, sub-workflows included, and a smoke temp workflow lives on the instance while it runs. This is accepted with a `[y/N]` confirmation (or `--yes`) and the samples of the smoke file. A run that is interrupted leaves its smoke temp workflow: the next run removes the ones older than its maximum wait, found by their `[lift smoke] ` name.
