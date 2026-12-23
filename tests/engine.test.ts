import "fake-indexeddb/auto";
import { recognize } from "../src/edited";
import { parseMarkdown } from "../src/markdown";
import { describe, expect, it, vi } from "vitest";
import { ScoresUnreadable, type ScoreCache } from "../src/score-cache";
import { engine as makeEngine, JEV } from "./helpers";
import type { Block, Candidate, Contribution, QuerySpec, Score } from "../src/types";

const block = (id: string, path: string, text: string): Block => ({ id, path, lineStart: 1, lineEnd: 1, text, searchText: text, kind: "paragraph", headingPath: [] });
const spec: QuerySpec = { question: "What defines conflict?", folder: "Queries", contextPaths: [], criteria: { mode: "generic" } };
const score = (value: number, contribution: Contribution = "other"): Score => ({ score: value, contribution, scores: {} });
/** Saved scores: what an earlier check stored, by the text that Jev read. */
const saved = (of: (passage: string, key: { context: string; question: string }) => Score | undefined) => {
  const value = (key: string) => { const named = JSON.parse(key); return typeof named.passage === "string" ? of(named.passage, named) : undefined; };
  return { get: async (key: string) => value(key), set: vi.fn(async () => {}) } as unknown as ScoreCache;
};
const conflicts = (count: number) => Array.from({ length: count }, (_, i) => block(`passage-${i}`, `note-${i}.md`, `Conflict evidence ${i}.`));

describe("query engine", () => {
  it("searches the whole vault, and puts explicit context in the offer", async () => {
    const corpus = [block("a", "a.md", "A conflict is a disagreement."), block("b", "b.md", "Conflict has conditions.")];
    const result = await makeEngine(JEV, () => corpus, path => path === "context.md" ? [block("ctx", path, "In this project conflict means a design disagreement.")] : []).run({ ...spec, contextPaths: ["context.md"] }, 10, 10, 0.4);
    expect(result.status).toBe("ready");
    expect(result.offer).toMatchObject({ context: "In this project conflict means a design disagreement.", model: JEV.model, batchSize: 1, asked: { question: spec.question, criteria: spec.criteria, contextPaths: ["context.md"] } });
    expect(result.offer!.passages.map(({ path, text }) => [path, text]).sort()).toEqual([["a.md", "A conflict is a disagreement."], ["b.md", "Conflict has conditions."]]);
  });
  it("shares scores for identical text, offers it once, and keeps the different places", async () => {
    const corpus = [block("a", "a.md", "same conflict passage"), block("b", "b.md", "same conflict passage")];
    const result = await makeEngine(JEV, () => corpus, undefined, "", saved(() => score(.8))).run(spec, 10, 10, 0.4);
    expect(result.judgements.map(item => item.candidate.path).sort()).toEqual(["a.md", "b.md"]); expect(result.offer).toBeUndefined();
    const waiting = await makeEngine(JEV, () => corpus).run(spec, 10, 10, 0.4);
    expect(waiting.offer!.passages).toHaveLength(1); expect(waiting.stats!.unjudged).toBe(2);
  });
  it("does not use a score that was given beside other context", async () => {
    let context = "The first meaning.";
    const cache = saved((_passage, key) => key.context === "The first meaning." ? score(.8) : undefined);
    const engine = makeEngine(JEV, () => [block("a", "a.md", "conflict definition")], () => [block("context", "context.md", context)], "", cache), asked = { ...spec, contextPaths: ["context.md"] };
    expect((await engine.run(asked, 10, 10, 0.4)).offer).toBeUndefined();
    context = "The edited meaning.";
    expect((await engine.run(asked, 10, 10, 0.4)).offer!.context).toBe("The edited meaning.");
  });
  it("orders default contributions before score order", async () => {
    const cache = saved(passage => passage.includes("condition") ? score(.99, "condition") : score(.9, "definition"));
    const result = await makeEngine(JEV, () => [block("c", "c.md", "condition conflict"), block("d", "d.md", "definition conflict")], undefined, "", cache).run({ ...spec, criteria: { mode: "default" } }, 10, 10, 0.05);
    expect(result.judgements.map(item => item.contribution)).toEqual(["definition", "condition"]);
  });
  it("deduplicates overlapping parent and child ranges", async () => {
    const parent = { ...block("parent", "a.md", "conflict parent\nchild text"), lineEnd: 3 }, child = { ...block("child", "a.md", "conflict child"), lineStart: 2, lineEnd: 3 };
    expect((await makeEngine(JEV, () => [parent, child]).run(spec, 10, 10, 0.4)).candidates.map(({ id }) => id)).toEqual(["child"]);
  });
  it("stops when its view has gone", async () => {
    const gone = new AbortController(), run = makeEngine(JEV, () => conflicts(3)).run(spec, 10, 10, 0.4, gone.signal);
    gone.abort(); await expect(run).rejects.toThrow(/cancelled/);
  });
});

it("reuses saved scores after a restart, and not for changed passages", async () => {
  const { ScoreCache } = await import("../src/score-cache");
  let corpus = [block("a", "a.md", "collective conflict resolution")];
  const cache = () => new ScoreCache({ read: async () => null }, { databaseName: "engine-restart" });
  const first = await makeEngine(JEV, () => corpus, undefined, "jev-v1", cache()).run(spec, 12, 8, 0.45);
  await cache().set(first.offer!.passages[0].key, score(.9));
  const second = makeEngine(JEV, () => corpus, undefined, "jev-v1", cache()), again = await second.run(spec, 12, 8, 0.45);
  expect(again.judgements).toHaveLength(1); expect(again.offer).toBeUndefined();
  corpus = [block("a", "a.md", "collective conflict resolution revised")];
  expect((await second.run(spec, 12, 8, 0.45)).offer!.passages).toHaveLength(1);
});

it("leaves out passages that are too long, and shows them as matches", async () => {
  const result = await makeEngine(JEV, () => [block("a", "a.md", `conflict ${"long ".repeat(5000)}`), block("b", "b.md", "conflict definition")], undefined, "", saved(() => score(.9))).run(spec, 12, 8, 0.45);
  expect(result.judgements.map(value => [value.candidate.id, value.unjudged])).toEqual([["b", undefined], ["a", true]]);
  expect(result.warning).toContain("1 passage is too long for Jev to judge"); expect(result.offer).toBeUndefined(); expect(result.stats).toMatchObject({ checked: 1, skipped: 1, unjudged: 0 });
});

it("shows local retrieval without a key and does not apply Jev probability thresholds", async () => {
  const result = await makeEngine(null, () => parseMarkdown("source.md", "Mediation resolves conflict.")).run({ ...spec, question: "conflict" }, 12, 8, 1);
  expect(result).toMatchObject({ status: "ready", selection: "local" }); expect(result.offer).toBeUndefined();
  expect(result.judgements).toHaveLength(1); expect(result.warning).toContain("Jev API key");
});

it("offers a thousand candidates without widening the displayed result limit", async () => {
  const result = await makeEngine(JEV, () => conflicts(1000)).run({ ...spec, limit: 6 }, 1000, 8, 0.5);
  expect(result.candidates).toHaveLength(1000); expect(result.offer!.passages).toHaveLength(1000); expect(result.judgements).toHaveLength(6);
});

it("offers the best local match first", async () => {
  const corpus = conflicts(40), retrieval = () => ({ candidates: corpus.map((b, i) => ({ ...b, lexicalScore: i })) });
  const result = await makeEngine(JEV, () => corpus, undefined, "", undefined, retrieval).run(spec, 1000, 6, .5);
  expect(result.offer!.passages.map(({ text }) => text)).toEqual(corpus.map(({ text }) => text).reverse());
});

it("takes in the answers that came since, without a new search, and stops offering what has one or is on its way", async () => {
  const retrieve = vi.fn(() => ({ candidates: conflicts(4).map((b, i): Candidate => ({ ...b, lexicalScore: 4 - i })) })), checks = { answers: new Map<string, Score>(), underWay: new Map<string, string>(), refused: new Map<string, number>() };
  const result = await makeEngine(JEV, () => conflicts(4), undefined, "", undefined, retrieve, checks).run(spec, 10, 10, .5);
  const [first, second, third] = result.offer!.passages;
  checks.answers.set(first.key, score(.1)); checks.answers.set(second.key, score(.9)); checks.underWay.set(third.key, "q");
  const next = result.update!();
  expect(next.judgements.map(({ candidate, unjudged }) => [candidate.id, unjudged])).toEqual([["passage-1", undefined], ["passage-2", true], ["passage-3", true]]);
  expect(next.belowThreshold!.map(({ candidate }) => candidate.id)).toEqual(["passage-0"]);
  expect(next.offer!.passages.map(({ text }) => text)).toEqual(["Conflict evidence 3."]); expect(next.stats).toMatchObject({ checked: 2, passed: 1, unjudged: 2 });
  expect(retrieve).toHaveBeenCalledTimes(1);
});

it("uses a score wherever its text moves, and not after a heading, a rule or the model changed", async () => {
  const { ScoreCache } = await import("../src/score-cache");
  const cache = new ScoreCache({ read: async () => null }, { databaseName: "content-moves" });
  let corpus = [block("old", "old.md", "conflict evidence")];
  const on = (model: string) => makeEngine(JEV, () => corpus, undefined, model, cache);
  await cache.set((await on("model-a").run(spec, 1000, 6, .5)).offer!.passages[0].key, score(.9));
  corpus = [{ ...block("new", "new.md", "conflict evidence"), lineStart: 50, lineEnd: 50 }];
  const moved = await on("model-a").run(spec, 1000, 6, .5); expect(moved.judgements[0].candidate.path).toBe("new.md"); expect(moved.offer).toBeUndefined();
  expect((await on("model-b").run(spec, 1000, 6, .5)).offer).toBeDefined();
  expect((await on("model-a").run({ ...spec, criteria: { mode: "generic", instructions: "Different rubric" } }, 1000, 6, .5)).offer).toBeDefined();
  corpus[0].headingPath = ["Changed meaning"]; expect((await on("model-a").run(spec, 1000, 6, .5)).offer).toBeDefined();
  await cache.close();
});

it("promotes legacy location scores using batched lookups", async () => {
  const value = { score: .9, contribution: "other" as const, scores: { relevant: .9 } }, stored = new Map<string, typeof value>();
  const getMany = vi.fn(async (keys: string[]) => new Map(keys.flatMap(key => JSON.parse(key).candidate ? [[key, value] as const] : stored.has(key) ? [[key, stored.get(key)!] as const] : [])));
  const cache = { get: vi.fn(), getMany, set: vi.fn(async (key: string, v: typeof value) => { stored.set(key, v); }) };
  const result = await makeEngine(JEV, () => [block("a", "a.md", "conflict evidence")], undefined, "old-namespace", cache).run(spec, 1000, 6, .5);
  expect(result.judgements).toHaveLength(1); expect(result.offer).toBeUndefined();
  expect(cache.get).not.toHaveBeenCalled(); expect(cache.set).toHaveBeenCalledTimes(1);
  expect(JSON.parse([...stored.keys()][0])).toMatchObject({ keyVersion: 2, passage: "conflict evidence" });
});

it("says in the offer that saved scores could not be read", async () => {
  const cache = { get: vi.fn(), set: vi.fn(), getMany: async () => { throw new ScoresUnreadable(new Map(), new Error("closed")); } };
  expect((await makeEngine(JEV, () => conflicts(2), undefined, "", cache as never).run(spec, 10, 6, .5)).offer).toMatchObject({ scoresUnread: true });
});

it("keeps the warning of local search", async () => {
  const corpus = conflicts(1), retrieve = () => ({ candidates: corpus.map(candidate => ({ ...candidate, lexicalScore: 1 })), warning: "Keyword fallback for this question." });
  expect((await makeEngine(JEV, () => corpus, undefined, "", saved(() => score(.9)), retrieve).run(spec, 10, 6, 0.5)).warning).toBe("Keyword fallback for this question.");
});

it("accounts for rejected scores and reuses them after lowering the threshold", async () => {
  const engine = makeEngine(JEV, () => [block("a", "a.md", "Conflict one"), block("b", "b.md", "Conflict two")], undefined, "", saved(passage => score(passage.includes("one") ? .8 : .2)));
  const first = await engine.run(spec, 10, 6, 0.5);
  expect(first.stats).toMatchObject({ checked: 2, passed: 1, skipped: 0 }); expect(first.belowThreshold?.map(j => j.score)).toEqual([0.2]); expect(first.judgements).toHaveLength(1);
  const second = await engine.run(spec, 10, 6, 0.1);
  expect(second.stats).toMatchObject({ checked: 2, passed: 2 }); expect(second.belowThreshold).toEqual([]);
  const none = await engine.run(spec, 10, 6, 0.95); expect(none.status).toBe("empty"); expect(none.belowThreshold).toHaveLength(2);
});

it("deduplicates ordered context ranges with linear position work", async () => {
  let reads = 0;
  const context = Array.from({ length: 10_000 }, (_, i) => ({ ...block(String(i), "context.md", "x"), get lineStart() { reads++; return i * 2 + 1; }, lineEnd: i * 2 + 1 }));
  await makeEngine(null, () => [], () => context).run({ ...spec, contextPaths: ["context.md"] }, 10, 10, 0.5);
  expect(reads).toBeLessThan(10_000 * 10);
});

it("keeps the original context overlap/span/tie behavior across disjoint ranges", async () => {
  const at = (id: string, text: string, lineStart: number, lineEnd: number) => ({ ...block(id, "context.md", text), lineStart, lineEnd });
  const context = [at("a", "short", 1, 2), at("b", "parent", 1, 5), at("c", "child", 3, 4), at("d", "next", 8, 9), at("e", "equal-range duplicate", 8, 9)];
  expect((await makeEngine(JEV, () => [block("source", "source.md", "conflict")], () => context).run({ ...spec, contextPaths: ["context.md"] }, 10, 10, 0.5)).offer!.context).toBe("parent\n\nnext");
});

it("judges the overlapping passage the reader placed", async () => {
  const blocks = parseMarkdown("list.md", "- parent about solitude and solitude\n  - child solitude");
  const run = (placed: string[]) => makeEngine(JEV, () => blocks).run({ ...spec, question: "solitude" }, 10, 5, .5, undefined, new Set(placed));
  for (const { id } of blocks) expect((await run([id])).judgements.map(value => value.candidate.id)).toEqual([id]);
});

it("keeps a judged list item in place when, after an edit, the list that holds it matches better", async () => {
  const ask = { ...spec, question: "solitude" }, before = parseMarkdown("a.md", "- parent item\n  - child solitude solitude"), after = parseMarkdown("a.md", "- parent solitude solitude solitude\n  - child solitude, said otherwise");
  const cache = () => saved(passage => /^- parent item\n {2}- child solitude solitude$/.test(passage) ? score(.9) : undefined), found = async (blocks: Block[]) => (await makeEngine(JEV, () => blocks, undefined, "", cache()).run(ask, 10, 10, .5)).judgements.map(({ candidate, changed }) => [candidate.lineStart, changed]);
  expect(await found(before)).toEqual([[2, undefined]]); expect((await found(after))[0][0]).toBe(1);
  recognize(before, after); after[0].before = undefined; expect(await found(after)).toEqual([[2, true]]);
});
