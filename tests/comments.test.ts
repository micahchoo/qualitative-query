import { expect, it } from "vitest";
import { sentenceFrom } from "../src/against";
import { pieceWithoutComments, withoutComments } from "../src/comments";

it.each([
  ["a %% b %% c", "a  c"], ["a <!-- b --> c", "a  c"], ["%%\nb\n\nc\n%%\nd", "\n\n\n\n\nd"], ["<!-- b\n\nc -->d", "\n\nd"], ["> %%\n> b\n> %%\n> c", "> \n\n\n> c"],
  // Obsidian shows these.
  ["100 %% sure", "100 %% sure"], ["a %% b\n\nc %% d", "a %% b\n\nc %% d"], ["`%% b %%` c", "`%% b %%` c"], ["```\n%% b %%\n```\n%%c%%", "```\n%% b %%\n```\n"],
  // Nothing closes it, so the rest of the note is hidden.
  ["a\n%%\nb\n\nc", "a\n\n\n\n"],
  // Each of these as Obsidian draws it. In an item a comment goes on over an empty line, and ends with the item.
  ["- a\n- %%\n  b\n\n  c\n  %%\n- d\n\ne", "- a\n- \n\n\n\n\n- d\n\ne"], ["- %% b\n\n  c %%\n- d", "- \n\n\n- d"], ["1. [ ] %% b\n\n   c %%\n2. d", "1. [ ] \n\n\n2. d"], ["- a\n- %% b\n- c\n\nd", "- a\n- \n- c\n\nd"],
  ["- <!--\n  b\n\n  c\n  -->\n- d", "- \n\n\n\n\n- d"], ["> [!note] a\n> %%\n> b\n\nc", "> [!note] a\n> \n\n\nc"], ["> [!note] <!--\n> b\n> -->\n\nc", "> [!note] \n\n\n\nc"], ["a\n%% b\n\nc %%\n\nd", "a\n\n\n\n\nd"],
  // One in a line ends in that line. Two lone signs are no comment.
  ["- 100 %% sure\n- 50 %% sure", "- 100 %% sure\n- 50 %% sure"], ["100 %% sure,\n50 %% sure", "100 %% sure,\n50 %% sure"], ["| a %% b | c %% d |", "| a %% b | c %% d |"], ["# %% a\n\nb", "# %% a\n\nb"], ["a <!-- b\nc --> d", "a \n d"],
  // Formulas, code and properties hold none.
  ["$$\n%% a\nx = 1\n$$\n\nb", "$$\n%% a\nx = 1\n$$\n\nb"], ["a $x %% y$ b %% c", "a $x %% y$ b %% c"], ["a.\n\n    %% b\n\nc", "a.\n\n    %% b\n\nc"], ["- a\n  ```\n  %% b\n  ```\n- c", "- a\n  ```\n  %% b\n  ```\n- c"], ["---\nx: \"%% a\"\n---\n%% b", "---\nx: \"%% a\"\n---\n"], ["a \\%% b %% c", "a \\%% b %% c"],
  ["a %% b %% c.\r\n\r\n%%\r\nd\r\n\r\ne\r\n%%\r\n\r\nf", "a  c.\r\n\r\n\n\n\n\n\r\n\r\nf"],
])("takes the comments out of %j", (text, rest) => { expect(withoutComments(text)).toBe(rest); });
it("knows that a selection begins inside a comment", () => { const text = "The gate <!-- was sold to Ida --> is green."; expect(pieceWithoutComments(text, 14, text.length)).toBe(" is green."); expect(pieceWithoutComments(text, 0, 20)).toBe("The gate "); });
it("keeps a comment out of a sentence", () => { expect(sentenceFrom("The gate <!-- hidden --> is\n%% also %% green.")).toBe("The gate  is green."); });
it("is quick on a long note with many open signs", () => { const begin = performance.now(); withoutComments("a %% b `c <!-- d\n\n".repeat(20_000)); expect(performance.now() - begin).toBeLessThan(700); });
it.each([["one line", "a %% b `c <!-- d $e ".repeat(4_000)], ["one item", `- a\n${"  b <!-- %% c\n\n".repeat(20_000)}`], ["many levels", Array.from({ length: 400 }, (_none, i) => `${"  ".repeat(i % 200)}- a %% b`).join("\n")]])("is quick on strange notes: %s", (_name, text) => { const begin = performance.now(); withoutComments(text); expect(performance.now() - begin).toBeLessThan(700); });
