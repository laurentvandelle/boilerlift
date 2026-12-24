# `lift diff`

Shows, node by node, how each workflow file of the target differs from its current n8n draft: the content the next `lift deploy` overwrites. Run it before a deploy to see a change made in the n8n editor before the deploy replaces it. It only reads: nothing changes on the instance or in the project.

```sh
lift diff                # every workflow of the only target, or of the one named with -t
lift diff crm-import     # one workflow, by its stable name
lift diff 8f2kLq0a       # one workflow, by the n8n id boilerlift.lock.json records for it
lift diff -t prod        # the target named prod
lift diff --all          # every target, one after the other
lift diff --json         # each workflow and each change, for scripts and AI agents
```

While it runs, it shows what it is doing on stderr (`Reading drafts orders (2/5)`): one live line in a terminal, one line per step in CI or a pipe. With `--json`, it shows none.

`lift help diff` prints every option and the exit codes. The targets come from `boilerlift.config.ts` (see [Configure your targets](../configuration.md)).

## What it compares

The workflow file against its current n8n draft, the way `deploy` does, so `lift diff` shows a change exactly when `lift status` says `differs` and `lift deploy --dry-run` says `would update`:

- **Nodes**, matched by name: a node added, removed, or one line per changed field, by its JSON path (`parameters.options.url`). A node renamed in the editor shows as one removed and one added, and its connections as changed. Node ids and webhook ids are not compared.
- **Connections**, **settings** and the **name** of the workflow. Only the settings the file sets are compared: a server default the file leaves out never differs.
- **Pin data**, only when the file has a `pinData` key; `{}` and no pins are the same.
- **Credentials**, by type, shown by their key in `credentials/<target>.ts`. A credential of the draft whose id has no key there is shown by its name and id. A `credential('key')` of the file that does not resolve stops diff with the same error as `lift status`.

Each change shows the draft value after `-` and the file value after `+`, as one line of JSON. An array of the same length is compared item by item; an array of another length is shown whole. Nodes come by name, and the fields of a node by path.

A line says whether the published version matches the file. It is read from the version ids, with no other call: it matches only when the draft holds the file and is the published version.

```text
lift diff · dev (https://n8n.example.com)

~ crm-import    differs from the n8n draft  https://n8n.example.com/workflow/crm1
  name
    - "CRM"
    + "CRM import"
  node Fetch: parameters.url
    - "https://api.example.com/v1"
    + "https://api.example.com/v2"
  published version does not match the file
  → lift deploy
+ invoice-sync  missing on the instance (workflows/invoice-sync.workflow.ts)
  → lift deploy
↺ weekly        differs from the n8n draft  https://n8n.example.com/workflow/wk1
  archived on the instance; lift deploy restores it
  published version does not match the file
  → lift deploy

1 identical, 2 differ, 1 missing
```

Without a name, diff shows each workflow that differs or is missing, then the counts; when nothing differs, only the counts. With a name, it shows that workflow, identical or not. A workflow that `boilerlift.lock.json` does not record, or whose recorded id n8n no longer has, is missing on the instance, with `lift deploy` next. An archived draft gets the archived line, then its changes, and counts as differing. With a target named (`-t`) or `--all`, each next command carries `--target <name>`.

A name that matches no workflow file of the target, and no id `boilerlift.lock.json` records for one, exits 1 and lists the workflows of the target.

## `--json`

Per target, each workflow carries its `state` (`missing`, `identical`, `differs`), `stableName`, `path`, `name`, `id`, `url`, `archived`, `published`, `next`, and `changes`. Each change carries its `kind` (`node`, `connection`, `settings`, `pinData`, `credential`, `name`), its `change` (`added`, `removed`, `changed`), the `node` it applies to or `null`, its `path`, and the `draft` and `file` values, `null` for the side an added or removed change does not have. A credential value is `{ key, id, name }`, `key` `null` when the list of the target has none for its id. With `--json`, every workflow is listed, identical ones included, with the `summary` counts.

## Exit codes

Diff exits 0 when every workflow it compared is identical to its draft, and 15 when at least one differs or is missing on the instance. Otherwise it exits as `lift status` does: 1 on a usage error, an unknown workflow, or an invalid `boilerlift.config.ts`, `boilerlift.lock.json` or workflow file; 3 when the instance cannot be reached or a read fails; 4 when the API key is rejected (on 3 and 4 it tells you to run `lift ping`); 8 when workflows use credentials the target does not provide; 9 when they use `credential()` and the API key lacks the `credential:list` scope.

## Calls

Every page of `GET /api/v1/credentials`, once, when a workflow compared uses `credential()`. Then `GET /api/v1/workflows/{id}` for each workflow compared that `boilerlift.lock.json` records. Nothing else: the published version is never fetched.
