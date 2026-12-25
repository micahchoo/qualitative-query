// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { Answers } from "../src/answers";
import { choose, putBeside, type Pair, type PairHost, type Which } from "../src/pair";
import { Questions, type QuestionsHost } from "../src/questions";
import type { Block, Candidate } from "../src/types";
import { open, QUERY } from "./open-question";

const OTHER = "Queries/Loneliness.md", PATHS = [QUERY, OTHER] as const, ASKED = ["solitude", "loneliness"] as const, never = new AbortController().signal;
interface Rules { limit: number; threshold: number; adjacent: number; folder?: string }
const ask = (word: string, { limit, threshold, adjacent, folder }: Rules) => `\`\`\`qq\nquestion: What is ${word}?\nmode: generic\nthreshold: ${threshold}\nlimit: ${limit}\nadjacent: ${adjacent}\n${folder ? `folder: ${folder}\n` : ""}\`\`\`\n`;
/** A passage matches with the word in it, and the question takes the first ones, as many as its window. */
const byWord = (question: string, blocks: readonly Block[], limit: number, _signal?: AbortSignal, notes?: ReadonlySet<string>) => { const all = blocks.filter(({ path, text }) => (!notes || notes.has(path)) && text.includes(/\w+(?=\?)/.exec(question)![0])); return { candidates: all.slice(0, limit).map((block): Candidate => ({ ...block, lexicalScore: 1 })), truncated: all.length > limit }; };
const numbers = (seed: number) => { let state = seed; const below = (n: number) => (state = (state * 48271) % 2147483647) % n; return { below, pick: <T>(of: readonly T[]): T => of[below(of.length)] }; };

function vault(window = 1000, jev = true) {
  const v = open({}, { retrieve: byWord as never, jev }); v.view.unload();
  Object.assign(v.host.index, { excludes: (path: string) => !path.startsWith("Notes/") });
  const host = Object.assign(v.host, { privacy: v.privacy, openTries: () => [] }) as unknown as PairHost & QuestionsHost; host.settings.candidateLimit = window;
  const find = async () => { const all = await new Questions(host).all(); return PATHS.map(path => all.find(({ file }) => file?.path === path)!) as [typeof all[0], typeof all[0]]; };
  return { ...v, host, find, clear: () => { for (const path of [...v.contents.keys()]) if (path.startsWith("Notes/")) { v.contents.delete(path); v.files.delete(path); } }, beside: async () => putBeside(host, await find(), never),
    takeOut: async (pair: Pair, which: Which, row: Pair["rows"][0]) => { const question = (await find())[which]; v.write(PATHS[which], choose(host, question, pair.sides[which].spec, row.refs[which]!, false)(v.contents.get(PATHS[which])!)); } };
}
const said = async (v: ReturnType<typeof vault>, words: string) => (await v.beside()).rows.find(row => row.words().includes(words))!.about[0];
const rules: Rules = { limit: 9, threshold: 0.5, adjacent: 0 }, LAKE = "- loneliness on the lake .9\n  - solitude in the boat .9";

describe("why one question does not show a passage of the other", () => {
  it("speaks of the longer passage that was taken out, or of the part", async () => {
    const v = vault(); v.write(QUERY, ask("solitude", rules)); v.write(OTHER, ask("loneliness", rules)); v.write("Notes/Lake.md", LAKE); const clean = v.contents.get(OTHER)!;
    let pair = await v.beside(); expect(pair.rows).toHaveLength(1); await v.takeOut(pair, 1, pair.rows[0]); expect(await said(v, "boat")).toBe("You took it out of the second question, as a part of a longer passage.");
    v.write(OTHER, clean); pair = await v.beside(); await v.takeOut(pair, 0, pair.rows[0]); expect(await said(v, "lake")).toBe("You took a part of it out of the first question.");
  });
  it("speaks of the longer passage that the limit hides, also when neither shows it", async () => {
    const v = vault(); v.write(QUERY, ask("solitude", rules)); v.write(OTHER, ask("loneliness", { ...rules, limit: 1 })); v.write("Notes/Lake.md", LAKE); v.write("Notes/A.md", "loneliness .95");
    expect(await said(v, "boat")).toBe("Close: the second question finds it too, as a part of a longer passage, but shows 1 passage, and others come first.");
    v.write(QUERY, ask("solitude", { ...rules, limit: 1 })); v.write("Notes/B.md", "solitude .95"); expect((await v.beside()).notes.join()).toContain("Both questions also find 1 passage that neither shows");
  });
  it("does not say that it is no match when the question did not look so far", async () => {
    const v = vault(1); v.write(QUERY, ask("solitude", rules)); v.write(OTHER, ask("loneliness", rules)); v.write("Notes/A.md", "loneliness .9"); v.write("Notes/B.md", "solitude and loneliness .9");
    expect(await said(v, "solitude")).toMatch(/^The second question did not look so far: it takes the best 1 match/);
  });
  it("says what it knows of a note that questions skip, or that cannot be read", async () => {
    const v = vault(); v.write(QUERY, ask("solitude", rules)); v.write(OTHER, ask("loneliness", rules)); v.write("Notes/A.md", "solitude .9"); Object.assign(v.host.index, { excludes: () => true }); expect(await said(v, "solitude")).toContain("Questions skip the folder of this note now, so nothing is known");
  });

  /** The oracle asks the other question alone, without its limit, its minimum and its choices: what it shows then, it finds. */
  const rounds = async (seed: number, window: number) => {
    const { below, pick } = numbers(seed), v = vault(window), told: Record<string, number> = {}, word = () => pick(["solitude", "loneliness", "solitude and loneliness", "nothing"]), score = () => `.${below(9) + 1}`;
    const part = () => pick([() => `The ${word()} ${score()}`, () => `- one ${word()} ${score()}\n  - two ${word()} ${score()}\n  - three ${word()} ${score()}\n- four ${word()} ${score()}`, () => `> [!note] five ${word()}\n> ${word()} ${score()}\n> - six ${word()} ${score()}`, () => `1. ${word()} ${score()}\n   goes on ${word()}`, () => `| a | b |\n|---|---|\n| ${word()} | ${score()} |`])();
    for (let round = 0; round < 60; round++) {
      v.clear(); for (let i = 0; i < 7; i++) v.contents.set(`Notes/${pick(["F", "G"])}/n${i}.md`, `# Head\n\n${Array.from({ length: below(3) + 1 }, part).join("\n\n")}\n`); for (const path of v.contents.keys()) if (!v.files.has(path)) v.write(path, v.contents.get(path)!);
      const how = ([0, 1] as const).map((): Rules => ({ limit: below(6) + 1, threshold: pick([0, 0.5]), adjacent: pick([0, 0, 1]), folder: pick([undefined, undefined, "Notes/G"]) })), out: Block[][] = [[], []];
      for (const which of [0, 1] as const) v.write(PATHS[which], ask(ASKED[which], how[which]));
      for (let i = below(3); i; i--) { const pair = await v.beside(), row = pick(pair.rows), which = pick([0, 1] as const); if (row?.refs[which]) { out[which].push(pair.sides[which].answer.shown.find(({ judgement: { candidate } }) => pair.sides[which].answer.review.refs.get(candidate.id) === row.refs[which])!.judgement.candidate); await v.takeOut(pair, which, row); } }
      const { rows } = await v.beside();
      for (const { only, block, about: [why] } of rows) {
        if (only === undefined) continue;
        const other = 1 - only, share = (one: Block) => one.path === block.path && one.lineStart <= block.lineEnd && one.lineEnd >= block.lineStart, around = (one: Block) => one.lineStart <= block.lineStart && one.lineEnd >= block.lineEnd;
        const wide = await new Answers(v.host).to({ path: "Queries/x.md", text: ask(ASKED[other], { ...how[other], limit: 100, threshold: 0, adjacent: 0 }), block: undefined }, never), finds = wide.shown.map(({ judgement }) => judgement).filter(({ candidate }) => share(candidate)), took = out[other].filter(share), about = `${seed} ${round} ${block.path}:${block.lineStart} ${why}`, isPart = /a part of (it|these)/.test(why);
        const kind = (["not among the matches", "did not look so far", "You took", "near another passage", "below the minimum", "others come first", "does not look in this note"] as const).find(words => why.includes(words)); told[kind ?? why] = (told[kind ?? why] ?? 0) + 1;
        if (kind === "does not look in this note") { expect(block.path.startsWith("Notes/G"), about).toBe(false); continue; }
        if (kind === "not among the matches" || kind === "did not look so far") { expect(finds, about).toEqual([]); expect(took, about).toEqual([]); expect(wide.base.stats!.truncated, about).toBe(kind === "did not look so far"); continue; }
        if (kind === "near another passage") continue;
        const held = kind === "You took" ? took : finds.map(({ candidate }) => candidate); expect(held.some(around), about).toBe(!isPart); expect(held.length, about).toBeGreaterThan(0);
        if (kind === "below the minimum") expect(finds.some(({ score }) => score < how[other].threshold), about).toBe(true); else if (kind === "others come first") expect(finds.some(({ score }) => score >= how[other].threshold), about).toBe(true); else expect(kind, about).toBe("You took");
      }
    }
    return told;
  };
  it.each([3, 11, 29])("is true for each passage of a random vault: %i", async seed => { const told = await rounds(seed, 1000); for (const kind of ["not among the matches", "others come first", "below the minimum"]) expect(told[kind], JSON.stringify(told)).toBeGreaterThan(0); });
  it.each([5, 17])("is true when more matches than the window: %i", async seed => { expect((await rounds(seed, 4))["did not look so far"]).toBeGreaterThan(5); });
});
