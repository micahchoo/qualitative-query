// @vitest-environment jsdom
import { Notice as RealNotice } from "obsidian";
import { describe, expect, it } from "vitest";
import { compare, takeBack, write, type ActName, type Comparison, type RefreshHost, type Written } from "../src/refresh";
import { RefreshDialog } from "../src/refresh-dialog";
import { open, QUERY, settle } from "./open-question";

const FENCED = "```qq\nquestion: What is solitude?\nmode: generic\nthreshold: 0.5\nlimit: 3\n```\n", SAVED = "Baked queries/What is solitude.md";
const NOTES = { [QUERY]: FENCED, "Notes/A.md": "Alpha solitude .9", "Notes/B.md": "Bravo solitude .8", "Notes/C.md": "Charlie solitude .7" };
const Notice = RealNotice as unknown as { last?: HTMLElement };
const never = new AbortController().signal;

/** A question whose three passages were saved. */
async function saved(notes: Record<string, string> = NOTES, text?: string, jev = true) {
  const v = open(notes, { fence: (text ?? notes[QUERY]).split("```")[1].replace(/^qq\n/, "").trimEnd(), jev });
  Object.assign(v.host.app.workspace, { getLeavesOfType: () => [], getActiveViewOfType: () => null });
  Object.assign(v.host.index, { excludes: (path: string) => !path.startsWith("Notes/") });
  await settle(); v.button("Save passages")!.click(); await settle();
  const file = v.files.get(SAVED)!, host = Object.assign(v.host, { privacy: v.privacy }) as unknown as RefreshHost;
  const look = () => compare(host, file, never), text_ = () => v.contents.get(SAVED)!;
  const pick = (seen: Comparison, ...acts: Array<[string, ActName]>) => new Map(acts.map(([words, act]) => [seen.rows.find(row => `${row.path} ${row.words?.() ?? ""}`.includes(words) && row.acts.some(({ name }) => name === act))!.key, act] as const));
  return { ...v, host, file, look, text: text_, pick, write: (seen: Comparison, chosen: Map<string, ActName>) => write(host, file, seen, chosen, never), change: v.write };
}
const kinds = ({ rows }: Comparison) => rows.map(({ kind, path }) => `${kind} ${path.replace(/^Notes\/|\.md$/g, "")}`).sort();

describe("what would change in a saved selection", () => {
  it("is nothing on the same day", async () => { const v = await saved(); expect(kinds(await v.look())).toEqual(["same A", "same B", "same C"]); });
  it("names what comes, goes, was reworded, moved, or is private now, and writes nothing", async () => {
    const v = await saved(), b = v.contents.get("Notes/B.md")!;
    v.change("Notes/A.md", v.contents.get("Notes/A.md")!.replace("Alpha", "Another alpha")); v.change("Notes/B.md", "Empty"); v.change("Notes/New.md", b); v.change("Notes/C.md", `#private\n\n${v.contents.get("Notes/C.md")!}`);
    const before = new Map(v.contents), seen = await v.look();
    expect(kinds(seen)).toEqual(["moved New", "private C", "reworded A"]); expect(v.contents).toEqual(before);
    v.change("Notes/Best.md", "Delta solitude .99"); expect(kinds(await v.look())).toEqual(["comes Best", "goes C", "moved New", "reworded A"]);
    v.remove("Notes/New.md"); expect((await v.look()).rows.find(({ kind, path }) => kind === "goes" && path === "Notes/B.md")!.about[0]).toContain("not in this note now");
  });
  it("says why a passage is not in the answer", async () => {
    const v = await saved(); v.change("Notes/B.md", v.contents.get("Notes/B.md")!.replace(".8", ".1")); v.press("Alpha", "remove").click(); await settle();
    const about = (await v.look()).rows.filter(({ kind }) => kind === "goes").map(row => row.about.join(" ")); expect(about).toEqual(["You removed it from the question.", expect.stringContaining("below the minimum score")]);
  });
  it("says what the question has of it, when that is a longer passage", async () => {
    const v = await saved({ ...NOTES, "Notes/B.md": "- Bravo solitude .8\n  - Below .8" }), text = v.contents.get("Notes/B.md")!; v.change("Notes/B.md", text); v.press("Bravo", "remove").click(); await settle(); v.change(SAVED, v.text().replace(/(Notes\/B\.md#\^)qq-[\w-]+/, "$1mine")); v.change("Notes/B.md", `${v.contents.get("Notes/B.md")!.replace(/Below.*/, "Below .8 ^mine")}`);
    expect((await v.look()).rows.find(({ path }) => path === "Notes/B.md")!.about[0]).toBe("You removed it from the question, as a part of a longer passage.");
  });
  it("does not call a local rank a score of Jev", async () => { const v = await saved(NOTES, undefined, false); v.change("Notes/New.md", "Delta solitude solitude solitude"); expect((await v.look()).rows.find(({ kind }) => kind === "comes")!.about).toEqual(["Local match"]); });
  it("finds a passage without its block ID by its words, when they stand in one place", async () => {
    const v = await saved(); v.change("Notes/B.md", "Empty"); v.change("Notes/New.md", "Bravo solitude .8"); expect(kinds(await v.look())).toContain("moved New");
    v.change("Notes/Copy.md", "Bravo solitude .8"); expect(kinds(await v.look())).toContain("goes B");
  });
  it("looks once through the vault for all that is lost, however much that is", async () => {
    const passes = async (...gone: string[]) => { const v = await saved(); for (const name of gone) v.remove(`Notes/${name}.md`); let reads = 0; const blocks = v.host.index.blocks; Object.defineProperty(v.host.index, "blocks", { get: () => { reads++; return blocks; } }); await v.look(); return reads; };
    expect(await passes("A")).toBe(1); expect(await passes("A", "B", "C")).toBe(1);
  });
  it("does not offer to take out a passage with a block ID of the person under it", async () => {
    const v = await saved(); v.change(SAVED, v.text().replace(/(!\[\[Notes\/B.*\n)/, "$1\n^mine\n")); v.change("Notes/B.md", v.contents.get("Notes/B.md")!.replace(".8", ".1"));
    const row = (await v.look()).rows.find(({ path }) => path === "Notes/B.md")!; expect(row).toMatchObject({ kind: "goes", acts: [] }); expect(row.about.join()).toContain("^mine");
  });
  it("does not offer again as new what the person took out of the note", async () => {
    const v = await saved(); v.change(SAVED, v.text().replace(/!\[\[Notes\/B.*\n\n/, "")); const seen = await v.look();
    expect(kinds(seen)).toEqual(["same A", "same C", "taken B"]); expect(seen.rows.find(({ kind }) => kind === "taken")!.acts[0].easy).toBeUndefined();
  });
  it("works on a note of 0.9.0, and says that it cannot tell reworded passages", async () => {
    const v = await saved(); v.change(SAVED, v.text().replace(/\n<!-- qualitative-query-saved.*\n/, "")); v.change("Notes/A.md", v.contents.get("Notes/A.md")!.replace("Alpha", "Omega"));
    const seen = await v.look(); expect(kinds(seen)).toEqual(["same A", "same B", "same C"]); expect(seen.notes.join()).toContain("0.9.0 or an older one");
  });
  it("tells what is known when the question is gone, private or asks something else", async () => {
    const v = await saved(); v.change(QUERY, FENCED.replace("What is solitude?", "What is solitude to monks?")); expect((await v.look()).notes.join()).toContain("other words now: “What is solitude to monks?”");
    v.change(QUERY, `#private\n\n${FENCED}`); expect(kinds(await v.look())).toEqual(["same A", "same B", "same C"]);
    v.remove(QUERY); const seen = await v.look(); expect(seen.notes.join()).toContain("is not there now"); expect(kinds(seen)).toEqual(["same A", "same B", "same C"]);
  });
  it("takes the right one of two questions in a note", async () => {
    const both = `\`\`\`qq\nquestion: Bravo\nlimit: 1\n\`\`\`\n\n${FENCED}`, v = await saved({ ...NOTES, [QUERY]: both }, FENCED); expect(kinds(await v.look())).toEqual(["same A", "same B", "same C"]);
    v.change(QUERY, both.replace("What is solitude?", "Other")); expect((await v.look()).notes.join()).toContain("more than one question");
  });
});

describe("a private passage", () => {
  it("has no fingerprint in the note, and is never chosen by “Choose all”", async () => {
    const v = await saved({ ...NOTES, "Notes/A.md": "#private\n\nAlpha solitude .9" }), id = /Notes\/A.*?\^(qq-\w+)/.exec(v.text())![1]; expect(v.text()).toContain(`^${id}= `); expect(v.text()).toMatch(/\^qq-\w+=[0-9a-f]{16}/);
    v.change(SAVED, v.text().replace(/Private:\n\n.*\n\n/, "").replace(`^${id}= `, "")); const seen = await v.look(), row = seen.rows.find(({ path }) => path === "Notes/A.md")!;
    expect(row).toMatchObject({ kind: "comes", secret: expect.stringContaining("#private"), now: "" }); expect(row.acts.every(({ easy }) => !easy)).toBe(true);
    await v.write(seen, v.pick(seen, ["Notes/A.md", "add"])); expect(v.text()).toContain("Private:\n\n![[Notes/A.md#^"); expect(v.text()).toContain(`^${id}= -->`);
  });
  it("loses its fingerprint with the next write", async () => {
    const v = await saved(); v.change("Notes/A.md", `#private\n\n${v.contents.get("Notes/A.md")!}`); const seen = await v.look();
    await v.write(seen, v.pick(seen, ["Notes/A.md", "mark"])); expect(v.text()).toMatch(/Private:\n\n!\[\[Notes\/A/); expect(v.text()).toMatch(/question=\w+ \^qq-\w+= \^/);
  });
  it("loses its fingerprint also when its link was taken out by hand, and stays known as taken out", async () => {
    const v = await saved(), id = /Notes\/A.*?\^(qq-\w+)/.exec(v.text())![1]; v.change(SAVED, v.text().replace(/!\[\[Notes\/A.*\n\n/, ""));
    v.change("Notes/A.md", `#private\n\n${v.contents.get("Notes/A.md")!}`); v.change("Notes/New.md", "Delta solitude .95"); let seen = await v.look();
    await v.write(seen, v.pick(seen, ["Delta", "add"])); expect(v.text()).toMatch(new RegExp(`\\^${id}=(?: |$)`, "m"));
    v.change("Notes/A.md", v.contents.get("Notes/A.md")!.replace("#private\n\n", "")); seen = await v.look(); expect(kinds(seen)).toContain("taken A");
    await v.write(seen, v.pick(seen, ["Alpha", "add"])); expect(v.text().match(new RegExp(`\\^${id}=`, "g"))).toHaveLength(1); expect(kinds(await v.look())).toContain("same A");
  });
  it.each([["stands", false], ["was taken out by hand", true]])("loses its fingerprint when an open passage has the same block ID, and it %s", async (_how, isOut) => {
    const v = await saved({ ...NOTES, "Notes/A.md": "Alpha solitude .9 ^mine", "Notes/B.md": "Bravo solitude .8 ^mine" }), prints = () => [...v.text().matchAll(/\^mine=(\w*)/g)].map(([, words]) => words).sort();
    const [one, two] = prints(); expect(one && two).toBeTruthy();
    if (isOut) v.change(SAVED, v.text().replace(/!\[\[Notes\/A.*\n\n/, ""));
    v.change("Notes/A.md", "#private\n\nAlpha solitude .9 ^mine"); v.change("Notes/New.md", "Delta solitude .95"); const seen = await v.look();
    await v.write(seen, v.pick(seen, ["Delta", "add"])); const now = prints(); expect(now).toHaveLength(2); expect(now[0]).toBe(""); expect([one, two]).toContain(now[1]);
    v.change("Notes/A.md", "Alpha solitude .9 ^mine"); v.change("Notes/B.md", "Empty"); expect((await v.look()).rows.some(({ kind }) => kind === "moved")).toBe(false);
  });
  it("that became private after the look is not written as an open one", async () => {
    const v = await saved(); v.change("Notes/New.md", "Delta solitude .99"); const seen = await v.look(), before = v.text(); v.change("Notes/New.md", "#private\n\nDelta solitude .99");
    expect("rows" in await v.write(seen, v.pick(seen, ["Delta", "add"]))).toBe(true); expect(v.text()).toBe(before); expect(v.contents.get("Notes/New.md")).not.toContain("^qq-");
  });
});

describe("the write", () => {
  it("makes only the chosen changes, and can be taken back to the last byte", async () => {
    const v = await saved(); v.change(SAVED, v.text().replace(/(!\[\[Notes\/A.*)/, "$1\n\nMy thought.")); v.change("Notes/B.md", "Empty"); v.change("Notes/New.md", "Delta solitude .99"); const before = v.text(), seen = await v.look();
    const done = await v.write(seen, v.pick(seen, ["Delta", "add"])) as Written; expect(done).toMatchObject({ added: 1, out: 0, other: 0 }); expect(v.text()).toContain("Notes/B.md#^"); expect(v.text()).toMatch(/Notes\/A.*\n\nMy thought\./);
    const next = await v.look(); expect(kinds(next)).toContain("goes B"); expect(kinds(next)).toContain("same New"); await takeBack(v.host, done); expect(v.text()).toBe(before);
  });
  it("does not take back over words that were written since", async () => {
    const v = await saved(); v.change("Notes/New.md", "Delta solitude .99"); const seen = await v.look(), done = await v.write(seen, v.pick(seen, ["Delta", "add"])) as Written;
    v.change(SAVED, `${v.text()}More`); await expect(takeBack(v.host, done)).rejects.toThrow("changed after that"); expect(v.text()).toContain("More");
  });
  it("writes nothing when a chosen passage is another one by now", async () => {
    const v = await saved(); v.change("Notes/New.md", "Delta solitude .99"); const seen = await v.look(), before = v.text(); v.change("Notes/New.md", "Delta says solitude .99"); expect("rows" in await v.write(seen, v.pick(seen, ["Delta", "add"]))).toBe(true); expect(v.text()).toBe(before);
  });
  it("keeps what the person wrote in the note since the look", async () => {
    const v = await saved(); v.change("Notes/New.md", "Delta solitude .99"); const seen = await v.look(); v.change(SAVED, `Before.\n\n${v.text()}\nAfter.\n`); await v.write(seen, v.pick(seen, ["Delta", "add"])); expect(v.text()).toMatch(/^Before\.\n\n# /); expect(v.text()).toMatch(/\nAfter\.\n$/); expect(v.text()).toContain("Notes/New.md#^");
  });
  it("remembers “I have seen it”, and tells the next change", async () => {
    const v = await saved(); v.change("Notes/A.md", v.contents.get("Notes/A.md")!.replace("Alpha", "Another alpha")); const seen = await v.look(); await v.write(seen, v.pick(seen, ["Another", "seen"])); expect(kinds(await v.look())).toContain("same A");
    v.change("Notes/A.md", v.contents.get("Notes/A.md")!.replace("Another", "One more")); expect(kinds(await v.look())).toContain("reworded A");
  });
  it("offers a passage again that a write took out", async () => {
    const v = await saved(); v.press("Bravo", "remove").click(); await settle(); const seen = await v.look(); await v.write(seen, v.pick(seen, ["Bravo", "out"])); v.button("Put back")!.click(); await settle(); expect(kinds(await v.look())).toContain("comes B");
  });
});

describe("a note with what two questions share", () => {
  it("is compared without its questions, and says why", async () => {
    const v = await saved(); v.change(SAVED, v.text().replace(/From .* · (.*)/, "From [First question](Queries/Solitude.md) and [Second question](Queries/Solitude.md) · $1").replace(/question=\w+ /, ""));
    v.change("Notes/New.md", "Delta solitude .99"); v.change("Notes/A.md", v.contents.get("Notes/A.md")!.replace("Alpha", "Another alpha")); const seen = await v.look();
    expect(kinds(seen)).toEqual(["reworded A", "same B", "same C"]); expect(seen.notes.join()).toContain("Two questions shared these passages");
  });
});

describe("the dialog", () => {
  const show = async (v: Awaited<ReturnType<typeof saved>>) => {
    const dialog = new RefreshDialog(v.host.app, v.host, v.file, () => {}); dialog.open(); await settle();
    const el = dialog.contentEl, button = (text: string) => Array.from(el.querySelectorAll("button")).find(({ textContent, hidden }) => !hidden && textContent!.startsWith(text)), box = (words: string, act: string) => Array.from(el.querySelectorAll(".qq-change")).find(row => row.textContent!.includes(words))!.querySelector<HTMLInputElement>(`input[value="${act}"]`)!;
    return { dialog, el, button, box, status: () => el.querySelector("[role=status]")!.textContent };
  };
  it("chooses nothing by itself, and writes nothing on Write without a choice or on close", async () => {
    const v = await saved(); v.change("Notes/New.md", "Delta solitude .99"); const before = v.text(), d = await show(v); expect(d.el.querySelectorAll("input:checked")).toHaveLength(0); d.button("Write")!.click(); await settle(); d.dialog.close(); expect(v.text()).toBe(before);
  });
  it("writes the choice, says it, and takes it back, also when it was closed between", async () => {
    const v = await saved(); v.change("Notes/New.md", "Delta solitude .99"); const before = v.text(), d = await show(v); d.box("Delta", "add").click(); d.button("Write 1 change")!.click(); await settle(); expect(d.status()).toBe("Written: 1 added."); expect(v.text()).toContain("Notes/New.md#^");
    d.dialog.close(); const again = await show(v); again.button("Undo")!.click(); await settle(); expect(v.text()).toBe(before); expect(again.button("Undo")).toBeUndefined(); again.dialog.close();
  });
  it("lets one passage have one change", async () => { const v = await saved(); v.change("Notes/A.md", v.contents.get("Notes/A.md")!.replace("Alpha", "Another")); const d = await show(v); d.box("Another", "seen").click(); d.box("Another", "out").click(); expect(d.box("Another", "seen").checked).toBe(false); expect(d.button("Write 1 change")).toBeDefined(); d.dialog.close(); });
  it("keeps private words out of the page until they are asked for", async () => {
    const v = await saved(); v.change("Notes/A.md", `#private\n\n${v.contents.get("Notes/A.md")!}`); const d = await show(v); expect(document.body.contains(d.el)).toBe(true); expect(d.el.innerHTML).not.toContain("Alpha");
    const fold = Array.from(d.el.querySelectorAll("details")).find(({ textContent }) => textContent!.startsWith("Show its words"))!; fold.open = true; await settle(); expect(fold.textContent).toContain("Alpha"); d.dialog.close();
  });
  it.each([["Obsidian says that the note changed", false], ["it got a private folder", true]])("hides the words when a note becomes private while the dialog is open: %s", async (_how, moves) => {
    const v = await saved(); v.change("Notes/New.md", "Delta solitude .99"); const d = await show(v); d.box("Delta", "add").click(); expect(d.el.innerHTML).toContain("Delta");
    if (moves) v.rename("Notes/New.md", "Notes/private/New.md"); else v.change("Notes/New.md", "#private\n\nDelta solitude .99"); if (!moves) v.fire("modify", "Notes/New.md"); await settle();
    expect(d.el.innerHTML).not.toContain("Delta"); expect(d.el.querySelectorAll("input:checked")).toHaveLength(0); expect(d.button("Write")!.getAttribute("aria-disabled")).toBe("true"); expect(d.el.innerHTML).toContain("Alpha"); d.dialog.close();
  });
  it("hides them too when the note got another name before, and while a write brings a new list", async () => {
    const v = await saved(); v.change("Notes/New.md", "Delta solitude .99"); const d = await show(v); v.rename("Notes/New.md", "Notes/Else.md"); await settle(); v.change("Notes/Else.md", "#private\n\nDelta solitude .99"); await settle(); expect(d.el.innerHTML).not.toContain("Delta"); expect(d.el.innerHTML).toContain("Alpha"); d.dialog.close();
    const w = await saved(); w.change("Notes/New.md", "Delta solitude .99"); w.change("Notes/Old.md", "Echo solitude .98"); const e = await show(w); e.box("Echo", "add").click(); const seen: boolean[] = []; e.button("Write 1")!.click(); await settle(); w.unsaved.set("Notes/New.md", "#private\n\nDelta solitude .99");
    const watch = new MutationObserver(() => seen.push(e.el.innerHTML.includes("Delta"))); watch.observe(e.el, { childList: true, subtree: true }); e.button("Undo")!.click(); await settle(); watch.disconnect(); expect(e.status()).toContain("before the last write"); expect(seen.at(-1)).toBe(false); expect(e.el.innerHTML).not.toContain("Delta"); e.dialog.close();
  });
  it("asks again when a chosen row says something else now", async () => {
    const v = await saved(); v.change("Notes/New.md", "Delta solitude .99"); const d = await show(v); d.box("New.md", "add").click(); v.change("Notes/New.md", "#private\n\nDelta solitude .99"); d.button("Write 1")!.click(); await settle();
    expect(d.status()).toContain("Nothing was written"); expect(d.el.querySelectorAll("input:checked")).toHaveLength(0); d.dialog.close();
  });
  it("leaves private passages out of “Choose all”, also those that go", async () => {
    const v = await saved(); v.change("Notes/A.md", `#private\n\n${v.contents.get("Notes/A.md")!.replace(".9", ".1")}`); v.change("Notes/B.md", v.contents.get("Notes/B.md")!.replace(".8", ".1")); v.change("Notes/New.md", "Delta solitude .99"); const d = await show(v);
    d.button("Choose all 2")!.click(); expect(d.box("Notes/A.md", "out").checked).toBe(false); expect(d.box("Notes/B.md", "out").checked).toBe(true); d.dialog.close();
  });
  it("shows the list again, and writes nothing, when the notes changed meanwhile", async () => {
    const v = await saved(); v.change("Notes/New.md", "Delta solitude .99"); const d = await show(v), before = v.text(); d.box("Delta", "add").click(); v.change("Notes/New.md", "Echo solitude .99"); d.button("Write 1")!.click(); await settle(); expect(d.status()).toContain("Nothing was written"); expect(d.el.textContent).toContain("Echo"); expect(v.text()).toBe(before); d.dialog.close();
  });
});

describe("typing while passages are saved", () => {
  const start = async () => { const v = open(NOTES, { fence: FENCED.split("\n").slice(1, -2).join("\n") }); await settle(); document.querySelectorAll("textarea").forEach(field => field.remove()); const mine = document.body.appendChild(document.createElement("textarea")); return { v, mine }; };
  it("keeps the saved note closed, so that no letter goes astray, and offers it", async () => {
    const { v, mine } = await start(), release = v.holdWrites(); v.button("Save passages")!.click(); await settle(); mine.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true })); release(); await settle();
    expect(v.files.has(SAVED)).toBe(true); expect(v.opened).toEqual([]); Notice.last!.click(); await settle(); expect(v.opened).toEqual([SAVED]);
  });
  it("keeps it closed when the cursor stands in another note, also before the next letter", async () => {
    const { v, mine } = await start(); mine.focus(); v.button("Save passages")!.click(); await settle(); expect(v.files.has(SAVED)).toBe(true); expect(v.opened).toEqual([]);
  });
  it("opens it when nobody typed since the press, and does not take keys on a button for typing", async () => {
    const { v, mine } = await start(); mine.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true })); const save = v.button("Save passages")!; save.click(); save.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true })); await settle(); expect(v.opened).toEqual([SAVED]);
  });
});
