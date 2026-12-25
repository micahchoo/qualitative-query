// @vitest-environment jsdom
import { expect, it } from "vitest";
import { MarkdownView, type App, type TFile } from "obsidian";
import { insertInNote } from "../src/open-note";
import { applied } from "../src/saved-note";
import { withMark } from "../src/private-notes";

/**
 * A note in some panes, as Obsidian does it: a letter in one pane comes to the others 10 ms later, and a file that one
 * pane saved is merged into a pane that has other words. That merge puts letters that both have in twice.
 */
function note(text: string, panes: number) {
  const file = { path: "A.md" } as TFile, disk = { text }, steps: string[][] = [];
  const views = Array.from({ length: panes }, (_, i) => {
    steps.push([]);
    const pane = Object.assign(Object.create(MarkdownView.prototype) as MarkdownView, {
      words: text, file, getMode: () => "source", getViewData: () => pane.words,
      editor: { getValue: () => pane.words, offsetToPos: (at: number) => at, transaction: ({ changes }: { changes: Array<{ from: number; to: number; text: string }> }) => { steps[i].push(pane.words); pane.words = applied(pane.words, changes); } },
      save: async () => {
        const saved = pane.words;
        await Promise.resolve();
        disk.text = saved;
        for (const other of views) if (other !== pane && other.words !== saved) { const typed = other.words.slice(text.length - 1); other.words = saved.trimEnd() + typed; disk.text = other.words; }
      },
    }) as unknown as MarkdownView & { words: string };
    return pane;
  });
  const type = (i: number, letters: string) => { const now = views[i].words = views[i].words.trimEnd() + letters + "\n"; setTimeout(() => { for (const view of views) if (view.words.length < now.length) view.words = now; }, 10); };
  const workspace = { getLeavesOfType: () => views.map(view => ({ view })), getActiveViewOfType: () => views.at(-1), trigger: (_: string, __: TFile, words: string) => { for (const view of views) view.words = words; } };
  return { app: { workspace, vault: { process: async (_: TFile, change: (text: string) => string) => { disk.text = change(disk.text); } } } as unknown as App, file, disk, views, steps, type };
}
const mark = (text: string) => withMark("A.md", text);

it.each([1, 2, 3])("marks a note once, with each typed letter once, in %i panes", async panes => {
  const { app, file, disk, views, type } = note("Words.\n", panes);
  type(panes - 1, " And more"); await insertInNote(app, file, mark);
  expect(disk.text).toBe("#private\n\nWords. And more\n"); expect(new Set(views.map(view => view.words))).toEqual(new Set([disk.text]));
});

it("is one step to undo, in the pane that the person types in", async () => {
  const { app, file, steps } = note("Words.\n", 2);
  await insertInNote(app, file, mark); expect(steps).toEqual([[], ["Words.\n"]]);
});

it("puts the mark in also when the panes never get to the same words", async () => {
  const { app, file, views, steps } = note("Words.\n", 2);
  views[0].words = "Words. Other\n"; await insertInNote(app, file, mark); expect(steps).toEqual([[], ["Words.\n"]]);
});
