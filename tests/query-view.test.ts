// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Notice, type TFile } from "obsidian";
import { FENCE, open, QUERY, settle } from "./open-question";
import type { Review } from "../src/manual-selection";
import { clearNet, net } from "./wire";

const notes = { "Notes/A.md": "Alpha solitude .9\n\nBravo solitude .8\n\nCharlie solitude .7", "Notes/B.md": "Delta solitude .6\n\nEcho solitude .1\n\nFoxtrot solitude .2" };
beforeEach(() => { document.body.replaceChildren(); clearNet(); (Notice as unknown as { shown: string[] }).shown = []; });
afterEach(() => { vi.restoreAllMocks(); });

for (const jev of [true, false]) describe(jev ? "with Jev scores" : "with local matches", () => {
  const local = { "Notes/A.md": "Alpha solitude solitude solitude\n\nBravo solitude and more\n\nCharlie solitude among very many other words", "Notes/B.md": "Delta is another thing about solitude with even more words in it" };
  it("saves the passages that are left, in the reader's order", async () => {
    const v = open(jev ? notes : local, { jev }); await settle();
    const before = v.words();
    expect(before).toHaveLength(4);
    v.press(before[1], "remove").click(); v.press(before[3], "Move up").click();
    await settle();
    expect(v.words()).toEqual([before[0], before[3], before[2]]);
    expect(v.removed()).toEqual([expect.stringContaining(before[1])]);
    v.button("Save passages")!.click(); await settle();
    const saved = [...v.created[0].matchAll(/!\[\[(.*?)#\^(.*?)\]\]/g)].map(([, path, id]) => v.contents.get(path)!.split("\n").find(line => line.endsWith(`^${id}`))!.replace(/ (is|solitude).*/, ""));
    expect(saved).toEqual([before[0], before[3], before[2]].map(words => words.split(" ")[0]));
  });
});

describe("a passage that is edited after Jev read it", () => {
  const limited = { fence: `${FENCE}\nlimit: 2` }, corrected = notes["Notes/A.md"].replace("Alpha solitude", "Alpha teh solitude"), fixed = corrected.replace("teh", "the");
  /** Scores of an earlier session for these words and no others, and what is stored since. */
  const only = (text: string) => { const stored = new Map<string, unknown>(); return { stored, cache: { get: async () => undefined, set: async (key: string, value: unknown) => { stored.set(key, value); }, getMany: async (keys: string[]) => new Map(keys.flatMap(key => { const { passage, changed } = JSON.parse(key); return stored.has(key) ? [[key, stored.get(key)] as const] : !changed && text.split("\n\n").includes(passage) ? [[key, { score: Number(/\.\d/.exec(passage)![0]), contribution: "other", scores: {} }] as const] : []; })) } as never }; };
  it("stays where it was, marked, and is saved so", async () => {
    const { cache } = only(corrected), v = open({ "Notes/A.md": corrected }, { ...limited, cache }); await settle(); expect(v.words()).toEqual(["Alpha teh", "Bravo"]);
    await v.edit("Notes/A.md", fixed); await settle(); expect(v.words()).toEqual(["Alpha the", "Bravo"]);
    expect(v.rows()[0].textContent).toContain("Jev score 0.90 · changed since Jev read it"); expect(v.rows()[1].textContent).not.toContain("changed since");
    expect(v.el.querySelector(".qq-send:not([hidden]) summary")!.textContent).toBe("1 passage changed since Jev read it · Check more");
    v.button("Save passages")!.click(); await settle(); expect(v.created[0].match(/!\[\[/g)).toHaveLength(2); expect(v.created[0]).toContain("Changed since Jev read it:\n\n![[Notes/A.md"); expect(v.created[0]).toContain("1 of the passages below changed after Jev read it, and is marked"); expect(v.created[0]).not.toContain("had not judged");
  });
  it("stays also after many edits, when its new words match worse, and when Obsidian starts again", async () => {
    const { cache } = only(corrected), v = open({ "Notes/A.md": corrected }, { ...limited, cache }); await settle();
    let text = corrected; for (const [from, to] of [["teh", "the"], ["solitude .9", "state .9"], ["Alpha", "Alfa"]]) { text = text.replace(from, to); await v.edit("Notes/A.md", text); await settle(); }
    expect(v.rows()[0].textContent).toContain("Alfa the state .9"); expect(v.rows()[0].textContent).toContain("changed since"); v.view.unload();
    const again = open({ "Notes/A.md": fixed.replace("Alpha", "Alpha") }, { ...limited, cache }); await settle(); expect(again.words()).toEqual(["Alpha the", "Bravo"]);
  });
  it("keeps the place the reader gave it, among other edits in the same note, and after a new start", async () => {
    const { cache } = only(corrected), v = open({ "Notes/A.md": corrected }, { ...limited, cache }); await settle(); v.press("Alpha", "Move down").click(); await settle(); expect(v.words()).toEqual(["Bravo", "Alpha teh"]);
    await v.edit("Notes/A.md", fixed); await settle(); expect(v.words()).toEqual(["Bravo", "Alpha the"]); v.view.unload();
    const again = open({ "Notes/A.md": fixed, [QUERY]: v.note() }, { ...limited, cache }); await settle(); expect(again.words()).toEqual(["Bravo", "Alpha the"]);
    await again.edit("Notes/A.md", fixed.replace("Bravo", "Brave")); await settle(); expect(again.words()).toEqual(["Brave", "Alpha the"]);
    again.press("Alpha", "Move up").click(); await settle(); expect(again.words()).toEqual(["Alpha the", "Brave"]);
    expect(JSON.parse(decodeURIComponent(/review: (.*?) -->/.exec(again.note())![1])).order).toHaveLength(2);
  });
  it("keeps the place the reader gave it after a new start, also beside a new passage of the same note", async () => {
    const { cache } = only(corrected), three = { fence: `${FENCE}\nlimit: 3`, cache }, v = open({ "Notes/A.md": corrected }, three); await settle(); v.press("Alpha", "Move down").click(); await settle(); expect(v.words()).toEqual(["Bravo", "Alpha teh", "Charlie"]);
    await v.edit("Notes/A.md", fixed); await settle(); v.view.unload();
    const again = open({ "Notes/A.md": `${fixed}\n\nDelta solitude .9`, [QUERY]: v.note() }, { ...three, fence: `${FENCE}\nlimit: 4` }); await settle(); expect(again.words()).toEqual(["Bravo", "Alpha the", "Charlie", "Delta"]);
  });
  it("keeps the place the reader gave it when it is checked after a new start, also behind better new passages", async () => {
    const { cache } = only(corrected), three = { fence: `${FENCE}\nlimit: 3`, cache }, v = open({ "Notes/A.md": corrected }, three); await settle(); v.press("Alpha", "Move down").click(); await settle(); v.view.unload();
    const better = Array.from({ length: 4 }, (_, i) => `New${i} solitude .99`).join("\n\n"), again = open({ "Notes/A.md": corrected, [QUERY]: v.note() }, three); await settle();
    await again.edit("Notes/A.md", fixed); await settle(); again.view.unload();
    const third = open({ "Notes/A.md": fixed, "Notes/N.md": better, [QUERY]: v.note() }, three); await settle(); expect(third.words().slice(0, 2)).toEqual(["Bravo", "Alpha the"]);
    await new Promise(resolve => setTimeout(resolve, 600)); third.el.querySelector<HTMLElement>('[data-qq-action="send"]')!.click(); await settle(); await new Promise(resolve => setTimeout(resolve, 600)); await settle();
    expect(third.rows().map(row => row.textContent).join()).not.toContain("changed since"); expect(third.words().slice(0, 2)).toEqual(["Bravo", "Alpha the"]); third.view.unload();
    const fourth = open({ "Notes/A.md": fixed, "Notes/N.md": better, [QUERY]: third.note() }, three); await settle(); expect(fourth.words().slice(0, 2)).toEqual(["Bravo", "Alpha the"]);
  });
  it("keeps its place before the list that holds it, when that matches better after the edit", async () => {
    const list = "- parent item\n  - child solitude solitude\n\nBravo solitude", v = open({ "Notes/A.md": list }, { jev: false }); await settle();
    const placed = () => v.rows().map(row => /parent/.test(row.querySelector(".qq-source-content")!.textContent!.split("\n")[0]) && row.querySelector<HTMLElement>(".qq-source-content")!.textContent!.includes("child") ? row.querySelector(".qq-source-content")!.textContent : "Bravo");
    const child = v.rows().findIndex(row => row.textContent!.includes("child")); v.rows()[child].querySelector<HTMLElement>(`[data-qq-action="Move ${child ? "up" : "down"}"]`)!.click(); await settle();
    const before = (await v.host.engine.run({ question: "What is solitude?", folder: "", contextPaths: [], criteria: { mode: "generic" } }, 10, 10, .5)).candidates.find(({ kind }) => kind === "list")!.id, count = placed().length;
    await v.edit("Notes/A.md", list.replace("parent item", "parent solitude solitude solitude item").replace("child solitude solitude", "child solitude and other words here solitude")); await settle();
    const after = await v.host.engine.run({ question: "What is solitude?", folder: "", contextPaths: [], criteria: { mode: "generic" } }, 10, 10, .5);
    expect(after.candidates.find(({ kind }) => kind === "list")!.id).not.toBe(before); // Left alone, the list would win.
    expect(placed()).toHaveLength(count); expect((v.view as unknown as { current: { review: Review } }).current.review.result.judgements.map(({ candidate }) => candidate.id)).toContain(before);
  });
  it("leaves the list when it is gone, and is a new passage when other words take its place", async () => {
    const { cache } = only(corrected), v = open({ "Notes/A.md": corrected }, { ...limited, cache }); await settle();
    await v.edit("Notes/A.md", corrected.replace("Alpha teh solitude .9", "Quite different words with solitude")); await settle();
    expect(v.words()).toEqual(["Bravo", "Charlie"]); await v.edit("Notes/A.md", "Charlie solitude .7"); await settle(); expect(v.words()).toEqual(["Charlie"]);
  });
});

describe("the reader's actions", () => {
  it("are all kept when they come faster than the note is written, even if the view closes", async () => {
    const v = open(notes); await settle();
    const release = v.holdWrites();
    v.press("Alpha", "remove").click(); v.press("Charlie", "remove").click(); v.press("Delta", "Move up").click();
    await settle();
    expect(v.words()).toEqual(["Delta", "Bravo"]);
    v.view.unload(); release(); await settle();
    const again = open({ ...notes, [QUERY]: v.note() }); await settle();
    expect(again.words()).toEqual(["Delta", "Bravo"]);
    expect(again.removed()).toHaveLength(2);
  });
  it("land on the passage they were aimed at, twice pressed before the screen follows", async () => {
    const v = open(notes); await settle();
    const down = v.press("Alpha", "Move down");
    down.click(); down.click(); await settle();
    expect(v.words()).toEqual(["Bravo", "Charlie", "Alpha", "Delta"]);
    const remove = v.press("Bravo", "remove");
    remove.click(); remove.click(); await settle();
    expect(v.words()).toEqual(["Charlie", "Alpha", "Delta"]);
  });
  it("survive a refresh that read the note before they were written", async () => {
    const v = open(notes); await settle();
    const release = v.holdWrites();
    v.press("Bravo", "remove").click();
    await v.refresh();
    expect(v.words()).toEqual(["Alpha", "Charlie", "Delta"]);
    release(); await settle();
    await v.refresh();
    expect(v.words()).toEqual(["Alpha", "Charlie", "Delta"]);
  });
  it("survive a refresh whose read of the note was overtaken by the write", async () => {
    const v = open(notes); await settle();
    const vault = v.host.app.vault as unknown as { read: (file: TFile) => Promise<string> }, read = vault.read;
    const release = v.holdWrites();
    v.press("Bravo", "remove").click(); await settle();
    vault.read = async file => { const text = await read(file); release(); await settle(); return text; };
    await v.refresh();
    expect(v.note()).toContain("query-review");
    expect(v.words()).toEqual(["Alpha", "Charlie", "Delta"]);
  });
  it("are taken back on screen, with a reason, when the note cannot be written", async () => {
    const v = open(notes); await settle();
    v.failWrites(new Error("Disk is full."));
    v.press("Bravo", "remove").click(); await settle();
    expect(v.words()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
    expect((Notice as unknown as { shown: string[] }).shown).toEqual([expect.stringContaining("Disk is full.")]);
    v.failWrites(); v.press("Bravo", "remove").click(); await settle();
    expect(v.words()).toEqual(["Alpha", "Charlie", "Delta"]);
  });
  it("include a passage below the minimum score, undo it, and leave its score alone", async () => {
    const v = open(notes); await settle();
    const below = v.el.querySelector<HTMLDetailsElement>(".qq-below")!;
    below.open = true; below.dispatchEvent(new Event("toggle")); await settle();
    const include = () => Array.from(below.querySelectorAll<HTMLElement>("button")).filter(button => button.textContent === "Include passage");
    expect(include()).toHaveLength(2);
    include().forEach(button => button.click()); await settle();
    expect(v.words()).toEqual(["Alpha", "Bravo", "Charlie", "Delta", "Foxtrot", "Echo"]);
    expect(v.press("Foxtrot", "undo").closest(".qq-result")!.textContent).toMatch(/Manually included.*0\.20/);
    v.press("Foxtrot", "undo").click(); await settle();
    expect(v.words()).toEqual(["Alpha", "Bravo", "Charlie", "Delta", "Echo"]);
    expect(include()).toHaveLength(1);
  });
  it("keep a placed passage when a new match would push it past the limit", async () => {
    const v = open(notes, { fence: `${FENCE}\nlimit: 3` }); await settle();
    expect(v.words()).toEqual(["Alpha", "Bravo", "Charlie"]);
    v.press("Charlie", "Move up").click(); await settle();
    v.contents.set("Notes/A.md", `Zulu solitude .95\n\n${v.contents.get("Notes/A.md")}`);
    await v.refresh();
    expect(v.words()).toEqual(["Alpha", "Charlie", "Bravo", "Zulu"]);
    v.button("Use automatic order")!.click(); await settle();
    expect(v.words()).toEqual(["Zulu", "Alpha", "Bravo"]);
  });
  it("still yield to a smaller limit", async () => {
    const v = open(notes); await settle();
    v.press("Delta", "Move up").click(); await settle();
    const smaller = open({ ...notes, [QUERY]: v.note() }, { fence: `${FENCE}\nlimit: 2` }); await settle();
    expect(smaller.words()).toEqual(["Alpha", "Bravo"]);
    smaller.contents.set("Notes/A.md", `Zulu solitude .95\n\n${smaller.contents.get("Notes/A.md")}`);
    await smaller.refresh();
    expect(smaller.words()).toEqual(["Alpha", "Bravo", "Zulu"]);
  });
  it("ask nothing of Jev", async () => {
    const v = open(notes); await settle();
    v.press("Alpha", "remove").click(); v.press("Delta", "Move up").click(); await settle();
    expect(net.wire).toEqual([]);
  });
  it("reach another view of the same note", async () => {
    const v = open(notes), other = v.mount(); await settle();
    v.press("Alpha", "remove").click(); await settle();
    await other.view.choicesChanged();
    expect(other.el.querySelectorAll(".qq-result")).toHaveLength(3);
  });
});

describe("a pointer that stays still", () => {
  /** Press what is under one spot, as a mouse does. Each slot of the list is one spot. */
  const pointer = (v: ReturnType<typeof open>, slot: number, action: string) => {
    const under = () => v.rows()[slot]?.querySelector<HTMLElement>(`[data-qq-action="${action}"]`) ?? null;
    Object.assign(document, { elementFromPoint: under });
    const at = { bubbles: true, clientX: 50, clientY: 50, detail: 1 };
    return async () => { under()?.dispatchEvent(new MouseEvent("pointerdown", at)); under()?.dispatchEvent(new MouseEvent("click", at)); await settle(); };
  };
  let now = 0;
  beforeEach(() => { now = 1000; vi.spyOn(performance, "now").mockImplementation(() => now); });
  afterEach(() => { delete (document as { elementFromPoint?: unknown }).elementFromPoint; });
  it("removes one passage with a double press, and the next with a deliberate one", async () => {
    const v = open(notes); await settle();
    const press = pointer(v, 1, "remove");
    await press(); now += 180; await press();
    expect(v.words()).toEqual(["Alpha", "Charlie", "Delta"]);
    now += 500; await press();
    expect(v.words()).toEqual(["Alpha", "Delta"]);
  });
  it("keeps moving the passage it started with", async () => {
    const v = open(notes); await settle();
    const press = pointer(v, 2, "Move up");
    await press(); now += 600; await press();
    expect(v.words()).toEqual(["Charlie", "Alpha", "Bravo", "Delta"]);
    now += 600; await press();
    expect(v.words()).toEqual(["Charlie", "Alpha", "Bravo", "Delta"]);
  });
  it("sees what was removed, where it was, with the way back", async () => {
    const v = open(notes); await settle();
    v.press("Bravo", "remove").click(); await settle();
    const strip = () => v.el.querySelector<HTMLElement>(".qq-undo");
    expect(strip()!.textContent).toContain("Removed: Bravo");
    expect(strip()!.previousElementSibling!.textContent).toContain("Alpha");
    await v.refresh();
    expect(strip()).not.toBeNull();
    const back = strip()!.querySelector("button")!; back.focus(); back.click(); await settle();
    expect(strip()).toBeNull();
    expect(v.words()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
    expect(document.activeElement).toBe(v.press("Bravo", "remove"));
  });
});

describe("an update that fails", () => {
  it("keeps the passages, says why, and offers to try again", async () => {
    const v = open(notes); await settle();
    const run = vi.spyOn(v.host.engine, "run").mockRejectedValue(new Error("Could not read a note."));
    await v.refresh();
    v.press("Bravo", "remove").click(); await settle();
    expect(v.words()).toEqual(["Alpha", "Charlie", "Delta"]);
    expect(v.el.querySelector(".qq-stale:not([hidden])")!.textContent).toContain("Not updated. Could not read a note.");
    run.mockRestore();
    v.button("Try again")!.click(); await settle();
    expect(v.el.querySelector(".qq-stale:not([hidden])")).toBeNull();
  });
  it("shows only the error when there was nothing yet", async () => {
    const v = open(notes); vi.spyOn(v.host.engine, "run").mockRejectedValue(new Error("Could not read a note.")); await settle();
    expect(v.rows()).toEqual([]);
    expect(v.el.textContent).toContain("Could not read a note.");
    expect(v.button("Try again")).toBeUndefined();
  });
});

it("changes nothing in a note that ends in an open code block, and says why", async () => {
  const text = `\`\`\`qq\n${FENCE}\n`, v = open({ ...notes, [QUERY]: text }); await settle();
  v.press("Alpha", "remove").click(); await settle();
  expect(v.words()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
  expect(v.note()).toBe(text);
  expect((Notice as unknown as { shown: string[] }).shown).toEqual([expect.stringContaining("not closed")]);
});

describe("focus", () => {
  const focused = () => { const el = document.activeElement as HTMLElement; return [el.closest(".qq-result, .qq-removed-passage")?.querySelector(".qq-source-content, .qq-excerpt")?.textContent?.split(" ")[0], el.dataset.qqAction]; };
  it("stays with a moving passage, at both ends too", async () => {
    const v = open(notes); await settle();
    v.press("Bravo", "Move up").focus();
    for (let press = 0; press < 3; press++) { (document.activeElement as HTMLElement).click(); await settle(); expect(focused()).toEqual(["Bravo", "Move up"]); }
    expect(v.words()[0]).toBe("Bravo");
    expect(document.activeElement!.getAttribute("aria-disabled")).toBe("true");
  });
  it("goes to the next passage on removal, then to the removed list, then back", async () => {
    const v = open(notes); await settle();
    v.press("Charlie", "remove").focus();
    for (const next of [["Delta", "remove"], ["Bravo", "remove"], ["Alpha", "remove"], ["Charlie", "put-back"]]) { (document.activeElement as HTMLElement).click(); await settle(); expect(focused()).toEqual(next); }
    expect(v.el.textContent).toContain("You removed every passage.");
    expect(v.button("Save passages")).toBeUndefined();
    for (const next of ["Delta", "Bravo", "Alpha"]) { (document.activeElement as HTMLElement).click(); await settle(); expect(focused()).toEqual([next, "put-back"]); }
    (document.activeElement as HTMLElement).click(); await settle();
    expect(focused()).toEqual(["Alpha", "remove"]);
    expect(v.words()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
  });
  it("and open nearby text survive a refresh that changes other passages", async () => {
    const v = open(notes); await settle();
    v.press("Charlie", "nearby").click(); v.press("Charlie", "Move up").focus(); await settle();
    const control = document.activeElement;
    v.contents.set("Notes/A.md", "Zulu solitude .95\n\n" + v.contents.get("Notes/A.md")!.replace("Alpha", "Alpine"));
    const refreshing = v.refresh();
    expect(v.rows()).toHaveLength(4);
    await refreshing;
    expect(v.words()[0]).toBe("Zulu");
    expect(document.activeElement).toBe(control);
    expect(v.press("Charlie", "nearby").textContent).toBe("Hide nearby text");
  });
});

it("offers a retry only for the passages the save was started with", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  try {
    const v = open(notes); await settle();
    const cache = v.host.app.metadataCache as unknown as { getFileCache: unknown }, indexed = cache.getFileCache;
    cache.getFileCache = () => ({ blocks: {} });
    v.button("Save passages")!.click(); await settle();
    vi.advanceTimersByTime(16_000); await settle();
    await v.refresh();
    expect(v.button("Retry save")).toBeDefined();
    v.press("Bravo", "remove").click(); await settle();
    expect(v.button("Retry save")).toBeUndefined();
    cache.getFileCache = indexed;
    v.button("Save passages")!.click(); await settle();
    expect(v.created[0].match(/!\[\[/g)).toHaveLength(3);
  } finally { vi.useRealTimers(); }
});
