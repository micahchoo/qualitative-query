import { TFile, type App } from "obsidian";

/** Notes, and every way a question can name a context note. `fixtures/scores-0.4.0.json` holds the scores 0.4.0 stored for them. */
export const NOTES: Record<string, string> = {
  "Notes/A.md": "# One\n\nSolitude plain.\n\nSolitude saved already. ^qq-aaaa\n\n- Solitude list ^li1\n  - Solitude child\n\n> Solitude quote\n\n^qid\n\n| Solitude | b |\n|---|---|\n| x | 2 |\n\n^tid\n",
  "Ctx/Plain.md": "# One\n\nBackground one.\n\n# Two\n\nBackground two.\n",
  "Ctx/Ids.md": "---\ntag: x\n---\n# One\n\nBackground with an id. ^keep1\n\n- item ^li2\n\n> quoted\n\n^keep2\n\n# Two\n\nMore. ^keep3\n",
};
export const CONTEXTS: Record<string, string[]> = {
  none: [], note: ["Ctx/Plain.md"], section: ["Ctx/Plain.md#Two"], "note with IDs": ["Ctx/Ids.md"], "section with an ID": ["Ctx/Ids.md#Two"],
  "block, ID at its end": ["Ctx/Ids.md#^keep1"], "list item": ["Ctx/Ids.md#^li2"], "block, ID on its own line": ["Ctx/Ids.md#^keep2"], "two notes": ["Ctx/Ids.md", "Ctx/Plain.md#One"],
};
export const NAMESPACES = ["lab:one", "lab:ten:batch-10"];
export const spec = (context: string[]) => ({ question: "What is solitude?", folder: "Queries", contextPaths: context, criteria: { mode: "generic" as const } });

/** As much of Obsidian as reading a context note needs. */
export function vaultOf(notes: Record<string, string>): App {
  const file = (path: string) => new (TFile as unknown as new (path: string) => TFile)(path);
  const at = (line: number, last = line) => ({ start: { line }, end: { line: last } });
  return {
    vault: { getAbstractFileByPath: (path: string) => path in notes ? file(path) : null, cachedRead: async ({ path }: TFile) => notes[path] },
    metadataCache: { getFileCache: ({ path }: TFile) => {
      const lines = notes[path].split("\n"), blocks: Record<string, unknown> = {}, headings: unknown[] = [];
      lines.forEach((line, i) => {
        const id = /(?:^|\s)\^([\w-]+)$/.exec(line)?.[1], heading = /^(#+) (.*)$/.exec(line);
        if (id) blocks[id] = { position: line.startsWith("^") ? at(i - 2, i - 2) : at(i) };
        if (heading) headings.push({ level: heading[1].length, heading: heading[2], position: at(i) });
      });
      return { blocks, headings };
    } },
  } as unknown as App;
}
