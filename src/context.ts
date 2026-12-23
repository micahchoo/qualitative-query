import { TFile, type App } from "obsidian";
import type { NoteTexts } from "./note-texts";
import { modelText, oldModelText } from "./score-identity";
import type { Block } from "./types";

/** Read precisely the note, section, or block explicitly linked as context. */
export async function readContextBlocks(app: App, reference: string): Promise<Block[]> {
  const hash = reference.indexOf("#");
  const path = hash < 0 ? reference : reference.slice(0, hash);
  const fragment = hash < 0 ? "" : reference.slice(hash + 1);
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) throw new Error(`Context note not found: ${path}`);
  const text = await app.vault.cachedRead(file);
  const lines = text.split(/\r?\n/);
  let start = 0, end = lines.length - 1;
  const cache = app.metadataCache.getFileCache(file);
  if (fragment.startsWith("^")) {
    const block = cache?.blocks?.[fragment.slice(1)];
    if (!block) throw new Error(`Context block not found: ${reference}. Check its block ID or wait for Obsidian to index it.`);
    start = block.position.start.line; end = block.position.end.line;
  } else if (fragment) {
    const headings = cache?.headings ?? [];
    const heading = headings.find(item => item.heading === fragment);
    if (!heading) throw new Error(`Context section not found: ${reference}. Use the exact heading text.`);
    start = heading.position.start.line;
    const next = headings.find(item => item.position.start.line > start && item.level <= heading.level);
    end = next ? next.position.start.line - 1 : end;
  }
  if (start < 0 || end >= lines.length || end < start) throw new Error(`Context changed: ${reference}. Refresh the question.`);
  const selected = fragment ? lines.slice(start, end + 1).join("\n") : text;
  return [{ id: reference, path, lineStart: start + 1, lineEnd: end + 1, text: selected, searchText: selected, kind: "paragraph", headingPath: [] }];
}

export type ContextReader = (path: string) => Block[] | Promise<Block[]>;

/** The text of the context notes as Jev reads it, and as 0.4.0 read it. */
export async function readContext(paths: string[], read: ContextReader): Promise<{ context: string; oldContext: string }> {
  const blocks: Block[] = [];
  for (const path of paths) blocks.push(...dedupeRanges((await read(path)).filter(block => block.path === path.split("#")[0])));
  return { context: blocks.map(modelText).join("\n\n"), oldContext: blocks.map(oldModelText).join("\n\n") };
}

/** The same text for a check, or undefined when an open editor holds another text of it that is not saved yet. */
export async function contextNow(app: App, paths: string[], texts: Pick<NoteTexts, "read">): Promise<string | undefined> {
  let typing = false;
  const { context } = await readContext(paths, async path => {
    const blocks = await readContextBlocks(app, path), file = app.vault.getAbstractFileByPath(path.split("#")[0]);
    const others = file instanceof TFile ? (await texts.read(file)).slice(1) : [];
    // Obsidian finds a section or a block only in the saved text, so in the other it must stand as it was.
    typing ||= others.some(text => !path.includes("#") || blocks.some(block => !text.includes(block.text)));
    return blocks;
  });
  return typing ? undefined : context;
}

export function span(block: Block): number { return Math.max(0, block.lineEnd - block.lineStart); }

/** Remove parent/child duplicates while retaining the most complete passage. */
function dedupeRanges<T extends Block>(blocks: T[]): T[] {
  const selected: T[] = [];
  const ordered = [...blocks].sort((a, b) => a.path.localeCompare(b.path) || a.lineStart - b.lineStart || a.lineEnd - b.lineEnd);
  for (const block of ordered) {
    // Source-order sorting means only the last selected range can overlap.
    const existing = selected[selected.length - 1];
    if (!existing || existing.path !== block.path || existing.lineEnd < block.lineStart) { selected.push(block); continue; }
    if (span(block) > span(existing)) selected[selected.length - 1] = block;
  }
  return selected.sort((a, b) => a.path.localeCompare(b.path) || a.lineStart - b.lineStart || a.id.localeCompare(b.id));
}
