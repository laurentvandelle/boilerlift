import { CliResult, CommandContext, NeedSources, SelectedTargets, TargetSelection } from '#src/cli/cli.model';
import { renderConfigError } from '#src/cli/targets.render';
import { Result, err, ok } from '#src/core/common/result';
import { targetsToRun } from '#src/core/config/project-config';
import { createNativeNodeSource } from '#src/services/jsdelivr/jsdelivr-native-nodes';
import { createN8nApi } from '#src/services/n8n/n8n-api-client';
import { createN8nClient } from '#src/services/n8n/n8n-client';

/**
 * The `'targets'` need: the targets of `./boilerlift.config.ts` that `selection` picks, each with a client built on
 * `ctx.fetch`. A config that cannot be used is the CliResult that ends the command: exit 1, the fix on stderr, and
 * the error with the available targets on stdout when `json` is set. `all` is false for a command without `--all`:
 * the fix then names `--target` only.
 */
export async function resolveTargets(
  ctx: CommandContext,
  selection: TargetSelection,
  format: { json: boolean; all: boolean },
): Promise<Result<SelectedTargets, CliResult>> {
  const resolved = targetsToRun(await ctx.loadProjectConfig(), selection);
  if (!resolved.ok) {
    return err(renderConfigError(resolved.error, format));
  }
  const { config, targets } = resolved.value;
  return ok({
    config,
    selected: targets.map((target) => ({ ...target, client: createN8nClient({ config: target.connection, fetch: ctx.fetch }) })),
  });
}

/** The `nativeNodes` need: the native nodes of an n8n version, read over `ctx.fetch`, for `lift deploy`. */
export function nativeNodesFor(ctx: CommandContext): NeedSources['nativeNodes'] {
  return createNativeNodeSource({ fetch: ctx.fetch });
}

/** The `n8nApi` need: builds the `N8nApi` of an instance on `ctx.fetch`, for `lift api`. */
export function n8nApiFor(ctx: CommandContext): NeedSources['n8nApi'] {
  return (connection, { timeoutMs }) => createN8nApi({ config: connection, fetch: ctx.fetch, timeoutMs });
}
