/**
 * Loads every folder of `dirs` now, each one once, and returns a loader that answers from what it read. A use case
 * loads the files of all its targets this way before its first call to n8n, so loading the project is one wait.
 */
export async function loadOnce<File>(dirs: readonly string[], load: (dir: string) => Promise<File[]>): Promise<(dir: string) => Promise<File[]>> {
  const loaded = new Map<string, File[]>();
  for (const dir of dirs) {
    if (!loaded.has(dir)) {
      loaded.set(dir, await load(dir));
    }
  }
  return async (dir) => loaded.get(dir) ?? load(dir);
}
