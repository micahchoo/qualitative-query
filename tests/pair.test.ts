// @vitest-environment jsdom
import { FuzzySuggestModal } from "obsidian";
import { describe, expect, it } from "vitest";
import { PairView, type PairViewHost } from "../src/pair-view";
import { Questions, type OpenTry, type Question } from "../src/questions";
import { isSaved, readSaved } from "../src/saved-note";
import { blockOf, newWording, type Wording } from "../src/wording";
import { open, QUERY, settle } from "./open-question";

const OTHER = "Queries/Loneliness.md", ask = (words: string, more = "") => `# Q\n\n\`\`\`qq\nquestion: ${words}\nmode: generic\nthreshold: 0.5\n${more}\`\`\`\n`;
/** Each passage answers “solitude”, “loneliness” or both. The number is its score with Jev. */
const NOTES = { [QUERY]: ask("What is solitude?"), [OTHER]: ask("What is loneliness?"), "Notes/Both.md": "Bravo solitude and loneliness .9", "Notes/Alone.md": "Alpha solitude .8", "Notes/Lonely.md": "Lima loneliness .7" };
const byWord = (question: string, blocks: readonly { text: string }[]) => ({ candidates: blocks.filter(({ text }) => text.toLowerCase().includes(/\w+(?=\?)/.exec(question)?.[0] ?? question)).map(block => ({ ...block, lexicalScore: 1 })) as never });
type Tab = PairView & { open(): Promise<void>; close(): Promise<void> };
const Picker = FuzzySuggestModal as unknown as { last?: { getItems(): Question[]; onChooseItem(question: Question): void } };

async function pair(notes: Record<string, string> = NOTES, options: { tries?: Partial<Wording>[]; jev?: boolean; choose?: boolean } = {}) {
  document.body.replaceChildren();
  const v = open({ ...NOTES, ...notes }, { fence: notes[QUERY]?.split("```")[1].replace(/^qq\n/, "").trimEnd() ?? "question: What is solitude?\nmode: generic\nthreshold: 0.5", retrieve: byWord as never, jev: options.jev ?? true });
  Object.assign(v.host.app.workspace, { getLeavesOfType: () => [], getActiveViewOfType: () => null });
  Object.assign(v.host.index, { excludes: (path: string) => !path.startsWith("Notes/") });
  const tried = (options.tries ?? []).map((words, i): OpenTry => { const wording = newWording(words); let text = `\`\`\`qualitative-query\n${blockOf(wording)}\n\`\`\`\n`; return { key: `1:${i}`, words: wording.question, get asked() { return { path: "Queries/x.md", text, block: blockOf(wording) }; }, write: update => { text = update(text); } }; });
  const shown: string[] = [], host = Object.assign(v.host, { privacy: v.privacy, pairs: new Set<PairView>(), openTries: () => tried, showTry: (key: string) => { shown.push(key); },
    writeChoices: async (file: { path: string }, update: (text: string) => string) => { v.write(file.path, update(v.contents.get(file.path)!)); } }) as unknown as PairViewHost;
  const make = async (state: unknown = {}) => { const made = new PairView({ app: host.app } as never, host) as unknown as Tab; await made.open(); await made.setState(state, { history: false }); await settle(); return made; };
  const tab = await make(), questions = new Questions(host), all = await questions.all(), find = (words: string) => all.find(question => question.words === words)!;
  if (options.choose !== false) { await tab.take(0, find("What is solitude?")); await tab.take(1, find("What is loneliness?")); }
  const el = tab.contentEl, seen = (node: Element) => !node.closest("[hidden]"), group = (name: string) => Array.from(el.querySelectorAll<HTMLElement>(`[data-qq-fold="${name}"] .qq-change`)).map(row => row.textContent!);
  return { ...v, host, tab, make, shown, questions, all, find, el, group, status: () => el.querySelector(".qq-pair-status")!.textContent!,
    row: (words: string) => Array.from(el.querySelectorAll<HTMLElement>(".qq-change")).find(row => row.textContent!.includes(words))!,
    button: (text: string, root: Element = el) => Array.from(root.querySelectorAll<HTMLElement>("button")).find(node => seen(node) && node.textContent!.startsWith(text)),
    later: async () => { tab.outdated(); await new Promise(resolve => setTimeout(resolve, 550)); await settle(); } };
}
const names = (rows: string[]) => rows.map(row => /Notes\/([\w ]+)\.md/.exec(row)![1]);
const three = (v: Awaited<ReturnType<typeof pair>>) => [names(v.group("both")), names(v.group("first")), names(v.group("second"))];

describe("two questions side by side", () => {
  it("shows what both show, and what only one shows, and writes and sends nothing", async () => {
    const before = new Map(Object.entries(NOTES)), v = await pair(); expect(three(v)).toEqual([["Both"], ["Alone"], ["Lonely"]]); expect(v.contents).toEqual(before); expect(v.created).toEqual([]);
    expect(v.status()).toContain("Both show 1 passage. Only the first shows 1, only the second shows 1."); expect(v.checks.underWay.size).toBe(0);
  });
  it("says of a passage that one question lacks how close it came there", async () => {
    const both = " solitude and loneliness ", v = await pair({ [OTHER]: ask("What is loneliness?", "limit: 1\nadjacent: 1\n"), "Notes/Both.md": `Bravo${both}.9\n\nNearby solitude .85`, "Notes/Limit.md": `Second${both}.6`, "Notes/Alone.md": "Alpha solitude .8" });
    expect(names(v.group("both"))).toEqual(["Both"]); expect(v.row("Nearby").textContent).toContain("only as text near another passage"); expect(v.row("Second").textContent).toContain("Close: the second question finds it too, but shows 1 passage"); expect(v.row("Alpha").textContent).toContain("not among the matches of the second");
    expect(names(v.group("first"))).toEqual(["Both", "Limit", "Alone"]); expect(v.status()).toContain("2 are close");
  });
  it("tells the minimum score and the place of the other question", async () => {
    const v = await pair({ [OTHER]: ask("What is loneliness?", "threshold: 0.95\n").replace("threshold: 0.5\n", ""), "Notes/Low.md": "Low solitude and loneliness .6" }); expect(v.row("Low").textContent).toContain("below the minimum score of that question");
    const w = await pair({ [OTHER]: ask("What is loneliness?", "folder: Elsewhere\n") }); expect(w.row("Bravo").textContent).toContain("The second question does not look in this note.");
  });
  it("says that both find a passage that neither shows", async () => {
    const both = " solitude and loneliness ", v = await pair({ [QUERY]: ask("What is solitude?", "limit: 1\n"), [OTHER]: ask("What is loneliness?", "limit: 1\n"), "Notes/Limit.md": `Second${both}.6` });
    expect(three(v)).toEqual([["Both"], [], []]); expect(v.el.textContent).toContain("Both questions also find 1 passage that neither shows"); expect((await pair()).el.textContent).not.toContain("that neither shows");
  });
  it("shares the line that both show, when one shows it in a longer passage", async () => {
    const v = await pair({ "Notes/Both.md": "- Parent solitude .9\n  - Child loneliness .8" }); expect(names(v.group("both"))).toEqual(["Both"]); expect(v.row("Child").textContent).toContain("The first question shows it as a part of a longer passage."); expect(v.row("Child").textContent).not.toContain("Parent solitude .9\n  - Child loneliness .8 ");
  });
  it("does not put the scores beside each other, and says which question Jev has judged", async () => {
    const v = await pair(); expect(v.el.textContent).toContain("Each question has its own measure"); expect(v.row("Bravo").textContent).not.toContain("0.9"); expect(v.row("Bravo").textContent).toContain("Place 1 of 2 in the first, 1 of 2 in the second.");
    expect((await pair(NOTES, { jev: false })).el.textContent).toContain("Add a Jev API key");
  });
  it("takes a passage out of one question only, and puts it back to the last byte", async () => {
    const v = await pair(), first = v.contents.get(QUERY)!, second = v.contents.get(OTHER)!; v.button("Take out of the second", v.row("Bravo"))!.click(); await settle();
    expect(three(v)).toEqual([[], ["Both", "Alone"], ["Lonely"]]); expect(v.row("Bravo").textContent).toContain("You took it out of the second question."); expect(v.contents.get(QUERY)).toBe(first); expect(v.contents.get(OTHER)).toContain("qualitative-query-review");
    v.button("Put it back")!.click(); await settle(); expect(v.contents.get(OTHER)).toBe(second); expect(three(v)).toEqual([["Both"], ["Alone"], ["Lonely"]]); expect(v.button("Put it back")).toBeUndefined();
  });
  it("does not say that a passage is out before it can be put back", async () => {
    const v = await pair(), seen: string[] = []; const watch = new MutationObserver(() => { if (/^Taken out/.test(v.status())) seen.push(v.button("Put it back")?.getAttribute("aria-disabled") ?? "not there"); }); watch.observe(v.el, { childList: true, subtree: true, characterData: true });
    v.button("Take out of the second", v.row("Bravo"))!.click(); await settle(); watch.disconnect(); expect(seen.length).toBeGreaterThan(0); expect(new Set(seen)).toEqual(new Set(["false"]));
  });
  it("changes nothing in a question that asks something else by now", async () => {
    const v = await pair(), other = ask("What is a river?"); v.write(OTHER, other); v.button("Take out of the second", v.row("Bravo"))!.click(); await settle(); expect(v.contents.get(OTHER)).toBe(other); expect(v.status()).toContain("nothing was changed");
  });
  it("leaves the list as it is when notes change, says so only for a real difference, and shows it on a press", async () => {
    const v = await pair(), said = v.status(); v.write("Notes/River.md", "The river was high."); await v.later(); expect(v.status()).toBe(said);
    v.write("Notes/New.md", "November solitude .95"); await v.later(); expect(v.status()).toContain("This list is from before"); expect(three(v)[1]).toEqual(["Alone"]); v.button("Look again")!.click(); await settle(); expect(three(v)[1]).toEqual(["New", "Alone"]);
  });
  it("shows no line of the private time that the index still has when the note is public and without it", async () => {
    const v = await pair({ "Notes/Alone.md": "#private\n\nAlpha solitude .8" }); v.lagIndex("Notes/Alone.md"); v.write("Notes/Alone.md", "The line went."); await v.later();
    v.button("Look again")!.click(); await settle(); expect(v.el.innerHTML).not.toContain("Alpha"); expect(v.row("Alone.md").textContent).toContain("This passage changed just now");
  });
  it("hides the words of a note that becomes private at once", async () => {
    const v = await pair(); v.write("Notes/Alone.md", "#private\n\nAlpha solitude .8"); await settle(); expect(v.el.innerHTML).not.toContain("Alpha"); expect(v.row("Alone.md").textContent).toContain("This note is private"); expect(v.el.textContent).toContain("Bravo");
  });
  it.each([["the note", "Notes/Alone.md", "Notes/Else.md"], ["its folder", "Notes/Far/Alone.md", "Notes/Near/Alone.md"]])("hides them too after a new name for %s, and opens it there", async (_what, from, to) => {
    const v = await pair({ "Notes/Alone.md": "Nothing", [from]: "Alpha solitude .8" }); v.rename(from, to); await settle(); v.row("Alpha").querySelector("a")!.click(); await settle(); expect(v.opened).toEqual([to]);
    v.write(to, "#private\n\nAlpha solitude .8"); await settle(); expect(v.el.innerHTML).not.toContain("Alpha"); expect(v.row(to).textContent).toContain("This note is private"); expect(v.el.textContent).toContain("Bravo");
  });
  it("hides them when the note goes away, because it can stand elsewhere with a mark, and shows them when it is back", async () => {
    const v = await pair(), text = v.remove("Notes/Alone.md"); await settle(); expect(v.el.innerHTML).not.toContain("Alpha"); expect(v.row("Alone.md").textContent).toContain("The note is not there now");
    v.write("Notes/Alone.md", text); await v.later(); expect(v.el.textContent).toContain("Alpha"); expect(v.status()).not.toContain("from before");
    v.remove("Notes/Alone.md"); v.write("Notes/Alone.md", `#private\n\n${text}`); await v.later(); v.button("Look again")!.click(); await settle(); expect(v.el.innerHTML).not.toContain("Alpha");
  });
  it("does not bring them back with Look again, when the mark was typed after the new list was made", async () => {
    const v = await pair(); v.write("Notes/New.md", "November solitude .95"); await v.later(); expect(v.status()).toContain("from before");
    v.unsaved.set("Notes/Alone.md", "#private\n\nAlpha solitude .8"); const seen: boolean[] = [], watch = new MutationObserver(() => { if (v.el.innerHTML.includes("November")) seen.push(v.el.innerHTML.includes("Alpha")); }); watch.observe(v.el, { childList: true, subtree: true });
    v.button("Look again")!.click(); await settle(); watch.disconnect(); expect(names(v.group("first"))).toEqual(["New", "Alone"]); expect(seen.length).toBeGreaterThan(0); expect(seen).not.toContain(true);
  });
  it("still hides them in a folder that questions skip since", async () => {
    const v = await pair(); Object.assign(v.host.index, { excludes: (path: string) => path === "Notes/Alone.md" }); await v.later(); v.write("Notes/Alone.md", "#private\n\nAlpha solitude .8"); await settle(); expect(v.el.innerHTML).not.toContain("Alpha");
  });
  it("says what is wrong when a question goes away, and keeps the list", async () => {
    const v = await pair(); v.remove(OTHER); await v.later(); expect(v.status()).toContain("Queries/Loneliness.md is not there now"); expect(v.status()).toContain("from before"); expect(three(v)[0]).toEqual(["Both"]);
  });
});

describe("what both show, saved", () => {
  const SAVED = "Baked queries/Shared by “What is solitude” and “What is loneliness”.md";
  it("is a note that names both questions, with a fingerprint and without a score", async () => {
    const v = await pair(); v.button("Save the 1 passage")!.click(); await settle(); const text = v.contents.get(SAVED)!;
    expect(text).toMatch(/^# Shared by “What is solitude\?” and “What is loneliness\?”\n\nFrom \[First question\]\(Queries\/Solitude\.md\) and \[Second question\]\(Queries\/Loneliness\.md\) · 20/); expect(text).toMatch(/!\[\[Notes\/Both\.md#\^qq-/); expect(text).not.toContain("Alone"); expect(text).toMatch(/\^qq-\w+=[0-9a-f]{16} -->/);
    expect(isSaved(text)).toBe(true); expect(readSaved(text)).toMatchObject({ shared: true, slots: [{ own: false }] }); expect(readSaved(text).question).toBeUndefined(); expect(v.opened).toEqual([SAVED]);
  });
  it("is private when one of the questions is, and marks a private passage without a fingerprint", async () => {
    const v = await pair({ [OTHER]: `#private\n\n${ask("What is loneliness?")}`, "Notes/Both.md": "#private\n\nBravo solitude and loneliness .9" }); expect(v.el.querySelector(".qq-pair-top")!.textContent).toContain("Private:"); expect(v.group("both").join()).toContain("This note is private");
    v.button("Save the 1 passage")!.click(); await settle(); const text = v.contents.get(SAVED)!; expect(text).toMatch(/^#private\n\n# Shared by/); expect(text).toContain("Private:\n\n![["); expect(text).toMatch(/\^qq-\w+= -->/);
  });
  it("is not made from a list that is not true any more", async () => {
    const v = await pair(); v.write("Notes/New.md", "November solitude and loneliness .95"); v.button("Save the 1 passage")!.click(); await settle(); expect(v.created).toEqual([]); expect(v.status()).toContain("nothing was saved"); expect(names(v.group("both"))).toEqual(["New", "Both"]);
  });
  it("is not made when another program saves all open views", async () => {
    const v = await pair(); await (v.tab as unknown as { save?(): Promise<void> }).save?.(); await settle(); expect(v.created).toEqual([]);
  });
  it("cannot be pressed when nothing is shared", async () => { const v = await pair({ "Notes/Both.md": "Nothing" }); expect(v.button("Save what both show")!.getAttribute("aria-disabled")).toBe("true"); });
});

describe("the choice of the two", () => {
  it("offers what is tried first, then the notes, and not the question of the other side", async () => {
    const v = await pair(NOTES, { tries: [{ question: "quiet" }] }); expect(v.all.map(({ words }) => words)).toEqual(["quiet", "What is solitude?", "What is loneliness?"]); await v.tab.pick(1); expect(Picker.last!.getItems().map(({ words }) => words)).toEqual(["quiet", "What is loneliness?"]);
  });
  it("takes tried words, follows them, and writes a choice only in their tab", async () => {
    const v = await pair(NOTES, { tries: [{ question: "loneliness" }] }), before = new Map(v.contents); await v.tab.take(1, v.find("loneliness")); expect(three(v)).toEqual([["Both"], ["Alone"], ["Lonely"]]); v.button("Take out of the second", v.row("Bravo"))!.click(); await settle();
    expect(three(v)[0]).toEqual([]); expect(v.contents).toEqual(before); v.button("Open", v.el.querySelectorAll(".qq-pair-side")[1])!.click(); await settle(); expect(v.shown).toEqual(["1:0"]);
  });
  it("finds the questions of a note with more than one, and one in a quote outside the folder", async () => {
    const two = `${ask("What is solitude?")}\n${ask("What is loneliness?")}`, v = await pair({ [QUERY]: two, "Notes/Quote.md": `> \`\`\`qq\n> question: What is a quote?\n> \`\`\`\n` }); expect(v.all.map(({ words }) => words).sort()).toEqual(["What is a quote?", "What is loneliness?", "What is loneliness?", "What is solitude?"]);
    const [, second] = v.all.filter(({ file }) => file?.path === QUERY); await v.tab.take(1, second); expect(three(v)).toEqual([["Both"], ["Alone"], ["Lonely"]]);
  });
  it("comes back after a restart without the words of a question in its state", async () => {
    const v = await pair(), state = v.tab.getState(); expect(JSON.stringify(state)).not.toMatch(/What is|loneliness\?/); await v.tab.close(); const again = await v.make(JSON.parse(JSON.stringify(state))); expect(again.contentEl.querySelectorAll(".qq-change")).toHaveLength(3);
  });
  it("follows a note that gets another name, and new words of its only question", async () => {
    const v = await pair(); v.rename(OTHER, "Queries/Other.md"); await v.later(); expect(v.status()).not.toContain("not there"); v.write("Queries/Other.md", ask("What is river?")); v.write("Notes/River.md", "Romeo river .9"); await v.later(); v.button("Look again")!.click(); await settle(); expect(three(v)).toEqual([[], ["Both", "Alone"], ["River"]]);
  });
  it("lives with a state that cannot be read", async () => { const v = await pair(NOTES, { choose: false }), tab = await v.make({ first: { path: 7 }, second: "x" }); expect(tab.contentEl.textContent).toContain("Choose two questions"); });
});
