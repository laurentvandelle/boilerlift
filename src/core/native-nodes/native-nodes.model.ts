import { Result } from '#src/core/common/result';

/** A native node: its full type (`<package>.<node>`), and every `typeVersion` n8n has for it. */
export interface NativeNodeType {
  type: string;
  versions: readonly number[];
}

/** The native nodes of one package n8n ships itself, in the package version `version`. */
export interface NativePackage {
  packageName: string;
  /** The version the list comes from: the version of n8n, or the newest patch of the same minor when the package has no such version. */
  version: string;
  nodes: readonly NativeNodeType[];
}

/**
 * Why the native nodes of an n8n version could not be read. `call` names the request, with its host.
 * - `unreachable`: no answer, or a network error, described for a person in `reason`.
 * - `http-error`: an error status.
 * - `invalid-response`: a success status whose body is not a list of nodes.
 * - `not-published`: `packageName` has no version in the minor version `minor` (`2.50`) of n8n.
 */
export type NativeNodesFailure =
  | { kind: 'unreachable'; call: string; reason: string }
  | { kind: 'http-error'; call: string; status: number }
  | { kind: 'invalid-response'; call: string; status: number; detail: string }
  | { kind: 'not-published'; call: string; packageName: string; minor: string };

/** Where the native nodes of an n8n version are read, outside the instance (ADR 0027). */
export interface NativeNodeSource {
  /**
   * The native nodes of n8n `n8nVersion`, one entry per package of `NATIVE_PACKAGES`. Only the package names and the
   * version are sent. The answer is kept for the run, a failure too: the same version is asked for once.
   */
  listNativeNodes(n8nVersion: string): Promise<Result<readonly NativePackage[], NativeNodesFailure>>;
}
