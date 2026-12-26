type Range = [from: number, to: number];
/** What stands around a line: a quote, or an item of a list, with the space that its text has before it. */
type Around = "quote" | number;
/** What goes on over more lines and has no paragraphs. `depth`: how much stands around it. */
interface Open { kind: "code" | "formula" | "comment"; end: string; depth: number; from: number }

const PROPERTIES = /^---[ \t]*\r?\n(?:[^]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;
const QUOTE = /^ {0,3}>[ \t]?/, ITEM = /^( {0,3}(?:[-*+]|\d{1,9}[.)]))([ \t]+|$)/, BOX = /^\[[^\]]\][ \t]+/, TITLE = /^\[![^\]]*\][+-]?[ \t]*/, RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,})$/, HEADING = /^#{1,6}(?:[ \t]|$)/;
const FENCE = /^(?:(`{3,})[^`]*|(~{3,}).*)$/, SIGN = /^(?:%%(?!%(?!%))|<!--(?!-?>))/;
const BEGINS = [QUOTE, ITEM, RULE, /^ {0,3}(?:#{1,6}(?:[ \t]|$)|`{3}|~{3}|\$\$|%%|<!--)/];
/** In a paragraph: what can hold a sign that is only text, and then the two kinds of comment. */
const INLINE = /\\[^\n]|(`+)(?!`)[^]*?[^`]\1(?!`)|`+|https?:\/\/[^\s<]+|\$(?:\\.|[^\s\\$])(?:(?:\\.|[^\\$\n])*?(?:\\.|[^\s\\$]))?\$(?!\d)|(%%(?!%(?!%))[^\n]*?%%|<!--(?!-?>)[^]*?-->)|%{3,}/g;
const widthOf = (space: string): number => { let width = 0; for (const sign of space) width += sign === "\t" ? 4 - width % 4 : 1; return width; };
const spaceOf = (line: string): string => /^[ \t]*/.exec(line)![0];
/** The line without so much space. Undefined when it has less. */
function outdented(line: string, width: number): string | undefined {
  let at = 0;
  for (let has = 0; has < width; at++) { if (line[at] === " ") has++; else if (line[at] === "\t") has += 4 - has % 4; else return undefined; }
  return line.slice(at);
}

/**
 * Where the comments of a note stand: `%% … %%` and `<!-- … -->`. Obsidian does not show them on a page, and this
 * follows what it does there. One that begins a line can go on over other paragraphs. It ends at its sign, with the
 * item or the quote that it stands in, or with the note. One inside a line ends in that line (`%%`) or in that
 * paragraph (`<!--`), or it is no comment. In code and in a formula the signs are only text.
 */
export function commentsIn(text: string): Range[] {
  const found: Range[] = [], around: Around[] = [];
  /** `last`: the end of the line before. `wasText`: that line was not empty. */
  let open: Open | undefined, paragraph: Range[] = [], last = 0, wasText = false;
  const endParagraph = () => { if (paragraph.length) found.push(...inParagraph(text, paragraph)); paragraph = []; };
  const endOpen = () => { if (open?.kind === "comment") found.push([open.from, last]); open = undefined; };

  for (let start = PROPERTIES.exec(text)?.[0].length ?? 0; start < text.length;) {
    const stop = text.indexOf("\n", start) < 0 ? text.length : text.indexOf("\n", start), end = text[stop - 1] === "\r" && stop > start ? stop - 1 : stop;
    let line = text.slice(start, end), depth = 0;
    start = stop + 1;
    // What stood around the line before, and still does.
    for (; depth < around.length; depth++) {
      const one = around[depth], rest = one === "quote" ? QUOTE.test(line) ? line.replace(QUOTE, "") : undefined : line.trim() ? outdented(line, one) : line;
      if (rest === undefined) break;
      line = rest;
    }
    if (open && depth < open.depth) {
      // `<!--` goes on until it is closed. A line without the sign of the quote or the space of the item belongs to the text above it, when it begins nothing.
      const goesOn = open.end === "-->" || (open.kind === "comment" && wasText && line.trim() && !BEGINS.some(sign => sign.test(line)));
      if (goesOn) { if (open.end === "-->") { around.length = depth; open.depth = depth; } } else endOpen();
    }
    wasText = line.trim() !== "";
    if (open) {
      const { kind } = open, at = kind !== "code" ? line.indexOf(open.end) : new RegExp(`^ {0,3}${open.end}${open.end[0]}*[ \\t]*$`).test(line) ? 0 : -1;
      if (at >= 0) {
        const over = end - line.length + at + open.end.length;
        if (kind === "comment") found.push([open.from, over]);
        if (kind !== "code") paragraph = [[over, end]];
        open = undefined;
      }
      last = end;
      continue;
    }
    if (!line.trim()) { endParagraph(); if (around.indexOf("quote", depth) >= 0) around.length = depth; last = end; continue; }

    /** The title of a callout has its line for itself. */
    let title = 0;
    const fresh: Around[] = [], goesOn = () => paragraph.length > 0 && !fresh.length;
    for (;;) {
      if (QUOTE.test(line)) { fresh.push("quote"); line = line.replace(QUOTE, ""); title = TITLE.exec(line)?.[0].length ?? 0; if (line.startsWith("<!--", title)) line = line.slice(title); continue; }
      const [, sign, space] = RULE.test(line) ? [] : ITEM.exec(line) ?? [];
      if (sign === undefined) break;
      // With more space than this, the text of the item begins with code.
      const width = widthOf(space) > 4 || !space ? 1 : widthOf(space);
      fresh.push(sign.length + width);
      line = outdented(line.slice(sign.length), space ? width : 0)!;
      line = line.replace(BOX, "");
    }
    const deep = widthOf(spaceOf(line)) > 3, rest = line.trimStart(), at = end - rest.length;
    const fence = deep ? null : FENCE.exec(rest), sign = deep ? undefined : SIGN.exec(rest)?.[0], formula = !deep && rest.startsWith("$$"), heading = !deep && HEADING.test(rest);
    // A line with less space than the item before it goes on with its paragraph, when it begins nothing.
    if (fresh.length || fence || sign || formula || heading || !goesOn()) { endParagraph(); around.length = depth; around.push(...fresh); if (deep) { last = end; continue; } }
    last = end;
    if (fence) { open = { kind: "code", end: fence[1] ?? fence[2], depth: around.length, from: at }; continue; }
    if (sign || formula) {
      const closes = sign === "<!--" ? "-->" : sign ?? "$$", close = rest.indexOf(closes, (sign ?? closes).length);
      if (close < 0) { open = { kind: sign ? "comment" : "formula", end: closes, depth: around.length, from: at }; continue; }
      const over = at + close + closes.length;
      if (sign) found.push([at, over]);
      paragraph = [[over, end]];
      continue;
    }
    paragraph.push([at, end]);
    // A title that begins with an open sign is hidden, and nothing after it.
    if (title && rest.startsWith("%%", title) && !rest.includes("%%", title + 2)) { found.push([at + title, end]); paragraph = []; }
    if (heading || title) endParagraph();
  }
  endParagraph(); endOpen();
  return found.sort(([a], [b]) => a - b);
}

/** The comments in the lines of one paragraph. */
function inParagraph(text: string, lines: readonly Range[]): Range[] {
  const words = lines.map(([from, to]) => text.slice(from, to)).join("\n"), found: Range[] = [];
  if (!/%%|<!--/.test(words)) return found;
  /** The place in the note. */
  const placeOf = (at: number, isEnd: boolean): number => { for (const [from, to] of lines) { if (at < to - from || (isEnd && at === to - from)) return from + at; at -= to - from + 1; } return lines.at(-1)![1]; };
  for (const { index, 0: { length }, 2: comment } of words.matchAll(INLINE)) {
    // A cell of a table holds the whole comment, or it is none.
    if (comment && !(words.startsWith("|") && comment.startsWith("%%") && comment.includes("|"))) found.push([placeOf(index, false), placeOf(index + length, true)]);
  }
  return found;
}

/** The text without its comments, line by line as it was. */
export function withoutComments(text: string): string {
  let rest = "", at = 0;
  for (const [from, to] of commentsIn(text)) { rest += text.slice(at, from) + text.slice(from, to).replace(/[^\n]/g, ""); at = to; }
  return rest + text.slice(at);
}

/** What stands between these two places of a note, without its comments. A piece can begin inside a comment, and then nothing in the piece says so. */
export function pieceWithoutComments(text: string, from: number, to: number): string {
  let piece = "", at = from;
  for (const [begins, ends] of commentsIn(text)) { if (ends <= at) continue; if (begins >= to) break; piece += text.slice(at, Math.max(at, begins)); at = Math.min(ends, to); }
  return piece + text.slice(at, to);
}
