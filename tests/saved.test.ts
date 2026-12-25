// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { blocksIn } from "../src/saved-notes";
import { updateChoices } from "../src/manual-selection";
import { newWording, noteOf, specOf } from "../src/wording";
import { openTry, wait } from "./open-try";
import { settle } from "./open-question";

const notes = { "Notes/A.md": "The purse was empty .9\n\nA purse of silk .8\n\nThe boat was sold .7\n" }, P = "Queries/purse.md";
beforeEach(() => { document.body.replaceChildren(); });
type Tab = Awaited<ReturnType<typeof openTry>>;
const F = "```", other = "# Milk\n\n- eggs\n";
/** One wording is saved, and a second one is kept beside it, so that the list is there too. */
const saved = async () => { const v = await openTry(notes); v.type("purse"); await v.answered(); v.act("save-question"); await settle(); expect(v.contents.has(P)).toBe(true); return v; };
const edit = (v: Tab, change: (text: string) => string, path = P) => { const text = v.contents.get(path)!, next = change(text); expect(next).not.toBe(text); v.write(path, next); };

/** What happened to the note after the save, and where the question stands now. No path: it is in no note. */
const table: Array<[string, (v: Tab) => unknown, string?]> = [
  ["nothing", () => {}, P],
  ["words are added below the question", v => { edit(v, text => `${text}\nMy thoughts.\n`); }, P],
  ["the heading is changed", v => { edit(v, text => text.replace("# purse", "# Money")); }, P],
  ["properties are added", v => { edit(v, text => `---\nmood: calm\n---\n${text}`); }, P],
  ["the line ends become those of Windows", v => { edit(v, text => text.replace(/\n/g, "\r\n")); }, P],
  ["the lines of the block change places", v => { edit(v, text => text.replace(/(limit: 6)\n(threshold: 0.5)/, "$2\n$1")); }, P],
  ["the block moves into a quote", v => { edit(v, text => text.replace(/^(?=.)/gm, "> ")); }, P],
  ["a second question is added", v => { edit(v, text => `${text}\n${F}qq\nquestion: another\n${F}\n`); }, P],
  ["the question is changed", v => { edit(v, text => text.replace("question: purse", "question: wallet")); }],
  ["one word more in the question", v => { edit(v, text => text.replace("question: purse", "question: purse now")); }],
  ["a rule is changed", v => { edit(v, text => text.replace(/^true: .*/m, "true: It names a price.")); }],
  ["the limit is changed", v => { edit(v, text => text.replace("limit: 6", "limit: 3")); }],
  ["a place is added", v => { edit(v, text => text.replace("limit: 6", "limit: 6\nfolder: Notes")); }],
  ["the block is broken", v => { edit(v, text => text.replace("mode: generic", "mode: strange")); }],
  ["the block becomes the text of another language", v => { edit(v, text => text.replace("qualitative-query", "yaml")); }],
  ["the block goes into a comment", v => { edit(v, text => text.replace("```q", "%%\n```q") + "%%\n"); }],
  ["the block goes into a longer code block", v => { edit(v, text => `~~~~md\n${text}~~~~\n`); }],
  ["the note is emptied", v => { edit(v, () => ""); }],
  ["the question is changed and changed back", v => { edit(v, text => text.replace("question: purse", "question: wallet")); edit(v, text => text.replace("question: wallet", "question: purse")); }, P],
  ["the note is renamed", v => { v.rename(P, "Queries/Money.md"); }, "Queries/Money.md"],
  ["the note is moved", v => { v.rename(P, "Work/2026/purse.md"); }, "Work/2026/purse.md"],
  ["renamed, and another note takes the name", v => { v.rename(P, "Queries/Money.md"); v.write(P, other); }, "Queries/Money.md"],
  ["renamed, and then changed", v => { v.rename(P, "Queries/Money.md"); edit(v, text => text.replace("question: purse", "question: wallet"), "Queries/Money.md"); }],
  ["renamed, and then deleted", v => { v.rename(P, "Queries/Money.md"); v.remove("Queries/Money.md"); }],
  ["the note is deleted", v => { v.remove(P); }],
  ["deleted, and another note takes the name", v => { v.remove(P); v.write(P, other); }],
  ["deleted, and another note is renamed to it", v => { v.write("Notes/M.md", other); v.remove(P); v.rename("Notes/M.md", P); }],
  ["deleted, and a sync brings it back", v => { v.write(P, v.remove(P)); }, P],
  ["deleted, and a sync brings back the first half", v => { v.write(P, v.remove(P).slice(0, 60)); }],
  ["deleted, and the first half comes back, and then all", v => { const text = v.remove(P); v.write(P, text.slice(0, 60)); v.write(P, text); }, P],
  ["other words are typed in it and not written yet", v => { v.unsaved.set(P, v.contents.get(P)!.replace("question: purse", "question: wallet")); v.fire("modify", P); }],
  ["it cannot be read", v => { v.unreadable(P); v.fire("modify", P); }],
  ["it cannot be read for a moment", v => { v.unreadable(P); v.fire("modify", P); v.unreadable(P, "no"); v.fire("modify", P); }, P],
];

describe("whether tried words are saved has one answer, and the note gives it", () => {
  it.each(table)("after: %s", async (_name, act, path) => {
    const v = await saved(); v.enter(); v.type("boat"); await v.answered(); v.act("go-try", 0); await v.answered();
    await act(v); await settle();
    expect(v.status()).toBe(path ? `2 passages. Saved as ${path}.` : "2 passages. Not saved.");
    expect(v.q('[data-qq-action="save-question"]')!.textContent).toBe(path ? "Open the saved question" : "Save question");
    expect(v.list()[0].textContent!.includes("Saved")).toBe(Boolean(path)); expect(v.list()[1].textContent).not.toContain("Saved");
    const many = v.created.length, state = JSON.parse(JSON.stringify(v.tried.getState()));
    // The same tab after a restart, which has read nothing yet.
    await v.tried.close(); await wait(20); await settle();
    expect(v.closed.at(-1)!.words.map(({ question }) => question)).toEqual(path ? ["boat"] : ["purse", "boat"]);
    v.closed.splice(0); v.tried = await v.tab(state); await v.answered(); await settle();
    expect(v.status()).toBe(path ? `2 passages. Saved as ${path}.` : "2 passages. Not saved.");
    v.act("save-question"); await settle(); expect(v.created).toHaveLength(many + (path ? 0 : 1));
    if (path) expect(v.opened.at(-1)).toBe(path); else expect(v.status()).toMatch(/Saved as Queries\/purse( 2)?\.md/);
  });

  it("asks the note at the close, also when Obsidian said nothing about the change", async () => {
    const v = await saved(); expect(v.status()).toContain("Saved as"); v.contents.set(P, other); await v.tried.close(); await wait(20); await settle(); expect(v.closed[0].words.map(({ question }) => question)).toEqual(["purse"]);
    v.tried = await v.tab(); expect(v.el().textContent).toContain("Closed without a save: “purse”."); v.say("Bring it back"); await v.answered(); expect(v.field().value).toBe("purse"); expect(v.status()).toContain("Not saved");
  });

  it.each(["fails", "hang"] as const)("tells the words when the note cannot be read at the close: %s", async how => {
    const v = await saved(); v.unreadable(P, how); await v.tried.close(); await wait(how === "hang" ? 2_200 : 20); await settle(); expect(v.closed).toHaveLength(1);
  });

  it("asks the note at a press on the button, so that no second note and no wrong note opens", async () => {
    const v = await saved(); v.contents.set(P, other); v.act("save-question"); await settle(); expect(v.created).toHaveLength(2); expect(v.status()).toContain("Saved as Queries/purse 2.md");
  });

  it("knows a question of this tab again when its words are typed anew", async () => {
    const v = await saved(); v.type("boat"); await v.answered(); v.act("save-question"); await settle(); v.type("purse"); await v.answered(); expect(v.status()).toContain(`Saved as ${P}`);
    v.act("save-question"); await settle(); expect(v.created).toHaveLength(2); await v.tried.close(); await wait(20); await settle(); expect(v.closed).toHaveLength(0);
  });

  const button = (v: Tab) => v.q('[data-qq-action="save-question"]')!.textContent, close = async (v: Tab) => { await v.tried.close(); await wait(20); await settle(); return v.closed.splice(0).flatMap(({ words, changed }) => [...words.map(({ question }) => question), ...changed.map(({ wording, path }) => `${wording.question} in ${path}`)]); };
  /** The person works in the note that was saved: the plugin writes the choice there. */
  const inNote = (v: Tab, change: (text: string, spec: ReturnType<typeof specOf>) => string) => { v.write(P, change(v.contents.get(P)!, specOf(newWording({ question: "purse" })))); return settle(); };
  const removal = { kind: "remove", passage: { path: "Notes/A.md", fingerprint: "00112233445566aa" } } as const, CHANGED = `Saved as ${P}, but without what you changed in its passages here.`;

  it("takes a choice that was made only in the note for newer, and makes no second note", async () => {
    const v = await saved(); await inNote(v, (text, spec) => updateChoices(text, spec, [removal])); expect(v.status()).toBe(`2 passages. Saved as ${P}.`); expect(button(v)).toBe("Open the saved question");
    v.act("save-question"); await settle(); expect(v.created).toHaveLength(1); const state = JSON.parse(JSON.stringify(v.tried.getState())); expect(await close(v)).toEqual([]);
    v.tried = await v.tab(state); await v.answered(); expect(v.status()).toBe(`2 passages. Saved as ${P}.`); await inNote(v, (text, spec) => updateChoices(text, spec, [{ kind: "put-back", passages: [removal.passage] }])); expect(await close(v)).toEqual([]);
  });

  it("says of a choice that was made only in the tab that the note does not have it", async () => {
    const v = await saved(); v.act("remove"); await settle(); expect(v.status()).toBe(`1 passage. ${CHANGED}`); expect(button(v)).toBe("Save as another note");
    const state = JSON.parse(JSON.stringify(v.tried.getState())); await v.tried.close(); await wait(20); await settle(); expect(v.closed[0]).toMatchObject({ words: [], changed: [{ path: P }] }); v.tried = await v.tab(); expect(v.el().textContent).toContain(`Saved, but without what you changed in the passages here: “purse” in ${P}.`);
    await v.tried.close(); v.closed.splice(0); v.tried = await v.tab(state); await v.answered(); expect(v.status()).toBe(`1 passage. ${CHANGED}`);
    v.act("save-question"); await settle(); expect(v.created).toHaveLength(2); expect(v.said()).toBe(`Saved as Queries/purse 2.md. ${P} asks the same, with the passages as they are there. This tab stays open for more tries.`); expect(v.status()).toContain("Saved as Queries/purse 2.md."); expect(await close(v)).toEqual([]);
  });

  it("knows the choices with which the tab and the note agreed last", async () => {
    // The same choice in both, and then another one only in the note.
    const v = await saved(); v.act("remove"); await settle(); const mine = decodeURIComponent(v.tried.getState().choices as string), ref = JSON.parse(/: (\{.*\}) -->/.exec(mine)![1]).removed[0];
    await inNote(v, (text, spec) => updateChoices(text, spec, [removal])); expect(v.status()).toContain(CHANGED); await inNote(v, (text, spec) => updateChoices(text, spec, [{ kind: "put-back", passages: [removal.passage] }, { kind: "remove", passage: ref }])); expect(v.status()).toBe(`1 passage. Saved as ${P}.`);
    await inNote(v, (text, spec) => updateChoices(text, spec, [removal])); expect(v.status()).toBe(`1 passage. Saved as ${P}.`); v.rename(P, "Queries/Money.md"); await settle(); expect(v.status()).toBe("1 passage. Saved as Queries/Money.md.");
    v.act("remove"); await settle(); expect(v.status()).toContain("Saved as Queries/Money.md, but without"); expect(await close(v)).toEqual(["purse in Queries/Money.md"]);
  });

  it("does not take a choice that the tab took back for an old one", async () => {
    // First the note removes a passage, then the tab removes the same one. To put it back in the tab is a change after that.
    const v = await saved(); v.act("remove"); await settle(); const ref = JSON.parse(/: (\{.*\}) -->/.exec(decodeURIComponent(v.tried.getState().choices as string))![1]).removed[0]; v.act("put-back"); await settle(); expect(v.status()).toBe(`2 passages. Saved as ${P}.`);
    await inNote(v, (text, spec) => updateChoices(text, spec, [{ kind: "remove", passage: ref }])); expect(v.status()).toBe(`2 passages. Saved as ${P}.`); v.act("remove"); await settle(); expect(v.status()).toBe(`1 passage. Saved as ${P}.`);
    v.act("put-back"); await settle(); expect(v.status()).toBe(`2 passages. ${CHANGED}`);
  });

  it("still knows the words when the choices in the note cannot be read", async () => {
    const v = await saved(); await inNote(v, (text, spec) => updateChoices(text, spec, [removal]).replace(/%22%7D.*? -->/, " -->")); expect(v.status()).toBe(`2 passages. Saved as ${P}.`); expect(await close(v)).toEqual([]);
  });
});

it.each([
  ["plain", noteOf(newWording({ question: "a %% b <!-- c" })), 1], ["a comment in one line before it", `%% x %%\n${F}qq\na\n${F}`, 1], ["an open comment", `<!-- x\n${F}qq\na\n${F}\n-->`, 0], ["behind a comment", `%%\nx\n%%\n${F}qq\na\n${F}`, 1],
  ["wave lines", "~~~qq\na\n~~~", 1], ["no end", `${F}qq\na`, 0], ["in the properties", `---\nx: |\n ${F}qq\n a\n ${F}\n---\ntext`, 0], ["another language", `${F}yaml\n${F}`, 0], ["deep as code", `    ${F}qq\n    a\n    ${F}`, 0], ["two", `${F}qq\na\n${F}\n${F}qualitative-query\nb\n${F}`, 2],
])("finds the questions of a note: %s", (_name, text, many) => { expect(blocksIn(text)).toHaveLength(many); });
