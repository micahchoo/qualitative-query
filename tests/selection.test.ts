import { describe, expect, it } from "vitest";
import { visibleSelection } from "../src/selection";
import { expandBlock, parseMarkdown } from "../src/markdown";
import type { Block, Judgement } from "../src/types";

const blocks = parseMarkdown("source.md", "First passage.\n\nSecond passage.\n\nThird passage.");
const judge = (block: Block, extra: Partial<Judgement> = {}): Judgement => ({ candidate: { ...block, lexicalScore: 1 }, score: 1, contribution: "other", scores: {}, ...extra });
/** Widening by one covers the whole note, so every later passage sits inside the first. */
const wholeNote = (candidate: Block): Block => ({ ...candidate, lineStart: 1, lineEnd: 5 });

describe("the Selection", () => {
  it("keeps every passage when nothing is widened", () => {
    const shown = visibleSelection(blocks.map(block => judge(block)), 0, wholeNote);
    expect(shown.map(passage => passage.block.id)).toEqual(blocks.map(block => block.id));
  });
  it("drops a passage an earlier widened one already covers", () => {
    const shown = visibleSelection(blocks.map(block => judge(block)), 1, wholeNote);
    expect(shown).toHaveLength(1);
    expect(shown[0].judgement.candidate.id).toBe(blocks[0].id);
    expect(shown[0].block.lineEnd).toBe(5);
  });
  it("never drops a manually included passage", () => {
    const shown = visibleSelection([judge(blocks[0]), judge(blocks[1], { manuallyIncluded: true }), judge(blocks[2])], 1, wholeNote);
    expect(shown.map(passage => passage.judgement.candidate.id)).toEqual([blocks[0].id, blocks[1].id]);
  });
  it("only a passage on the same note can cover another", () => {
    const other = parseMarkdown("other.md", "Elsewhere.")[0];
    const shown = visibleSelection([judge(blocks[0]), judge(other)], 1, wholeNote);
    expect(shown).toHaveLength(2);
  });
  it("a match newer than the order never hides a placed passage, and does not repeat it", () => {
    const [placed, fresh] = blocks, wide = (candidate: Block): Block => ({ ...candidate, lineStart: 1, lineEnd: 3 });
    const shown = visibleSelection([judge(fresh), judge(placed, { place: 0 })], 1, wide);
    expect(shown.map(passage => [passage.judgement.candidate.id, passage.block.lineStart, passage.block.lineEnd])).toEqual([[placed.id, 1, 3], [fresh.id, 3, 3]]);
  });
  it("a placed passage covered by another placed one keeps its row, with its own words", () => {
    const shown = visibleSelection([judge(blocks[0], { place: 1 }), judge(blocks[1], { place: 0 })], 1, wholeNote);
    expect(shown.map(passage => [passage.judgement.candidate.id, passage.block.lineEnd])).toEqual([[blocks[1].id, 3], [blocks[0].id, 5]]);
  });
  it("a passage that was hidden when the order was set stays hidden", () => {
    expect(visibleSelection([judge(blocks[0], { place: 0 }), judge(blocks[1], { place: 1, under: true })], 1, wholeNote)).toHaveLength(1);
  });
});

it("does not hide a passage that stands between two lists whose items are shown together", () => {
  const blocks = parseMarkdown("a.md", "- One\n- Two\n\n> Between the lists.\n\n- Three"), judged = blocks.map((block, i) => ({ candidate: { ...block, lexicalScore: 1 }, score: 1 - i / 10, contribution: "other" as const, scores: {} }));
  const wanted = judged.filter(({ candidate }) => /Two|Between/.test(candidate.text)), shown = visibleSelection(wanted, 1, (candidate, adjacent) => expandBlock(candidate, blocks, adjacent));
  expect(shown.map(({ judgement }) => judgement.candidate.text)).toEqual(["- Two", "> Between the lists."]); expect(shown[0].block.text).not.toContain("Between");
});
