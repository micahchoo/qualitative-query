// @vitest-environment jsdom
import { expect, it } from "vitest";
import { claimsNothing, findings, isAgainst, overview, sentenceFrom, verdict, whyFound } from "../src/against";
import { sharedWords } from "../src/search";
import type { ShownPassage } from "../src/selection";
import { againstStateOf, Tries } from "../src/tries";
import type { Block, Judgement, QueryStats } from "../src/types";
import { AGAINST, blockOf, lookingFor, newWording, OWN, specOf, wordingOf } from "../src/wording";
import { PrivateNotes } from "../src/private-notes";
import { open } from "./open-question";
import { openTry } from "./open-try";

const SENTENCE = "Solitude makes people calm.";
const judgement = (more: Partial<Judgement> = {}): Judgement => ({ candidate: { id: "a" } as Judgement["candidate"], score: 0.9, contribution: "other", scores: {}, ...more });
const shown = (...all: Judgement[]): ShownPassage[] => all.map(judgement => ({ judgement, block: judgement.candidate, covers: [] }));
const stats = (more: Partial<QueryStats>): QueryStats => ({ searchable: 500, shortlisted: 40, overlapRemoved: 0, windowLimit: 100, truncated: false, checked: 0, skipped: 0, private: 0, privateNotes: 0, held: 0, unjudged: 0, changed: 0, passed: 0, contextChars: 0, threshold: 0.5, ...more });

it("calls a passage an objection only when the person or Jev said so", () => {
  expect(verdict(judgement(), "local")).toBe("Nobody judged this");
  expect(verdict(judgement({ unjudged: true }), "jev")).toBe("Nobody judged this");
  expect(verdict(judgement({ score: 0.83 }), "jev")).toBe("Jev: argues against it · 0.83");
  expect(verdict(judgement({ score: 0.62 }), "jev")).toBe("Jev: perhaps argues against it · 0.62");
  expect(verdict(judgement({ score: 0.2, manuallyIncluded: true }), "jev")).toBe("You: argues against it · Jev: does not argue against it · 0.20");
  expect(findings(shown(judgement(), judgement({ manuallyIncluded: true })), "local")).toHaveLength(1);
  expect(findings(shown(judgement(), judgement({ unjudged: true }), judgement({ score: 0.4 })), "jev")).toHaveLength(1);
  expect(findings(shown(judgement({ kept: { why: "x", marked: true } })), "jev")).toHaveLength(0);
});

it("never says that nothing argues against the sentence, whatever was found", () => {
  const all = [overview({ stats: stats({}), selection: "local" }, []), overview({ stats: stats({ shortlisted: 0 }), selection: "local" }, []), overview({ stats: stats({ checked: 40 }), selection: "jev" }, []), overview({ stats: stats({ checked: 40, passed: 3 }), selection: "jev" }, shown(judgement({ manuallyIncluded: true })))];
  for (const text of all) expect(text).toContain("does not show that nothing argues against");
  expect(all[0]).toContain("Nobody judged them"); expect(all[2]).toContain("Jev judged 40 of the 40 passages near your sentence, and gave none of them 0.5 or more."); expect(all[3]).toContain("You said it of 1. Nobody looked at the other 460 of 500 passages");
});

it("says so too when every passage is near the sentence, and does not say that nobody judged what the person judged", () => {
  const small = stats({ searchable: 40, shortlisted: 40 }), [said] = [overview({ stats: small, selection: "local" }, shown(judgement({ manuallyIncluded: true })))];
  for (const text of [said, overview({ stats: small, selection: "local" }, []), overview({ stats: { ...small, checked: 40 }, selection: "jev" }, [])]) expect(text).toContain("does not show that nothing argues against");
  expect(said).toContain("You said it of 1."); expect(said).not.toContain("Nobody judged them");
});

it("says why a passage was found, by words that both have", () => {
  const block = (text: string) => ({ text, searchText: text }) as Block;
  expect(sharedWords("The Home makes people calm at home", "People stay HOME")).toEqual(["Home", "people"]);
  expect(whyFound("Home makes people calm", block("At home, nobody"))).toBe("Found because it shares “Home”.");
  expect(whyFound("Home makes people calm", block("A flat"))).toBe("Found by its meaning. It shares no word with your sentence.");
});

it("takes one line from a selection, and leaves links as they are", () => {
  expect(sentenceFrom("> - [ ] Work at [[Home]] is better. ^qq-1\n> 1. It is quiet.\n%% mine %%\n")).toBe("Work at [[Home]] is better. It is quiet.");
  expect(sentenceFrom("#tag stays, -5 too")).toBe("#tag stays, -5 too");
  expect([claimsNothing("Is it so?"), claimsNothing("“Is it so?”"), claimsNothing("It is so.")]).toEqual([true, true, false]);
});

it("is known again from its note, and 0.11.0 gets its rules in what a tab keeps", () => {
  const wording = newWording({ question: SENTENCE, lookFor: AGAINST, exclude: "Poems" }), spec = specOf(wording), privacy = new PrivateNotes({} as never, {} as never);
  expect(isAgainst(spec.criteria)).toBe(true); expect(wordingOf(spec)).toMatchObject({ lookFor: AGAINST, include: "", exclude: "Poems", limit: 12 });
  const tries = new Tries(); tries.change(wording);
  const [entry] = tries.state().tries; expect(entry.wording.lookFor).toBe(OWN); expect(blockOf(entry.wording)).toBe(blockOf(wording));
  const again = new Tries(); expect(again.load(JSON.parse(JSON.stringify(tries.state())), privacy.origins)).toBe(true); expect(again.now.wording).toEqual(wording);
});

it.each([0.8, 0.5, 0.3])("says of the fold only what is true for each passage in it, with a minimum of %s", async threshold => {
  const notes = { "Notes/A.md": "Alpha solitude .9", "Notes/B.md": "Bravo solitude .62", "Notes/C.md": "Charlie solitude .4", "Notes/D.md": "Delta solitude .1" };
  const v = open(notes, { fence: blockOf(newWording({ question: "Solitude is good.", lookFor: AGAINST, threshold })) }); for (let i = 0; i < 200 && !/below minimum/.test(v.el.textContent!); i++) await new Promise(resolve => setTimeout(resolve, 10));
  const fold = v.el.querySelector(".qq-below > summary")!.textContent; expect(fold).toBe(`${[0.9, 0.62, 0.4, 0.1].filter(score => score < threshold).length} passage${threshold === 0.3 ? "" : "s"} below minimum score`);
});

it("changes the usual limit with the preset, and leaves one that the person set", () => {
  expect(lookingFor(AGAINST, newWording())).toEqual({ lookFor: AGAINST, limit: 12 }); expect(lookingFor("relevant", newWording({ lookFor: AGAINST }))).toEqual({ lookFor: "relevant", limit: 6 });
  expect(lookingFor(AGAINST, newWording({ limit: 9 }))).toEqual({ lookFor: AGAINST });
});

const NOTES = { "Notes/A.md": "Alpha solitude makes people calm .9", "Notes/B.md": "Bravo solitude makes people ill .85", "Notes/C.md": "Charlie solitude .1" };
const labels = (rows: HTMLElement[]) => rows.map(row => row.querySelector(".qq-score")!.textContent);

it("lets the person judge without a key: a yes stays in its place, a no goes, and both can be taken back", async () => {
  const v = await openTry(NOTES, { jev: false }, { lookFor: AGAINST }); expect(v.status()).toContain("Write one sentence"); expect(v.field().placeholder).toContain("People do better");
  v.type(SENTENCE); await v.answered(); const before = v.found(); expect(before).toHaveLength(3); expect(new Set(labels(v.rows()))).toEqual(new Set(["Nobody judged this"])); expect(v.answer().textContent).toContain("Nobody judged them");
  v.act("include", 1); await v.answered(); expect(v.found()).toEqual(before); expect(labels(v.rows())).toEqual(["Nobody judged this", "You: argues against it", "Nobody judged this"]);
  v.act("remove", 0); await v.answered(); expect(v.found()).toEqual(before.slice(1)); expect(v.answer().textContent).toContain("You said that these do not argue against it (1)");
  v.act("undo"); await v.answered(); expect(labels(v.rows())).toEqual(["Nobody judged this", "Nobody judged this"]);
  expect(v.contents.size).toBe(4);
});

it("begins beside the question, in the same place, and keeps the question", async () => {
  const v = await openTry(NOTES, {}, { question: "What is solitude?", folder: "Notes", context: ["Notes/C.md"] }); await v.answered();
  v.act("against"); await v.answered(); expect(v.field().value).toBe(""); expect(v.list()).toHaveLength(2);
  expect(v.tried.getState().tries).toMatchObject([{ wording: { question: "What is solitude?" } }, { wording: { folder: "Notes", context: [] } }]);
  const privacy = v.privacy, from = privacy.origins.begin("Queries/Solitude.md"), state = againstStateOf(newWording({ question: "Q", tag: "#a" }), "", from);
  expect(state.at).toBe(1); expect(state.tries.map(({ origin }) => origin)).toEqual([from.id, from.id]); expect(state.tries[1].wording).toMatchObject({ lookFor: AGAINST, question: "", tag: "#a" });
});

it("shows 12 more, and no question gets that button", async () => {
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`Notes/${i}.md`, `Solitude number ${i} .9`])), v = await openTry(many, { jev: false }, { lookFor: AGAINST, question: SENTENCE }); await v.answered();
  expect(v.rows()).toHaveLength(12); expect(v.act("more-near")).toBe(true); await v.answered(); expect(v.rows()).toHaveLength(24);
  const q = await openTry(many, { jev: false }, { question: "What is solitude?" }); await q.answered(); expect(q.act("more-near")).toBe(false);
});

it("does not show the sentence itself, where the person took it from", async () => {
  const v = await openTry({ ...NOTES, "Notes/D.md": `> - ${SENTENCE} ^mine`, "Notes/E.md": `${SENTENCE} But not me.` }, { jev: false }, { lookFor: AGAINST, question: SENTENCE }); await v.answered();
  expect(v.rows()).toHaveLength(4); expect(v.found().join()).toContain("But not me");
});

it("saves only what somebody called an objection", async () => {
  const fence = blockOf(newWording({ question: SENTENCE, lookFor: AGAINST })), v = open(NOTES, { jev: false, fence });
  for (let i = 0; i < 100 && !v.rows().length; i++) await new Promise(resolve => setTimeout(resolve, 10));
  v.button("Save passages")!.click(); for (let i = 0; i < 50 && !v.el.textContent!.includes("Nothing was saved"); i++) await new Promise(resolve => setTimeout(resolve, 10));
  expect(v.el.textContent).toContain("Nothing was saved, because nobody said yet"); expect(v.created).toHaveLength(0);
});
