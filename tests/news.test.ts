// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TFile } from "obsidian";
import { open, settle } from "./open-question";
import { parseMarkdown } from "../src/markdown";
import { DeviceReadStore, MAX_QUESTIONS } from "../src/read-store";
import { shownWords } from "../src/shown-words";

const notes = { "Notes/A.md": "Alpha solitude .9\n\nBravo solitude .8\n\nCharlie solitude .7", "Notes/B.md": "Delta solitude .6" };
let ahead = 0;
const real = performance.now.bind(performance);
beforeEach(() => { document.body.replaceChildren(); ahead = 0; vi.spyOn(performance, "now").mockImplementation(() => real() + ahead); });
afterEach(() => { vi.restoreAllMocks(); });

type Vault = ReturnType<typeof open>;
const visible = (el: Element | null | undefined): string => el && !el.closest("[hidden]") ? el.textContent! : "";
const line = (v: Vault, el = v.el) => visible(el.querySelector(".qq-news > p"));
/** The label of each passage on the screen, by its first word. */
const labels = (v: Vault, el = v.el) => Object.fromEntries(Array.from(el.querySelectorAll(".qq-result")).filter(row => !row.closest(".qq-below")).map(row => [row.querySelector(".qq-source-content")!.textContent!.split(" ")[0], visible(row.querySelector(".qq-novelty"))]));
const folded = (v: Vault) => Array.from(v.el.querySelectorAll<HTMLElement>(".qq-news details:not([hidden])")).map(el => `${el.querySelector("summary")!.textContent}: ${Array.from(el.querySelectorAll("li")).map(li => li.textContent).join(" / ")}`);
const click = async (v: Vault, text: string) => { ahead += 2000; v.button(text)!.click(); await settle(); };
const shownOf = async (vault: Record<string, string>, options = {}) => { const v = open(vault, options); await settle(); return v; };
const marked = async (vault: Record<string, string> = notes, options = {}) => { const v = await shownOf(vault, options); await click(v, "Mark as read"); return v; };

describe("an answer that the reader marked as read", () => {
  it("has no news before it is marked, and says that it can be", async () => {
    const v = await shownOf(notes);
    expect(line(v)).toContain("Mark this answer when you have read it"); expect(Object.values(labels(v))).toEqual(["", "", "", ""]);
  });

  it("names what came, what changed and what is gone, and nothing else", async () => {
    const v = await marked();
    expect(line(v)).toContain("You read the words of all the passages below"); expect(v.button("Mark as read")).toBeUndefined();
    await v.edit("Notes/A.md", "Alpha solitude indeed .9\n\nCharlie solitude .7"); await v.edit("Notes/C.md", "Echo solitude .95"); await settle();
    expect(labels(v)).toEqual({ Echo: "New since you read", Alpha: "Changed since you read it", Charlie: "", Delta: "" });
    expect(line(v)).toContain("Since then: 1 new, 1 changed, 1 gone.");
    expect(folded(v)).toEqual([expect.stringContaining("1 passage that you read is gone: From Notes/A.md")]);
  });

  it("keeps the news until a press, however often the question is shown, and in every view", async () => {
    const v = await marked(notes, { device: "keeps" }); await v.edit("Notes/C.md", "Echo solitude .95"); await settle();
    for (let look = 0; look < 3; look++) await v.refresh();
    const other = v.mount(); await settle(); expect(labels(v, other.el).Echo).toBe("New since you read"); other.view.unload();
    v.view.unload();
    const again = await shownOf({ ...notes, "Notes/C.md": "Echo solitude .95" }, { device: "keeps" }); expect(labels(again).Echo).toBe("New since you read");
    const beside = again.mount(); await settle(); await click(again, "Mark as read");
    expect(labels(again).Echo).toBe(""); expect(labels(again, beside.el).Echo).toBe("");
  });

  it("takes the same words for read after a move, a new name of the note, a copy, a block ID or another heading", async () => {
    const v = await marked(); await v.edit("Notes/A.md", "Charlie solitude .7\n\n# Later\n\nAlpha solitude .9 ^mine");
    await v.edit("Notes/New name.md", "Bravo solitude .8\n\nAlpha solitude .9"); await settle();
    expect(Object.values(labels(v)).join("")).toBe(""); expect(line(v)).not.toContain("Since then");
  });

  it("calls a passage changed or replaced after a new start, when it stands exactly where one stood that is gone", async () => {
    const v = await marked(notes, { device: "place" }); v.view.unload();
    const again = await shownOf({ ...notes, "Notes/A.md": notes["Notes/A.md"].replace("Bravo solitude .8", "Quite other words on solitude .8") }, { device: "place" });
    expect(labels(again)).toMatchObject({ Alpha: "", Quite: "Changed or replaced since you read", Charlie: "" }); expect(folded(again)).toEqual([]);
  });

  it("tells a passage that is new in the list from one that is new in the vault", async () => {
    const two = "question: What is solitude?\nmode: generic\nthreshold: 0.5\nlimit: 2", v = await marked(notes, { fence: two, device: "limit" });
    expect(folded(v)).toEqual([]); v.view.unload();
    const more = await shownOf({ ...notes, "Notes/C.md": "Echo solitude .95" }, { fence: two.replace("2", "4"), device: "limit" });
    expect(labels(more)).toEqual({ Echo: "New since you read", Alpha: "", Bravo: "", Charlie: "New in this list" });
  });

  it("tells what came and what was read outside the list", async () => {
    const two = "question: What is solitude?\nmode: generic\nthreshold: 0.5\nlimit: 2", v = await marked(notes, { fence: two });
    await v.edit("Notes/C.md", "Echo solitude .95\n\nFoxtrot solitude .1"); await settle();
    expect(labels(v)).toEqual({ Echo: "New since you read", Alpha: "" });
    expect(folded(v)).toEqual([expect.stringContaining("1 passage that you read is not in this list now: Notes/A.mdBravo"), expect.stringContaining("1 more passage came since then and matches, but is not in this list: Notes/C.mdFoxtrot")]);
  });

  it("takes the last mark back", async () => {
    const v = await marked(); await v.edit("Notes/C.md", "Echo solitude .95"); await settle(); await click(v, "Mark as read"); expect(labels(v).Echo).toBe("");
    await click(v, "Undo mark"); expect(labels(v).Echo).toBe("New since you read"); expect(v.button("Undo mark")).toBeUndefined();
  });

  it("does not mark a list that changed a moment ago, nor take a mark back with the second half of a double press", async () => {
    const v = await shownOf(notes); v.button("Mark as read")!.click(); await settle(); expect(v.el.textContent).toContain("The passages changed just now"); expect(v.button("Undo mark")).toBeUndefined();
    await click(v, "Mark as read"); v.button("Undo mark")!.click(); await settle(); expect(line(v)).toContain("You marked this answer as read");
  });

  it("says so when the device does not keep the mark, and does not act as if it did", async () => {
    const v = await shownOf(notes); vi.spyOn(DeviceReadStore.prototype, "put").mockRejectedValue(new Error("The disk is full."));
    await click(v, "Mark as read"); expect(v.el.textContent).toContain("This device did not keep the change. The disk is full."); expect(line(v)).toContain("Mark this answer when");
  });

  it("stores numbers, and nothing of a passage that is gone at the next mark", async () => {
    const put = vi.spyOn(DeviceReadStore.prototype, "put"), v = await marked(); const first = put.mock.calls[0];
    expect(JSON.stringify(first)).not.toMatch(/solitude|Alpha|Notes|Queries/); expect(first[2].words).toHaveLength(4);
    await v.edit("Notes/B.md", ""); await settle(); await click(v, "Mark as read");
    const gone = [...first[2].words].filter(words => !put.mock.calls[1][2].words.includes(words)); expect(gone).toHaveLength(1); expect(JSON.stringify(put.mock.calls[1])).not.toContain(String(gone[0]));
  });

  it("gives the focus to no control of a passage when the pressed button goes", async () => {
    const v = await marked(); await v.edit("Notes/C.md", "Echo solitude .95"); await settle(); const focused = () => (document.activeElement as HTMLElement | null)?.dataset.qqAction ?? document.activeElement?.className;
    v.button("Mark as read")!.focus(); await click(v, "Mark as read"); expect(v.button("Mark as read")).toBeUndefined(); expect(focused()).toBe("mark-read"); expect(v.button("Marked as read")!.getAttribute("aria-disabled")).toBe("true");
    v.button("Undo mark")!.focus(); await click(v, "Undo mark"); expect(focused()).toContain("qq-view");
  });

  it("changes no note", async () => {
    const v = await shownOf(notes), before = JSON.stringify([...v.contents]); await click(v, "Mark as read"); await click(v, "Undo mark"); expect(JSON.stringify([...v.contents])).toBe(before);
    void (v.files.get("Notes/A.md") as TFile);
  });
});

describe("read is what stood on the screen", () => {
  /** Each passage as it is drawn, and its label. */
  const told = (v: Vault) => Array.from(v.el.querySelectorAll(".qq-result")).map(row => [row.querySelector(".qq-source-content")!.textContent!, visible(row.querySelector(".qq-novelty"))]);
  const boat = (plan: string, state = "solitude is one state .9") => `- Boat\n  - ${plan}\n    - ${state}`;
  const after = async (before: string, now: string) => { const v = await marked({ "Notes/A.md": before }); await v.edit("Notes/A.md", now); await settle(); const labels = told(v).map(([, label]) => label); v.view.unload(); return { labels, line: line(v), folded: folded(v) }; };
  const read = async (before: string, now: string) => { const { labels, folded } = await after(before, now); return !labels.length ? "nothing found" : labels.join("") + folded.join(""); };

  it("calls an item changed when a line above it changed, because that line is shown with it", async () => {
    const v = await marked({ "Notes/A.md": boat("We will KEEP it") }); await v.edit("Notes/A.md", boat("We will SELL it")); await settle();
    const rows = told(v); expect(rows.some(([text]) => text.includes("SELL"))).toBe(true);
    for (const [text, label] of rows) if (text.includes("SELL")) expect(label).toBe("Changed since you read it");
    expect(line(v)).not.toContain("You read");
  });
  it("knows it after a new start too, and calls the same item under another line of another note new", async () => {
    const v = await marked({ "Notes/A.md": boat("We will KEEP it") }, { device: "above" }); v.view.unload();
    const again = await shownOf({ "Notes/A.md": boat("We will SELL it") }, { device: "above" }); expect(told(again).at(-1)).toEqual([expect.stringContaining("SELL"), "Changed since you read it"]); again.view.unload();
    const other = await shownOf({ "Notes/A.md": boat("We will KEEP it"), "Notes/B.md": boat("We will RENT it") }, { device: "above" });
    for (const [text, label] of told(other)) expect(label).toBe(text.includes("RENT") ? "New since you read" : "");
  });

  it("takes an item and the line above it for the same words, whichever of the two is the passage", () => {
    const [boat, plan, state] = parseMarkdown("A.md", "- Boat\n  1. Plan\n     - state").map(block => shownWords(block).all); expect(plan).toBe(boat); expect(state).toBe(boat);
  });

  it("takes the number of an item for no word: one item put first makes one new passage", async () => {
    const items = (words: string[]) => words.map((word, i) => `${i + 1}. ${word} solitude .9`).join("\n");
    const v = await marked({ "Notes/A.md": items(["Red", "Green", "Blue"]) }); await v.edit("Notes/A.md", items(["White", "Blue", "Red", "Green"])); await settle();
    expect(told(v).filter(([, label]) => label)).toEqual([[expect.stringContaining("White"), "New since you read"]]); expect(folded(v)).toEqual([]);
  });

  it.each([
    ["the sign of a list", "* Alpha solitude .9\n* Bravo solitude .8", "- Alpha solitude .9\n- Bravo solitude .8"],
    ["a number with a bracket", "1. Alpha solitude .9", "4) Alpha solitude .9"],
    ["the width of an indent", "- Alpha solitude .9\n  - inner\n    - deep", "- Alpha solitude .9\n\t- inner\n\t\t- deep"],
    ["the indent of code in an item", "- Alpha solitude .9\n  ```\n  1. a\n    b\n  ```", "- Alpha solitude .9\n\t```\n\t1. a\n\t  b\n\t```"],
    ["the width of a table", "| Alpha solitude .9 | b |\n| --- | :-: |\n| c | d |", "| Alpha solitude .9 |   b |\n|:-------|---|\n| c      | d   |"],
    ["the number of a footnote", "Alpha solitude[^2] .9", "Alpha solitude[^3] .9"],
    ["where a link leads to", "Alpha solitude [[Old|there]] [x](Old.md) [[a/Pic]] .9", "Alpha solitude [[New|there]] [x](New.md) [[b/Pic]] .9"],
    ["line breaks and spaces", "Alpha solitude\nis one  state .9", "Alpha solitude is one\nstate .9  "],
    ["a list in a quote", "> 1. Alpha solitude .9\n> 2. b", ">2. Alpha solitude .9\n>3. b"],
    ["a large X", "- [x] Alpha solitude .9", "- [X] Alpha solitude .9"],
  ])("takes %s for no change", async (_what, before, now) => { expect(await read(before, now)).toBe(""); });

  it.each([
    ["a tick", "- [ ] Alpha solitude .9", "- [x] Alpha solitude .9"],
    ["a tick on the line above", "- [ ] Top\n  - Alpha solitude .9", "- [x] Top\n  - Alpha solitude .9"],
    ["a cell", "| Alpha solitude .9 | b |\n| --- | --- |\n| c | d |", "| Alpha solitude .9 | b |\n| --- | --- |\n| c | e |"],
    ["a number in code", "```\nAlpha solitude .9\n1. a\n```", "```\nAlpha solitude .9\n2. a\n```"],
    ["the name that a link shows", "Alpha solitude [[Old]] .9", "Alpha solitude [[New]] .9"],
    ["who stands under whom", "- Alpha solitude .9\n  - b\n  - c", "- Alpha solitude .9\n  - b\n    - c"],
    ["an outside address", "Alpha solitude [x](https://a.example) .9", "Alpha solitude [x](https://b.example) .9"],
  ])("takes %s for a change", async (_what, before, now) => { expect(await read(before, now)).toContain("Changed since you read it"); });

  it("claims the words only, and names what is shown and not compared", async () => {
    const v = await marked({ "Notes/A.md": "Alpha solitude .9" }); expect(line(v)).toContain("You read the words of all the passages below."); expect(line(v)).not.toContain("Not compared"); v.view.unload();
    const all = await marked({ "Notes/A.md": "# Accepted\n\nAlpha solitude ![[Other]] .9\n\nThe price was 100." }, { fence: "question: What is solitude?\nmode: generic\nthreshold: 0.5\nadjacent: 1", device: "claims" });
    expect(line(all)).toContain("Not compared: headings, nearby text that is no match itself, embedded notes and pictures.");
    await all.edit("Notes/A.md", "# Rejected\n\nAlpha solitude ![[Other]] .9\n\nThe price was 900."); await settle();
    expect(line(all)).toContain("Not compared: headings, nearby text");
  });

  it("does not mark nearby text that came a moment ago", async () => {
    const v = await shownOf({ "Notes/A.md": "Alpha solitude .9" }, { fence: "question: What is solitude?\nmode: generic\nthreshold: 0.5\nadjacent: 1" }); ahead += 2000;
    await v.edit("Notes/A.md", "Alpha solitude .9\n\nThe price is 900."); await settle(); v.button("Mark as read")!.click(); await settle();
    expect(v.el.textContent).toContain("The passages changed just now"); expect(v.button("Undo mark")).toBeUndefined();
  });

  it("says before the first mark what came while the question was open", async () => {
    const v = await shownOf(notes); expect(line(v)).not.toContain("Since you opened");
    await v.edit("Notes/C.md", "Echo solitude .95"); await settle(); expect(line(v)).toContain("Since you opened this question, 1 passage came or changed.");
  });

  it("does not claim to count matches after the number of passages to check", async () => {
    const v = open(notes); v.host.settings.candidateLimit = 3; await settle(); await v.refresh(); await settle(); await click(v, "Mark as read");
    expect(line(v)).toContain("Only the best 3 matches are looked at. Others that came are not counted.");
  });
});

describe("one press, one act", () => {
  it("keeps the pressed button in its place, and never turns it into its opposite", async () => {
    const v = await marked(), order = () => Array.from(v.el.querySelectorAll<HTMLElement>(".qq-news button:not([hidden])")).map(el => el.dataset.qqAction);
    expect(order()).toEqual(["mark-read", "undo-read"]); const mark = v.button("Marked as read")!; expect(mark.getAttribute("aria-disabled")).toBe("true");
    ahead += 2000; mark.click(); await settle(); expect(line(v)).toContain("You marked this answer"); expect(v.button("Undo mark")).toBeDefined();
    ahead += 2000; const undo = v.button("Undo mark")!; undo.click(); undo.click(); await settle(); ahead += 2000; undo.click(); await settle();
    expect(line(v)).toContain("Mark this answer when"); expect(order()).toEqual(["mark-read", "undo-read"]); expect(undo.classList.contains("qq-held")).toBe(true);
    expect(v.el.querySelector(".qq-news")!.firstElementChild!.contains(undo)).toBe(true);
  });
});

it("shows the passages when the storage of the marks never answers, and the news when it does", async () => {
  let answer = () => {}; vi.spyOn(DeviceReadStore.prototype, "question").mockImplementation(() => new Promise(resolve => { answer = () => resolve(undefined); }));
  const v = open(notes); await new Promise(resolve => setTimeout(resolve, 900)); await settle();
  expect(Object.keys(labels(v))).toHaveLength(4); expect(line(v)).toContain("has not answered yet"); expect(v.button("Mark as read")).toBeUndefined();
  await v.refresh(); answer(); await settle(); await settle(); expect(line(v)).toContain("Mark this answer when");
});

it("forgets the question that was marked longest ago when there are too many", async () => {
  const store = new DeviceReadStore("many"), known = { epoch: 1, words: new Float64Array([1]), first: new Int32Array([1]), skipped: [], unread: [] };
  for (let i = 1; i <= MAX_QUESTIONS + 2; i++) await store.put(i, { at: i === 1 ? 9999 : i, epoch: 1, last: [], older: [] }, known);
  expect(await store.size()).toMatchObject({ questions: MAX_QUESTIONS }); expect(await store.question(1)).toBeDefined(); expect(await store.question(2)).toBeUndefined(); expect(await store.question(4)).toBeDefined();
  await store.clear(); expect(await store.size()).toEqual({ questions: 0, bytes: 0 });
});
