import { describe, expect, it } from "vitest";
import { applied, changesFor, isSaved, readSaved, recordLine, type SlotEdit } from "../src/saved-note";

const AT = new Date("2026-12-25T00:00:00.000Z");
const HEAD = "# What is solitude?\n\nFrom [Saved question](Queries/What%20(1).md) · 2026-12-01T10:00:00.000Z\n\nThese passages stay in this order. Their text updates when the source notes change.\n\n";
const record = { question: "0123456789abcdef", passages: [["qq-a", "aaaaaaaaaaaaaaaa"], ["qq-b", ""]] as Array<[string, string]> };
const REC = recordLine(record);
const E = (id: string) => `![[Notes/${id}#^qq-${id}]]`;
const edit = (text: string, slots: Array<[string, SlotEdit]>, add: string[] = []) => applied(text, changesFor(text, { slots: new Map(slots), add, record, at: AT }));
/** The note without what a write may always change: its date and its record. */
const rest = (text: string) => text.replace(/ · refreshed [^\n\r]*/, "").replace(/<!-- qualitative-query-saved: .* -->/g, "REC");

describe("reading a saved selection", () => {
  it("finds the question, the passages, their marks and the record", () => {
    const note = readSaved(`${HEAD}${E("a")}\n\nPrivate:\n\n${E("b")}\n\n${REC}\n`);
    expect(note.question).toBe("Queries/What (1).md"); expect(note.title).toBe("What is solitude?"); expect(note.record).toEqual(record);
    expect(note.slots.map(({ link, id, own, mark }) => [link, id, own, mark])).toEqual([["Notes/a", "qq-a", false, undefined], ["Notes/b", "qq-b", false, "Private:"]]);
  });
  it("reads links in the Markdown form", () => { expect(readSaved("![a](Notes/a%20b.md#^qq-a)\n").slots[0]).toMatchObject({ link: "Notes/a b.md", id: "qq-a", own: false }); });
  it.each(["Notes/Work%20(2024).md", "Notes/(a)%20b%20(c).md", "Notes/half%20(open.md"])("reads the Markdown form of a name with parentheses: %s", (path) => {
    expect(readSaved(`![a](${path}#^qq-a)\n`).slots).toMatchObject([{ link: decodeURIComponent(path), id: "qq-a", own: false }]);
    expect(readSaved(`See ![a](${path}#^qq-a) and (this) ![b](b.md#^qq-b)\n`).slots.map(({ link }) => link)).toEqual([decodeURIComponent(path), "b.md"]);
  });
  it.each([["in a sentence", `See ${E("a")} here`], ["in a list", `- ${E("a")}`], ["in a quote", `> ${E("a")}`], ["with words right under it", `${E("a")}\nMine`], ["with words right above it", `Mine\n${E("a")}`], ["with a name of its own", "![[Notes/a#^qq-a|mine]]"], ["in a comment", `%%\n${E("a")}\n%%`]])("leaves a passage %s to the person", (_where, text) => {
    expect(readSaved(text).slots).toMatchObject([{ id: "qq-a", own: true }]);
    expect(() => edit(text, [["qq-a 0", { kind: "out" }]])).toThrow("does not stand in the note any more");
  });
  it("does not take text in code or in the properties for a passage or a record", () => { expect(readSaved(`---\nx: "${E("a")}"\n---\n\`\`\`\n${E("a")}\n\n${REC}\n\`\`\`\n`)).toEqual({ slots: [], record: undefined }); });
  it("joins two records that a sync left, and lives with a damaged one", () => {
    expect(readSaved(`${REC}\n<!-- qualitative-query-saved: ^qq-c=cccccccccccccccc wide -->`).record).toEqual({ ...record, wide: true, passages: [...record.passages, ["qq-c", "cccccccccccccccc"]] });
    expect(readSaved("<!-- qualitative-query-saved: ^qq-c=c %% {} -->").record).toEqual({ passages: [] });
  });
  it("knows a saved selection of an older version, and no other note", () => { expect(isSaved(HEAD)).toBe(true); expect(isSaved(REC)).toBe(true); expect(isSaved("# From here · there")).toBe(false); });
});

describe("changing a saved selection", () => {
  it("puts a new passage behind the last one and the words under it, before the next heading", () => {
    const text = `${HEAD}${E("a")}\n\nMy thought.\n\n## Mine\n\nEnd.\n\n${REC}\n`;
    expect(rest(edit(text, [], [E("c")]))).toBe(rest(text).replace("My thought.", `My thought.\n\n${E("c")}`));
  });
  it.each(["---", "***", "Title\n==="])("stops before %j too", stop => { expect(rest(edit(`${E("a")}\n\n${stop}\n\nMine\n\n${REC}\n`, [], [E("c")]))).toBe(`${E("a")}\n\n${E("c")}\n\n${stop}\n\nMine\n\nREC\n`); });
  it("takes a passage out with its mark, and nothing else", () => {
    expect(rest(edit(`Before\n\nPrivate:\n\n${E("a")}\n\nAfter\n\n${REC}\n`, [["qq-a 0", { kind: "out" }]]))).toBe("Before\n\nAfter\n\nREC\n");
    expect(rest(edit(`Private:\nmine\n\n${E("a")}\n\nAfter\n\n${REC}\n`, [["qq-a 0", { kind: "out" }]]))).toBe("Private:\nmine\n\nAfter\n\nREC\n");
  });
  it("does not take out a passage that has a block ID of the person under it, because the ID would name the text above", () => {
    for (const id of ["^mine", " ^mine "]) { const text = `Before\n\n${E("a")}\n\n${id}\n\nAfter\n\n${REC}\n`; expect(readSaved(text).slots).toMatchObject([{ named: "mine", own: false }]); expect(() => edit(text, [["qq-a 0", { kind: "out" }]])).toThrow("^mine"); }
    expect(readSaved(`${E("a")}\n\nMine ^mine\n`).slots[0].named).toBeUndefined();
  });
  it("replaces the last passage by a new one in one write", () => { expect(rest(edit(`${HEAD}${E("a")}\n\n${E("b")}\n\n${REC}\n`, [["qq-b 0", { kind: "out" }]], [E("c"), E("d")]))).toBe(`${HEAD}${E("a")}\n\n${E("c")}\n\n${E("d")}\n\nREC\n`); });
  it("replaces all passages", () => { expect(rest(edit(`${HEAD}${E("a")}\n\nMine\n\n${E("b")}\n\n${REC}\n`, [["qq-a 0", { kind: "out" }], ["qq-b 0", { kind: "out" }]], [E("c")]))).toBe(`${HEAD}Mine\n\n${E("c")}\n\nREC\n`); });
  it("adds to a note without a passage, before the record", () => { expect(rest(edit(`${HEAD}Mine\n\n${REC}\n`, [], [E("c")]))).toBe(`${HEAD}Mine\n\n${E("c")}\n\nREC\n`); });
  it("changes only the link or the mark", () => {
    const text = `${E("a")}\n\nPrivate:\n\n${E("b")}\n\n${REC}\n`;
    expect(rest(edit(text, [["qq-a 0", { kind: "change", mark: "Private:", embed: E("x") }], ["qq-b 0", { kind: "change", mark: null }]]))).toBe(`Private:\n\n${E("x")}\n\n${E("b")}\n\nREC\n`);
  });
  it("tells two embeds of one passage apart", () => { expect(rest(edit(`${E("a")}\n\nMine\n\n${E("a")}\n\nEnd\n\n${REC}\n`, [["qq-a 1", { kind: "out" }]]))).toBe(`${E("a")}\n\nMine\n\nEnd\n\nREC\n`); });
  it("writes the date once, and says that older counts are of the save", () => {
    const once = edit(`${HEAD}${E("a")}\n`, []), twice = edit(once, []);
    expect(once).toContain("10:00:00.000Z · refreshed 2026-12-25T00:00:00.000Z\n"); expect(twice).toBe(once);
    expect(edit(`${HEAD}When this was saved, Jev had not judged 1 of the 2 matches for this question.\n\n${E("a")}\n`, [])).toContain("refreshed 2026-12-25T00:00:00.000Z, the counts below are from the save\n");
  });
  it("leaves a line “From” that the person changed", () => { const text = `From me · 2026\n\n${E("a")}\n\n${REC}\n`; expect(edit(text, [])).toBe(text); });
  it("adds a record to an older note, and leaves one of two", () => { expect(edit("Mine", [])).toBe(`Mine\n\n${REC}\n`); expect(edit(`Mine\n\n${REC}\n${REC}\n`, [])).toBe(`Mine\n\n${REC}\n`); });
  it("refuses a note that ends in open code, before a byte is written", () => { expect(() => edit(`${E("a")}\n\n\`\`\`\ncode`, [])).toThrow("not closed"); });
  it("keeps Windows line ends", () => { const next = edit(`${HEAD}${E("a")}\n\nMine\n\n${REC}\n`.replace(/\n/g, "\r\n"), [], [E("c")]); expect(next.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/); expect(next).toContain(`Mine\r\n\r\n${E("c")}\r\n\r\n<!--`); });
});

it.each([7, 11, 29, 53, 97, 131])("never loses, moves or changes a line of the person, in random notes: %i", from => {
  let seed = from;
  const dice = (of: number) => (seed = (seed * 48271) % 2147483647) % of;
  const own = ["Mine %", "- item %", "> quote %", "## Heading %", "---", "```\ncode %\n```", "%% note % %%", "$$\nx_%\n$$", "text %\nmore", `see ${E("a")} %`, "| a | % |\n| - | - |", "1. one %", "Private: %", "    indented %", "<!-- % -->", "Title %\n==="];
  for (let run = 0; run < 500; run++) {
    const eol = dice(4) ? "\n" : "\r\n", parts: string[] = dice(3) ? [HEAD.trimEnd()] : [], count = dice(9);
    for (let i = 0; i < count; i++) parts.push(dice(2) ? `${dice(4) ? "" : "Not judged by Jev:\n\n"}${E("abcd"[dice(4)])}` : own[dice(own.length)].replace("%", `w${run}-${i}`));
    if (dice(3)) parts.push(REC);
    const text = parts.join(dice(5) ? "\n\n" : "\n").replace(/\n/g, eol) + (dice(3) ? eol : ""), slots = readSaved(text).slots.filter(slot => !slot.own), edits = slots.filter(() => dice(2)).map(({ key }): [string, SlotEdit] => [key, dice(2) ? { kind: "out" } : { kind: "change", mark: "Private:" }]);
    const add = Array.from({ length: dice(3) }, (_, i) => E(`new${i}`)), next = edit(text, edits, add), spare = readSaved(text).slots.filter(({ own }) => own).length;
    const lines = (note: string, start = note) => { let left = start; for (const { start, end, own } of [...readSaved(note).slots].reverse()) if (!own) left = left.slice(0, start) + left.slice(end); return rest(left).split(/\r?\n/).map(line => line.trimEnd()).filter(line => line && line !== "REC"); };
    expect(lines(next), JSON.stringify(text)).toEqual(lines(text));
    expect(readSaved(next).slots.filter(({ own }) => own), JSON.stringify(text)).toHaveLength(spare);
    const outs = edits.filter(([, { kind }]) => kind === "out").length;
    expect(readSaved(next).slots.filter(({ own }) => !own), JSON.stringify([text, next])).toHaveLength(slots.length - outs + add.length);
    expect(readSaved(next).record?.passages).toEqual(record.passages);
  }
});
