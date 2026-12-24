---
status: accepted
---

# The native nodes of an n8n version are read from jsDelivr

`lift deploy` stops a target whose n8n version lacks a native node a workflow uses, so it needs the nodes of that version, and the public API of n8n does not list them. It reads them from jsDelivr, the `dist/types/nodes.json` of `n8n-nodes-base` and `@n8n/n8n-nodes-langchain`, through a port of its own (`core/native-nodes/`, `services/jsdelivr/`): the two JSON lists alone, about 1.1 MB compressed, with no new dependency. The cost is a call to a host that is not the user's instance, so only the package name and version are sent, never workflow content, the instance URL or the API key, and an outage never blocks a deploy: the native nodes are then not checked, with one warning.

## Considered options

- **The npm registry.** Rejected: it serves whole archives, to download and unpack for one file.
- **unpkg.** Rejected: it serves the same files, but was slower.

## Consequences

- n8n and its packages do not always share a patch number (n8n 2.50.20 ships `n8n-nodes-base` 2.50.18). A package with no version equal to the one of n8n is read in the newest patch of the same minor, which can differ slightly from what the instance runs: the error names that version.
- A node hidden by a setting of the server is in the list, so it passes.
