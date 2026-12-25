import { afterEach, expect, it, vi } from "vitest";
import { MarkdownView, type App, type TFile } from "obsidian";
import { NoteTexts } from "../src/note-texts";

afterEach(() => { vi.restoreAllMocks(); });
const note = { path: "A.md" } as TFile;
const open = (saved: string) => { const disk = { text: saved }; return { disk, texts: new NoteTexts({ vault: { cachedRead: async () => disk.text }, workspace: { getLeavesOfType: () => [] } } as unknown as App) }; };

it("gives the typed text beside the saved one until they are the same", async () => {
  const { disk, texts } = open("Secret.\r\n"); expect(await texts.read(note)).toEqual(["Secret.\r\n"]);
  texts.typed("A.md", "Gone.\n"); expect(await texts.read(note)).toEqual(["Secret.\r\n", "Gone.\n"]);
  await texts.saved(note); expect(await texts.read(note)).toHaveLength(2);
  disk.text = "Gone.\r\n"; await texts.saved(note); disk.text = "From a sync."; expect(await texts.read(note)).toEqual(["From a sync."]);
});
it("does not hold a typed text for ever that no open view has", async () => {
  const { texts } = open("Saved."), now = vi.spyOn(performance, "now").mockReturnValue(0);
  texts.typed("A.md", "Typed."); now.mockReturnValue(4_000); expect(await texts.read(note)).toHaveLength(2);
  now.mockReturnValue(6_000); expect(await texts.read(note)).toEqual(["Saved."]);
});
it("knows what was typed before the plugin was switched on", async () => {
  const view = (path: string, text: string) => ({ view: Object.assign(Object.create(MarkdownView.prototype), { file: { path }, getViewData: () => text }) });
  const texts = new NoteTexts({ vault: { cachedRead: async () => "Saved.\n" }, workspace: { getLeavesOfType: () => [view("A.md", "#private\n\nSaved.\n"), view("B.md", "Saved.\r\n"), { view: {} }] } } as unknown as App);
  texts.takeOpen(); expect(texts.unsaved("A.md")).toContain("#private"); expect(await texts.read(note)).toHaveLength(2); expect(await texts.read({ path: "B.md" } as TFile)).toEqual(["Saved.\n"]);
});
it("does not hold the text that an open view had at the start, when nobody typed in it", async () => {
  const view = { view: Object.assign(Object.create(MarkdownView.prototype), { file: { path: "A.md" }, getViewData: () => "Saved.\n" }) }, disk = { text: "Saved.\n" };
  const texts = new NoteTexts({ vault: { cachedRead: async () => disk.text }, workspace: { getLeavesOfType: () => [view] } } as unknown as App); texts.takeOpen(); await Promise.resolve(); await Promise.resolve();
  disk.text = "From a sync.\n"; expect(await texts.read(note)).toEqual(["From a sync.\n"]);
});
