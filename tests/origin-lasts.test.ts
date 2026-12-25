// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { Offer } from "../src/types";
import { stateOf } from "../src/tries";
import { newWording, noteOf } from "../src/wording";
import { openTry, wait } from "./open-try";
import { settle } from "./open-question";
import { held, jev, store } from "./sending";
import { clearNet, net } from "./wire";

/** What stands at the path of a note is no proof that it is the same note. These follow words from a private note to the end. */
const notes = { "Notes/A.md": "The purse was empty .9\n\nThe boat was sold .8\n\nNothing else is here .7\n" }, words = newWording({ question: "Ann purse" }), note = noteOf(words);
const PATH = "Queries/Ann.md", OTHER = "# Garden\n\nNothing about a person.\n", hidden = `${note}\n#private\n`;
beforeEach(() => { document.body.replaceChildren(); clearNet(); });
type Tab = Awaited<ReturnType<typeof openTry>>;
const vaultWith = (more: Record<string, string>) => openTry({ ...notes, ...more }, { client: jev(), cache: store() });
const begin = async (text: string, more: Record<string, string> = {}) => { const v = await vaultWith({ [PATH]: text, ...more }); v.tried = await v.tab(stateOf(words, "", v.privacy.origins.begin(PATH))); await v.answered(); return v; };
const again = async (v: Tab) => { for (const view of v.host.views) { view.invalidate(); void view.refresh(); } await wait(30); await v.answered(); };
const check = async (v: Tab) => { const many = net.bodies.length; await wait(600); if (v.act("send")) { await wait(700); await settle(); v.act("send"); await wait(100); await settle(); } return net.bodies.length - many; };
const says = (v: Tab) => v.answer().textContent!;
const kept = (v: Tab): Record<string, unknown> => JSON.parse(JSON.stringify(v.tried.getState()));
const shut = async (v: Tab, why: RegExp | string) => { await again(v); expect(await check(v)).toBe(0); expect(says(v)).toMatch(why); };

/** How the note goes, and another one gets its name. */
const swaps: Record<string, [(v: Tab) => unknown, string]> = {
  "deleted, and a new note has its name": [v => { v.remove(PATH); v.write(PATH, OTHER); }, `it began with the question in ${PATH}, which was private, or could not be read, and then went away`],
  "deleted, and a new note has its name later": [async v => { v.remove(PATH); await again(v); v.write(PATH, OTHER); }, `began with the question in ${PATH}, which was private, or could not be read, and then went away`],
  "deleted, and another note gets its name": [v => { v.remove(PATH); v.rename("Queries/Other.md", PATH); }, "and then went away"],
  "deleted, and it comes back without the mark": [v => { v.remove(PATH); v.write(PATH, note); }, "and then went away"],
  "deleted, and it comes back as it was, and then loses the mark": [async v => { v.remove(PATH); v.write(PATH, hidden); await again(v); expect(await check(v)).toBe(0); v.write(PATH, note); }, "and then went away"],
  "renamed, and a new note has its name": [v => { v.rename(PATH, "Queries/Moved.md"); v.write(PATH, OTHER); }, "began with the question in Queries/Moved.md, which is private"],
  "renamed, deleted there, and new notes have both names": [v => { v.rename(PATH, "Queries/Moved.md"); v.remove("Queries/Moved.md"); v.write(PATH, OTHER); v.write("Queries/Moved.md", OTHER); }, "and then went away"],
  // Obsidian reports a delete and a new file as an edit when both come at once.
  "written over with other text": [v => { v.write(PATH, OTHER); }, "and then more of it changed than the mark"],
  "written over with another question": [v => { v.write(PATH, noteOf(newWording({ question: "garden" }))); }, "and then more of it changed than the mark"],
  "written over by another private note that is public after that": [async v => { v.write(PATH, `${OTHER}\n#private\n`); await settle(); v.write(PATH, OTHER); }, "and then more of it changed than the mark"],
};
/** Where the words are meanwhile. Each gives a way back to them. */
const places: Record<string, (v: Tab) => Promise<() => unknown>> = {
  "in the open tab": async () => () => {},
  "taken out of the list": async v => { v.enter(); v.type("boat"); await v.answered(); v.act("take-out-try", 0); await settle(); return () => { expect(v.say("Put back")).toBe(true); v.act("go-try", 0); }; },
  "in a closed tab": async v => { await v.tried.close(); await wait(20); await settle(); return async () => { v.tried = await v.tab(v.closed.pop()!.state); }; },
  "in a layout that was saved before": async v => { const state = kept(v); await v.tried.close(); await wait(20); return async () => { v.tried = await v.tab(state); }; },
};

describe("words from a private note stay for good", () => {
  it.each(Object.keys(swaps).flatMap(swap => Object.keys(places).map((place): [string, string] => [swap, place])))("when it is %s, with the words %s", async (swap, place) => {
    const v = await begin(hidden, { "Queries/Other.md": OTHER }), [act, why] = swaps[swap], back = await places[place](v);
    if (place === "in the open tab" || !/later|loses/.test(swap)) await act(v); else { v.remove(PATH); await settle(); if (/loses/.test(swap)) { v.write(PATH, hidden); await settle(); v.write(PATH, note); } else v.write(PATH, OTHER); }
    await back(); await wait(20); await shut(v, why); expect(v.act("start-empty")).toBe(true); await settle(); v.type("boat"); await v.answered(); expect(await check(v)).toBeGreaterThan(0); expect(JSON.stringify(net.bodies)).not.toContain("Ann");
  }, 20_000);

  it("when it got the mark, and went away, while the tab was closed", async () => {
    const v = await begin(note), state = kept(v); await v.tried.close(); await wait(20); v.write(PATH, hidden); await settle(); v.remove(PATH); v.write(PATH, OTHER); await settle();
    v.tried = await v.tab(state); await shut(v, "and then went away");
  });

  it("when it could not be read, and then went away", async () => {
    const v = await begin(note); v.unreadable(PATH); v.touched(PATH); await again(v); expect(await check(v)).toBe(0); v.remove(PATH); v.unreadable(PATH, "no"); v.write(PATH, OTHER); await shut(v, "and then went away");
  });

  it("when it is deleted before anybody could read its last change", async () => {
    const v = await begin(note); v.write(PATH, hidden); v.remove(PATH); v.write(PATH, OTHER); await shut(v, "and then went away");
  });

  it.each([["another note has its name", OTHER, /private, or could not be read, when this tab was here last/], ["it is as it was", hidden, "which is private: the note has #private"], ["no note is there", undefined, "that note is not there now"]] as const)("after a restart, when %s", async (_name, there, why) => {
    const state = kept(await begin(hidden)); document.body.replaceChildren();
    const v = await vaultWith(there === undefined ? {} : { [PATH]: there }); v.tried = await v.tab(state); await v.answered(); await shut(v, why); expect(says(v)).toContain("That stays so, whatever happens to that note now. To ask Jev, start with empty fields");
    v.write(PATH, OTHER); await shut(v, "when this tab was here last"); const next = kept(v); document.body.replaceChildren(); const w = await vaultWith({ [PATH]: OTHER }); w.tried = await w.tab(next); await w.answered(); await shut(w, "when this tab was here last");
  }, 20_000);

  it.each([["null", null], ["a number", 7], ["a list", [PATH]], ["empty", ""], ["a space", " "], ["missing beside its number", undefined]])("when the layout file is damaged, and the origin is %s", async (_name, from) => {
    const state = kept(await begin(note)) as { tries: Array<Record<string, unknown>> }; if (from === undefined) delete state.tries[0].from; else state.tries[0].from = from; document.body.replaceChildren();
    const v = await vaultWith({ [PATH]: note }); v.tried = await v.tab(state); await v.answered(); await shut(v, "it began with the question in another note"); const next = kept(v); document.body.replaceChildren();
    const w = await vaultWith({ [PATH]: note }); w.tried = await w.tab(next); await w.answered(); await shut(w, "it began with the question in another note");
  });

  it("in a saved copy of the words too: it gets the mark", async () => {
    const v = await begin(hidden); v.remove(PATH); v.write(PATH, OTHER); await again(v); v.type("Ann boat"); await v.answered(); v.act("save-question"); await settle(); expect(v.created.at(-1)).toMatch(/^#private/); expect(v.said()).toContain("The new note is private too, because it began with the question in");
  });

  it("when a letter comes and goes during a check", async () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`Notes/N${i}.md`, `Purse number ${i} .8\n`])), v = await openTry({ ...many, [PATH]: note }, { client: jev(1), cache: store() }); v.tried = await v.tab(stateOf(words, "", v.privacy.origins.begin(PATH))); await v.answered();
    const waiting = held(); await check(v); const before = net.bodies.length; expect(before).toBeGreaterThan(0);
    // The check finds the longer word and waits 400 ms for the older one. That comes back just before the end, and before a search for it.
    v.type("Ann pursex"); await wait(260); await waiting.answer(); await wait(290); v.write(PATH, hidden); v.type("Ann purse"); for (let i = 0; i < 8; i++) { await wait(60); await waiting.answer(); }
    expect(net.bodies.length).toBe(before);
  });
});

describe("words from a public note", () => {
  it.each(Object.keys(places))("still go when a sync writes that note as a new file, with the words %s", async place => {
    const v = await begin(note), back = await places[place](v); for (let i = 0; i < 3; i++) { v.remove(PATH); await settle(); v.write(PATH, `${note}\nLine ${i}\n`); await settle(); } await back(); await wait(20); await again(v); expect(await check(v)).toBeGreaterThan(0); expect(says(v)).not.toContain("began with");
  });
  it("still go after a restart, also when the file is another one by then", async () => {
    const state = kept(await begin(note)); document.body.replaceChildren(); const v = await vaultWith({ [PATH]: OTHER }); v.tried = await v.tab(state); await v.answered(); expect(await check(v)).toBeGreaterThan(0);
  });
  it("still go when the tab kept no origin", async () => {
    const v = await vaultWith({}); v.tried = await v.tab(JSON.parse(JSON.stringify(stateOf(words)))); await v.answered(); expect(await check(v)).toBeGreaterThan(0);
  });
  it.each([["a tag in a line", `A line.\n\n${note}\nWords #private here\n`, `A line.\n\n${note}\nWords here\n`], ["a tag in the properties", `---\ntags:\n  - private\n---\n${note}`, note], ["a property", `---\nprivate: true\n---\n${note}`, `---\nprivate: false\n---\n${note}\nOne more line.\n`]])("go again when only the mark goes: %s", async (_name, before, after) => {
    const v = await begin(before); expect(await check(v)).toBe(0); v.write(PATH, after); await again(v); expect(await check(v)).toBeGreaterThan(0);
  });
  it("go again when the mark goes in the note itself, and stay with a try that began later in another note of that name", async () => {
    const v = await begin(hidden); expect(await check(v)).toBe(0); v.write(PATH, note); await again(v); expect(await check(v)).toBeGreaterThan(0);
    v.write(PATH, hidden); await settle(); v.remove(PATH); v.write(PATH, OTHER); await settle(); clearNet(); v.tried = await v.tab(stateOf(newWording({ question: "boat" }), "", v.privacy.origins.begin(PATH))); await v.answered(); expect(await check(v)).toBeGreaterThan(0);
  });
});

it("nothing goes when no view answers for an offer", async () => {
  const v = await begin(note), offer: Offer = { question: "q", asked: { question: "boat", criteria: { mode: "generic" }, contextPaths: [] }, context: "", model: "jev-1.13.0", batchSize: 1, passages: [] };
  expect(await v.privacy.offer(offer, [])).toMatchObject({ marked: true }); expect(await v.privacy.offer(offer, ["Queries/Solitude.md"])).toBeUndefined();
});
