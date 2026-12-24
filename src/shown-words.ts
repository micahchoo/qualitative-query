import { displayText, withoutBlockIds } from "./markdown";
import type { Block } from "./types";

const ITEM = /^(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)/;
const FENCE = /^(`{3,}|~{3,})/;
const TABLE = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?$/;
/** Text in which none of the signs below can stand: most paragraphs. */
const SIMPLE = /^[\p{L}\p{M}"'“‘(][^\n\t[|]*$/u;

/**
 * The words that a passage shows, as a reader takes them in.
 *
 * Obsidian writes some signs anew by itself: the numbers of a list when one item is put first, the width of an indent,
 * where a link leads to when a note is renamed. Tools that tidy notes do the same with list signs, tables, footnote
 * numbers and line breaks. None of these is a word. Which item stands under which, and whether a task is ticked, says
 * something, so that stays.
 *
 * `own` is the passage; `all` is what is drawn: for a list item, the lines above it come first.
 */
export function shownWords(block: Block): { own: string; all: string } {
  const own = plainWords(block.text), drawn = displayText(block);
  if (drawn === block.text || !drawn.endsWith(block.text)) return { own, all: drawn === block.text ? own : plainWords(drawn) };
  // One by one: the first line of an item can open a code block that is not drawn with it.
  const above = drawn.slice(0, -block.text.length).split("\n").filter(line => line.trim()).map((line, depth) => "\t".repeat(depth) + plainWords(line.trim()));
  // Deeper by those lines, so that an item with one item under it looks the same whichever of the two is the passage.
  return { own, all: [...above, own.replace(/^(?=\t*- )/gm, "\t".repeat(above.length))].join("\n") };
}

function plainWords(source: string): string {
  const lined = source.replace(/\r\n?/g, "\n");
  // To look for block IDs is slow where a line begins with much space, as in a deep list.
  const text = (lined.includes("^") ? withoutBlockIds(lined) : lined).replace(/^(?:[ \t]*\n)+/, "").trimEnd(), simple = text.trimStart();
  if (SIMPLE.test(simple)) return simple.replace(/\s+/g, " ");
  const out: string[] = [], indents: number[] = [], lines = text.split("\n");
  let fence: { sign: string; indent: number; quotes: number } | undefined, table = false, open = false;
  lines.forEach((raw, i) => {
    let { rest, quotes } = unquoted(raw, fence?.quotes);
    const indent = widthOf(rest);
    if (fence) {
      const closes = rest.trim().startsWith(fence.sign) && !rest.trim().replace(new RegExp(`^${fence.sign[0]}+`), "");
      out.push(closes ? "```" : `\`${withoutIndent(rest, fence.indent)}`);
      if (closes) { fence = undefined; open = false; }
      return;
    }
    rest = rest.trim();
    if (!rest) { table = false; return; }
    let start = quotes ? `${">".repeat(quotes)} ` : "", item = "";
    if (ITEM.test(rest)) {
      item = ITEM.exec(rest)![0]; rest = rest.slice(item.length);
      while (indents.length && indents[indents.length - 1] >= indent) indents.pop();
      start += `${"\t".repeat(indents.length)}- `; indents.push(indent);
      rest = rest.replace(/^\[X\](?=\s)/, "[x]"); open = false; table = false;
    }
    const code = FENCE.exec(rest);
    if (code) { fence = { sign: code[1], indent: indent + item.length, quotes }; out.push(start + "```" + rest.slice(code[1].length).trim()); return; }
    rest = tidy(rest);
    if (rest.includes("|") && !table) table = TABLE.test(unquoted(lines[i + 1] ?? "").rest.trim()) && (lines[i + 1] ?? "").includes("|");
    if (table && rest.includes("|")) {
      if (!TABLE.test(rest)) out.push(start + rest.replace(/\\\|/g, "\0").replace(/^\||\|$/g, "").split("|").map(cell => cell.trim()).join("|"));
      open = false; return;
    }
    table = false;
    // A line that goes on from the one before it. In a quote each line has its own sign.
    if (open && !item) out[out.length - 1] += ` ${rest}`; else out.push(start + rest);
    open = true;
  });
  return out.join("\n");
}

const widthOf = (line: string): number => { let width = 0; for (const sign of line) { if (sign === "\t") width += 4; else if (sign === " ") width++; else break; } return width; };
/** The line without this much space before it, or without all of it when there is less. */
function withoutIndent(line: string, width: number): string {
  let at = 0;
  for (let left = width; left > 0 && (line[at] === " " || line[at] === "\t"); at++) left -= line[at] === "\t" ? 4 : 1;
  return line.slice(at).trimEnd();
}
/** How deep a line is quoted, and what is quoted. In code only as many signs as stood before its first line. */
function unquoted(line: string, most = Infinity): { rest: string; quotes: number } {
  let rest = line, quotes = 0;
  for (let sign; quotes < most && (sign = /^[ \t]*> ?/.exec(rest)); quotes++) rest = rest.slice(sign[0].length);
  return { rest, quotes };
}
/** Spaces, footnote numbers and the places that links lead to. An outside address stays: only a person changes that. */
function tidy(text: string): string {
  const words = text.replace(/\s+/g, " ");
  if (!words.includes("[")) return words;
  return words.replace(/\[\^\d+\]/g, "[^]")
    .replace(/(!?)\[\[([^\]|\\]*)(?:\\?\|([^\]]*))?\]\]/g, (_whole, embed: string, to: string, name?: string) => {
      const last = to.slice(to.split("#", 1)[0].lastIndexOf("/") + 1);
      return embed ? `![[${last}${name === undefined ? "" : ` ${name}`}]]` : `[[${name ?? last}]]`;
    })
    .replace(/(!?)\[([^\]]*)\]\((?![a-z][a-z0-9+.-]*:)([^)]*)\)/gi, (_whole, embed: string, name: string, to: string) => `${embed}[${name}](${embed ? to.slice(to.lastIndexOf("/") + 1) : ""})`);
}
