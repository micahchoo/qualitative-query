import { expect, it } from "vitest";
import { applyChoices, inclusionFor, readChoices, updateChoices } from "../src/manual-selection";
import { parseMarkdown } from "../src/markdown";
import type { Block, Judgement, QueryResult, QuerySpec } from "../src/types";
type Entry = Awaited<ReturnType<typeof inclusionFor>>;
const updateInclusions = (text: string, spec: QuerySpec, entry: Entry, include: boolean) => updateChoices(text, spec, [include ? { kind: "include", entry, clears: [] } : { kind: "undo-include", entry }]);
const applyInclusions = async (text: string, spec: QuerySpec, result: QueryResult, blocks: Block[]) => applyChoices(readChoices(text, spec), result, path => blocks.filter(block => block.path === path));
const spec: QuerySpec = { question: "What matters?", folder: "Queries", criteria: { mode: "generic" }, contextPaths: [], limit: 1, threshold: .5 };
const blocks = parseMarkdown("source.md", "Automatic passage.\n\nChosen passage.");
const judgement = (index: number, score: number): Judgement => ({ candidate: { ...blocks[index], lexicalScore: 1 }, score, contribution: "other", scores: { relevant: score } });
const automatic = judgement(0, .9), below = judgement(1, .2);
const result: QueryResult = { status: "ready", selection: "jev", candidates: [], judgements: [automatic], belowThreshold: [below] };
it("persists a manual addition outside the limit without changing scores, and undoes it", async () => {
  const entry = await inclusionFor(below);
  const text = updateInclusions("# Question\n", spec, entry, true);
  const selected = await applyInclusions(text, { ...spec, threshold: .7 }, result, blocks);
  expect(selected.result.judgements).toHaveLength(2);
  expect(selected.result.judgements[1]).toMatchObject({ score: .2, manuallyIncluded: true });
  expect(selected.result.belowThreshold).toEqual([]);
  expect(selected.missing).toEqual([]);
  const undone = await applyInclusions(updateInclusions(text, spec, entry, false), spec, result, blocks);
  expect(undone.result.judgements).toEqual([automatic]);
  expect(undone.result.belowThreshold).toEqual([below]);
});
it("restores a selection outside the retrieval window and tolerates line shifts and baked IDs", async () => {
  const text = updateInclusions("", spec, await inclusionFor(below), true);
  const moved = parseMarkdown("source.md", "New first paragraph.\n\nAutomatic passage.\n\nChosen passage. ^saved-id");
  const restored = await applyInclusions(text, spec, { status: "empty", candidates: [], judgements: [] }, moved);
  expect(restored.result.status).toBe("ready");
  expect(restored.result.judgements[0].candidate.lineStart).toBe(5);
  expect(restored.result.judgements[0].manuallyIncluded).toBe(true);
});
it("flags missing or ambiguous sources, does not reuse stale text, and permits removal", async () => {
  const entry = await inclusionFor(below), text = updateInclusions("", spec, entry, true);
  for (const source of ["Changed passage.", "Chosen passage.\n\nChosen passage."]) {
    const restored = await applyInclusions(text, spec, result, parseMarkdown("source.md", source));
    expect(restored.missing).toHaveLength(1);
    expect(restored.result.judgements).toEqual([automatic]);
    expect(updateInclusions(text, spec, restored.missing[0].entry, false)).not.toContain("qualitative-query-inclusions");
  }
});
it("keeps different questions separate and rejects corrupt persistence", async () => {
  const text = updateInclusions("", spec, await inclusionFor(below), true);
  expect((await applyInclusions(text, { ...spec, question: "Another question" }, result, blocks)).result.judgements).toEqual([automatic]);
  await expect(applyInclusions("<!-- qualitative-query-inclusions: broken -->", spec, result, blocks)).rejects.toThrow("could not be read");
});
it("does not duplicate a manually included passage when it later qualifies automatically", async () => {
  const text = updateInclusions("", spec, await inclusionFor(below), true);
  const qualified = { ...below, score: .8 };
  const restored = await applyInclusions(text, spec, { ...result, judgements: [qualified], belowThreshold: [] }, blocks);
  expect(restored.result.judgements).toHaveLength(1);
  expect(restored.result.judgements[0]).toMatchObject({ score: .8, manuallyIncluded: true });
});
it("loads a comment written by 0.3.15", async () => {
  // Captured from the released plugin; do not regenerate.
  const text = "# What is solitude\n\n<!-- qualitative-query-inclusions: %7B%22key%22%3A%22%5B%5C%22What%20is%20solitude%3F%5C%22%2C%7B%5C%22mode%5C%22%3A%5C%22generic%5C%22%7D%2C%5B%5D%5D%22%2C%22entries%22%3A%5B%7B%22path%22%3A%22Notes%2FKitchen.md%22%2C%22fingerprint%22%3A%22e03d4e1f8fe1ae373002a21f0ac4966b942881c3a2266837e87a6bfe08150f9a%22%2C%22score%22%3A0.2%2C%22contribution%22%3A%22other%22%2C%22scores%22%3A%7B%22relevant%22%3A0.2%7D%7D%5D%7D -->\n";
  const asked: QuerySpec = { question: "What is solitude?", folder: "Queries", criteria: { mode: "generic" }, contextPaths: [] };
  const kitchen = parseMarkdown("Notes/Kitchen.md", "# Kitchen\n\nThe solitude setting on the oven was a printing mistake.\n\nNobody asked the baker about solitude.\n");
  const loaded = await applyInclusions(text, asked, { status: "empty", candidates: [], judgements: [] }, kitchen);
  expect(loaded.missing).toEqual([]);
  expect(loaded.result.judgements).toHaveLength(1);
  expect(loaded.result.judgements[0]).toMatchObject({ score: .2, manuallyIncluded: true });
  // And a removal beside it leaves that comment exactly as 0.3.15 wrote it.
  const comment = text.split("\n")[2];
  expect(updateChoices(text, asked, [{ kind: "remove", passage: loaded.refs.get(loaded.result.judgements[0].candidate.id)! }])).toContain(comment);
});
