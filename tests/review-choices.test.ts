import { describe, expect, it } from "vitest";
import { applyChoices, inclusionFor, moveEdit, passageRefs, readChoices, updateChoices, type ChoiceEdit } from "../src/manual-selection";
import { parseMarkdown } from "../src/markdown";
import { visibleSelection } from "../src/selection";
import type { Block, Judgement, QueryResult, QuerySpec } from "../src/types";

const spec: QuerySpec = { question: "What matters?", folder: "Queries", criteria: { mode: "generic" }, contextPaths: [] };
type Notes = Record<string, string>;
/** A question whose matches are every passage of these notes, best first, as a reader's note remembers it. */
function reader(notes: Notes, options: { adjacent?: Block["lineEnd"]; expand?: (block: Block) => Block } = {}) {
  let text = "# Question\n", source = notes, hidden = (_block: Block) => false;
  const blocksFor = (path: string) => source[path] === undefined ? [] : parseMarkdown(path, source[path]);
  const look = async () => {
    const blocks = Object.keys(source).flatMap(blocksFor).filter(block => !hidden(block));
    const result: QueryResult = { status: "ready", candidates: [], judgements: blocks.map((block, index): Judgement => ({ candidate: { ...block, lexicalScore: 1 }, score: 1 - index / 100, contribution: "other", scores: {} })) };
    const review = await applyChoices(readChoices(text, spec), result, blocksFor);
    const shown = visibleSelection(review.result.judgements, options.adjacent ?? 0, options.expand && (candidate => options.expand!(candidate)));
    return { review, shown, words: shown.map(passage => passage.judgement.candidate.text.replace(/ \^\S+$/, "")) };
  };
  const edit = (...edits: ChoiceEdit[]) => { text = updateChoices(text, spec, edits); };
  const find = async (words: string, nth = 0) => (await look()).shown.filter(passage => passage.judgement.candidate.text.startsWith(words))[nth].judgement;
  const nameOf = async (block: Block) => (await passageRefs([block], blocksFor)).get(block.id)!;
  return {
    look, edit,
    words: async () => (await look()).words,
    remove: async (words: string, nth?: number) => edit({ kind: "remove", passage: await nameOf((await find(words, nth)).candidate) }),
    move: async (words: string, by: number) => {
      const { review, shown } = await look();
      const change = moveEdit(review, shown, shown.findIndex(passage => passage.judgement.candidate.text.startsWith(words)), by);
      if (change) edit(change);
      return Boolean(change);
    },
    putBack: async (index = 0) => edit({ kind: "put-back", passages: (await look()).review.removed[index].refs }),
    rewrite: (next: Notes) => { source = next; },
    unmatch: (words: string | null) => { hidden = block => words !== null && block.text.startsWith(words); },
    note: () => text,
  };
}
const note = (...passages: string[]) => passages.join("\n\n");
const abcd = { "a.md": note("Alpha", "Bravo", "Charlie", "Delta") };

describe("removing a passage", () => {
  it("leaves fewer, keeps the rest in order, and puts it back where it was", async () => {
    const r = reader(abcd);
    await r.remove("Bravo");
    expect(await r.words()).toEqual(["Alpha", "Charlie", "Delta"]);
    expect((await r.look()).review.removed).toMatchObject([{ state: "active", path: "a.md" }]);
    await r.putBack();
    expect(await r.words()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
    expect(r.note()).toBe("# Question\n");
  });
  it("holds when lines move, a block ID is added, or the note is renamed", async () => {
    const r = reader(abcd);
    await r.remove("Bravo");
    r.rewrite({ "a.md": note("New first", "Alpha", "Bravo ^qq-1", "Charlie") });
    expect(await r.words()).toEqual(["New first", "Alpha", "Charlie"]);
    r.rewrite({ "b.md": abcd["a.md"] });
    expect(await r.words()).toEqual(["Alpha", "Charlie", "Delta"]);
    await r.putBack();
    expect(await r.words()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
  });
  it("lapses, visibly, when the words change, and holds again if they return", async () => {
    const r = reader(abcd);
    await r.remove("Bravo");
    r.rewrite({ "a.md": note("Alpha", "Bravo, corrected", "Charlie") });
    expect(await r.words()).toEqual(["Alpha", "Bravo, corrected", "Charlie"]);
    expect((await r.look()).review.removed).toMatchObject([{ state: "lapsed" }]);
    r.rewrite(abcd);
    expect(await r.words()).toEqual(["Alpha", "Charlie", "Delta"]);
  });
  it("is remembered while the passage does not match", async () => {
    const r = reader(abcd);
    await r.remove("Bravo");
    r.unmatch("Bravo");
    expect((await r.look()).review.removed).toMatchObject([{ state: "dormant" }]);
    r.unmatch(null);
    expect(await r.words()).toEqual(["Alpha", "Charlie", "Delta"]);
  });
  it("takes one of two identical passages, and neither once their number changes", async () => {
    const r = reader({ "a.md": note("Same", "Middle", "Same") });
    await r.remove("Same", 1);
    expect((await r.look()).shown.map(passage => passage.judgement.candidate.lineStart)).toEqual([1, 3]);
    r.rewrite({ "a.md": note("Same", "Middle", "Same", "Same") });
    expect(await r.words()).toEqual(["Same", "Middle", "Same", "Same"]);
  });
  it("does not follow the words to another note while their own note still has them", async () => {
    const r = reader({ "a.md": "Quote", "b.md": "Quote" });
    await r.remove("Quote", 0);
    expect((await r.look()).shown.map(passage => passage.judgement.candidate.path)).toEqual(["b.md"]);
  });
  it("reveals the narrow passage a wide one covered, in its place", async () => {
    const wide = (block: Block): Block => block.text === "Alpha" ? { ...block, lineStart: 1, lineEnd: 3 } : block;
    const r = reader(abcd, { adjacent: 1, expand: wide });
    expect(await r.words()).toEqual(["Alpha", "Charlie", "Delta"]);
    await r.move("Alpha", 1);
    expect(await r.words()).toEqual(["Charlie", "Alpha", "Delta"]);
    await r.remove("Alpha");
    expect(await r.words()).toEqual(["Charlie", "Bravo", "Delta"]);
  });
  it("also takes out a passage included by hand, and an inclusion brings a removed one back", async () => {
    const r = reader(abcd);
    const entry = await inclusionFor((await r.look()).shown[1].judgement);
    r.edit({ kind: "include", entry, clears: [] });
    await r.remove("Bravo");
    expect(await r.words()).toEqual(["Alpha", "Charlie", "Delta"]);
    r.edit({ kind: "include", entry, clears: (await r.look()).review.removed[0].refs });
    expect(await r.words()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
  });
  it("belongs to the question it was made for", async () => {
    const r = reader(abcd);
    await r.remove("Bravo");
    expect(readChoices(r.note(), { ...spec, question: "Another?" }).removed).toEqual([]);
    expect(readChoices(r.note(), { ...spec, threshold: .9, limit: 2 }).removed).toHaveLength(1);
  });
});

describe("ordering passages", () => {
  it("moves one step at a time and stops at the ends", async () => {
    const r = reader(abcd);
    expect(await r.move("Alpha", -1)).toBe(false);
    await r.move("Delta", -1); await r.move("Delta", -1);
    expect(await r.words()).toEqual(["Alpha", "Delta", "Bravo", "Charlie"]);
    expect(await r.move("Charlie", 1)).toBe(false);
    r.edit({ kind: "automatic-order" });
    expect(await r.words()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
    expect(r.note()).toBe("# Question\n");
  });
  it("puts a new match last, whatever its score", async () => {
    const r = reader(abcd);
    await r.move("Bravo", -1);
    r.rewrite({ "0.md": "Newcomer", ...abcd });
    expect(await r.words()).toEqual(["Bravo", "Alpha", "Charlie", "Delta", "Newcomer"]);
  });
  it("keeps the place of a passage that is removed, or stops matching, for its return", async () => {
    const r = reader(abcd);
    await r.move("Alpha", 1);
    await r.remove("Alpha");
    r.unmatch("Charlie");
    expect(await r.words()).toEqual(["Bravo", "Delta"]);
    await r.move("Delta", -1);
    r.unmatch(null);
    await r.putBack();
    expect(await r.words()).toEqual(["Delta", "Bravo", "Alpha", "Charlie"]);
  });
  it("keeps the place of a passage whose words were corrected", async () => {
    const r = reader(abcd);
    await r.move("Delta", -3);
    for (const words of ["Bravo, corrected", "Bravo, corrected twice"]) {
      r.rewrite({ "a.md": note("Alpha", words, "Charlie", "Delta") });
      expect(await r.words()).toEqual(["Delta", "Alpha", words, "Charlie"]);
      await r.move("Charlie", -1); await r.move("Charlie", 1);
    }
  });
  it("follows a renamed note", async () => {
    const r = reader(abcd);
    await r.move("Delta", -3);
    r.rewrite({ "z.md": abcd["a.md"] });
    expect(await r.words()).toEqual(["Delta", "Alpha", "Bravo", "Charlie"]);
  });
  it("does not collect places of passages that no longer exist", async () => {
    const r = reader(abcd);
    for (let edit = 0; edit < 5; edit++) {
      r.rewrite({ "a.md": note("Alpha", `Bravo ${edit}`, `Charlie ${edit}`, "Delta") });
      await r.move("Alpha", 1); await r.move("Alpha", -1);
    }
    expect(readChoices(r.note(), spec).order).toHaveLength(4);
  });
  it("moving a passage never makes another appear or vanish", async () => {
    const wide = (block: Block): Block => block.text === "Alpha" ? { ...block, lineStart: 1, lineEnd: 3 } : block;
    const r = reader(abcd, { adjacent: 1, expand: wide });
    await r.move("Alpha", 2);
    expect(await r.words()).toEqual(["Charlie", "Delta", "Alpha"]);
  });
});

it("refuses a damaged review comment instead of writing over it", () => {
  for (const damage of ["broken", encodeURIComponent(JSON.stringify({ key: "k", removed: [{ path: 1 }], order: [] }))])
    expect(() => updateChoices(`<!-- qualitative-query-review: ${damage} -->`, spec, [{ kind: "automatic-order" }])).toThrow("qualitative-query-review");
});

describe("the person's note", () => {
  const passage = { path: "a.md", fingerprint: "f" }, remove: ChoiceEdit = { kind: "remove", passage }, putBack: ChoiceEdit = { kind: "put-back", passages: [passage] };
  const other = { ...spec, question: "Another?" };
  const endings = ["", "Mine", "Mine\n", "Mine.  ", "Mine.  \n\n\n", "\n", "\n\n", "- item\n\n  ", "Mine\r\n", "One\r\nTwo\r\n\r\n", "```js\ncode\n```\n", "~~~~\n~~~\n~~~~"];
  it.each(endings)("keeps every byte of %j, and is that again when nothing is chosen", ending => {
    const once = updateChoices(ending, spec, [remove]);
    expect(once.startsWith(ending)).toBe(true);
    const more = updateChoices(updateChoices(once, spec, [{ kind: "order", order: [passage], superseded: [] }]), other, [remove]);
    expect(more.startsWith(ending)).toBe(true);
    expect(readChoices(more, spec)).toMatchObject({ removed: [passage], order: [passage] });
    const undone = updateChoices(updateChoices(more, spec, [putBack, { kind: "automatic-order" }]), other, [putBack]);
    expect(undone).toBe(ending);
  });
  it("keeps what is written above and below the comment where it is", () => {
    const text = `Above.  \n${updateChoices("Mine. \n", spec, [remove])}Below.  \n\n`;
    const again = updateChoices(text, other, [remove]);
    expect(again.replace(/^<!--.*-->\n/gm, "")).toBe("Above.  \nMine. \n\n\nBelow.  \n\n");
    expect(updateChoices(updateChoices(again, spec, [putBack]), other, [putBack])).toBe("Above.  \nMine. \n\nBelow.  \n\n");
  });
  it.each([["", "a line of a sync\n"], ["Good night.\n\n", "one\n\ntwo"], ["Good night.\r\n", "\r\nA paragraph\r\n"], ["\n", "one"]])("leaves no empty line of its own between %j and %j", (mine, later) => {
    expect(updateChoices(updateChoices(mine, spec, [remove]) + later, spec, [putBack])).toBe(mine + later);
  });
  it("does not make one paragraph of the last one and of what a sync wrote behind the comment", () => {
    for (const mine of ["Good night.\n", "Good night."]) expect(parseMarkdown("a.md", updateChoices(updateChoices(mine, spec, [remove]) + "a line of a sync\n", spec, [putBack])).map(block => block.text)).toEqual(["Good night.", "a line of a sync"]);
  });
  it("gives back the last line break 0.3.15 wrote", () => {
    const review = `<!-- qualitative-query-inclusions: ${encodeURIComponent(JSON.stringify({ key: "k", entries: [] }))} -->`;
    expect(updateChoices(`Mine.\n\n${review}\n`, spec, [putBack])).toBe("Mine.\n");
  });
  it("is refused, with a reason, when it ends inside an open code block", () => {
    for (const open of ["```qq\nquestion: What?\n", "Text\n~~~\n```\n", "````\n```\n"]) {
      expect(() => updateChoices(open, spec, [remove])).toThrow("not closed");
      expect(updateChoices(open, spec, [putBack])).toBe(open);
    }
    expect(updateChoices("```inline``` code\n", spec, [remove])).toContain("query-review");
  });
  it("may quote one of these comments in a code block", () => {
    const quoted = "```html\n<!-- qualitative-query-review: sample -->\n```\n";
    expect(readChoices(quoted, spec).removed).toEqual([]);
    expect(updateChoices(updateChoices(quoted, spec, [remove]), spec, [putBack])).toBe(quoted);
  });
  it("gives search its own words, not the comment", () => {
    expect(parseMarkdown("a.md", `${updateChoices("Mine.", spec, [remove])}Below.\n`).map(block => block.text)).toEqual(["Mine.", "Below."]);
  });
});
