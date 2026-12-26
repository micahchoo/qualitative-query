// @vitest-environment jsdom
import { FuzzySuggestModal } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import type { ReadMarks } from "../src/read-marks";
import { Answers } from "../src/answers";
import { questionKey } from "../src/manual-selection";
import { displayText, parseMarkdown } from "../src/markdown";
import { findUntouched, isTouched, KnownAnswers, onlyJev, type Passage, type Place, type UntouchedHost } from "../src/untouched";
import { UntouchedView, type UntouchedViewHost } from "../src/untouched-view";
import { open, QUERY, settle } from "./open-question";

const ownWords = ({ words }: Passage) => words;
const block = (words: string, more = "") => `question: ${words}\nmode: generic\nthreshold: 0.5${more && `\n${more}`}`;
const fenced = (...blocks: string[]) => `# Q\n\n${blocks.map(text => `\`\`\`qq\n${text}\n\`\`\`\n`).join("\n")}`;
const byWord = (question: string, blocks: readonly { text: string }[]) => ({ candidates: blocks.filter(({ text }) => text.toLowerCase().includes(/\w+(?=\?)/.exec(question)?.[0] ?? question)).map(block => ({ ...block, lexicalScore: 1 })) as never });
const NOTES = { [QUERY]: fenced(block("What is solitude?")), "Notes/One.md": "Alpha solitude .8\n\nThe river was high.", "Notes/Two.md": "A door.\n\nA window." };

function vault(notes: Record<string, string> = {}, options: Parameters<typeof open>[1] = {}) {
  document.body.replaceChildren();
  const v = open({ ...NOTES, ...notes }, { fence: block("What is solitude?"), retrieve: byWord as never, ...options }), asked: [string, string][] = [];
  Object.assign(v.host.app.workspace, { getLeavesOfType: () => [], getActiveViewOfType: () => null });
  Object.assign(v.host.index, { excludes: (path: string) => !path.startsWith("Notes/") });
  const host = Object.assign(v.host, { privacy: v.privacy, untouched: new Set<UntouchedView>(), embeddingStatus: () => "no model", openTries: () => [], askAbout: (words: string, path: string) => { asked.push([words, path]); } }) as unknown as UntouchedViewHost;
  const find = (place: Place = { folder: "" }, signal = new AbortController().signal, tell?: (asked: number, of: number) => void) => findUntouched(host as UntouchedHost, place, signal, tell);
  const left = async (place?: Place) => (await find(place)).notes.flatMap(({ passages }) => passages.filter(passage => !isTouched(passage)).map(ownWords)).sort();
  return { ...v, host, find, left, asked };
}

describe("what no question touches", () => {
  it("is each passage that no question shows, by note, by folder and by tag", async () => {
    const v = vault({ "Notes/Far/Three.md": "A hill. #walk" }), before = new Map(v.contents);
    expect(await v.left()).toEqual(["A door.", "A hill. #walk", "A window.", "The river was high."]);
    expect(await v.left({ note: "Notes/One.md" })).toEqual(["The river was high."]); expect(await v.left({ folder: "Notes/Far" })).toEqual(["A hill. #walk"]); expect(await v.left({ tag: "walk" })).toEqual(["A hill. #walk"]);
    expect(v.contents).toEqual(before); expect(v.created).toEqual([]); expect(v.checks.underWay.size).toBe(0);
  });
  it("puts the notes that nothing touched first", async () => {
    const found = await vault({ "Notes/Zoo.md": "One.\n\nTwo.\n\nThree.", "Notes/One.md": "Alpha solitude .8\n\n1.\n\n2.\n\n3.\n\n4." }).find(); expect(found.notes.map(({ path }) => path)).toEqual(["Notes/Zoo.md", "Notes/Two.md", "Notes/One.md"]);
  });
  it("counts what the person did: took out, included, saved or marked as read", async () => {
    const v = vault({ "Notes/One.md": "Alpha solitude .8\n\nBravo solitude .9\n\nLow solitude .2\n\nThe river was high. ^qq-1\n\nNothing." }); await settle();
    expect((await v.find({ note: "Notes/One.md" })).notes[0].passages.filter(onlyJev).map(ownWords)).toEqual(["Low solitude .2"]);
    v.press("Alpha", "remove").click(); await settle();
    v.write("Baked queries/Mine.md", "# Mine\n\nFrom [Saved question](Queries/Solitude.md) · 2026-12-01T10:00:00.000Z\n\n![[Notes/One.md#^qq-1]]\n");
    const how = async () => Object.fromEntries((await v.find({ note: "Notes/One.md" })).notes[0].passages.map(passage => [ownWords(passage).split(" ")[0], passage.touches.map(({ how }) => how)]));
    expect(await how()).toEqual({ Alpha: ["removed"], Bravo: ["shown"], Low: ["jev"], The: ["saved"], "Nothing.": [] });
    const blocks = v.host.index.blocksForPath("Notes/One.md"), { spec } = new Answers(v.host).read({ path: QUERY, text: v.note(), block: block("What is solitude?") });
    await (v.host.marks as ReadMarks).mark(questionKey(spec), { shown: blocks.filter(({ text }) => text.startsWith("Bravo")), rest: [], corpus: blocks, notes: ["Notes/One.md"], unread: [], skipped: [] }); v.write(QUERY, v.note().replace("threshold: 0.5", "threshold: 0.95"));
    expect((await how()).Bravo).toEqual(["jev", "read"]);
  });
  it("does not call a passage judged when there is no key", async () => { const v = vault({ [QUERY]: fenced(block("What is solitude?", "limit: 1")), "Notes/One.md": "Alpha solitude .8\n\nBravo solitude .9" }, { jev: false }), [note] = (await v.find({ note: "Notes/One.md" })).notes; expect(note.passages.filter(onlyJev)).toEqual([]); expect(note.passages.map(({ found }) => found).sort()).toEqual([0, 1]); });
  it("tells a question that cannot be asked, and asks the others", async () => {
    const v = vault({ "Queries/Broken.md": fenced(`${block("What is a river?")}\ncontext: "[[Nowhere]]"`) }), found = await v.find(); expect(found.unasked.map(({ words }) => words)).toEqual(["What is a river?"]); expect(found.questions).toBe(2); expect(await v.left({ note: "Notes/One.md" })).toEqual(["The river was high."]);
  });
  it.each([["limit: 500", "limit must be"], ["limt: 5", "Unknown query field"]])("names a question that nobody can read: %s", async (line, why) => {
    const { unasked, questions } = await vault({ "Queries/Broken.md": fenced(block("What is a river?", line)) }).find(); expect(unasked.map(({ file, why }) => [file.path, why])).toEqual([["Queries/Broken.md", expect.stringContaining(why)]]); expect(questions).toBe(1);
  });
  it("names a block that asks nothing, and a note whose properties do not end", async () => {
    const { unasked } = await vault({ "Queries/Place.md": fenced("folder: Notes"), "Queries/Open.md": "---\nquestion: river\nlimit: 3\n" }).find(); expect(unasked.map(({ file }) => file.path).sort()).toEqual(["Queries/Open.md", "Queries/Place.md"]);
  });
  it("counts what a question shows that stands in a skipped folder, or deep in a list", async () => {
    const deep = `- One\n    - Two\n\n        \`\`\`qq\n        ${block("What is a door?", "context:").replace("\ncontext:", "").replaceAll("\n", "\n        ")}\n        \`\`\`\n`;
    const v = vault({ "Notes/One.md": "Alpha solitude .8\n\nThe river was high. .9", "Notes/Two.md": "A door. .9\n\nA window.", "Skipped/Other.md": fenced(block("What is a river?")), "Skipped/List.md": deep }); expect(await v.left()).toEqual(["A window."]);
    v.write("Skipped/Other.md", "No question."); expect(await v.left()).toEqual(["A window.", "The river was high. .9"]);
  });
  it("counts a passage that was included, also when the question looks in another folder by now", async () => {
    const v = vault({ "Notes/One.md": "Alpha solitude .8\n\nLow solitude .2" }); await settle();
    const low = v.el.querySelector<HTMLDetailsElement>(".qq-below")!; low.open = true; low.dispatchEvent(new Event("toggle")); await settle();
    const included = v.el.querySelector<HTMLElement>('[data-qq-action="include"]')!; included.click(); await settle();
    const how = async () => (await v.find()).notes.flatMap(({ passages }) => passages).filter(({ touches }) => touches.some(({ how }) => how === "included")).map(ownWords), was = await how(); expect(was).toHaveLength(1);
    v.write(QUERY, v.note().replace("threshold: 0.5", "threshold: 0.5\nfolder: Notes/Nowhere")); expect(await how()).toEqual(was);
  });
  it("counts no comment as a passage, and gives its words nowhere", async () => {
    const v = vault({ "Notes/One.md": "The gate %% hidden one %% is green <!-- hidden two -->.\n\n%%\nhidden three\n\nhidden four\n%%\n\n- An item\n- %% hidden five %%\n\n`<!-- code -->`" });
    expect(await v.left({ note: "Notes/One.md" })).toEqual(["- An item", "The gate  is green .", "`<!-- code -->`"]);
  });
  it("remembers that a question was private when its words were read, also when it is public before the count ends", async () => {
    const v = vault({ [QUERY]: `#private\n${NOTES[QUERY]}`, "Queries/Broken.md": `#private\n${fenced(block("What is a river?", "context: \"[[Ida]]\""))}` });
    const found = await v.find({ folder: "" }, undefined, asked => { if (!asked) for (const path of [QUERY, "Queries/Broken.md"]) v.write(path, v.contents.get(path)!.replace("#private\n", "")); });
    expect([...found.sources, ...found.unasked].map(({ secret }) => secret !== undefined)).toEqual([true, true]);
  });
  it("stops between two questions, and says how far it is", async () => {
    const v = vault({ [QUERY]: fenced(...["solitude", "door", "window", "river", "hill", "road", "field", "lamp", "stone"].map(word => block(`What is a ${word}?`))) }), stop = new AbortController(), seen: number[] = [];
    await expect(v.find({ folder: "" }, stop.signal, asked => { seen.push(asked); if (asked === 2) stop.abort(); })).rejects.toThrow(); expect(seen.at(-1)).toBeLessThan(9);
  });
  it("does not ask again what it knows, and asks when a note, a question or a setting changed", async () => {
    const v = vault(), known = new KnownAnswers(); await settle(); const run = vi.spyOn(v.host.engine, "run"), look = async () => { run.mockClear(); const { notes } = await findUntouched(v.host, { folder: "" }, new AbortController().signal, undefined, known); return [run.mock.calls.length, notes.flatMap(({ passages }) => passages.filter(isTouched)).length]; };
    expect(await look()).toEqual([1, 1]); expect(await look()).toEqual([0, 1]);
    v.write("Notes/Two.md", "A door to solitude .9"); expect(await look()).toEqual([1, 2]); v.write(QUERY, `${v.note()}\n${fenced(block("What is a river?"))}`); expect(await look()).toEqual([2, 2]);
    v.host.settings.threshold = 0.4; expect(await look()).toEqual([2, 2]);
    // The search model came, so other passages can be found.
    expect(await look()).toEqual([0, 2]); v.host.embeddingStatus = () => "ready"; expect(await look()).toEqual([2, 2]);
  });
  it("says of a note that it changed during the count", async () => {
    const v = vault(), found = await v.find({ folder: "" }, undefined, () => { v.contents.set("Notes/Two.md", "A door.\n\nA new window."); }); expect(found.notes.filter(({ changed }) => changed).map(({ path }) => path)).toEqual(["Notes/Two.md"]);
  });
});

/** Random notes in which each line has a word of its own, and random questions. What stands on the screen of all questions is read there, word by word. */
describe("the count, beside a slow reading of the screen", () => {
  const random = (seed: number) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  it.each(process.env.SEEDS ? Array.from({ length: Number(process.env.SEEDS) }, (_, i) => i + 100) : [1, 2, 3, 4])("is the same, seed %i", async seed => {
    const next = random(seed * 7919), pick = <T>(from: readonly T[]) => from[Math.floor(next() * from.length)], words = ["solitude", "river", "door", "window", "bridge"]; let n = 0;
    const line = () => `w${++n}x ${pick(words)} ${pick(words)} .${1 + Math.floor(next() * 9)}`;
    const piece = (): string => pick([() => line(), () => `${line()}\n${line()}`, () => `> ${line()}\n> ${line()}`, () => `# Part w${++n}h`, () => { let depth = 0; return Array.from({ length: 2 + Math.floor(next() * 5) }, () => { const text = `${"  ".repeat(depth)}- ${line()}${next() < 0.2 ? `\n${"  ".repeat(depth)}  ${line()}` : ""}`; depth = Math.max(0, depth + pick([-1, 0, 1, 1])); return text; }).join("\n"); }])();
    const notes = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`Notes/${i % 2 ? "Far/" : ""}${i}.md`, Array.from({ length: 2 + Math.floor(next() * 5) }, piece).join("\n\n")]));
    const asks = [...new Set(Array.from({ length: 4 }, () => block(`What is a ${pick(words)}?`, [`limit: ${1 + Math.floor(next() * 4)}`, next() < 0.5 && `adjacent: ${1 + Math.floor(next() * 2)}`, next() < 0.3 && "folder: Notes/Far"].filter(Boolean).join("\n"))))];
    const v = vault({ "Notes/One.md": "w0x nothing", "Notes/Two.md": "w0y nothing", ...notes, [QUERY]: fenced(...asks) }, { fence: asks[0] }), tokens = (text: string) => text.match(/w\d+x/g) ?? [];
    v.view.unload(); const views: Array<ReturnType<typeof v.mount>> = []; for (const ask of asks) { views.push(v.mount(ask)); await settle(); }
    const rows = () => views.flatMap(({ el }) => Array.from(el.querySelectorAll<HTMLElement>(".qq-result")).filter(row => !row.closest(".qq-below"))), blocks = Object.entries(notes).flatMap(([path, text]) => parseMarkdown(path, text)), gone: string[] = [];
    // The person takes one out.
    const out = pick(rows()), like = blocks.filter(block => displayText(block) === out.querySelector(".qq-source-content")!.textContent), [own] = like;
    // An item with one item under it looks as that one does under its item.
    if (like.length === 1) { out.querySelector<HTMLElement>('[data-qq-action="remove"]')!.click(); await settle(); for (const { view } of views) await view.refresh(); await settle(); gone.push(...tokens(own.text)); }
    const seen = new Set([...rows().flatMap(row => tokens(row.querySelector(".qq-source-content")!.textContent!)), ...gone]);
    const { notes: counted } = await v.find(), all = counted.filter(({ path }) => path in notes).flatMap(({ passages }) => passages);
    // Each line is in one passage, and in no other.
    expect(all.flatMap(passage => tokens(ownWords(passage))).sort()).toEqual(tokens(Object.values(notes).join("\n")).sort());
    for (const passage of all) expect([ownWords(passage), isTouched(passage)]).toEqual([ownWords(passage), tokens(ownWords(passage)).some(token => seen.has(token))]);
    expect(all.some(isTouched)).toBe(true); expect(all.every(isTouched)).toBe(false);
  });
});

type Tab = UntouchedView & { open(): Promise<void>; close(): Promise<void> };
describe("the tab", () => {
  const tab = async (notes: Record<string, string> = {}, place: Place | null = { folder: "Notes" }, options: Parameters<typeof open>[1] = {}) => {
    const v = vault(notes, options), made = new UntouchedView({ app: v.host.app } as never, v.host) as unknown as Tab; await made.open(); await made.setState(place ? { place } : {}, { history: false }); await settle();
    const el = made.contentEl, fold = async (name: string) => { const at = Array.from(el.querySelectorAll<HTMLDetailsElement>("details")).find(at => at.dataset.qqFold?.endsWith(name))!; at.open = !at.open; at.dispatchEvent(new Event("toggle")); await settle(); };
    return { ...v, tab: made, el, fold, status: () => el.querySelector(".qq-pair-status")!.textContent!, button: (text: string) => Array.from(el.querySelectorAll<HTMLElement>("button")).find(button => !button.closest("[hidden]") && button.textContent!.startsWith(text)),
      row: (words: string) => Array.from(el.querySelectorAll<HTMLElement>(".qq-change")).find(row => row.textContent!.includes(words)), later: async () => { made.outdated(); await new Promise(resolve => setTimeout(resolve, 520)); await settle(); } };
  };
  it("opens one note, and of a folder first the names", async () => {
    const one = await tab({}, { note: "Notes/One.md" }); expect(one.row("The river was high.")).toBeDefined(); expect(one.status()).toBe("No question touched 1 of the 2 passages in 1 note."); expect(one.button("Look in the folder “Notes”")).toBeDefined();
    const all = await tab(); expect(all.el.querySelectorAll(".qq-change")).toHaveLength(0); expect(Array.from(all.el.querySelectorAll("summary")).map(at => at.textContent)).toEqual(["Notes/Two.md2 of 2 not touched", "Notes/One.md1 of 2 not touched"]); await all.fold("Two.md"); expect(all.row("A window.")).toBeDefined();
  });
  it("says what touched a passage, and asks about one that nothing touched", async () => {
    const v = await tab({}, { note: "Notes/One.md" }); await v.fold("touched"); expect(v.row("Alpha")!.textContent).toContain("“What is solitude?” shows it, in place 1."); expect(v.row("Alpha")!.querySelector('[data-qq-action="ask-about"]')).toBeNull();
    v.row("The river")!.querySelector<HTMLElement>('[data-qq-action="ask-about"]')!.click(); await settle(); expect(v.asked).toEqual([["The river was high.", "Notes/One.md"]]);
  });
  it("stands still and is silent when nothing changed, and speaks when a question did", async () => {
    const v = await tab({}, { note: "Notes/One.md" }), said = v.status(); await v.later(); expect(v.status()).toBe(said);
    v.write(QUERY, fenced(block("What is a river?"))); await v.later(); expect(v.status()).toContain("This list is from before"); expect(v.row("The river was high.")).toBeDefined();
  });
  it("keeps the list when the note changed, until somebody asks for a new one", async () => {
    const v = await tab({}, { note: "Notes/One.md" });
    v.write("Notes/One.md", "Alpha solitude .8\n\nThe river was high.\n\nA new line."); await v.later(); expect(v.status()).toContain("This list is from before"); expect(v.row("A new line.")).toBeUndefined();
    v.button("Look again")!.click(); await settle(); expect(v.row("A new line.")).toBeDefined(); expect(v.status()).toContain("2 of the 3");
  });
  it("shows no word of a private note or question before a person asks", async () => {
    const v = await tab({ "Notes/One.md": "#private\n\n# Secret part\n\n- Mother solitude .8\n  - The buried river", [QUERY]: `#private\n\n${NOTES[QUERY]}` }, { note: "Notes/One.md" }), html = () => v.el.innerHTML; await v.fold("touched");
    for (const word of ["Mother", "buried", "Secret", "What is solitude"]) expect(html()).not.toContain(word); expect(v.el.textContent).toContain("A private question shows it"); expect(v.el.textContent).toContain("This note is private");
    v.button("Show which")!.click(); expect(html()).toContain("What is solitude"); await v.tab.close();
  });
  it("hides the words of a note that becomes private at once, also in an open fold, and keeps them away", async () => {
    const v = await tab(); await v.fold("Two.md"); await v.fold("One.md"); expect(v.el.innerHTML).toContain("A window."); v.write("Notes/Two.md", "#private\n\nA door.\n\nA window."); await settle(); expect(v.el.innerHTML).not.toContain("A window."); expect(v.el.innerHTML).toContain("The river");
    v.write(QUERY, `#private\n\n${NOTES[QUERY]}`); await settle(); await v.fold("One.md\n touched"); expect(v.el.innerHTML).not.toContain("What is solitude");
  });
  /** Of a private time: the note loses its mark and its secret line in one write. */
  const SECRET = "#private\n\n# Hidden name\n\nMother kept the buried letter.\n\nAn open line.", LATER = "An open line.";
  it.each([["was not opened", false], ["was open"  , true]])("neither shows nor asks about a line of the private time that is gone, when the note %s", async (_name, before) => {
    const v = await tab({ "Notes/Two.md": SECRET }); if (before) await v.fold("Two.md");
    v.write("Notes/Two.md", LATER); await settle(); if (!before) await v.fold("Two.md");
    expect(v.el.innerHTML).not.toMatch(/Mother|Hidden name/); for (const details of Array.from(v.el.querySelectorAll("details"))) { details.open = true; details.dispatchEvent(new Event("toggle")); } await settle(); expect(v.el.innerHTML).not.toMatch(/Mother|Hidden name/);
    for (const button of Array.from(v.el.querySelectorAll<HTMLElement>('[data-qq-action="ask-about"]'))) button.click(); await settle(); expect(v.asked.filter(([, path]) => path === "Notes/Two.md")).toEqual([]); v.asked.length = 0;
    v.button("Look again")!.click(); await settle(); expect(v.row("An open line.")).toBeDefined(); v.row("An open line.")!.querySelector<HTMLElement>('[data-qq-action="ask-about"]')!.click(); await settle(); expect(v.asked).toEqual([["An open line.", "Notes/Two.md"]]);
  });
  it("keeps the words of the private time behind a press until there is a new list, also when they are still there", async () => {
    const v = await tab({ "Notes/Two.md": SECRET }); v.write("Notes/Two.md", SECRET.replace("#private\n\n", "")); await settle(); await v.fold("Two.md"); expect(v.el.innerHTML).not.toContain("Mother"); await v.fold("Two.md:5-5"); expect(v.el.innerHTML).toContain("Mother");
    v.button("Ask about it")!.click(); await settle(); expect(v.asked).toEqual([]); expect(v.status()).toContain("was private in this list");
  });
  it("does not show a public line for the first time that is not there now, and keeps one that was read", async () => {
    const v = await tab(); await v.fold("Two.md"); v.write("Notes/Two.md", "Else."); v.write("Notes/One.md", "Else too."); await settle(); expect(v.row("A door.")).toBeDefined(); await v.fold("One.md"); expect(v.el.innerHTML).not.toContain("The river was high.");
    v.row("A door.")!.querySelector<HTMLElement>('[data-qq-action="ask-about"]')!.click(); await settle(); expect(v.asked).toEqual([]); expect(v.status()).toContain("are not in Notes/Two.md now. Nothing was asked.");
  });
  it("names a question that asks something else by now by its note", async () => {
    const v = await tab({}, { note: "Notes/One.md" }); v.write(QUERY, fenced(block("What is a door?"))); await settle(); await v.fold("touched"); expect(v.el.innerHTML).not.toContain("What is solitude"); expect(v.row("Alpha")!.textContent).toContain(`${QUERY} shows it`);
  });
  it("does not tell the old reason of a question that says something else by now", async () => {
    const v = await tab({ "Queries/Broken.md": fenced(block("What is a river?", "context: \"[[Ida at the clinic]]\"")) }); v.write("Queries/Broken.md", fenced(block("What is a river?", "limit: 2"))); await settle(); await v.fold("unasked"); expect(v.el.textContent).toContain("could not be asked"); expect(v.el.innerHTML).not.toContain("clinic");
  });
  it("offers to ask about a private passage only when its words are shown", async () => {
    const v = await tab({ "Notes/One.md": "#private\n\nThe river was high." }, { note: "Notes/One.md" }); expect(v.button("Ask about it")).toBeUndefined(); await v.fold("One.md:3-3"); v.button("Ask about it")!.click(); await settle(); expect(v.asked).toEqual([["The river was high.", "Notes/One.md"]]);
  });
  it("comes back after a restart with the same place, and keeps no word of a note", async () => { const v = await tab({}, { note: "Notes/One.md" }); expect(JSON.stringify(v.tab.getState())).toBe('{"place":{"note":"Notes/One.md"}}'); v.rename("Notes/One.md", "Notes/New.md"); expect(v.tab.getState()).toEqual({ place: { note: "Notes/New.md" } }); });
  it("lets the person choose a place, and ends its work when it closes", async () => {
    const v = await tab({ "Notes/Far/Three.md": "A hill. #walk" }, null); v.button("Choose a folder")!.click(); const picker = (FuzzySuggestModal as unknown as { last: { getItems(): Place[]; onChooseItem(place: Place): void } }).last;
    expect(picker.getItems()).toContainEqual({ tag: "walk" }); expect(picker.getItems()).toContainEqual({ note: "Notes/Far/Three.md" }); expect(JSON.stringify(picker.getItems())).not.toContain("Queries");
    picker.onChooseItem({ tag: "walk" }); await v.tab.close(); const said = v.status(); await settle(); expect(v.status()).toBe(said);
  });
  it("never says that a passage is worth nothing or that the reading is done", async () => {
    const v = await tab({ "Notes/Two.md": "Bravo solitude .9" }, { note: "Notes/Two.md" }); expect(v.el.textContent).toContain("does not say what a passage is worth"); expect(v.status()).toBe("No question touched 0 of the 1 passage in 1 note."); expect(v.el.textContent).not.toMatch(/unimportant|irrelevant|complete|finished|all done/i);
  });
});
