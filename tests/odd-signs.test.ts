// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { parseQuery } from "../src/query";
import { newWording, noteOf, sameWording, specOf, wordingOf } from "../src/wording";
import { openTry, wait } from "./open-try";
import { settle } from "./open-question";

/** Signs that some program takes for the end of a line, or that a note cannot hold. */
const signs: Record<string, string> = { "U+2028": "\u2028", "U+2029": "\u2029", "U+0085": "\u0085", "U+000B": "\u000B", "U+000C": "\u000C", "a lone CR": "\r", "CRLF": "\r\n", NUL: "\0", "U+001B": "\u001B", "half of a sign": "\uD83D" };
beforeEach(() => { document.body.replaceChildren(); });

describe.each(Object.entries(signs))("%s in the words", (_name, sign) => {
  it("goes from the field to the note and back", () => {
    for (const text of [`solitude${sign}and silence`, `${sign}solitude`, `solitude${sign}`, `a ${sign}${sign} b`]) {
      const wording = newWording({ question: text, include: text, exclude: text, folder: `A/B${sign}C`, tag: `#x${sign}`, period: `${sign}2024` }), read = parseQuery("Queries/x.md", noteOf(wording), "Queries"), taken = wordingOf(read);
      expect(read.question).toMatch(/^[^\n\r\u2028\u2029\0]+$/); expect(read.criteria.true).toBe(read.question); expect(read.scope!.periods.join()).toContain("2024"); expect(specOf(wording)).toEqual({ ...read, folder: "" }); expect(sameWording(taken, wording)).toBe(true); expect(noteOf(taken)).toBe(noteOf(wording));
    }
  });

  it("does not stop the tab: the words are searched, saved, and named at the close", async () => {
    const v = await openTry({ "Notes/A.md": "The purse was empty .9\n\nThe boat was sold .8\n" }); v.type("boat"); await v.answered(); v.enter(); v.type(`purse${sign}empty`); await v.answered(); expect(v.status()).toMatch(/^\d+ passages?\. Not saved\.$/);
    const state = JSON.parse(JSON.stringify(v.tried.getState())); await v.tried.close(); await wait(20); await settle(); expect(v.closed[0].words).toHaveLength(2);
    v.tried = await v.tab(state); await v.answered(); v.act("save-question"); await settle(); expect(v.created).toHaveLength(1); expect(v.status()).toContain("Saved as"); v.act("save-question"); await settle(); expect(v.created).toHaveLength(1);
  });
});

it("reads a saved question with U+2028 in it, as 0.8.1 could write one", () => {
  expect(parseQuery("Queries/x.md", "", "Queries", "question: solitude\u2028and silence\nfolder: \"A\u2028B\"\ntrue: a\u2029b")).toMatchObject({ question: "solitude\u2028and silence", scope: { folders: ["A\u2028B"] }, criteria: { true: "a\u2029b" } });
});

it("asks the same place after the way through a tab when the name has quotes in it", () => {
  const read = parseQuery("Queries/x.md", "", "Queries", "question: a\nfolder: \"'A'\"\ntag: '\"b\"'\nperiod: 2024"), again = specOf(wordingOf(read));
  expect(read.scope).toEqual({ folders: ["'A'"], tags: ['"b"'], periods: ["2024"] }); expect(again.scope).toEqual(read.scope);
  const none = parseQuery("Queries/x.md", "", "Queries", "question: a\nfolder:"); expect(none.scope!.folders).toEqual([""]); expect(specOf(wordingOf(none)).scope).toEqual(none.scope);
});

it("keeps good words when one wording cannot be read", async () => {
  // No field can make such a wording. A layout file that was changed can, and a later version perhaps.
  const v = await openTry({ "Notes/A.md": "The purse was empty .9\n" }, {}, { question: "purse" }); await v.answered(); v.enter(); v.type("empty"); await v.answered();
  (v.tried as unknown as { tries: { change(change: object): void } }).tries.change({ limit: 999 }); v.type("empties"); await wait(300); await settle(); expect(v.status()).toContain("no answer now");
  v.act("save-question"); await settle(); expect(v.created.length ? "a note" : v.said()).toMatch(/a note|^Not saved\. ./); await v.tried.close(); await wait(20); await settle(); expect(v.closed[0].words.map(({ question }) => question)).toEqual(["purse", "empties"]);
});

it("puts numbers that no question can have back to nothing", async () => {
  const v = await openTry({ "Notes/A.md": "The purse was empty .9\n" }); v.tried = await v.tab({ tries: [{ wording: { question: "purse", limit: 999, threshold: -1, adjacent: 0.5 } }], at: 0, choices: "<!-- qualitative-query-review: cut -->" }); await v.answered(); expect(v.status()).toBe("1 passage. Not saved.");
});
