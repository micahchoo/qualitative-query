// @vitest-environment jsdom
import { expect, it } from "vitest";
import type { App, Editor, TFile } from "obsidian";
import { LastingChoices } from "../src/lasting-choices";

const note = (words: string, ...removed: string[]) => `${words}\n${removed.length ? `\n<!-- qualitative-query-review: ${encodeURIComponent(JSON.stringify({ key: "k", removed: removed.map(path => ({ path, fingerprint: "f" })), order: [] }))} -->\n` : ""}`;
const file = { path: "Q.md" } as TFile;
/** A note on a disk, and one editor of it. */
function begin() {
  const disk = { text: note("Words.") }, pane = { same: true, editor: {} as Editor, text: disk.text }, write = async (_: TFile, update: (text: string) => string) => { disk.text = update(disk.text); };
  const kept = new LastingChoices({ vault: { read: async () => disk.text } } as unknown as App, write, () => [pane], () => pane.same), look = () => kept.look(file);
  /** The next choice of the person. It works on the words that are there. */
  const choose = (...removed: string[]) => { const update = (text: string) => note(text.split("\n")[0], ...removed), before = disk.text; disk.text = update(before); kept.made(file.path, before, disk.text, update); };
  const shows = (text: string) => { pane.text = text; kept.shows(file.path, pane.editor, text); };
  return { disk, pane, look, choose, shows, saves: (text = pane.text) => { disk.text = text; return look(); }, sync: (text: string) => { disk.text = text; const looked = look(); shows(text); return looked; } };
}

it("makes a choice again when an editor saved its older words over it, and keeps the new letters", async () => {
  const { disk, choose, shows, saves } = begin(); choose("A"); choose("A", "B");
  shows(note("Words. And more")); expect(await saves()).toBe(true); expect(disk.text).toBe(note("Words. And more", "A", "B"));
});
it("knows the save of an editor in which a person typed on", async () => {
  const { disk, choose, shows, saves } = begin(); choose("A"); shows(note("Words. A")); shows(note("Words. An"));
  expect(await saves(note("Words. A"))).toBe(true); expect(disk.text).toBe(note("Words. A", "A"));
});
it("knows a save that began before the choice, when a person typed on", async () => {
  const { disk, choose, shows, saves } = begin(); shows(note("Words. A")); shows(note("Words. An")); choose("A");
  expect(await saves(note("Words. A"))).toBe(true); expect(disk.text).toBe(note("Words. A", "A"));
});
it("makes only the second choice again when the editor had the first", async () => {
  const { disk, choose, shows, saves } = begin(); choose("A"); shows(disk.text); choose("A", "B"); shows(note("Words. More", "A"));
  expect(await saves()).toBe(true); expect(disk.text).toBe(note("Words. More", "A", "B"));
});
it.each<[string, string]>([["the note as it was", note("Words.")], ["other words", note("Only this.")], ["the choice of another device", note("Words.", "C")], ["a new line and no choice", note("Words. From the sync")]])("changes nothing when a sync brings %s", async (_name, text) => {
  const { disk, look, choose, sync } = begin(); choose("A"); expect(await look()).toBe(false);
  expect(await sync(text)).toBe(false); expect(disk.text).toBe(text);
  // The editor has the words of the sync now, and somebody types in it.
  expect(await look()).toBe(false); expect(disk.text).toBe(text);
});
it("leaves a choice alone that the person took back, with a button or with Undo", async () => {
  const { disk, look, choose, shows, saves } = begin(); choose("A"); choose(); expect(await look()).toBe(false); expect(disk.text).toBe(note("Words."));
  choose("A"); shows(disk.text); shows(note("Words. More")); expect(await saves()).toBe(false); expect(disk.text).toBe(note("Words. More"));
});
it("waits while a person types, until the note and its panes say the same", async () => {
  const { disk, pane, choose, shows, saves } = begin(); choose("A"); pane.same = false; shows(note("Words. Mo")); const saved = saves();
  await new Promise(resolve => setTimeout(resolve, 300)); expect(disk.text).toBe(note("Words. Mo"));
  shows(note("Words. More")); const again = saves(); pane.same = true; expect(await Promise.all([saved, again])).toContain(true); expect(disk.text).toBe(note("Words. More", "A"));
});
it("gives the choice up when a sync writes while it waits", async () => {
  const { disk, pane, choose, shows, saves, sync } = begin(); choose("A"); pane.same = false; shows(note("Words. Mo")); const saved = saves(); await new Promise(resolve => setTimeout(resolve, 50));
  await sync(note("Other.")); pane.same = true; expect(await saved).toBe(false); expect(disk.text).toBe(note("Other."));
});
it("does not go on for ever against an editor that saves the old words each time", async () => {
  const { choose, shows, saves } = begin(); choose("A"); const again: boolean[] = [];
  for (let i = 0; i < 5; i++) { shows(note(`Words. ${i}`)); again.push(await saves()); }
  expect(again).toEqual([true, true, true, false, false]);
});
