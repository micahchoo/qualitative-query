import { markOf } from "../src/private-notes";

/**
 * The same promise as in the plugin, for the probe: it sends passages from a file, and a note can have been marked
 * after that file was made. So each note is read from the disk again, just before each request. Obsidian does not
 * run here, so words that are typed and not saved are not seen.
 */
export async function mayGo<T extends { path: string }>(capture: { vaultPath?: string; queryPath: string }, passages: T[], read: (path: string) => string): Promise<T[]> {
  if (!capture.vaultPath) throw new Error("This capture does not say where its notes are, so nothing shows whether they are private. Make a new capture.");
  const mark = (path: string) => markOf(path, read(`${capture.vaultPath}/${path}`)), asker = mark(capture.queryPath);
  if (asker) throw new Error(`The question cannot be sent, because its note, ${capture.queryPath}, is private: ${asker}.`);
  return passages.filter(({ path }) => { try { return !mark(path); } catch { return false; } });
}
