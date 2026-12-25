// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { open, settle } from "./open-question";
import { onePress } from "../src/one-press";
import { QueryBuilder } from "../src/builder";
import { SettingsTab } from "../src/settings";
import type QualitativeQueryPlugin from "../src/main";
import { clearNet, net } from "./wire";

const notes = { "Notes/A.md": "Alpha solitude .9\n\nBravo solitude .8\n\nCharlie solitude .7", "Notes/B.md": "Delta solitude .6\n\nEcho solitude .1\n\nFoxtrot solitude .2" };
let now = 0;
/** Later than anything an earlier test did: a hand is remembered for its window. */
beforeEach(() => { document.body.replaceChildren(); clearNet(); now += 100_000; vi.spyOn(performance, "now").mockImplementation(() => now); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** A click as a mouse makes it. `detail`: how many the system counted. False when it was taken away. */
const click = (el: Element, { x = 50, y = 50, detail = 1 } = {}) => {
  const at = { bubbles: true, cancelable: true, clientX: x, clientY: y, detail };
  el.dispatchEvent(new MouseEvent("pointerdown", at)); el.dispatchEvent(new MouseEvent("mousedown", at));
  return el.dispatchEvent(new MouseEvent("click", at));
};
const key = (el: Element, name: string, { repeat = false, type = "keydown" } = {}) => el.dispatchEvent(new KeyboardEvent(type, { key: name, repeat, bubbles: true, cancelable: true }));
const named = (v: ReturnType<typeof open>, passage: string) => v.rows().find(row => row.textContent!.includes(passage))!.querySelector("a")!;
/** Somewhere else in the window: the note that a press opened. */
const elsewhere = (tag: string) => document.body.appendChild(document.createElement(tag));

describe("a double click", () => {
  it("on Remove takes one passage, also when nothing told the list that the next one came under the pointer", async () => {
    const v = open(notes); await settle();
    // 0.8.0 asked what was under the pointer before the last scroll, and was told: nothing.
    Object.assign(document, { elementFromPoint: () => null });
    click(v.press("Bravo", "remove")); await settle(); now += 90; click(v.press("Charlie", "remove")); await settle();
    expect(v.words()).toEqual(["Alpha", "Charlie", "Delta"]);
    now += 600; click(v.press("Charlie", "remove")); await settle();
    expect(v.words()).toEqual(["Alpha", "Delta"]);
    delete (document as { elementFromPoint?: unknown }).elementFromPoint;
  });
  it("is what the system calls one, however slow", async () => {
    const v = open(notes); await settle();
    click(v.press("Bravo", "remove")); await settle(); now += 700; click(v.press("Charlie", "remove"), { detail: 2 }); await settle();
    expect(v.words()).toEqual(["Alpha", "Charlie", "Delta"]);
  });
  it("on an arrow moves a passage once, and quick clicks go on slowly", async () => {
    const v = open(notes); await settle();
    const press = async () => { click(v.press("Delta", "Move up")); await settle(); };
    await press(); now += 120; await press(); expect(v.words()).toEqual(["Alpha", "Bravo", "Delta", "Charlie"]);
    now += 200; await press(); now += 200; await press(); expect(v.words()).toEqual(["Alpha", "Delta", "Bravo", "Charlie"]);
  });
  it("on the name of a note does nothing to the note that opened", async () => {
    const v = open(notes); await settle();
    const task = elsewhere("input") as HTMLInputElement; task.type = "checkbox";
    click(named(v, "Alpha")); now += 90; expect(click(task)).toBe(false); expect(task.checked).toBe(false);
    now += 600; expect(click(task)).toBe(true); expect(task.checked).toBe(true);
  });
  it("in two places is two presses", async () => {
    const v = open(notes); await settle();
    click(v.press("Alpha", "remove"), { y: 50 }); now += 90; click(v.press("Delta", "remove"), { y: 300 }); await settle();
    expect(v.words()).toEqual(["Bravo", "Charlie"]);
  });
  it("on Check sends each passage once, and on a fold leaves it as the first click did", async () => {
    const v = open(notes, { cache: { get: async () => undefined, set: async () => {}, getMany: async () => new Map() } as never }); await settle();
    const fold = v.el.querySelector<HTMLElement>(".qq-details > summary")!;
    expect(click(fold)).toBe(true); now += 90; expect(click(fold)).toBe(false);
    now += 2000; const send = v.el.querySelector<HTMLElement>('[data-qq-action="send"]')!;
    click(send, { y: 200 }); now += 90; click(send, { y: 200 }); await settle(); await settle(); await vi.waitFor(() => expect(net.wire.length).toBeGreaterThan(5)); expect(new Set(net.wire).size).toBe(net.wire.length);
  });
});

describe("a click right after the list moved", () => {
  /** Each row is 100 high, and so far down as its number says, plus `lower`. All goes up by `scrolled`. */
  const layout = (v: ReturnType<typeof open>) => {
    const page = { lower: 0, scrolled: 0 };
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const row = this.closest<HTMLElement>(".qq-result"), at = row ? v.rows().indexOf(row) : -1;
      const y = (at < 0 ? 0 : page.lower + at * 100) - page.scrolled, [x, width, height] = at < 0 ? [0, 0, 0] : [10, 60, 30];
      return { x, y, width, height, top: y, bottom: y + height, left: x, right: x + width } as DOMRect;
    });
    return page;
  };
  it("does nothing on a control that came there just now, also when the hand moved", async () => {
    const v = open(notes); await settle(); layout(v); await v.refresh(); await settle(); now += 1000;
    click(v.press("Bravo", "remove"), { y: 110 }); await settle(); now += 200;
    click(v.press("Charlie", "remove"), { x: 60, y: 160 }); await settle(); expect(v.words()).toEqual(["Alpha", "Charlie", "Delta"]);
    // The one above did not move, so it takes the press.
    click(v.press("Alpha", "remove"), { y: 10 }); await settle(); expect(v.words()).toEqual(["Charlie", "Delta"]);
    now += 450; click(v.press("Charlie", "remove"), { y: 10 }); await settle(); expect(v.words()).toEqual(["Delta"]);
  });
  it("knows also what a picture moved that arrived late, and not what the reader scrolled", async () => {
    const resized: Array<() => void> = [];
    vi.stubGlobal("ResizeObserver", class { constructor(then: () => void) { resized.push(then); } observe() {} disconnect() {} });
    const v = open(notes); await settle(); const page = layout(v); await v.refresh(); await settle(); now += 1000;
    page.scrolled = 40; resized.forEach(then => then());
    click(v.press("Bravo", "nearby"), { y: 70 }); expect(v.press("Bravo", "nearby").textContent).toBe("Hide nearby text"); await settle(); now += 1000;
    page.lower = 60; resized.forEach(then => then()); now += 100;
    click(v.press("Bravo", "remove"), { y: 170 }); await settle(); expect(v.words()).toHaveLength(4);
    now += 450; click(v.press("Bravo", "remove"), { y: 170 }); await settle(); expect(v.words()).toHaveLength(3);
  });
});

it("Check says why it sent nothing when it moved just now", async () => {
  const v = open(notes, { cache: { get: async () => undefined, set: async () => {}, getMany: async () => new Map() } as never }); await settle();
  const send = v.el.querySelector<HTMLElement>('[data-qq-action="send"]')!; let top = 100;
  send.getBoundingClientRect = () => ({ x: 10, y: top, left: 10, top, right: 70, bottom: top + 30, width: 60, height: 30 }) as DOMRect;
  await v.refresh(); await settle(); now += 1000;
  const facts = v.el.querySelector<HTMLElement>(".qq-details summary")!, set = facts.setText.bind(facts); facts.setText = text => { top = 160; set(text); }; // It moves while the answer is drawn.
  await v.refresh(); await settle(); now += 100;
  click(send, { y: 170 }); await settle(); expect(net.wire).toEqual([]); expect(v.el.querySelector(".qq-send")!.textContent).toContain("Nothing was sent. The button moved just now.");
});

describe("a held key", () => {
  it.each(["Alpha", "Bravo"])("that opened a note from %s writes nothing in it, until it is released", async passage => {
    const v = open(notes); await settle();
    const link = named(v, passage), editor = elsewhere("textarea");
    expect(key(link, "Enter")).toBe(true);
    now += 500; for (let i = 0; i < 100; i++) { now += 33; expect(key(editor, "Enter", { repeat: true })).toBe(false); }
    expect(key(editor, "x")).toBe(true);
    key(editor, "Enter", { type: "keyup" }); expect(key(editor, "Enter")).toBe(true); expect(key(editor, "Enter", { repeat: true })).toBe(true);
  });
  it("writes again when its release was lost: with the next press, and after a silence", async () => {
    const v = open(notes); await settle(); const editor = elsewhere("textarea");
    key(named(v, "Alpha"), "Enter"); now += 100; expect(key(editor, "Enter")).toBe(true); expect(key(editor, "Enter", { repeat: true })).toBe(true);
    key(named(v, "Alpha"), "Enter"); now += 2100; expect(key(editor, "Enter", { repeat: true })).toBe(true);
  });
  it("acts once on every control of the panel", async () => {
    const v = open(notes); await settle();
    const controls = Array.from(v.el.querySelectorAll<HTMLElement>("button, a, summary")); expect(controls.length).toBeGreaterThan(20);
    for (const control of controls) for (const name of ["Enter", " "]) {
      expect([control.textContent, key(control, name)]).toEqual([control.textContent, true]); expect([control.textContent, key(control, name, { repeat: true })]).toEqual([control.textContent, false]);
      key(control, name, { type: "keyup" });
    }
  });
  it("does nothing in what it opened from outside, and there a new press writes and repeats", () => {
    const root = elsewhere("div"), field = root.appendChild(document.createElement("textarea")), end = onePress(root);
    expect(key(field, "Enter", { repeat: true })).toBe(false); expect(key(field, "Tab", { repeat: true })).toBe(true); expect(key(field, "x", { repeat: true })).toBe(true);
    expect(key(field, "Enter")).toBe(true); expect(key(field, "Enter", { repeat: true })).toBe(true);
    end(); field.blur(); expect(key(field, " ", { repeat: true })).toBe(true);
  });
});

describe("the dialog and the settings", () => {
  it("the dialog takes no key that was held before it opened, and saves one question for a double click", () => {
    const dialog = new QueryBuilder({} as App, "Queries", { look: () => undefined } as never, { openTry: async () => {}, closedTry: () => {} }); document.body.append(dialog.containerEl); dialog.onOpen();
    const field = dialog.containerEl.querySelector("textarea")!, save = Array.from(dialog.containerEl.querySelectorAll("button")).at(-1)!, under = elsewhere("button");
    expect(key(field, "Enter", { repeat: true })).toBe(false);
    click(save); now += 90; expect(click(under)).toBe(false);
    dialog.onClose();
  });
  it("each button of the settings acts once", () => {
    const did: string[] = [], act = (name: string) => () => { did.push(name); return Promise.resolve(); };
    const tab = new SettingsTab({} as App, { settings: {}, embeddingStatus: () => "", marks: { size: async () => ({ questions: 0, bytes: 0 }) }, restoreEmbeddings: act("download"), restartLocalSearch: act("restart"), forgetMarks: act("forget") } as unknown as QualitativeQueryPlugin);
    document.body.append(tab.containerEl); tab.display();
    for (const name of ["Search by meaning", "Restart local search", "Answers that you marked as read"]) {
      now += 2000; const button = () => tab.containerEl.querySelector<HTMLElement>(`[data-name="${name}"] button`)!;
      click(button()); now += 90; click(button());
    }
    expect(did).toEqual(["download", "restart", "forget"]);
  });
});
