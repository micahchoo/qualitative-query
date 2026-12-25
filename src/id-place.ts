import type { Block } from "./types";

/**
 * The line where Obsidian looks for the block ID of a passage. Tried in Obsidian 1.13, one kind of passage at a time.
 *
 * Until 0.11.0 an ID went behind the last line of each paragraph, and behind the first line of each list item. Behind
 * the end of a formula it is a part of the formula, which then never ends. In HTML, or in an item whose sentence goes
 * on in the next line, Obsidian does not see it there.
 */
export interface IdPlace {
  /** From 0. */
  line: number;
  /** The ID stands in a line of its own, below that line and an empty one. */
  own: boolean;
  /** An older version put it behind the line, and Obsidian sees it there too. */
  behind?: boolean;
}

const ITEM = /^\s*(?:[-*+]|\d+[.)])(?:\s|$)/;
/** Lines that begin something else, so that a sentence cannot go on in them. */
const BEGINS = /^\s*(?:$|>|#{1,6}\s|`{3}|~{3}|\$\$|\||<\/?[a-z!?]|(?:[-*_]\s*){3,}$)/i;
/** HTML that goes on until an empty line, also when a sentence stands before it. A comment and `pre` end by themselves. */
const HTML = /^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$)/i;

const SHORT_TABLE = /^ {0,3}\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/;

/** The last line of the sentence that goes on after `line`. */
function goesOn(lines: readonly string[], line: number): number {
  while (line + 1 < lines.length && !BEGINS.test(lines[line + 1]) && !ITEM.test(lines[line + 1])) line++;
  return line;
}

export function idPlace(lines: readonly string[], { kind, lineStart, lineEnd }: Block): IdPlace {
  const start = lineStart - 1, end = lineEnd - 1;
  if (kind === "list") return { line: BEGINS.test(lines[start].replace(ITEM, "")) ? start : goesOn(lines, start), own: false };
  // A quote goes on in a line without its sign. An ID between the two would cut that line off.
  if (kind === "blockquote" || kind === "callout") return { line: /^\s*(?:>\s*)*$/.test(lines[end]) ? end : goesOn(lines, end), own: true };
  const own = lines.slice(start, end + 1);
  // `| - | - |` is a table for Obsidian. Its editor makes a column of an ID behind the last row.
  if (kind === "paragraph" && own.some((line, i) => i > 0 && SHORT_TABLE.test(line) && own.slice(i - 1).every(row => row.includes("|")))) return { line: end, own: true, behind: true };
  return { line: end, own: kind !== "paragraph" || endsApart(own) };
}

/** Whether these lines end in a formula or in HTML, and not in a sentence. */
function endsApart(lines: readonly string[]): boolean {
  let formula = false;
  for (const [i, line] of lines.entries()) {
    if (formula) { if (/\$\$\s*$/.test(line)) { if (i === lines.length - 1) return true; formula = false; } continue; }
    // HTML goes on until an empty line, and a passage has none.
    if (HTML.test(line)) return true;
    formula = /^\s*\$\$/.test(line) && !/\$\$.*\$\$/.test(line);
  }
  return false;
}
