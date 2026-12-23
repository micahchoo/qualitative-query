import { afterEach, expect, it, vi } from "vitest";
import type { App, TFile } from "obsidian";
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
