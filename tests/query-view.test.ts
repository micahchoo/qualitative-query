// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Notice, TFile, type App } from "obsidian";
import { QueryView, type QueryViewHost } from "../src/query-view";
import { parseMarkdown } from "../src/markdown";
import { DEFAULT_SETTINGS } from "../src/settings";
import type { JevRanker } from "../src/jev";
import { engine } from "./helpers";
import { installObsidianDom } from "./dom";

installObsidianDom();
const QUERY = "Queries/Solitude.md";
const makeFile = (path: string): TFile => new (TFile as unknown as new (path: string) => TFile)(path);
const FENCE = "question: What is solitude?\nmode: generic\nthreshold: 0.5";
const settle = async () => { for (let turn = 0; turn < 40; turn++) await new Promise(resolve => setTimeout(resolve)); };

/** A vault, a stand-in for Jev that scores a passage by the number it ends with, and one open question. */
function open(notes: Record<string, string>, { jev = true, fence = FENCE } = {}) {
  const contents = new Map(Object.entries({ [QUERY]: "# Solitude\n", ...notes }));
  const files = new Map([...contents.keys()].map(path => [path, makeFile(path)]));
  let hold: Promise<void> | undefined, fault: Error | undefined;
  const process = async (file: TFile, update: (text: string) => string) => {
    await hold;
    if (fault) throw fault;
    contents.set(file.path, update(contents.get(file.path)!));
  };
  const read = async (file: TFile) => contents.get(file.path)!;
  const created: string[] = [];
  const app = {
    vault: { getAbstractFileByPath: (path: string) => files.get(path) ?? (path === "Baked queries" ? {} : null), read, cachedRead: read, process,
      create: async (path: string, text: string) => { created.push(text); contents.set(path, text); const file = makeFile(path); files.set(path, file); return file; } },
    metadataCache: { getFileCache: (file: TFile) => ({ blocks: Object.fromEntries([...contents.get(file.path)!.matchAll(/\^(\S+)$/gm)].map(match => [match[1], {}])) }), on: () => ({}), offref() {} },
    fileManager: { generateMarkdownLink: (file: TFile, _from: string, id: string) => `[[${file.path}${id}]]` },
    workspace: { getLeaf: () => ({ openFile: async () => {} }) },
  } as unknown as App;
  const ranked = vi.fn(async (_question: string, passage: string) => ({ answers: { relevant: { noul: Number(/0?\.\d+/.exec(passage)?.[0] ?? 0) } } }));
  const client = jev ? { rank: ranked } as unknown as JevRanker : null;
  const parsed = new Map<string, { text: string; blocks: ReturnType<typeof parseMarkdown> }>();
  const blocksForPath = (path: string) => {
    const text = contents.get(path) ?? "";
    if (parsed.get(path)?.text !== text) parsed.set(path, { text, blocks: parseMarkdown(path, text) });
    return parsed.get(path)!.blocks;
  };
  const sources = () => [...contents.keys()].filter(path => path.startsWith("Notes/")).flatMap(blocksForPath);
  const host: QueryViewHost = {
    app, settings: { ...DEFAULT_SETTINGS }, client, indexError: "", clientError: "", stopped: false, views: new Set(), autoViews: new Map(),
    index: { whenReady: async () => {}, blocksForPath, get blocks() { return sources(); } } as unknown as QueryViewHost["index"],
    engine: engine(client, sources),
    writeChoices: (file, update) => process(file, update),
  };
  const mount = () => { const el = document.body.appendChild(document.createElement("div")); const view = new QueryView(host, el, QUERY, fence); view.load(); return { view, el }; };
  const { view, el } = mount();
  const rows = () => Array.from(el.querySelectorAll<HTMLElement>(".qq-result")).filter(row => !row.closest(".qq-below"));
  const press = (passage: string, action: string) => rows().find(row => row.textContent!.includes(passage))!.querySelector<HTMLElement>(`[data-qq-action="${action}"]`)!;
  const button = (text: string) => Array.from(el.querySelectorAll<HTMLElement>("button")).find(value => value.textContent === text && !value.closest("[hidden]"));
  return {
    view, el, host, contents, created, ranked, mount, rows, press, button,
    words: () => rows().map(row => row.querySelector(".qq-source-content")!.textContent!.replace(/ solitude.*/, "")),
    removed: () => Array.from(el.querySelectorAll(".qq-removed:not([hidden]) .qq-removed-passage")).map(row => row.textContent!),
    note: () => contents.get(QUERY)!,
    holdWrites: () => { let release!: () => void; hold = new Promise(resolve => { release = resolve; }); return () => { hold = undefined; release(); }; },
    failWrites: (error?: Error) => { fault = error; },
    refresh: async () => { view.invalidate(); await view.refresh(); },
  };
}
const notes = { "Notes/A.md": "Alpha solitude .9\n\nBravo solitude .8\n\nCharlie solitude .7", "Notes/B.md": "Delta solitude .6\n\nEcho solitude .1\n\nFoxtrot solitude .2" };
beforeEach(() => { document.body.replaceChildren(); (Notice as unknown as { shown: string[] }).shown = []; });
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
    const asked = v.ranked.mock.calls.length;
    v.press("Alpha", "remove").click(); v.press("Delta", "Move up").click(); await settle();
    expect(v.ranked).toHaveBeenCalledTimes(asked);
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
    v.host.indexError = "Could not read a note.";
    await v.refresh();
    v.press("Bravo", "remove").click(); await settle();
    expect(v.words()).toEqual(["Alpha", "Charlie", "Delta"]);
    expect(v.el.querySelector(".qq-stale:not([hidden])")!.textContent).toContain("Not updated. Could not read a note.");
    v.host.indexError = "";
    v.button("Try again")!.click(); await settle();
    expect(v.el.querySelector(".qq-stale:not([hidden])")).toBeNull();
  });
  it("shows only the error when there was nothing yet", async () => {
    const v = open(notes); v.host.indexError = "Could not read a note."; await settle();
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
