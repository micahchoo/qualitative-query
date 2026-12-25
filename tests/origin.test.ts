// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { markOf } from "../src/private-notes";
import { stateOf } from "../src/tries";
import { newWording, noteOf } from "../src/wording";
import { openTry, wait } from "./open-try";
import { settle } from "./open-question";
import { jev, store } from "./sending";
import { clearNet, net } from "./wire";

const notes = { "Notes/A.md": "The purse was empty .9\n\nThe boat was sold .8\n\nNothing else is here .7\n" }, words = newWording({ question: "Ann purse" }), note = noteOf(words);
beforeEach(() => { document.body.replaceChildren(); clearNet(); });
type Tab = Awaited<ReturnType<typeof openTry>>;

/** How a note says that it is private: its path, and its text. */
const marks: Record<string, [string, string]> = { tag: ["Queries/Ann.md", `${note}\n#private\n`], property: ["Queries/Ann.md", `---\nprivate: true\n---\n${note}`], folder: ["Private/Ann.md", note] };
const PUBLIC = "Queries/Ann.md";
/** “Try other words” on the question in this note. */
const begin = async (path: string, text: string, more: Partial<typeof words> = {}) => { const v = await openTry({ ...notes, [path]: text }, { client: jev(), cache: store() }); v.tried = await v.tab(stateOf({ ...words, ...more }, "", v.privacy.origins.begin(path))); await v.answered(); return v; };
const again = async (v: Tab) => { for (const view of v.host.views) { view.invalidate(); void view.refresh(); } await wait(30); await v.answered(); };
/** Press Check as a person does, if there is anything to press, and count what went. */
const check = async (v: Tab) => { const many = net.bodies.length; await wait(600); if (v.act("send")) { await wait(700); await settle(); v.act("send"); await wait(100); await settle(); } return net.bodies.length - many; };
const closed = (v: Tab) => v.answer().textContent!;

/** What a person does with the words before Check. The words stay those of the note, or came from it. */
const ways: Record<string, (v: Tab, path: string) => unknown> = {
  "nothing": () => {},
  "one letter changed": v => { v.type("Ann purses"); },
  "all words changed": v => { v.type("boat"); },
  "emptied, and typed again": async v => { v.type(""); await wait(250); v.type("Ann purse"); },
  "kept, and other words": async v => { v.enter(); v.type("Ann boat"); },
  "kept, and back to the first": async v => { v.enter(); v.type("boat"); await v.answered(); v.act("go-try", 0); },
  "taken out, and put back": async v => { v.enter(); v.type("boat"); await v.answered(); v.act("take-out-try", 0); await settle(); expect(v.say("Put back")).toBe(true); await settle(); v.act("go-try", 0); },
  "after a restart": async v => { const state = JSON.parse(JSON.stringify(v.tried.getState())); await v.tried.close(); await wait(20); v.tried = await v.tab(state); },
  "closed, and opened again": async v => { await v.tried.close(); await wait(20); await settle(); v.tried = await v.tab(v.closed.pop()!.state); },
  "closed, and brought back": async v => { await v.tried.close(); await wait(20); await settle(); v.tried = await v.tab(); await settle(); expect(v.say("Bring it back")).toBe(true); },
  "other rules and another place": v => { v.rule("Include when", "It says why."); v.rule("Folder", "Notes"); },
};

describe("words that came from a private note", () => {
  const cases = Object.keys(marks).flatMap(mark => Object.keys(ways).map((way): [string, string] => [mark, way]));
  it.each(cases)("stay when the note is private by its %s, after: %s", async (mark, way) => {
    const [path, text] = marks[mark], v = await begin(path, text); expect(markOf(path, text)).toBeDefined(); await ways[way](v, path); await wait(20); await v.answered();
    expect(await check(v)).toBe(0); expect(closed(v)).toContain(`Jev cannot check this question, because it began with the question in ${path}, which is private`); expect(v.q('[data-qq-action="start-empty"]')!.closest("[hidden]")).toBeNull();
  }, 20_000);

  it("go when the note is not private, so that a silent test is seen", async () => {
    const v = await begin(PUBLIC, note); expect(await check(v)).toBeGreaterThan(0); expect(closed(v)).not.toContain("began with");
  });

  it.each(Object.keys(marks))("stay from the moment on when the note gets the mark later: %s", async mark => {
    const [path, text] = marks[mark], v = await begin(PUBLIC, note); if (path === PUBLIC) v.write(PUBLIC, text); else { v.rename(PUBLIC, path); }
    // Also when nothing was drawn again meanwhile, and the button from before is still there.
    expect(await check(v)).toBe(0); await again(v); expect(await check(v)).toBe(0); expect(closed(v)).toContain(`began with the question in ${path}, which is private`);
  }, 20_000);

  it.each(Object.keys(marks))("can go when the mark is gone: %s", async mark => {
    const [path, text] = marks[mark], v = await begin(path, text); expect(await check(v)).toBe(0); if (path === PUBLIC) v.write(PUBLIC, note); else v.rename(path, PUBLIC); await again(v); expect(await check(v)).toBeGreaterThan(0);
  });

  it.each([["deleted", (v: Tab) => { v.remove("Private/Ann.md"); }, "is not there now"], ["not readable", (v: Tab) => { v.unreadable("Private/Ann.md"); v.touched("Private/Ann.md"); }, "could not be read"]] as const)("stay when nobody can tell whether the note is private: %s", async (_name, act, says) => {
    const v = await begin("Private/Ann.md", note); act(v); await again(v); expect(await check(v)).toBe(0); expect(closed(v)).toContain(says);
  });

  it("stay when the note is renamed while the try is taken out, or closed, and another note takes the name", async () => {
    const [path, text] = marks.tag, v = await begin(path, text); v.enter(); v.type("boat"); await v.answered(); v.act("take-out-try", 0); await settle(); v.rename(path, "Queries/Moved.md"); v.write(path, note); v.say("Put back"); v.act("go-try", 0); await again(v);
    expect(await check(v)).toBe(0); expect(closed(v)).toContain("began with the question in Queries/Moved.md"); expect(JSON.stringify(v.tried.getState())).not.toContain(`"from":"${path}"`);
  });

  it("stay while the note is private in what is typed and not saved", async () => {
    const v = await begin(PUBLIC, note); v.unsaved.set(PUBLIC, `${note}\n#private`); v.touched(PUBLIC); expect(await check(v)).toBe(0);
  });

  it("end with empty fields: that try has nothing of the note, and the other one stays", async () => {
    const v = await begin(...marks.tag, { context: ["Notes/A.md"], instructions: "Ann only.", lookFor: "own" }); expect(v.act("start-empty")).toBe(true); await settle(); expect(v.field().value).toBe(""); expect(v.list().map(row => row.querySelector("button")!.textContent)).toEqual(["Ann purse", "No words yet"]);
    v.type("boat"); await v.answered(); expect(await check(v)).toBeGreaterThan(0); expect(JSON.stringify(net.bodies)).not.toContain("Ann"); v.act("go-try", 0); await v.answered(); expect(await check(v)).toBe(0);
  });

  it.each(Object.keys(marks))("give the new note the mark, and say so: %s", async mark => {
    const [path, text] = marks[mark], v = await begin(path, text); v.type("Ann boat"); await v.answered(); v.act("save-question"); await settle(); const made = v.opened.at(-1)!;
    expect(markOf(made, v.contents.get(made)!)).toBe("the note has #private"); expect(v.said()).toContain(`Saved as ${made}. The new note is private too, because it began with the question in ${path}, which is private: `); expect(v.said()).toContain("To let Jev read it, delete #private in it."); expect(v.status()).toContain(`Saved as ${made}.`);
    v.act("save-question"); await settle(); expect(v.created).toHaveLength(1);
  });
  it("give no mark when the note is not private", async () => { const v = await begin(PUBLIC, note); v.type("Ann boat"); await v.answered(); v.act("save-question"); await settle(); expect(v.created[0]).not.toContain("private"); expect(v.said()).toBe("Saved as Queries/Ann boat.md. This tab stays open for more tries."); });
});
