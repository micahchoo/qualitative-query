// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { keywordRetrieval, LocalRetrieval } from "../src/retrieval";
import { engine, JEV } from "./helpers";
import { FENCE, QUERY, settle } from "./open-question";
import { held, jev, long, open } from "./sending";
import { clearNet, net } from "./wire";
import type { Block } from "../src/types";

// What a person sees and what arrives, when a question looks only in some notes.
beforeEach(() => { document.body.replaceChildren(); clearNet(); });
const calm = async () => { await new Promise(resolve => setTimeout(resolve, 560)); await settle(); };
const notes = { "Notes/Harbour/A.md": "Alpha solitude .9\n\nBravo solitude .8", "Notes/Harbour/In/B.md": "Charlie solitude .7", "Notes/Other/C.md": "Delta solitude .95\n\nEcho solitude .85", "Notes/Other/D.md": "#garden\n\nFoxtrot solitude .75" };
const asks = (...lines: string[]) => [FENCE, "limit: 20", ...lines].join("\n"), HARBOUR = asks("folder: Notes/Harbour");
type Open = ReturnType<typeof open>;
const scope = (v: { el: HTMLElement }) => v.el.querySelector<HTMLElement>(".qq-scope:not([hidden])")?.textContent ?? "";
const check = async (v: Open) => { v.act("send"); await long(); await calm(); };
const turn = async (v: Open) => { v.act("scope"); await calm(); };
const arrived = () => [...net.wire].map(text => /[A-Z]\w+(?= solitude)/.exec(text)![0]).sort();

describe("a question with a scope", () => {
  it("shows what remains, offers and sends only that, and does not send the scope", async () => {
    const v = open(notes, { fence: HARBOUR }); await calm();
    expect(scope(v)).toContain("Looks only in notes in the folder “Notes/Harbour”."); expect(scope(v)).toContain("2 of 4 notes, 3 of 7 passages."); expect(v.words().sort()).toEqual(["Alpha", "Bravo", "Charlie"]); expect(v.says()).toContain("3 passages from 2 notes"); expect(net.bodies).toHaveLength(0);
    await check(v); expect(arrived()).toEqual(["Alpha", "Bravo", "Charlie"]); expect(JSON.stringify(net.bodies)).not.toContain("Harbour");
  });
  it("is widened and narrowed with one press each, keeps its scores, writes nothing, and sends nothing by itself", async () => {
    const v = open(notes, { fence: HARBOUR }), before = v.note(); await calm(); await check(v); const sent = net.wire.length;
    await turn(v); expect(scope(v)).toContain("Looks in the whole vault for now."); expect(scope(v)).toContain("“Notes/Harbour”"); expect(v.rows()).toHaveLength(6); expect(v.judged()).toBe(3); expect(v.says()).toContain("3 passages not judged");
    v.send()!.open = true; await calm(); await check(v); expect(arrived()).toHaveLength(6); expect(v.judged()).toBe(6);
    await turn(v); expect(scope(v)).toContain("Looks only in"); expect(v.words()).toEqual(["Alpha", "Bravo", "Charlie"]); expect(v.judged()).toBe(3); expect(v.send()).toBeNull(); expect(net.wire).toHaveLength(sent + 3); expect(v.note()).toBe(before);
  });
  it("turns once for a double click, and again for a later press", async () => {
    const v = open(notes, { fence: HARBOUR }); await calm(); v.act("scope"); v.act("scope"); await settle(); v.act("scope"); await calm(); expect(scope(v)).toContain("for now");
    v.act("scope"); await calm(); expect(scope(v)).toContain("Looks only in");
  });
  it("uses the scores of the whole vault", async () => {
    const v = open(notes); await calm(); await check(v); const w = v.mount(HARBOUR); await calm(); expect(w.el.querySelectorAll(".qq-result")).toHaveLength(3); expect(w.el.textContent).toContain("Jev score 0.90"); expect(w.el.querySelector(".qq-send:not([hidden])")).toBeNull();
  });
  it.each([["a folder that is not there", "folder: Notes/Harbor", "There is no folder “Notes/Harbor”."], ["an empty line", "folder:", "The line “folder:” names no folder"], ["a tag that is not there", "tag: #weed", "No note has the tag #weed."], ["a period that cannot be read", "period: spring", "The line “period: spring” cannot be read."]])("with %s answers nothing, says why, and can be widened", async (_name, line, says) => {
    const v = open(notes, { fence: asks(line) }); await calm(); expect(v.rows()).toHaveLength(0); expect(v.send()).toBeNull(); expect(scope(v)).toContain(says); expect(scope(v)).toContain("0 of 4 notes"); expect(v.el.textContent).toContain("The whole vault was not searched instead");
    await turn(v); expect(v.rows()).toHaveLength(6);
  });
  it("names the notes whose date cannot be read, with what stands there", async () => {
    const v = open({ ...notes, "Notes/Hist.md": "---\ndate: 03/04/2025\ncreated: 2025-04-02\n---\nGolf solitude .5" }, { fence: asks("period: 2025") }); await calm();
    expect(v.rows()).toHaveLength(0); expect(scope(v)).toContain("1 note left out: its date cannot be read"); expect(scope(v)).toContain("Notes/Hist.md (date: 03/04/2025)"); expect(scope(v)).toContain("4 notes left out: no date found"); expect(scope(v)).not.toContain("03/04/2025)and");
  });
  it("says that lines before which the question has no name are read as the question", async () => {
    const v = open(notes, { fence: "What is solitude?\nfolder: Notes/Harbour" }); await calm(); expect(v.el.textContent).toContain("The line “folder: Notes/Harbour” is read as words of the question, so the whole vault is searched."); expect(scope(v)).toBe("");
  });
  it("names the notes without a date", async () => { const v = open({ ...notes, "Notes/2025-03-14.md": "Golf solitude .5" }, { fence: asks("period: 2025") }); await calm(); expect(v.words()).toEqual(["Golf"]); expect(scope(v)).toContain("4 notes left out: no date found"); expect(scope(v)).toContain("Notes/Harbour/In/B.md"); expect(scope(v)).toContain("the name of the note (1)"); });
  it("is named in the note that Save makes, without a tag that would count there", async () => { const v = open(notes, { fence: asks("folder: Notes/Other", "tag: #garden") }); await calm(); v.button("Save passages")!.click(); await settle(); expect(v.created[0]).toContain("The question looked only here, not in the whole vault: folder: Notes/Other; tag: garden."); expect(v.created[0]).not.toContain("#garden"); });
});

describe("the choices of a reader", () => {
  it("are the same in a narrow and in a wide question", async () => {
    const v = open(notes, { fence: HARBOUR }); await calm(); await turn(v); await calm(); await check(v); expect(v.words()).toEqual(["Delta", "Alpha", "Echo", "Bravo", "Foxtrot", "Charlie"]);
    v.press("Charlie", "Move up").click(); await settle(); v.press("Echo", "remove").click(); await settle(); v.press("Bravo", "remove").click(); await calm(); expect(v.words()).toEqual(["Delta", "Alpha", "Charlie", "Foxtrot"]);
    await turn(v); expect(v.words()).toEqual(["Alpha", "Charlie"]); expect(v.removed()).toHaveLength(2); expect(v.removed().find(text => text.includes("Echo"))).toContain("It stays removed if it returns");
    v.press("Charlie", "Move up").click(); await calm(); expect(v.words()).toEqual(["Charlie", "Alpha"]);
    await turn(v); expect(v.words().sort()).toEqual(["Alpha", "Charlie", "Delta", "Foxtrot"]); expect(v.words().indexOf("Charlie")).toBeLessThan(v.words().indexOf("Alpha")); expect(v.words()[0]).toBe("Delta"); expect(v.removed()).toHaveLength(2);
  }, 20_000);
  it("say when a passage that was included by hand is not in these notes", async () => {
    const v = open({ ...notes, "Notes/Other/C.md": "Delta solitude .1" }, { fence: HARBOUR }); await calm(); await turn(v); await check(v); const low = v.el.querySelector<HTMLDetailsElement>(".qq-below:not([hidden])")!; low.open = true; low.dispatchEvent(new Event("toggle")); await settle(); low.querySelector<HTMLElement>('[data-qq-action="include"]')!.click(); await calm(); expect(v.words()).toContain("Delta");
    await turn(v); expect(v.words()).not.toContain("Delta"); expect(v.el.textContent).toContain("1 passage that you included is outside these notes, so not shown and not saved."); await turn(v); expect(v.words()).toContain("Delta");
  });
});

describe("a check of a question with a scope", () => {
  const slow = (fence: string) => { const answers = held(), v = open(notes, { fence, client: jev(1) }); return { v, answers }; };
  const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`Notes/T${i}.md`, `#garden\n\nNote${"abcdefghi"[i]} solitude .5`]));
  it("does not send a note that left the scope after the press", async () => {
    const answers = held(), v = open(many, { fence: asks("tag: garden"), client: jev(1) }); await calm(); expect(v.says()).toContain("9 passages"); v.act("send"); await settle(); expect(net.wire).toHaveLength(6);
    const waiting = Object.keys(many).filter(path => !net.wire.some(text => many[path].endsWith(text))); v.contents.set(waiting[0], many[waiting[0]].replace("#garden", "#other")); v.touched(waiting[0]); await answers.answer(); await answers.answer(); await calm();
    expect(net.wire).toHaveLength(8); expect(v.ended()).toContain("1 passage changed after you saw it, so it was not sent.");
  });
  it("does not send a note whose tag went while Obsidian did not read it again", async () => {
    const answers = held(), v = open(many, { fence: asks("tag: garden"), client: jev(1) }); await calm(); v.act("send"); await settle(); for (const path of Object.keys(many)) { v.lag(path); v.contents.set(path, many[path].replace("#garden", "#others")); } await answers.answer(); await answers.answer(); await calm();
    expect(net.wire).toHaveLength(6); expect(v.ended()).toContain("3 passages changed after you saw them, so they were not sent.");
  });
  it("says so too when nothing is left to offer", async () => {
    const answers = held(), v = open(many, { fence: asks("tag: garden"), client: jev(1) }); await calm(); v.act("send"); await settle(); for (const path of Object.keys(many)) { v.contents.set(path, many[path].replace("#garden", "#other")); v.touched(path); } await answers.answer(); await v.refresh(); await calm();
    expect(net.wire).toHaveLength(6); expect(v.send()).toBeNull(); expect(v.ended()).toContain("3 passages changed after you saw them, so they were not sent.");
  });
  it("cannot be widened while it runs, and ends when the note says another place", async () => {
    const answers = held(), v = open(many, { fence: asks("tag: garden"), client: jev(1) }); await calm(); v.act("send"); await settle(); expect(scope(v)).toContain("Not while Jev checks"); v.act("scope"); await settle(); expect(scope(v)).toContain("Looks only in");
    v.contents.set(QUERY, `\`\`\`qq\n${asks("tag: garden")}\n\`\`\`\n`); v.view.unload(); const w = v.mount(asks("folder: Notes/Harbour")); await calm(); await answers.answer(); await calm(); await answers.answer(); expect(net.wire).toHaveLength(6); w.view.unload();
  });
  it("is not started by a press on the offer of the other place", async () => {
    const { v } = slow(HARBOUR); await calm(); v.act("scope"); v.act("send"); await settle(); await calm(); expect(net.wire).toHaveLength(0); expect(v.rows()).toHaveLength(6);
  });
  it("shows its answers in each view of the question that looks there too", async () => {
    const v = open(notes, { fence: HARBOUR }), other = v.mount(HARBOUR); await calm(); await turn(v); await check(v); await calm(); expect(net.wire).toHaveLength(6); expect(scope(other)).toContain("Looks only in"); expect(other.el.textContent).toContain("Jev score 0.90"); expect(other.el.querySelector(".qq-send:not([hidden])")).toBeNull();
  });
});

describe("retrieval in some notes", () => {
  const block = (path: string, text: string): Block => ({ id: `${path}:1-1`, path, lineStart: 1, lineEnd: 1, text, searchText: text, headingPath: [], kind: "paragraph" });
  const corpus = [...Array.from({ length: 300 }, (_, i) => block(`Other/${i}.md`, `money decided money ${i}`)), ...Array.from({ length: 5 }, (_, i) => block(`Mine/${i}.md`, `a long story about how we at last decided on this and that ${i}`))], mine = new Set(corpus.slice(300).map(({ path }) => path));
  const look = { notes: mine, of: 305, undated: [], unclear: [], unread: 0, remarks: [] }, spec = { question: "How was money decided?", folder: "", contextPaths: [], criteria: { mode: "generic" as const } };
  it("finds the best of them, also when the whole vault has better ones", async () => {
    const ask = (more: object) => engine(JEV, () => corpus, undefined, "", undefined, keywordRetrieval, undefined, undefined, { look: () => look }).run({ ...spec, ...more }, 20, 8, .5);
    expect((await ask({})).candidates.filter(({ path }) => mine.has(path))).toHaveLength(0); const narrow = await ask({ scope: { folders: ["Mine"], tags: [], periods: [] } }); expect(narrow.candidates.map(({ path }) => path).sort()).toEqual([...mine]); expect(narrow.scope).toMatchObject({ passages: 5, ofPassages: 305 }); expect(narrow.stats).toMatchObject({ searchable: 5, truncated: false });
  });
  it("asks the search by meaning for the same notes, and remembers each place apart", async () => {
    const asked: unknown[] = [], retrieval = new LocalRetrieval(() => ({ status: "ready", dispose() {}, search: async (_q, _b, _l, _s, notes) => { asked.push(notes); return []; } }), async () => {});
    const all = await retrieval.search("money", corpus, 20), some = await retrieval.search("decided", corpus, 20, undefined, mine), again = await retrieval.search("decided", corpus, 20, undefined, mine); expect(asked).toEqual([undefined, mine]); expect(all.candidates).toHaveLength(20); expect(some.candidates).toHaveLength(5); expect(again).toBe(some);
  });
});
