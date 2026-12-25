// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { Notice } from "obsidian";
import { QueryView } from "../src/query-view";
import { questionKey } from "../src/manual-selection";
import { keywordRetrieval } from "../src/retrieval";
import { newWording, noteOf, specOf, wordingOf } from "../src/wording";
import { parseQuery } from "../src/query";
import { QueryBuilder } from "../src/builder";
import { closedNotice } from "../src/try-view";
import { openTry, wait } from "./open-try";
import { settle } from "./open-question";
import { jev, store } from "./sending";
import { clearNet, net } from "./wire";

const notes = { "Notes/A.md": "The purse was empty .9\n\nThe boat was sold .8\n", "Notes/B.md": "A shortfall in the purse .7\n\nThe boat has a sail .6\n", "Work/C.md": "nothing" };
beforeEach(() => { document.body.replaceChildren(); clearNet(); });

it("shows the passages while a person types, and writes nothing", async () => {
  const v = await openTry(notes), before = new Map(v.contents);
  expect(v.status()).toContain("Type a question"); v.type("purse"); await v.answered();
  expect(v.found()).toHaveLength(2); expect(v.status()).toBe("2 passages. Not saved."); expect(v.contents).toEqual(before); expect(document.activeElement).toBe(v.field());
  expect(v.q('[data-qq-action="save"]')!.closest("[hidden]")).not.toBeNull(); expect(v.q('[data-qq-action="mark-read"]')!.closest("[hidden]")).not.toBeNull();
});

it("keeps the older passages with the words that they answer, and nobody can use them", async () => {
  const v = await openTry(notes); v.type("purse"); await v.answered(); v.type("boat");
  expect(v.found()).toHaveLength(2); expect(v.status()).toBe("Looking. The passages below answer the older words: “purse”."); expect(v.answer().hasAttribute("inert")).toBe(true);
  await v.answered(); expect(v.found().every(text => text.includes("boat"))).toBe(true); expect(v.answer().hasAttribute("inert")).toBe(false);
});

it("never shows the late answer of older words as the answer of the new ones", async () => {
  const held: Array<() => void> = [];
  const v = await openTry(notes, { retrieve: async (question, ...rest) => { const found = await keywordRetrieval(question, ...rest); if (question === "purse") await new Promise<void>(resolve => held.push(resolve)); return found; } });
  v.type("purse"); await wait(300); expect(held).toHaveLength(1); v.type("boat"); await v.answered(); held[0](); await settle();
  expect(v.found().every(text => text.includes("boat"))).toBe(true); expect(v.field().value).toBe("boat");
});

it("says so when the words have no answer, and an answer to new words follows", async () => {
  const v = await openTry(notes, { retrieve: (question, ...rest) => { if (question === "purse") throw new Error("The search broke."); return keywordRetrieval(question, ...rest); } });
  v.type("boat"); await v.answered(); v.type("purse"); await v.answered();
  expect(v.status()).toContain("no answer now"); expect(v.answer().textContent).toContain("The search broke."); expect(v.found()).toEqual([]); expect(v.field().value).toBe("purse");
  v.type("boat"); expect(v.status()).toContain("Looking"); expect(v.answer().textContent).not.toContain("broke"); await v.answered(); expect(v.found()).toHaveLength(2);
});

it("keeps a wording with Enter, and says what only one of them finds", async () => {
  const v = await openTry(notes); v.type("purse"); await v.answered(); v.enter(); v.enter(true); expect(v.list()).toHaveLength(2); v.enter(); expect(v.list()).toHaveLength(2); expect(v.said()).toContain("in your tries already");
  v.type("shortfall boat"); await v.answered();
  expect(v.alone().sort()).toEqual(["The boat has a sail .6", "The boat was sold .8"].map(text => v.found().find(found => found.includes(text))).sort());
  expect(v.list()[0].textContent).toContain("2 passages, 1 not in the answer below"); expect(v.q(".qq-try-elsewhere")!.textContent).toContain("The purse was empty"); expect(v.q(".qq-try-elsewhere")!.textContent).toContain("Found with: “purse”");
  v.act("go-try", 0); await v.answered(); expect(v.field().value).toBe("purse"); expect(v.found()).toHaveLength(2); expect(v.list().map(row => row.querySelector("button")!.textContent)).toEqual(["purse", "shortfall boat"]);
});

it("brings a try back that was taken out", async () => {
  const v = await openTry(notes); v.type("purse"); await v.answered(); v.enter(); v.type("boat"); await v.answered(); v.act("take-out-try", 0);
  expect(v.list()).toHaveLength(0); expect(v.said()).toContain("Taken out: “purse”"); v.say("Put back"); await settle(); expect(v.list().map(row => row.querySelector("button")!.textContent)).toEqual(["purse", "boat"]); expect(v.field().value).toBe("boat");
});

it("saves the question that is on the screen: its note gives the same answer", async () => {
  const v = await openTry(notes, { fence: "question: other" }, { question: "purse boat", limit: 3, folder: "Notes" }); await v.answered(); expect(v.found()).toHaveLength(3);
  v.act("Move down"); await settle(); v.act("remove", 2); await settle(); const shown = v.found(), scores = v.rows().map(row => row.querySelector(".qq-score")!.textContent);
  // Choices about other words are not a part of it.
  v.enter(); v.type("sail"); await v.answered(); v.act("remove"); await settle(); v.act("go-try", 0); await v.answered(); expect(v.found()).toEqual(shown);
  v.act("save-question"); v.act("save-question"); await settle(); expect(v.created).toHaveLength(1);
  const [path] = v.opened, text = v.contents.get(path)!; expect(path).toBe("Queries/purse boat.md"); expect(text.startsWith(noteOf(newWording({ question: "purse boat", limit: 3, folder: "Notes" })))).toBe(true); expect(text).not.toContain("sail");
  const el = document.body.appendChild(document.createElement("div")), block = /```qualitative-query\n([^]*?)\n```/.exec(text)![1], saved = new QueryView(v.host, el, path, block); saved.load(); await settle(); await wait(50); await settle();
  const rows = Array.from(el.querySelectorAll(".qq-result")).filter(row => !row.closest(".qq-below"));
  expect(rows.map(row => row.querySelector(".qq-source-content")!.textContent)).toEqual(shown); expect(rows.map(row => row.querySelector(".qq-score")!.textContent)).toEqual(scores);
  expect(el.querySelector(".qq-removed")!.textContent).toContain("Removed (1)"); expect(v.status()).toContain("Saved as Queries/purse boat.md");
  v.act("save-question"); await settle(); expect(v.created).toHaveLength(1); v.type("purse boats"); await v.answered(); v.act("save-question"); await settle(); expect(v.created).toHaveLength(2);
});

it("hands the words to Obsidian with the tab, and to the plugin when the tab closes", async () => {
  const v = await openTry(notes); v.type("purse"); await v.answered(); v.act("remove"); await settle(); v.enter(); v.type("boat, half typ");
  const state = JSON.parse(JSON.stringify(v.tried.getState())); v.tried = await v.tab(state); await v.answered(); expect(v.field().value).toBe("boat, half typ"); v.act("go-try", 0); await v.answered(); expect(v.found()).toHaveLength(1);
  await v.tried.close(); await wait(20); expect(v.closed).toHaveLength(1);
  v.tried = await v.tab(); expect(v.el().textContent).toContain("Closed without a save: “boat, half typ” and 1 more."); v.say("Bring it back"); await v.answered(); expect(v.list()).toHaveLength(2); expect(v.closed).toHaveLength(0);
});

it("names only the words that are in no note", async () => {
  const v = await openTry(notes); v.type("purse"); await v.answered(); v.enter(); v.type("boat"); await v.answered(); v.act("save-question"); await settle(); await v.tried.close(); await wait(20); expect(v.closed).toHaveLength(1);
  v.tried = await v.tab(); expect(v.el().textContent).toContain("Closed without a save: “purse”. "); closedNotice(v.closed[0], () => {}); expect((Notice as unknown as { shown: string[] }).shown.at(-1)).toMatch(/^Closed without a save: “purse”\. You can/);
});

it("says nothing at the close of words that are saved, and nothing when the plugin stops", async () => {
  const v = await openTry(notes); v.type("purse"); await v.answered(); v.act("save-question"); await settle(); await v.tried.close(); await wait(20); expect(v.closed).toHaveLength(0);
  v.tried = await v.tab(); v.type("boat"); const closing = v.tried.close(); v.host.stopped = true; await closing; await wait(20); expect(v.closed).toHaveLength(0);
});

it("sends only after a press, and the same as the saved question", async () => {
  const v = await openTry(notes, { client: jev(), cache: store(), fence: "question: boat\nmode: generic" }, { question: "purse" }); await v.answered(); expect(net.bodies).toHaveLength(0);
  expect(v.q(".qq-send")!.textContent).toContain("also if you never save this question"); await wait(600); v.act("send"); await wait(700); await settle(); const tried = net.bodies.splice(0); expect(tried).toHaveLength(1); expect(v.rows().every(row => row.textContent!.includes("Jev score"))).toBe(true);
  net.database++; const w = await openTry(notes, { client: jev(), cache: store(), fence: /```qualitative-query\n([^]*?)\n```/.exec(noteOf(newWording({ question: "purse" })))![1] }); await settle(); await wait(600); w.view.containerEl.querySelector<HTMLElement>('[data-qq-action="send"]')!.click(); await wait(60); await settle();
  expect(net.bodies).toEqual(tried);
  // Other words while a request waits its turn: nothing more goes for the older ones.
  v.type("boat"); await v.answered(); expect(net.bodies).toHaveLength(1);
});

it.each([["#private thoughts", "Queries"], ["purse", "Private/Queries"]])("asks Jev nothing with %s in %s, as in the saved note", async (question, folder) => {
  const v = await openTry(notes, { client: jev(), cache: store() }); v.host.settings.queryFolder = folder; v.type(question === "purse" ? question : `${question} purse`); await v.answered();
  expect(v.answer().textContent).toContain("Jev cannot check this question, because the note that it would be saved in"); expect(v.q(".qq-send")!.closest("[hidden]")).not.toBeNull();
});

it("shows what was marked as read, and cannot mark", async () => {
  const v = await openTry(notes, { fence: /```qualitative-query\n([^]*?)\n```/.exec(noteOf(newWording({ question: "purse" })))![1] }); await settle(); await wait(1100); v.view.containerEl.querySelector<HTMLElement>('[data-qq-action="mark-read"]')!.click(); await wait(100); await settle();
  v.type("purse"); await v.answered(); expect(v.q(".qq-news")!.textContent).toContain("You marked this answer as read"); expect(v.q('[data-qq-action="mark-read"]')!.closest("[hidden]")).not.toBeNull(); v.type("boat"); await v.answered(); expect(v.q(".qq-news")!.closest("[hidden]")).not.toBeNull();
});

it.each(["true", "2024", "[a, b]", "\"solitude\" and more", "'x'", "a: b", "What is `x`?", "two\nlines", "ends with \"", "[[A]] or not", "#tag", "a ``` b"])("reads %s back as it was typed", question => {
  const wording = newWording({ question, include: question, folder: "A/B\nC", tag: "#x", context: ["Notes/A.md#^id"] }), spec = specOf(wording), plain = question.replace("\n", " ").replace("```", "'''");
  expect(spec).toMatchObject({ question: plain, limit: 6, threshold: 0.5, adjacent: 0, contextPaths: ["Notes/A.md#^id"], scope: { folders: ["A/B", "C"], tags: ["#x"], periods: [] } }); expect(spec.criteria.true).toBe(plain);
  expect(questionKey(specOf(wordingOf(spec)))).toBe(questionKey(spec)); expect(parseQuery("Queries/x.md", noteOf(wording), "Queries").question).toBe(plain);
});

it.each(["question: What defines conflict?", "question: x\nmode: default\nlimit: 9\nadjacent: 2", "question: x\ninstructions: Mine\ntrue: yes it does", "question: x\nthreshold: 0", "Plain words"])("takes over a saved question: %s", block => {
  const spec = parseQuery("Queries/x.md", "", "Queries", block), taken = specOf(wordingOf(spec));
  expect(taken).toEqual({ ...spec, folder: "" });
});

it("tells where the words of the dialog went after Escape", () => {
  const closed: unknown[] = [], door = { openTry: async () => {}, closedTry: (state: unknown) => { closed.push(state); } }, dialog = () => new QueryBuilder({} as never, "Queries", { look: () => { throw new Error(); } }, door) as QueryBuilder & { contentEl: HTMLElement };
  const first = dialog(); first.open(); first.close(); expect(closed).toHaveLength(0);
  const second = dialog(); second.open(); const field = second.contentEl.querySelector("textarea")!; field.value = "a long evening"; field.dispatchEvent(new Event("input")); second.close(); expect(JSON.stringify(closed)).toContain("a long evening"); expect(Notice).toBeDefined();
});

it("does not lose words that were typed before Obsidian brought the words of the last session", async () => {
  const v = await openTry(notes), state = { tries: [{ wording: newWording({ question: "boat" }) }], at: 0, choices: "" }; v.type("purse");
  await v.tried.setState(v.tried.getState(), { history: false }); expect(v.closed).toHaveLength(0);
  await v.tried.setState(state, { history: false }); await v.answered(); expect(v.field().value).toBe("purse"); expect(JSON.stringify(v.closed)).toContain("boat");
});

it("keeps the passages of other tries on the screen while it looks at a changed note", async () => {
  const v = await openTry(notes); v.type("purse"); await v.answered(); v.enter(); v.type("boat"); await v.answered(); const fold = v.q(".qq-try-elsewhere")!; expect(fold.hidden).toBe(false); let gone = 0; const watch = new MutationObserver(() => { gone += Number(fold.hidden); }); watch.observe(fold, { attributes: true });
  v.contents.set("Notes/B.md", "A shortfall in the new purse .7\n"); v.touched("Notes/B.md"); for (const view of v.host.views) { view.invalidate(); void view.refresh(); } await wait(60); await v.answered(); await wait(60);
  expect(fold.textContent).toContain("new purse"); expect(gone).toBe(0); v.type("sail"); expect(fold.hidden).toBe(true); watch.disconnect();
});

it("offers a try that was taken out also after more letters", async () => {
  const v = await openTry(notes); v.type("purse"); await v.answered(); v.enter(); v.type("boat"); v.act("take-out-try", 0); v.type("boats"); await v.answered(); v.say("Put back"); expect(v.list().map(row => row.querySelector("button")!.textContent)).toEqual(["purse", "boats"]); expect(v.said()).toBe("");
});

it("is still the saved question when a removed passage was put back and removed again", async () => {
  const two = { "Notes/A.md": "The purse was empty .9\n\nA purse of silk .8\n\nThe purse in the boat .7\n" }, v = await openTry(two); v.type("purse"); await v.answered();
  const remove = async () => { v.rows()[0].querySelector<HTMLElement>('[data-qq-action="remove"]')!.click(); await wait(40); };
  await remove(); await remove(); v.act("save-question"); await wait(60); expect(v.created).toHaveLength(1); expect(v.status()).toContain("Saved as");
  const row = Array.from(v.el().querySelectorAll<HTMLElement>(".qq-removed-passage"))[0]; Array.from(row.querySelectorAll("button")).find(button => button.textContent === "Put back")!.click(); await wait(40); expect(v.status()).toBe("2 passages. Saved as Queries/purse.md, but without what you changed in its passages here.");
  await remove(); expect(v.rows()).toHaveLength(1); expect(v.status()).toContain("Saved as");
  v.act("save-question"); await wait(60); expect(v.created).toHaveLength(1);
});

/** A click of a mouse. The second of a double click says 2, and falls where the first one fell. */
const mouse = (target: Element, detail: number, at = 40) => target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail, clientX: at, clientY: at }));
const threeTries = async () => { const v = await openTry(notes); for (const word of ["purse", "boat", "sail"]) { v.type(word); await v.answered(); if (word !== "sail") v.enter(); } return v; };
const outOf = (v: Awaited<ReturnType<typeof threeTries>>, at: number) => v.list()[at].querySelector('[data-qq-action="take-out-try"]')!;

it.each([2, 1])("takes one try out at a double click, whose second click says %i", async detail => {
  const v = await threeTries(); mouse(outOf(v, 0), 1); expect(v.list()).toHaveLength(2); mouse(outOf(v, 0), detail); expect(v.list()).toHaveLength(2);
  mouse(outOf(v, 0), 1, 200); expect(v.said()).toContain("Taken out"); expect(v.list()).toHaveLength(0);
});

it("gives the second click of a double click to nothing outside the tab", async () => {
  const v = await threeTries(), other = document.body.appendChild(document.createElement("button")); let presses = 0; other.addEventListener("click", () => { presses++; });
  mouse(v.q('[data-qq-action="save-question"]')!, 1); mouse(other, 2); expect(presses).toBe(0); mouse(other, 1, 300); expect(presses).toBe(1); other.remove();
});

it("follows a link of the other passages once for a held Enter", async () => {
  const v = await threeTries(), link = v.q(".qq-try-elsewhere a")!, key = (repeat: boolean) => { const event = new KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true, cancelable: true }); link.dispatchEvent(event); return event.defaultPrevented; };
  expect(key(false)).toBe(false); expect(key(true)).toBe(true);
});

it("says each answer once to a screen reader, also when it has as many passages", async () => {
  const v = await openTry(notes), told: string[] = [], live = v.q(".qq-live")!; const watch = new MutationObserver(() => { told.push(live.textContent!); }); watch.observe(live, { childList: true, characterData: true, subtree: true });
  for (const letters of ["p", "pu", "pur", "purs", "purse"]) { v.type(letters); await wait(260); } await wait(1_600); expect(told).toEqual(["2 passages for “purse”. Not saved."]);
  v.type("boat"); await v.answered(); await wait(1_600); expect(told.splice(0)).toEqual(["2 passages for “purse”. Not saved.", "2 passages for “boat”. Not saved."]);
  v.touched("Notes/A.md"); for (const view of v.host.views) { view.invalidate(); void view.refresh(); } await v.answered(); await wait(1_600); expect(told).toEqual([]);
  v.enter(); await wait(20); expect(told.splice(0)).toEqual(["Kept. Type other words."]); v.type("sold"); await v.answered(); await wait(4_000); expect(told).toEqual(["1 passage for “sold”. Not saved."]); watch.disconnect();
}, 20_000);

it("tells someone who types slowly nothing after each letter", async () => {
  const v = await openTry(notes), told: string[] = [], live = v.q(".qq-live")!; const watch = new MutationObserver(() => { told.push(live.textContent!); }); watch.observe(live, { childList: true, characterData: true, subtree: true });
  // The first two letters do not show yet how slowly this person types.
  let text = ""; for (const letter of "purses") { v.type(text += letter); await wait(1_700); } expect(told.length).toBeLessThanOrEqual(2); told.splice(0);
  await wait(2_200); expect(told).toHaveLength(1); expect(told[0]).toContain("for “purses”. Not saved."); watch.disconnect();
}, 20_000);

it("ends a comparison that began before the person went to another tab", async () => {
  const seen: Array<{ el: Element; then: () => void }> = []; let width = 600, slow = false;
  vi.stubGlobal("ResizeObserver", class { constructor(readonly then: () => void) {} observe(el: Element) { seen.push({ el, then: this.then }); } disconnect() {} });
  const size = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width), high = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => width);
  try {
    const v = await openTry(notes, { retrieve: async (question, blocks) => { if (slow && question === "purse") await wait(120); return { ids: blocks.filter(({ text }) => text.includes(question)).map(({ id }) => id) } as never; } }), resize = (to: number) => { width = to; for (const { el, then } of seen) if (el === v.el()) then(); };
    v.type("purse"); await v.answered(); v.enter(); v.type("boat"); await v.answered(); await wait(300); expect(v.list()[0].textContent).not.toContain("…");
    slow = true; for (const view of v.host.views) { view.invalidate(); void view.refresh(); } await wait(60); expect(v.list()[0].textContent).toContain("…"); resize(0); await wait(300); resize(600); await wait(600); await settle(); expect(v.list()[0].textContent).not.toContain("…");
  } finally { size.mockRestore(); high.mockRestore(); vi.unstubAllGlobals(); }
});

it("does no work for a tab that nobody sees, and catches up when it comes to the front", async () => {
  const seen: Array<{ el: Element; then: () => void }> = []; let width = 600;
  vi.stubGlobal("ResizeObserver", class { constructor(readonly then: () => void) {} observe(el: Element) { seen.push({ el, then: this.then }); } disconnect() {} });
  const size = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width), high = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => width);
  try {
    const asked: string[] = [], v = await openTry(notes, { retrieve: async (question, blocks) => { asked.push(question); return { ids: blocks.filter(({ text }) => text.includes(question)).map(({ id }) => id) } as never; } }), resize = (to: number) => { width = to; for (const { el, then } of seen) if (el === v.el()) then(); };
    v.type("purse"); await v.answered().catch(() => {}); v.enter(); v.type("boat"); await wait(300); await settle(); asked.splice(0); resize(0);
    for (let n = 0; n < 5; n++) { v.write("Notes/A.md", `The purse was empty .9\n\nThe boat ${n} was sold .7\n`); for (const view of v.host.views) { view.invalidate(); void view.refresh(); } await wait(30); }
    expect(asked.filter(question => question === "purse" || question === "boat")).toEqual([]); resize(600); await wait(50); await settle(); expect(asked.filter(question => question === "purse" || question === "boat").sort()).toEqual(["boat", "purse"]);
    asked.splice(0); resize(0); resize(600); await wait(50); expect(asked).toEqual([]);
  } finally { size.mockRestore(); high.mockRestore(); vi.unstubAllGlobals(); }
});

it("makes no note when Obsidian or another plugin saves every open view", async () => {
  const v = await openTry(notes); v.type("purse"); await v.answered(); for (const name of ["save", "requestSave"]) (v.tried as unknown as Record<string, (() => void) | undefined>)[name]?.(); await settle(); expect(v.created).toHaveLength(0);
});
