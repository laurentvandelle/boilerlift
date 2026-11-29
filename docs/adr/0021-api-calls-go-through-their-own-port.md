---
status: accepted
---

# API calls go through their own port beside the per-endpoint n8n client

`lift api` sends one API call of any method and path to the public API of a target's instance. It needs an arbitrary method and path, which the `N8nClient` port of ADR 0007 does not offer: that client has one method per endpoint, each with its parser. API calls get their own port instead, `N8nApi` in `core/n8n/n8n.model.ts`, with its own adapter beside the client, `services/n8n/n8n-api-client.ts`, and only commands that declare the `n8nApi` need can build one. The cost is a second n8n adapter; in return, `N8nClient` stays closed to untyped calls, so no other command reaches n8n without a typed endpoint and a parsed body.

## Considered options

- **Add a `request(method, path, body)` method to `N8nClient`.** Rejected: every command gets an untyped door to the instance, and the one-method-per-endpoint rule of the client stops holding.
- **Let `lift api` call `fetch` itself.** Rejected: a command does no I/O of its own, and the API key header, the URL and the transport errors would be written a second time.
