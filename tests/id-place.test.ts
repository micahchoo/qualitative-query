import { describe, expect, it } from "vitest";
import { planBlockIds } from "../src/bake";
import { parseMarkdown } from "../src/markdown";
import type { Block } from "../src/types";

/** The note after its passages with “solitude” got a block ID. */
const saved = (source: string, pick = (blocks: Block[]) => blocks.filter(({ text }) => /solitude/i.test(text))): string => { let n = 0; return planBlockIds(source, pick(parseMarkdown("a.md", source)), () => `t${++n}`).text; };

/** Where Obsidian 1.13 sees an ID was tried in the lab: ledgers/fifty/qualitative-query/replay/pair/ids.mjs. */
describe("the place of a block ID", () => {
  it.each([
    ["a sentence", "Solitude\nand more\n\nx\n", "Solitude\nand more ^t1\n\nx\n"],
    ["a formula", "$$\nsolitude\n$$\n\nx\n", "$$\nsolitude\n$$\n\n^t1\n\n\nx\n"],
    ["a sentence that ends in a formula", "So\n$$\nsolitude\n$$\n", "So\n$$\nsolitude\n$$\n\n^t1\n\n"],
    ["a sentence that goes on after a formula", "So\n$$\nsolitude\n$$\nholds.\n", "So\n$$\nsolitude\n$$\nholds. ^t1\n"],
    ["a formula in one line", "$$ solitude $$\n", "$$ solitude $$ ^t1\n"],
    ["HTML", "<p>solitude</p>\n\nx\n", "<p>solitude</p>\n\n^t1\n\n\nx\n"],
    ["HTML inside a sentence", "<b>solitude</b> here\n", "<b>solitude</b> here ^t1\n"],
    ["an item", "- solitude\n- b\n", "- solitude ^t1\n- b\n"],
    ["an item that goes on", "- solitude\n  more\n  - child\n", "- solitude\n  more ^t1\n  - child\n"],
    ["an item that goes on without an indent", "- solitude\nlazy\n- b\n", "- solitude\nlazy ^t1\n- b\n"],
    ["an item with a second paragraph", "- solitude\n\n  second\n", "- solitude ^t1\n\n  second\n"],
    ["an item with code", "- solitude\n  ```\n  c\n  ```\n", "- solitude ^t1\n  ```\n  c\n  ```\n"],
    ["a quote that goes on without its sign", "> solitude\nlazy\n\nx\n", "> solitude\nlazy\n\n^t1\n\n\nx\n"],
    ["a table", "| solitude | b |\n|---|---|\n| 1 | 2 |\n", "| solitude | b |\n|---|---|\n| 1 | 2 |\n\n^t1\n\n"],
    ["a table with short dashes", "| solitude | b |\n| - | - |\n| 1 | 2 |\n", "| solitude | b |\n| - | - |\n| 1 | 2 |\n\n^t1\n\n"],
    ["a table with short dashes and an older ID", "| solitude | b |\n| - | - |\n| 1 | 2 | ^mine\n", "| solitude | b |\n| - | - |\n| 1 | 2 | ^mine\n"],
    ["a sentence with a sign of a table", "solitude | b\nand - more\n", "solitude | b\nand - more ^t1\n"],
  ])("%s", (_name, source, wanted) => {
    expect(saved(source)).toBe(wanted);
    // A second save uses the same ID.
    expect(saved(wanted)).toBe(wanted);
  });
  it("is one place for an item and for the line in which it goes on", () => { expect(saved("- solitude\nlazy\n", blocks => blocks)).toBe("- solitude\nlazy ^t1\n"); });
});

it("keeps the byte order mark of a note, which Obsidian leaves out when it reads", async () => {
  const { anchored } = await import("../src/bake"), { TFile } = await import("obsidian"), file = new (TFile as unknown as new (path: string) => object)("a.md");
  let disk = "\uFEFFSolitude\n"; const read = () => disk.replace("\uFEFF", "");
  const app = { vault: { getAbstractFileByPath: () => file, read: async () => read(), process: async (_file: unknown, update: (text: string) => string) => { disk = update(disk); } }, metadataCache: { on: () => ({}), offref() {}, getFileCache: () => ({ blocks: Object.fromEntries([...disk.matchAll(/\^([\w-]+)/g)].map(([, id]) => [id, {}])) }) } };
  await anchored(app as never, parseMarkdown("a.md", read())); expect(disk).toMatch(/^\uFEFFSolitude \^qq-\w+\n$/);
});
