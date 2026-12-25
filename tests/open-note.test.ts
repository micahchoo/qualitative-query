// @vitest-environment jsdom
import { expect, it } from "vitest";
import { MarkdownView, type App, type TFile } from "obsidian";
import { changeInNote, insertInNote, takenBack } from "../src/open-note";
import { applied } from "../src/saved-note";
import { withMark } from "../src/private-notes";

/**
 * A note in some panes, as Obsidian does it: a letter in one pane comes to the others 10 ms later, and a file that one
 * pane saved is merged into a pane that has other words. That merge puts letters that both have in twice.
 */
function note(text: string, panes: number) {
  const file = { path: "A.md", stat: { mtime: 1, size: 0 } } as TFile, disk = { text, mtime: 1 }, steps: string[][] = [];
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
  /** Another program adds a line. Obsidian sees it, and merges it into the panes, some time later. */
  const sync = (line: string, later = 40) => { disk.text += line; const now = ++disk.mtime, all = disk.text; setTimeout(() => { file.stat.mtime = now; for (const view of views) if (!view.words.includes(line)) view.words = all; }, later); };
  const adapter = { stat: async () => ({ mtime: disk.mtime, size: 0 }) };
  const workspace = { getLeavesOfType: () => views.map(view => ({ view })), getActiveViewOfType: () => views.at(-1), trigger: (_: string, __: TFile, words: string) => { for (const view of views) view.words = words; } };
  return { app: { workspace, vault: { adapter, read: async () => disk.text, process: async (_: TFile, change: (text: string) => string) => { disk.text = change(disk.text); } } } as unknown as App, file, disk, views, steps, type, sync };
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

const add = (text: string) => [{ from: 0, to: 0, text: "Mine. " }].filter(() => !text.startsWith("Mine. "));
it.each([1, 2])("does not write over a line that another program wrote just before, in %i panes", async panes => {
  const { app, file, disk, sync, views } = note("Words.\n", panes);
  sync("From a sync.\n"); await changeInNote(app, file, add);
  expect(disk.text).toBe("Mine. Words.\nFrom a sync.\n"); expect(new Set(views.map(view => view.words))).toEqual(new Set([disk.text]));
});
it("begins anew when another program writes between the change and the save", async () => {
  const { app, file, disk, sync } = note("Words.\n", 1); let asked = 0;
  await changeInNote(app, file, text => { if (!asked++) sync("From a sync.\n"); return add(text); });
  expect(asked).toBe(2); expect(disk.text).toBe("Mine. Words.\nFrom a sync.\n");
});
it("writes nothing when the plan refuses the newer text, and leaves nothing in the editor", async () => {
  const { app, file, disk, sync, views } = note("Words.\n", 1);
  await expect(changeInNote(app, file, text => { if (text !== "Words.\n") throw new Error("changed"); sync("From a sync.\n"); return add(text); })).rejects.toThrow("changed");
  expect(disk.text).toBe("Words.\nFrom a sync.\n"); expect(views[0].words).toBe(disk.text);
});
it("gives up, and says so, when another program goes on writing", async () => {
  const { app, file, disk, sync } = note("Words.\n", 1);
  await expect(changeInNote(app, file, text => { sync("More.\n", 5); return add(text); })).rejects.toThrow("Another program"); expect(disk.text).not.toContain("Mine");
});
it("takes changes out again around what was typed since", () => {
  const before = "one two three", changes = [{ from: 0, to: 3, text: "ONE!" }, { from: 8, to: 13, text: "3" }], after = applied(before, changes);
  expect(applied(after, takenBack(changes, before, after, after))).toBe(before);
  const now = after.replace("two", "two and more"); expect(applied(now, takenBack(changes, before, after, now))).toBe("one two and more three");
});

it("does not save a pane in Reading view that did not get the last letter yet", async () => {
  const { app, file, views, type } = note("Words.\n", 2), reading = views[0], saved: string[] = [], save = reading.save.bind(reading);
  reading.getMode = () => "preview"; reading.save = () => { saved.push(reading.words); return save(); };
  type(1, " And more"); await insertInNote(app, file, mark);
  expect(saved).toEqual(["Words. And more\n"]);
});
