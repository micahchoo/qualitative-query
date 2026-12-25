// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Checks, holdsBlock } from "../src/check";
import { FENCE, open as openQuestion, QUERY, settle } from "./open-question";
import { held, jev, long, names, open, store, vault } from "./sending";
import { allGoes } from "./helpers";
import { clearNet, net } from "./wire";

beforeEach(() => { document.body.replaceChildren(); clearNet(); });
afterEach(() => { vi.restoreAllMocks(); });
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
/** Long enough for the list to follow the answers, and for the button to take a press again. */
const calm = async () => { await wait(560); await settle(); };
const many = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`Notes/N${i}.md`, `Word${i} solitude .8`]));
const check = async (v: ReturnType<typeof open>, n?: number) => { if (n !== undefined) v.type(String(n)); v.act("send"); await long(); };

describe("the offer", () => {
  it("stands beside local matches, says exactly what would go, and sends nothing", async () => {
    const v = open(); await calm();
    expect(net.wire).toEqual([]); expect(v.words()).toHaveLength(10); expect(v.send()!.open).toBe(true);
    expect(v.says()).toMatch(/^10 passages not judged by Jev/);
    expect(v.says()).toContain(`10 passages from 2 notes, ${Object.values(vault).join("\n\n").split("\n\n").join("").length} characters of your text`); expect(v.says()).toContain("at most 2 more times");
    const [, total, requests] = /([\d,]+) characters in (\d+) requests/.exec(v.says())!;
    await check(v); expect(net.bodies).toHaveLength(Number(requests));
    expect(net.bodies.reduce((sum, body) => sum + JSON.stringify(body).length, 0)).toBe(Number(total.replaceAll(",", "")));
  });
  it("lets the reader lower the number: the best matches go, the others wait", async () => {
    const v = open(); await calm();
    v.type("4"); expect(v.says()).toContain("The other 6 passages stay unjudged");
    const best = v.words().slice(0, 4).sort(); v.button("Check 4 passages")!.click(); await long();
    expect(net.wire.map(text => text.split(" ")[0]).sort()).toEqual(best);
    await calm(); expect(v.judged()).toBe(4); expect(v.words()).toHaveLength(10);
    expect(v.send()!.open).toBe(false); expect(v.says()).toMatch(/^6 passages not judged by Jev · Check more/);
  });
  it.each(["", "0", "-3", "1.5", "many"])("does not send for the number “%s”", async value => {
    const v = open(); await calm(); await check(v); clearNet();
    const w = open(); await calm(); w.type(value); w.act("send"); await long(); expect(net.wire).toEqual([]);
  });
  it("keeps a number half typed when a note changes, and does not take a press just then", async () => {
    const v = open(); await calm(); v.type("7"); await v.edit("Notes/C.md", "Kilo solitude .5"); await settle();
    expect(v.input().value).toBe("7"); expect(v.says()).toContain("11 passages not judged");
    v.act("send"); await long(); expect(net.wire).toEqual([]); expect(v.says()).toContain("The offer changed just now");
    await calm(); v.act("send"); await long(); expect(net.wire).toHaveLength(7);
  });
  it("is not there when every passage has a score", async () => {
    const v = open(); await calm(); await check(v); await calm();
    expect(v.judged()).toBe(10); expect(v.send()).toBeNull(); expect(v.progress()).toBe("");
    v.view.unload(); const again = open(vault, { cache: v.cache }); await calm(); expect(again.judged()).toBe(10); expect(again.send()).toBeNull();
  });
  it("opens by itself only when Jev has judged nothing", async () => {
    const v = open(); await calm(); await check(v, 4); v.view.unload();
    const again = open(vault, { cache: v.cache }); await calm(); expect(again.send()!.open).toBe(false); expect(again.says()).toMatch(/^6 passages not judged by Jev · Check more/);
  });
  it("tells that saved scores could not be read", async () => {
    const cache = store(); vi.spyOn(cache, "getMany").mockRejectedValue(new (await import("../src/score-cache")).ScoresUnreadable(new Map(), new Error("closed")));
    const v = open(vault, { cache }); await calm(); expect(v.says()).toContain("Saved scores could not be read");
  });
});

describe("nothing but a press sends", () => {
  const events: Array<[string, (v: ReturnType<typeof open>) => unknown]> = [
    ["opening again", v => v.refresh()], ["a changed note", v => v.edit("Notes/A.md", `New solitude .5\n\n${v.contents.get("Notes/A.md")}`)], ["a new note", v => v.edit("Notes/C.md", "Kilo solitude .5")],
    ["a second pane", v => v.mount()], ["other Jev settings", v => { v.checks.use(jev(5, "jev-1.14.0")); return v.refresh(); }], ["saving", v => v.button("Save passages")!.click()],
    ["Keep, move and remove", v => { v.press(v.words()[0], "remove").click(); v.press(v.words()[2], "Move up").click(); }],
  ];
  it.each(events)("not %s, before or after a check", async (_name, act) => {
    const v = open(); await calm(); await act(v); await calm(); expect(net.wire).toEqual([]);
    await calm(); if (_name === "other Jev settings") v.checks.use(jev()); await v.refresh(); await calm();
    await check(v, 4); await calm(); const sent = net.wire.length; expect(sent).toBe(4);
    await act(v); await calm(); expect(net.wire).toHaveLength(sent);
  });
  it("not a restart", async () => {
    const v = open(); await calm(); await check(v, 4); v.view.unload(); v.checks.use(null);
    const again = open({ ...vault, "Notes/C.md": "Kilo solitude .5" }, { cache: v.cache }); await calm(); expect(net.wire).toHaveLength(4); expect(again.says()).toContain("7 passages not judged");
  });
  it("not a question that is typed, letter by letter", async () => {
    const text = "question: What is solitude?\nmode: generic\nlimit: 5";
    for (let i = 12; i <= text.length; i++) { const v = open(vault, { fence: text.slice(0, i) }); await settle(); if (i % 5) v.view.unload(); }
    await calm(); expect(net.wire).toEqual([]);
  });
});

describe("a press", () => {
  it("is one check, also when it comes twice, or in two panes at once", async () => {
    const v = open(), other = v.mount(); await calm();
    const second = other.el.querySelector<HTMLElement>('[data-qq-action="send"]')!;
    v.act("send"); v.act("send"); second.click(); await long(); expect(net.wire).toHaveLength(10); expect(new Set(net.wire).size).toBe(10);
    await calm(); for (const el of [v.el, other.el]) expect(el.textContent!.match(/Jev score/g)).toHaveLength(10);
  });
  it("shows a check at once in every pane, with Stop and without an offer", async () => {
    const jevs = held(), v = open(), other = v.mount(); await calm(); v.act("send"); await settle();
    for (const el of [v.el, other.el]) { expect(el.querySelector(".qq-send:not([hidden])")).toBeNull(); expect(el.querySelector(".qq-progress:not([hidden])")!.textContent).toMatch(/^StopJev is checking passages: 0\/10/); }
    await jevs.answer(); expect(v.progress()).toBe("");
  });
  it("sends what was on screen, though the reader edits other notes meanwhile", async () => {
    const jevs = held(), v = open(many(80)); await calm(); v.act("send"); await settle(); expect(net.wire).toHaveLength(18); // Six requests of three.
    await v.edit("Notes/New.md", "Later solitude .9"); while (jevs.waiting.length) await jevs.answer(); await calm();
    expect(net.wire).toHaveLength(80); expect(net.wire.join()).not.toContain("Later"); expect(v.says()).toContain("1 passage not judged");
  });
  it("leaves out a passage that changed before its request, and offers it again", async () => {
    const jevs = held(), v = open(many(80)); await calm(); v.act("send"); await settle();
    const waiting = Object.keys(many(80)).find(path => !net.wire.includes(v.contents.get(path)!))!;
    await v.edit(waiting, "SECRET solitude .8"); while (jevs.waiting.length) { await jevs.answer(); await settle(); } await calm();
    expect(net.wire).toHaveLength(79); expect(net.wire.join()).not.toContain("SECRET");
    expect(v.says()).toContain("1 passage not judged"); expect(v.ended()).toBe("1 passage changed after you saw it, so it was not sent.");
  });
  it("leaves out what was deleted in an open editor and is not saved yet", async () => {
    const jevs = held(), v = open(many(80)); await calm(); v.act("send"); await settle();
    const waiting = Object.keys(many(80)).find(path => !net.wire.includes(v.contents.get(path)!))!, words = v.contents.get(waiting)!;
    v.unsaved.set(waiting, ""); v.checks.revision++; while (jevs.waiting.length) { await jevs.answer(); await settle(); } await calm();
    expect(net.wire).toHaveLength(79); expect(net.wire).not.toContain(words); expect(v.ended()).toContain("1 passage changed after you saw it");
  });
  it("gives its turns to another question at once when it ends", async () => {
    let asks = 0; const checks = new Checks({ ...allGoes, asked: async () => { asks++; return [{ question: "b", asker: "Q.md" }]; }, context: async () => "", save: async () => {}, note: async path => [`${path} solitude .8`] }, () => {}); checks.use(jev(1));
    const offer = (question: string, count: number) => ({ question, asked: { question, criteria: { mode: "generic" as const }, contextPaths: [] }, context: "", model: "jev-1.13.0", batchSize: 1, passages: Array.from({ length: count }, (_, i) => ({ key: question + i, path: question + i, text: `${question}${i} solitude .8` })) });
    checks.start(offer("a", 1000), 1000); await settle(); checks.stop("a"); checks.start(offer("b", 1), 1); await wait(450); await settle();
    expect(net.wire).toEqual(["b0 solitude .8"]); expect(asks).toBeLessThan(20);
  });
  it("looks again when a note changes while it reads another", async () => {
    const notes: Record<string, string> = { "a.md": "Alpha solitude .9", "b.md": "Bravo solitude .8" }; let once = true;
    const checks: Checks = new Checks({ ...allGoes, asked: async () => [{ question: "q", asker: "Q.md" }], context: async () => "", save: async () => {}, note: async path => {
      const text = notes[path];
      if (path === "b.md" && once) { once = false; notes["a.md"] = "SECRET solitude .9"; checks.revision++; }
      return [text];
    } }, () => {});
    checks.use(jev());
    const passages = Object.entries(notes).map(([path, text]) => ({ key: path, path, text }));
    expect(checks.start({ question: "q", asked: { question: "q", criteria: { mode: "generic" }, contextPaths: [] }, context: "", model: "jev-1.13.0", batchSize: 3, passages }, 2)).toBe(true);
    await settle(); expect(net.wire).toEqual(["Bravo solitude .8"]);
  });
  it.each([
    ["a context note changes", (v: ReturnType<typeof open>) => v.edit("Ctx/C.md", "PRIVATE"), "A context note changed."],
    ["a context note is edited and not saved yet", (v: ReturnType<typeof open>) => { v.unsaved.set("Ctx/C.md", "Back."); v.checks.revision++; }, "A context note changed."],
    ["the question is edited and not saved yet", (v: ReturnType<typeof open>) => { v.unsaved.set(QUERY, "# Solitude\n\n```qq\nquestion: Another?\n```\n"); v.checks.revision++; }, "The question changed or was closed."],
    ["the question changes in its note", (v: ReturnType<typeof open>) => v.edit(QUERY, "# Solitude\n\n```qq\nquestion: Another?\n```\n"), "The question changed or was closed."],
    ["the Jev settings change", (v: ReturnType<typeof open>) => { v.checks.use(jev(3, "jev-1.14.0")); }, "The Jev settings changed."],
    ["the reader stops it", (v: ReturnType<typeof open>) => v.act("stop"), "You stopped the check."],
  ])("ends when %s: nothing more goes, and the answers under way are used", async (_name, act, reason) => {
    const jevs = held(), fence = `${FENCE}\ncontext: [[Ctx/C.md]]\nlimit: 100`;
    const v = open({ ...many(80), "Ctx/C.md": "Background.", [QUERY]: `# Solitude\n\n\`\`\`qq\n${fence}\n\`\`\`\n` }, { fence }); await calm();
    v.act("send"); await settle(); expect(net.wire).toHaveLength(18);
    await act(v); await jevs.answer(); await calm(); await calm();
    expect(net.wire).toHaveLength(18); expect(net.wire.join()).not.toContain("PRIVATE"); expect(v.ended()).toContain(reason); expect(v.checks.answers.size).toBe(18);
  }, 15_000);
  it("ends when its last view closes, and goes on when Obsidian only draws the block again", async () => {
    const jevs = held(), v = open(many(80)); await calm(); v.act("send"); await settle();
    v.view.unload(); const again = v.mount(); await jevs.answer(); await calm(); while (jevs.waiting.length) await jevs.answer(); expect(net.wire).toHaveLength(80);
    await calm(); await v.edit("Notes/Z.md", Array.from({ length: 80 }, (_, i) => `Zed${i} solitude .8`).join("\n\n")); again.view.invalidate(); await again.view.refresh(); await calm();
    again.el.querySelector<HTMLElement>('[data-qq-action="send"]')!.click(); await settle(); const sent = net.wire.length; expect(sent).toBeGreaterThan(80);
    again.view.unload(); await jevs.answer(); await calm(); await calm(); expect(net.wire).toHaveLength(sent);
  }, 15_000);
  it("is refused when the settings are not those on the screen", async () => {
    const v = open(); await calm(); v.checks.use(jev(3, "jev-1.14.0")); v.act("send"); await long(); expect(net.wire).toEqual([]); expect(v.says()).toContain("Nothing was sent.");
  });
  it("sends nothing while the device is offline", async () => {
    const v = open(); await calm(); vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false); v.act("send"); await calm();
    expect(net.wire).toEqual([]); expect(v.ended()).toContain("This device is offline."); expect(v.says()).toContain("10 passages not judged");
  });
});

describe("errors", () => {
  it.each([500, 401, 422, 408])("ends at %i: no request goes again, and the reason stays", async status => {
    net.answer = () => status; const v = open(many(80)); await calm(); await check(v); await calm(); expect(net.wire).toHaveLength(18);
    await v.refresh(); await v.edit("Notes/C.md", "Kilo solitude .5"); await calm();
    expect(net.wire).toHaveLength(18); expect(v.ended()).toContain(`(${status})`); expect(v.words()).toHaveLength(20); expect(v.says()).toContain("81 passages not judged");
  });
  it("names what Jev refused, and lets the others go on the next press", async () => {
    const bad = "Echo solitude .91"; net.answer = texts => texts.includes(bad) ? 422 : 200;
    const v = open(), named = () => Array.from(v.el.querySelectorAll("ul.qq-send-note:not([hidden]) li")).map(li => li.textContent); await calm(); await check(v); await calm();
    expect(v.ended()).toContain("(422)"); expect(v.ended()).toContain("Jev refused the passages below."); expect(named()).toHaveLength(3); expect(named()).toContain("Notes/A.md: “Echo solitude .91”");
    expect(v.judged()).toBe(7); await calm(); v.send()!.open = true; expect(v.says()).toContain("Jev refused 3 of these before: they go last, each in a request of its own."); expect(v.says()).toMatch(/in 3 requests/);
    const [, total] = /([\d,]+) characters in 3 requests/.exec(v.says())!; net.bodies = []; await check(v); await calm();
    expect(net.bodies.reduce((sum, body) => sum + JSON.stringify(body).length, 0)).toBe(Number(total.replaceAll(",", ""))); expect(v.judged()).toBe(9); expect(named()).toEqual(["Notes/A.md: “Echo solitude .91”"]);
    v.type("1"); await v.edit("Notes/C.md", "Kilo solitude .5"); await calm(); expect(v.says()).toContain("2 passages not judged"); net.wire = []; await check(v, 1); expect(net.wire).toEqual(["Kilo solitude .5"]);
  });
  it("does not blame the passages when Jev refuses every request", async () => {
    net.answer = () => 500; const v = open(); await calm(); await check(v); await calm();
    expect(v.ended()).not.toContain("refused the passages"); v.send()!.open = true; expect(v.says()).not.toContain("refused"); expect(v.says()).toMatch(/in 4 requests/);
  });
  it("tries a busy Jev at most two more times, then ends", async () => {
    net.answer = () => 429; const v = open(); await calm(); await check(v, 3); await calm();
    expect(net.bodies).toHaveLength(3); expect(v.ended()).toMatch(/\(429\).*2 requests went again/); await calm(); expect(net.bodies).toHaveLength(3);
  });
  it("uses the answer to a second try", async () => {
    let calls = 0; net.answer = () => ++calls === 1 ? 529 : 200; const v = open(); await calm(); await check(v, 3); await calm(); expect(v.judged()).toBe(3); expect(v.ended()).toBe("");
  });
  it("looks at the notes again before a second try", async () => {
    const jevs = held(), v = open(); await calm(); await v.edit("Notes/A.md", "Alpha solitude .9\n\nBravo solitude .8"); await calm(); v.type("2"); v.act("send"); await settle(); expect(net.bodies).toHaveLength(1);
    v.contents.set("Notes/A.md", "Alpha solitude .9\n\nSECRET solitude .8"); v.checks.revision++; await jevs.answer(429); await long();
    expect(net.wire).toHaveLength(3); expect(net.wire[2]).toBe("Alpha solitude .9"); await jevs.answer();
  });
  it("does not try again after a stop", async () => {
    const jevs = held(), v = open(); await calm(); v.type("3"); v.act("send"); await settle(); v.act("stop"); await jevs.answer(429); await calm(); expect(net.bodies).toHaveLength(1);
  });
});

describe("the screen", () => {
  it("says after Stop what is on its way, does not offer it, and shows it when it comes", async () => {
    const jevs = held(), v = open(many(80)); await calm(); v.act("send"); await settle();
    v.button("Stop")!.click(); await calm();
    expect(v.button("Stop")).toBeUndefined(); expect(v.progress()).toContain("Jev has 18 passages"); expect(v.ended()).toContain("18 passages were already on the way"); v.send()!.open = true; expect(v.input().value).toBe("62");
    await jevs.answer(); await calm(); expect(v.judged()).toBe(18); expect(net.wire).toHaveLength(18); expect(v.progress()).toBe("");
  });
  it("ignores a pointer on the sending button just after the button moved", async () => {
    const v = open(); await calm(); const button = v.el.querySelector<HTMLElement>('[data-qq-action="send"]')!; let top = 100;
    button.getBoundingClientRect = () => ({ left: 10, top } as DOMRect); await wait(700);
    const press = () => button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, clientX: 20, clientY: top + 5 }));
    top = 160; press(); await long(); expect(net.wire).toEqual([]); expect(v.says()).toContain("The button moved just now");
    await wait(600); press(); await long(); expect(net.wire).toHaveLength(10);
  });
  it("takes the third press on a button that does not stop moving, but not a triple click", async () => {
    const v = open(); await calm(); const button = v.el.querySelector<HTMLElement>('[data-qq-action="send"]')!; let top = 100;
    button.getBoundingClientRect = () => ({ left: 10, top } as DOMRect); await wait(700);
    const press = async () => { top = top === 100 ? 112 : 100; button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, clientX: 20, clientY: top })); await settle(); };
    await press(); await press(); await press(); await press(); await long(); expect(net.wire).toEqual([]); expect(v.says()).toContain("The button moved just now");
    await wait(450); await press(); expect(net.wire).toEqual([]); expect(v.says()).toContain("Press it once more, or press Enter.");
    await wait(450); await press(); await long(); expect(net.wire).toHaveLength(10);
  });
  it("does not take the repeat of a held key as a press", async () => {
    const v = open(); await calm(); const button = v.el.querySelector<HTMLElement>('[data-qq-action="send"]')!;
    const key = (repeat: boolean) => { const event = new KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true, cancelable: true }); button.dispatchEvent(event); return event.defaultPrevented; };
    expect(key(false)).toBe(false); expect(key(true)).toBe(true);
  });
  it.each([[200, "The check is done. Jev judged 3 passages."], [401, "Jev authentication failed (401). Check the TypeSafe API key in settings. Nothing more is sent."]])("says the end of a check to a screen reader (%i)", async (status, said) => {
    const jevs = held(), v = open(), live = () => v.el.querySelector(".qq-live")!.textContent; await calm(); v.type("3"); v.act("send"); await settle();
    expect(live()).toBe("Jev is checking 3 passages."); await jevs.answer(status); expect(live()).toBe(said);
  });
  it("does not move Stop on the screen when answers change what is under it", async () => {
    const jevs = held(), v = open(many(40)); await calm();
    const page = v.el.parentElement!; let scrolled = 200, shift = 0;
    page.style.overflowY = "auto"; Object.defineProperty(page, "scrollTop", { get: () => scrolled, set: (value: number) => { scrolled = value; }, configurable: true });
    const box = (top: number, height: number) => ({ left: 0, right: 100, top, bottom: top + height, height, width: 100 }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this === page) return box(0, 800);
      if (this.dataset.qqAction === "stop") return box(300 - scrolled, 30);
      return this.dataset.qqRow ? box(500 + shift - scrolled, 40) : box(0, 0);
    });
    try {
      v.act("send"); await settle(); scrolled = 200;
      const facts = v.el.querySelector<HTMLElement>(".qq-details summary")!, set = facts.setText.bind(facts);
      facts.setText = text => { shift = 39; set(text); }; // The line above the passages wraps.
      await jevs.answer(); await calm(); expect(v.button("Stop")).toBeTruthy(); expect(shift).toBe(39); expect(scrolled).toBe(200);
    } finally { page.style.overflowY = ""; delete (page as any).scrollTop; v.act("stop"); }
  });
  it("takes no press where Stop was, just after the check ended by itself", async () => {
    const jevs = held(), v = open(); await calm(); v.type("3"); v.act("send"); await settle();
    vi.spyOn(v.el.querySelector<HTMLElement>('[data-qq-action="stop"]')!, "getBoundingClientRect").mockReturnValue({ left: 10, right: 60, top: 20, bottom: 50 } as DOMRect);
    await jevs.answer(); expect(v.progress()).toBe("");
    const save = () => v.button("Save passages")!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, clientX: 30, clientY: 30 }));
    save(); await long(); expect(v.created).toHaveLength(0);
    await wait(650); save(); await long(); expect(v.created).toHaveLength(1);
  });
  it("leaves focus in the view after a press, not on a passage that a second Enter would remove", async () => {
    const v = open(); await calm(); v.el.querySelector<HTMLElement>('[data-qq-action="send"]')!.focus(); v.act("send"); await long(); expect(document.activeElement).toBe(v.el);
  });
  it("sends once for Enter in the number field, also when it is held", async () => {
    const v = open(); await calm(); v.type("3"); for (const repeat of [false, true, true]) v.input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true })); await long(); expect(net.wire).toHaveLength(3);
  });
  it("never shows less after a small check than before it", async () => {
    const v = open({ "Notes/A.md": names.map((name, i) => `${name} solitude .${i ? 80 + i : 10}`).join("\n\n") }, { fence: `${FENCE}\nlimit: 8` }); await calm();
    expect(v.words()).toHaveLength(8); await check(v, 1); await calm(); expect(v.words()).toHaveLength(8); expect(v.el.textContent).toContain("Local match · not judged");
  });
  it("keeps a removal that is made during a check", async () => {
    const jevs = held(), v = open(); await calm(); v.act("send"); await settle(); v.press("Alpha", "remove").click(); await settle(); await jevs.answer(); await calm();
    expect(net.wire).toHaveLength(10); expect(v.removed()).toEqual([expect.stringContaining("Alpha")]); expect(v.judged()).toBe(9);
  });
  it("needs no new check after Save gave the passages IDs", async () => {
    const v = open(); await calm(); await check(v); await calm(); v.button("Save passages")!.click(); await long(); await v.refresh(); await calm();
    expect(v.contents.get("Notes/A.md")).toContain("^qq-"); expect(v.judged()).toBe(10); expect(v.send()).toBeNull();
  });
  it("says in the saved note what Jev did not judge", async () => {
    const v = open(); await calm(); await check(v, 4); await calm(); v.button("Save passages")!.click(); await long();
    expect(v.created[0]).toContain("When this was saved, Jev had not judged 6 of the 10 matches for this question. 6 of them are below, marked “Not judged by Jev”.");
    expect(v.created[0].match(/Not judged by Jev:\n\n!\[\[/g)).toHaveLength(6); expect(v.el.textContent).toContain("Saved. The note says that 6 matches were not judged by Jev.");
  });
  it("answers from the notes that can be read, and names the one that cannot", async () => {
    const v = open(); (v.host.index as { unreadable: string[] }).unreadable = ["Notes/Locked.md"]; await calm();
    expect(v.words()).toHaveLength(10); expect(v.el.querySelector(".qq-unreadable:not([hidden])")!.textContent).toContain("this note could not be read: Notes/Locked.md");
  });
});

it.each([
  ["```qq\nWhat?\n```", "What?", true], ["> ```qq\n> What?\n> ```", "What?", true], ["~~~qualitative-query\r\nWhat?\r\nlimit: 3\r\n~~~", "What?\nlimit: 3", true], ["```qq\n```", "", true], ["text\n```qq\nWhat?", "What?", true],
  ["```qq\nWhat? Really\n```", "What?", false], ["```qq\nWhat?\nlimit: 3\n```", "What?", false], ["What?", "What?", false], ["```js\nWhat?\n```", "What?", false],
])("knows whether %j holds the block %j", (note, source, held) => { expect(holdsBlock(note, source)).toBe(held); });
