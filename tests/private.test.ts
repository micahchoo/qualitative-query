// @vitest-environment jsdom
import { newWording, noteOf } from "../src/wording";
import { beforeEach, describe, expect, it } from "vitest";
import { FENCE, QUERY, settle } from "./open-question";
import { held, jev, long, open, store } from "./sending";
import { clearNet, net } from "./wire";

// What a person sees and what arrives, when some notes are private.
beforeEach(() => { document.body.replaceChildren(); clearNet(); });
const calm = async () => { await new Promise(resolve => setTimeout(resolve, 560)); await settle(); };
const notes = { "Notes/A.md": "Alpha solitude .9\n\nBravo solitude .8", "Notes/B.md": "#private\n\nCharlie solitude .7\n\nDelta solitude .3", "Notes/C.md": "Echo solitude .6" };
const wide = `${FENCE}\nlimit: 20`, narrow = `${FENCE}\nlimit: 2`;
type Open = ReturnType<typeof open>;
const kept = (v: Open) => Array.from(v.el.querySelectorAll<HTMLDetailsElement>(".qq-below:not([hidden])")).find(el => /not go to Jev/.test(el.querySelector("summary")!.textContent!));
const label = (v: Open, word: string) => Array.from(v.el.querySelectorAll(".qq-result")).find(row => row.textContent!.includes(`${word} solitude`))?.querySelector(".qq-score")?.textContent;
const check = async (v: Open) => { v.act("send"); await long(); await calm(); };
const arrived = () => JSON.stringify(net.bodies);

describe("a private note", () => {
  it("is found, is named as private, and never goes", async () => {
    const v = open(notes, { fence: wide }); await calm();
    expect(v.words()).toHaveLength(5); expect(label(v, "Charlie")).toBe("Private · local match"); expect(v.el.textContent).toContain("Kept from Jev, because the note has #private.");
    expect(v.says()).toContain("Not in this check: 2 passages from 1 private note."); expect(v.says()).toMatch(/3 passages not judged by Jev/); expect(kept(v)!.textContent).toContain("2 matching passages do not go to Jev: 2 private");
    await check(v); expect(net.wire).toHaveLength(3); expect(arrived()).not.toMatch(/Charlie|Delta/); expect(v.send()).toBeNull();
    expect(label(v, "Charlie")).toBe("Private · local match"); expect(label(v, "Alpha")).toContain("Jev score 0.90"); expect(v.el.querySelector(".qq-details summary")!.textContent).toBe("5 shown · 3 checked by Jev · 2 private");
  });
  it("can be read and included when the list has no room for it, and is saved with its mark", async () => {
    const v = open(notes, { fence: narrow }); await calm(); await check(v); expect(v.words()).toEqual(["Alpha", "Bravo"]);
    const list = kept(v)!; expect(list.textContent).toContain("did not compare them"); list.open = true; list.dispatchEvent(new Event("toggle")); await settle();
    expect(Array.from(list.querySelectorAll(".qq-result")).map(row => /\w+(?= solitude)/.exec(row.querySelector(".qq-source-content")!.textContent!)![0]).sort()).toEqual(["Charlie", "Delta"]);
    list.querySelector<HTMLElement>('[data-qq-action="include"]')!.click(); await settle(); expect(v.words()).toHaveLength(3); expect(v.rows()[2].textContent).toContain("Manually includedPrivate · local match");
    v.button("Save passages")!.click(); await settle(); expect(v.created[0]).toContain("Of the passages below, 1 is in private notes. Marked “Private”, without a score.\n"); expect(v.created[0]).toContain("Private:\n\n![[Notes/B.md"); expect(v.created[0]).not.toContain("Not judged by Jev:");
    expect(net.wire).toHaveLength(3);
  });
  it("is offered after the mark is gone, and goes only by a press", async () => {
    const v = open(notes, { fence: wide }); await calm(); await check(v); await v.edit("Notes/B.md", notes["Notes/B.md"].replace("#private\n\n", "")); await calm();
    expect(net.wire).toHaveLength(3); expect(v.says()).toContain("2 passages not judged"); expect(kept(v)).toBeUndefined(); v.send()!.open = true; await calm(); await check(v); expect(net.wire).toHaveLength(5);
  });
  it("shows no score of Jev from before the mark, says that Jev read it, and has the score again without the mark", async () => {
    const v = open({ ...notes, "Notes/B.md": "Charlie solitude .7" }, { fence: wide }); await calm(); await check(v); expect(label(v, "Charlie")).toContain("0.70"); const sent = net.wire.length;
    await v.edit("Notes/B.md", "Charlie solitude .7\n\n#private"); await calm(); expect(label(v, "Charlie")).toBe("Private · local match · Jev read it before for this question"); expect(kept(v)!.textContent).toContain("cannot be called back");
    await v.edit("Notes/B.md", "Charlie solitude .7"); await calm(); expect(label(v, "Charlie")).toContain("0.70"); expect(net.wire).toHaveLength(sent);
  });
  it.each([["at the end of the passage", "Charlie solitude .7 #private"], ["in the next line", "Charlie solitude .7\n#diary/private"], ["before it", "#private Charlie solitude .7"], ["in the middle", "Charlie #private solitude .7"], ["in the heading above it", "# Life #private\n\nCharlie solitude .7"]])("says that Jev read it when the mark is %s, also after a restart", async (_name, text) => {
    const cache = store(), before = { ...notes, "Notes/B.md": text.startsWith("# Life") ? "# Life\n\nCharlie solitude .7" : "Charlie solitude .7" }, says = "Private · local match · Jev read it before for this question";
    const v = open(before, { fence: wide, cache }); await calm(); await check(v); await v.edit("Notes/B.md", text); await calm(); expect(Array.from(v.el.querySelectorAll(".qq-result .qq-score"), el => el.textContent)).toContain(says); v.view.unload(); document.body.replaceChildren();
    const later = open({ ...before, "Notes/B.md": text }, { fence: wide, cache }); await calm(); expect(Array.from(later.el.querySelectorAll(".qq-result .qq-score"), el => el.textContent)).toContain(says);
  });
  it("says so too when its words changed in the same edit", async () => {
    const v = open({ ...notes, "Notes/B.md": "Charlie solitude is a state that one can choose freely .7" }, { fence: wide, cache: store() }); await calm(); await check(v); await v.edit("Notes/B.md", "Charlie solitude is a state that one can choose freely today .7 #private"); await calm(); expect(label(v, "Charlie")).toContain("Jev read it before");
  });
  it("does not say that Jev read it when Jev did not", async () => {
    const v = open({ ...notes, "Notes/B.md": "Charlie solitude .7 #private" }, { fence: wide, cache: store() }); await calm(); await check(v); expect(label(v, "Charlie")).toBe("Private · local match");
  });
  it("shows one included by hand as private too, not with its old score", async () => {
    const v = open({ ...notes, "Notes/B.md": "Charlie solitude .1" }, { fence: wide }); await calm(); await check(v); const low = v.el.querySelector<HTMLDetailsElement>(".qq-below:not([hidden])")!; low.open = true; low.dispatchEvent(new Event("toggle")); await settle();
    low.querySelector<HTMLElement>('[data-qq-action="include"]')!.click(); await settle(); expect(label(v, "Charlie")).toContain("Jev score 0.10");
    await v.edit("Notes/B.md", "Charlie solitude .1 #private"); await calm(); await v.edit("Notes/B.md", "#private\n\nCharlie solitude .1"); await calm(); expect(label(v, "Charlie")).toBe("Private · local match · Jev read it before for this question");
    v.button("Save passages")!.click(); await settle(); expect(v.created[0]).toContain("Marked “Private”, without a score. Jev read 1 of them for this question before that."); expect(v.created[0]).not.toContain("did not judge");
  });
  it("leaves nothing to check when all matches are private", async () => {
    const v = open({ "Notes/B.md": notes["Notes/B.md"] }, { fence: wide }); await calm(); expect(v.send()).toBeNull(); expect(v.words()).toHaveLength(2); expect(kept(v)!.textContent).toContain("2 matching passages do not go to Jev: 2 private");
  });
  it("is an ordinary local match without a Jev key", async () => {
    const v = open(notes, { fence: wide, client: null as never }); await calm(); expect(label(v, "Charlie")).toBe("Local match"); expect(v.el.textContent).not.toMatch(/Kept from Jev|Keep note private/);
  });
  it("can be marked from a result, at once", async () => {
    const v = open(notes, { fence: wide }); await calm(); v.press("Echo", "keep-private").click(); await calm();
    expect(v.contents.get("Notes/C.md")).toBe("#private\n\nEcho solitude .6"); expect(label(v, "Echo")).toBe("Private · local match"); expect(v.rows().find(row => row.textContent!.includes("Echo"))!.querySelector('[data-qq-action="keep-private"]')).toBeNull();
    await check(v); expect(net.wire).toHaveLength(2); expect(arrived()).not.toContain("Echo");
  });
});

describe("a mark that comes during a check", () => {
  const many = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`Notes/N${i}.md`, `Word${i} solitude and Word${i} again in the long May .8`]));
  const start = async (extra: Record<string, string> = {}, fence = FENCE) => { const v = open({ ...many, ...extra }, { fence: `${fence}\nlimit: 60`, client: jev(1) }), jevs = held(); await calm(); v.act("send"); await long(); const first = net.wire.length; expect(first).toBe(6); return { v, jevs, left: Object.keys(many).filter(path => !net.wire.includes(many[path])) }; };
  const finish = async ({ jevs }: { jevs: ReturnType<typeof held> }) => { for (let i = 0; i < 5; i++) { await jevs.answer(); await settle(); } await calm(); };
  it.each<[string, (v: Open, path: string) => void]>([
    ["saved", (v, path) => { v.contents.set(path, `${v.contents.get(path)}\n\n#private`); v.touched(path); }], ["typed, and not saved", (v, path) => { v.unsaved.set(path, `${v.contents.get(path)}\n\n#private`); v.touched(path); }],
    ["written by a sync that Obsidian did not notice", (v, path) => { v.contents.set(path, `${v.contents.get(path)}\n\n#private`); }], ["in properties that broke", (v, path) => { v.contents.set(path, `---\ntags: [private\n${v.contents.get(path)}`); v.touched(path); }],
    ["in another note that has the same words", (v, path) => { v.contents.set("Notes/N0.md", `#private\n\n${many[path]}`); v.touched("Notes/N0.md"); }],
  ])("keeps the passage: %s", async (_name, act) => {
    const run = await start(), path = run.left.at(-1)!; act(run.v, path); await finish(run); expect(net.wire).not.toContain(many[path]); expect(net.wire.length).toBeGreaterThan(12);
  });
  it("says how many did not go", async () => {
    const run = await start(); for (const path of run.left.slice(-3)) { run.v.contents.set(path, `${many[path]} #private`); run.v.touched(path); }
    await finish(run); expect(net.wire).toHaveLength(13); expect(run.v.ended()).toContain("3 passages became private after you saw them, so they were not sent.");
  });
  it("says how many were held back", async () => {
    const run = await start(); run.v.contents.set("Notes/N0.md", `#private\n\n${many[run.left.at(-1)!]}`); run.v.touched("Notes/N0.md"); await finish(run); expect(net.wire).toHaveLength(15); expect(run.v.ended()).toContain("1 passage was held back, because a note that it links to or repeats became private."); expect(run.v.ended()).not.toContain("passage became private");
  });
  it.each<[string, Record<string, string>, string, string, string]>([
    ["the context note", { "Ctx/C.md": "Background." }, `${FENCE}\ncontext: [[Ctx/C.md]]`, "Ctx/C.md", "its context note, Ctx/C.md, is private"], ["the note that asks", {}, FENCE, QUERY, `the note that asks it, ${QUERY}, is private`],
  ])("ends when it is in %s", async (_name, extra, fence, path, says) => {
    const run = await start(extra, fence); run.v.contents.set(path, `${run.v.contents.get(path)}\n#private\n`); run.v.touched(path); await finish(run); expect(net.wire).toHaveLength(6); expect(run.v.ended() + run.v.el.textContent).toContain(says);
  });
});

describe("a question that has something private in it", () => {
  it.each<[string, Record<string, string>, string, string]>([
    ["its context note", { "Ctx/C.md": "Background.\n\n#private" }, `${wide}\ncontext: [[Ctx/C.md]]`, "its context note, Ctx/C.md, is private: the note has #private"],
    ["a context note that repeats a private note", { "Ctx/C.md": "Mine.\n\nMy plan is to leave this town in May", "Notes/P.md": "#private\n\nMy plan is to leave this town in May" }, `${wide}\ncontext: [[Ctx/C.md]]`, "its context repeats words of Notes/P.md"],
    ["the note that asks", { [QUERY]: "# Solitude\n#private\n" }, wide, `the note that asks it, ${QUERY}, is private`],
    ["a link in its rules", { "Notes/P.md": "#private\n\nx" }, `${wide}\ntrue: It agrees with [[Notes/P.md]]`, "its text links to Notes/P.md"],
    ["a rule of the plugin with one word changed", { "Notes/P.md": "#private\n\nSelect passages that directly answer the question with angry content." }, `${wide}\ninstructions: Select passages that directly answer the question with angry content.`, "its text repeats words of Notes/P.md"],
    ["words over the border of a rule of the plugin", { "Notes/P.md": "#private\n\nMy solitude. Select passages that directly answer the question with substantive content." }, wide.replace("What is solitude?", "My solitude.") + "\ninstructions: Select passages that directly answer the question with substantive content.", "its text repeats words of Notes/P.md"],
    ["words of a private note", { "Notes/P.md": "#private\n\nWhat is solitude if one never chose it at all?" }, wide.replace("What is solitude?", "What is solitude if one never chose it?"), "its text repeats words of Notes/P.md"],
  ])("cannot be checked, says why, and keeps its local matches: %s", async (_name, extra, fence, says) => {
    const v = open({ ...notes, ...extra }, { fence }); await calm(); expect(v.send()).toBeNull(); expect(v.ended()).toContain("Jev cannot check this question, because"); expect(v.ended()).toContain(says); expect(v.ended()).toContain(/ is private: /.test(says) || /, is private$/.test(says) ? "take that note out of the question, or remove the mark" : "write private: false in the properties of the note that has them"); expect(v.words().length).toBeGreaterThan(3); expect(v.el.querySelector('.qq-send:not([hidden]) [data-qq-action="send"]')).toBeNull(); expect(net.wire).toEqual([]);
  });
});
it("stays open when a private note asks another question with the same rules of the plugin", async () => {
  const block = (question: string) => noteOf(newWording({ question })), rules = /mode: generic\n[^]*?(?=\nlimit)/.exec(block("x"))![0];
  const v = open({ ...notes, "Queries/Secret.md": `#private\n\n${block("My divorce")}` }, { fence: `question: What is solitude?\n${rules}` }); await calm(); expect(v.send()).not.toBeNull(); expect(v.el.textContent).not.toContain("cannot check");
});
describe("a public note that shows a private one", () => {
  const shows = { "Notes/P.md": "#private\n\nMy solitude began when Ann left me and the dog", "Notes/A.md": "Alpha solitude .9\n\nBravo solitude [[Notes/P.md]]\n\nCharlie solitude ![[Notes/P.md#^x]]\n\n- My solitude began when Ann left me and the dog" };
  it("holds back the passages that link to it, embed it, or repeat it, never calls them private, and sends the others", async () => {
    const v = open(shows, { fence: wide }); await calm(); expect(v.says()).toContain("Not in this check: 1 passage from 1 private note. Held back: 3 passages that link to a private note or repeat one. Not every copy is recognized."); await check(v);
    expect(net.wire).toEqual(["Alpha solitude .9"]); expect(v.el.textContent).toContain("Held back, because the passage links to Notes/P.md, which is private."); expect(v.el.textContent).toContain("Held back, because the passage repeats words of Notes/P.md"); expect(label(v, "Bravo")).toBe("Held back · local match");
    expect(kept(v)!.querySelector("summary")!.textContent).toBe("4 matching passages do not go to Jev: 1 private, 3 held back"); expect(v.rows().find(row => row.textContent!.includes("Bravo"))!.querySelector('[data-qq-action="keep-private"]')).not.toBeNull();
    v.button("Save passages")!.click(); await settle(); expect(v.created[0]).toContain("3 are held back from Jev, because they link to a private note or repeat one. Marked “Held back”"); expect(v.created[0].match(/^Held back from Jev:$/gm)).toHaveLength(3); expect(v.created[0].match(/^Private:$/gm)).toHaveLength(1);
  });
  it("sends them after its note says private: false, as the screen tells, and only by a press", async () => {
    const v = open(shows, { fence: wide }); await calm(); await check(v); expect(v.el.textContent).toContain("To let Jev read this note, write private: false in its properties.");
    await v.edit("Notes/A.md", `---\nprivate: false\n---\n${shows["Notes/A.md"]}`); await calm(); expect(net.wire).toHaveLength(1); v.send()!.open = true; await calm(); await check(v); expect(net.wire).toHaveLength(4); expect(arrived()).toContain("Bravo");
  });
});
it("does not lose a place given by hand when its note is marked", async () => {
  const v = open(notes, { fence: wide, cache: store() }); await calm(); await check(v); v.press("Echo", "Move up").click(); await settle(); v.press("Echo", "Move up").click(); await settle(); const before = v.words(); expect(before.indexOf("Echo")).toBeLessThan(before.indexOf("Alpha") + 2);
  await v.edit("Notes/C.md", "#private\n\nEcho solitude .6"); await calm(); expect(v.words()).toEqual(before);
});
