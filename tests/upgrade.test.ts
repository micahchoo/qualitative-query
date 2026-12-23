import { expect, it } from "vitest";
import { parseMarkdown, withoutBlockIds } from "../src/markdown";
import { planBlockIds } from "../src/bake";
import { readContextBlocks } from "../src/context";
import stored from "./fixtures/scores-0.4.0.json";
import { engine, JEV } from "./helpers";
import { CONTEXTS, NAMESPACES, NOTES, spec, vaultOf } from "./old-scores";

/** The same notes after Save gave more of their paragraphs an ID. */
const withIds = Object.fromEntries(Object.entries(NOTES).map(([path, text]) => { let n = 0; return [path, text.replace(/^(Solitude plain|Background one|Background two)\.$/gm, whole => `${whole} ^qq-new-${n++}`)]; }));
/** Save in this version: every paragraph and list without an ID gets one, with the IDs that Save makes. */
const saved = Object.fromEntries(Object.entries(NOTES).map(([path, text]) => [path, planBlockIds(text, parseMarkdown(path, text).filter(block => block.kind !== "heading" && block.kind !== "yaml" && withoutBlockIds(block.text).trim()).filter((block, i, all) => !all.some((other, j) => j < i && other.lineStart <= block.lineEnd && block.lineStart <= other.lineEnd))).text]));
/** Save in 0.4.0, on two paragraphs of the context, after the scores were made. */
let id = 0; const older = Object.fromEntries(Object.entries(NOTES).map(([path, text]) => [path, text.replace(/^(Background one|Background two)\.$/gm, whole => `${whole} ^qq-0b0e7a1c-6a2f-4c39-9d5e-00000000000${id++}`)]));

for (const [when, notes] of [["unchanged notes", NOTES], ["notes that got block IDs since", withIds], ["notes that this version saved from", saved], ["context that 0.4.0 saved from since", older]] as const)
  it.each(NAMESPACES.flatMap(namespace => Object.keys(CONTEXTS).map(name => [namespace, name])))(`finds every score 0.4.0 stored: ${when}, %s, context %s`, async (namespace, name) => {
    const scores = (stored as unknown as Record<string, Record<string, never>>)[`${namespace} ${name}`], app = vaultOf(notes);
    const cache = { get: async (key: string) => scores[key], set: async () => {} };
    const result = await engine(JEV, () => parseMarkdown("Notes/A.md", notes["Notes/A.md"]), path => readContextBlocks(app, path), namespace, cache as never).run(spec(CONTEXTS[name]), 100, 100, .1);
    expect(Object.keys(scores).length).toBeGreaterThanOrEqual(5);
    expect(result.offer).toBeUndefined();
    expect(result.stats).toMatchObject({ checked: Object.keys(scores).length, unjudged: 0 });
  });

it("gives a context note the same scores before and after Save, also when it saved a quote or a table", async () => {
  const text = "Intro.\n\n> quoted\n\n| a | b |\n|---|---|\n| x | 2 |\n\nEnd.\n", once = (note: string) => planBlockIds(note, parseMarkdown("C.md", note).filter(block => withoutBlockIds(block.text).trim())).text;
  const read = async (note: string) => { return (await engine(JEV, () => parseMarkdown("Notes/A.md", "Solitude."), path => readContextBlocks(vaultOf({ "C.md": note }), path), "n").run(spec(["C.md"]), 10, 10, .1)).offer!.context; };
  expect(once(text).match(/\^qq-/g)).toHaveLength(4); expect(await read(once(text))).toBe(await read(text));
});

it("ranks passages the same before and after Save, so a list does not give way to its items", async () => {
  const text = "# L\n\n- Solitude parent x\n  - child solitude one ^c1\n  - child solitude two\n\n- Solitude other\n\nSolitude alone here.\n";
  const saved = planBlockIds(text, parseMarkdown("Notes/A.md", text).filter(block => block.kind === "list" && !/^\s/.test(block.text) && !block.parentId || block.kind === "paragraph")).text;
  const found = async (note: string) => { return (await engine(JEV, () => parseMarkdown("Notes/A.md", note)).run({ ...spec([]), question: "What is solitude alone?" }, 100, 100, .1)).offer!.passages.map(({ text }) => text); };
  expect(saved).toContain("^qq-"); expect(await found(saved)).toEqual(await found(text));
  expect(parseMarkdown("Notes/A.md", saved).map(block => block.searchText).join()).not.toContain("^");
});

it.each(["  ", "\t", " \t "])("finds the score 0.4.0 gave a passage that ends in “%s”, before and after Save", async end => {
  const note = `Solitude one${end}\nand more${end}\n\n- Solitude two${end}\n  - child${end}\n`, passages = [`Solitude one${end}\nand more${end}`, `- Solitude two${end}\n  - child${end}`];
  const read = (version: string) => () => parseMarkdown("Notes/A.md", version);
  const cache = { get: async (key: string) => passages.includes(JSON.parse(key).passage) ? { score: .9, contribution: "other", scores: {} } : undefined, set: async () => {} };
  const after = planBlockIds(note, read(note)().filter(block => !block.parentId)).text; expect(after.match(/ \^qq-/g)).toHaveLength(2);
  const by040 = note.replace(/more\s*?$/m, `more${end} ^qq-0b0e7a1c-6a2f-4c39-9d5e-000000000000`);
  for (const version of [note, after, by040]) {
    const result = await engine(JEV, read(version), undefined, "n", cache as never).run({ ...spec([]), question: "Solitude one two" }, 10, 10, .1);
    expect(result.offer).toBeUndefined(); expect(result.stats!.checked).toBe(2);
  }
  const texts = async (version: string) => (await engine(JEV, read(version)).run({ ...spec([]), question: "Solitude one two" }, 10, 10, .1)).offer!.passages.map(({ text }) => text);
  expect(await texts(after)).toEqual(await texts(note));
});
