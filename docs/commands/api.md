# `lift api`

Makes one call to the n8n public API (`/api/v1`) of a target, with the same instance and API key as `lift deploy`. Use it for what no other `lift` command does, without a script of your own: read an execution, list the users, change a tag.

```sh
lift api GET /workflows                         # the first page of workflows
lift api get '/workflows?limit=5&cursor=abc'    # the method in any case, a query string kept
lift api POST /tags '{"name":"billing"}'        # a JSON body as the third argument
cat body.json | lift api PUT /tags/t1 -         # the body read from stdin
lift api DELETE /tags/t1 -t prod                # on the target named prod
```

While it runs, it shows what it is doing on stderr (`Calling n8n`): one live line in a terminal, one line per step in CI or a pipe.

`lift help api` prints every option and the exit codes.

## The call

- `METHOD` is `GET`, `POST`, `PUT`, `PATCH` or `DELETE`, in any case. It is sent in capitals.
- `path` is the part after `/api/v1`, query string included. It starts with exactly one `/`.
- `body` is the JSON to send, quoted so that it stays one argument, or `-` to read the whole of stdin. It must be valid JSON, and is sent as given. `GET` takes no body; the other methods take one or none.

The call is sent as given: `lift api` checks nothing about the endpoint, and asks no confirmation before a write. It makes one call: a list answers one page, and you pass `?cursor=` with its `nextCursor` for the next one.

## Output

stdout is n8n's answer body: pretty-printed when it is JSON, as received otherwise, nothing when it is empty. On an error status, stdout still holds n8n's body, and stderr names the call with its status:

```text
✗ GET /api/v1/credentials : HTTP 403: Forbidden
```

The API key never shows: wherever n8n echoes it back, in its body or its message, it is replaced by `••••`.

## Targets

`lift api` runs on one target of `boilerlift.config.ts` (see [Configure your targets](../configuration.md)): the only one, or the one named with `-t` / `--target`. It has no `--all`. It reads no workflow folder.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | n8n answered with a success status |
| 1 | Usage error (nothing was sent), missing or invalid `boilerlift.config.ts`, unknown target or missing API key |
| 3 | The instance cannot be reached, or does not answer within 60 s |
| 4 | The API key is rejected (401) |
| 14 | n8n answered with another error status, 403 included: its body is on stdout |
