import { describe, expect, it } from "vitest";
import { recognize } from "../src/edited";
import { parseMarkdown } from "../src/markdown";
import type { Block } from "../src/types";

/** What each passage is known to have said before, after these versions of one note. */
function after(...versions: string[]): Record<string, string[]> {
  let blocks: Block[] = [];
  for (const text of versions) { const next = parseMarkdown("N.md", text); recognize(blocks, next); blocks = next; }
  return Object.fromEntries(blocks.filter(block => block.before).map(block => [block.text, block.before!.map(({ text }) => text)]));
}

describe("an edited passage is known again", () => {
  it.each<[string, string, string, Record<string, string[]>]>([
    ["one word corrected", "A is teh state.\n\nB is here.", "A is the state.\n\nB is here.", { "A is the state.": ["A is teh state."] }],
    ["a new passage above it", "A is teh state.\n\nB is here.", "New words first.\n\nA is the state.\n\nB is here.", { "A is the state.": ["A is teh state."] }],
    ["one of two equal passages, the first", "Same words here.\n\nSame words here.", "Same words there.\n\nSame words here.", { "Same words there.": ["Same words here."] }],
    ["one of two equal passages, the second", "Same words here.\n\nSame words here.", "Same words here.\n\nSame words there.", { "Same words there.": ["Same words here."] }],
    ["its heading corrected", "# Hed\n\nOne passage.\n\nTwo passage.", "# Head\n\nOne passage.\n\nTwo passage.", { "One passage.": ["One passage."], "Two passage.": ["Two passage."] }],
    ["written again under the same block ID", "Old words. ^own\n\nMiddle.", "Middle.\n\nQuite different. ^own", { "Quite different. ^own": ["Old words. ^own"] }],
    ["a quote with an ID below it", "> old quote\n\n^q1\n\nEnd.", "> wholly new\n\n^q1\n\nEnd.", { "> wholly new": ["> old quote"] }],
    ["two edited in one save", "Alpha one two three.\n\nBravo four five six.", "Alpha one two 3.\n\nBravo four five 6.", { "Alpha one two 3.": ["Alpha one two three."], "Bravo four five 6.": ["Bravo four five six."] }],
    ["a list item, and the list that holds it", "- parent item\n  - child teh one\n  - child two", "- parent item\n  - child the one\n  - child two", { "- parent item\n  - child the one\n  - child two": ["- parent item\n  - child teh one\n  - child two"], "  - child the one": ["  - child teh one"] }],
    ["words without spaces", "孤独是一种选择的状态。", "孤独是一种选泽的状态。", { "孤独是一种选泽的状态。": ["孤独是一种选择的状态。"] }],
  ])("%s", (_name, old, now, known) => { expect(after(old, now)).toEqual(known); });

  it.each([
    ["other words in its place", "A is the state of rest.\n\nEnd.", "Bread rises in a warm oven.\n\nEnd."],
    ["deleted", "A is the state.\n\nB is here.", "B is here."],
    ["one that fits two equally well", "The same words, one.", "The same words, two.\n\nThe same words, six."],
    ["only moved", "One here.\n\nTwo there.", "Two there.\n\nOne here."],
    ["only given an ID by Save", "One here.\n\nTwo there.", "One here. ^qq-1\n\nTwo there."],
  ])("not: %s", (_name, old, now) => { expect(after(old, now)).toEqual({}); });

  it("through many saves, with the first text kept", () => {
    const versions = Array.from({ length: 80 }, (_, i) => `The passage that grows ${"word ".repeat(i)}end.`);
    const [before] = Object.values(after(...versions, `${versions[79]}\n\nAnother one.`));
    expect(before).toHaveLength(50); expect(before[0]).toBe(versions[78]); expect(before[49]).toBe(versions[0]);
  });
  it("in a note of which every passage changed at once", () => {
    const note = (word: string) => Array.from({ length: 400 }, (_, i) => `Passage ${i} of the long note says ${word} again.`).join("\n\n");
    const started = performance.now(), known = after(note("solitude"), note("loneliness"));
    expect(Object.keys(known)).toHaveLength(400); expect(known["Passage 7 of the long note says loneliness again."]).toEqual(["Passage 7 of the long note says solitude again."]);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
