import { fencedSpans } from "./markdown";
import { CLOSED } from "./private-notes";

/**
 * The text of a saved selection: which lines are the plugin's, and how to change those and no other byte.
 *
 * Everything else in the note is the person's. An embed counts as the plugin's only while it is a paragraph of its
 * own, as a save writes it. One that stands in a sentence, a list, a quote or a comment is a decision of the person:
 * it is seen, so that its passage is not offered again, and it is never written to.
 */

/** What a save writes above a passage. */
export const MARKS = ["Private:", "Held back from Jev:", "Changed since Jev read it:", "Not judged by Jev:"] as const;
export type Mark = typeof MARKS[number];
/** A stretch of the text and what comes in its place. */
export interface Change { from: number; to: number; text: string }

/** One embed of a passage. */
export interface Slot {
  /** The name of the embed in this note: its block ID, and which one of those with that ID. */
  key: string;
  /** The note that its link names, as written, and the block ID. */
  link: string; id: string;
  /** The person made it a part of their own words. */
  own: boolean;
  mark?: Mark;
  /** A block ID that the person wrote under the embed, in a line of its own. Without the embed it would name the text above. */
  named?: string;
  /** From the mark, if there is one, to the end of the line of the embed. */
  start: number; end: number;
  /** Where the embed itself begins. */
  at: number;
}
/** What the plugin remembers in the note: names of passages and short fingerprints of their words. No word, and no name of a note. */
export interface SavedRecord {
  question?: string;
  /** The question looked in the whole vault, although its note names a place. */
  wide?: boolean;
  /** Fingerprints by block ID. An ID that a person made can stand in two notes. An empty one is not known. */
  passages: Array<[id: string, words: string]>;
}
export interface SavedNote {
  slots: Slot[];
  record?: SavedRecord;
  /** The path that the line “From” names. */
  question?: string;
  title?: string;
  /** Its passages are those that two questions shared. */
  shared?: true;
}

interface Line { text: string; start: number; end: number; next: number; plain: boolean; comment: boolean }

const RECORD = /^<!-- qualitative-query-saved: (.*) -->$/;
const FROM = /^(From (?:\[Saved question\]\((.*)\)|.*) · \d{4}-\d\d-\d\dT[\d:.]+Z)(?: · refreshed \S+Z(?:, the counts below are from the save)?)?$/;
const SHARED = /^From (?:\[First question\]\(.*\)|a question that you tried) and (?:\[Second question\]\(.*\)|a question that you tried) · \d{4}-/;
/** Sentences of a save that count what is below. */
const COUNTS = /^(?:When this was saved, Jev had not judged |\d+ of the passages below changed |Of the passages below, )/;
const WIKI = String.raw`!\[\[([^\]|#^\n]+)#\^([A-Za-z0-9-]+)(?:\|[^\]\n]*)?\]\]`, INLINE = String.raw`!\[[^\]\n]*\]\(<?((?:\([^()>#\n]*\)|[^)>#\n])+)#\^([A-Za-z0-9-]+)>?\)`;
const EMBED = new RegExp(`${WIKI}|${INLINE}`, "g"), ALONE = new RegExp(String.raw`^(?:!\[\[([^\]|#^\n]+)#\^([A-Za-z0-9-]+)\]\]|${INLINE})[ \t]*$`);

/** A block ID in a line of its own. It names what stands above it. */
const NAME = /^ {0,3}\^([A-Za-z0-9-]+)[ \t]*$/;

const decoded = (text: string): string => { try { return decodeURIComponent(text); } catch { return text; } };

/** The lines, and which of them are neither in the properties, in code, in a formula nor in a comment. */
function linesOf(text: string): { lines: Line[]; open: boolean } {
  const head = CLOSED.exec(text)?.[0].length ?? 0, { spans, open } = fencedSpans(text), lines: Line[] = [];
  let at = 0, within: string | undefined;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, ""), fenced = at < head || spans.some(([start, end]) => at >= start && at < end);
    let plain = !fenced && within === undefined, comment = within !== undefined && within !== "$$";
    if (!fenced) {
      const begins = within === undefined ? /^ {0,3}(%%|<!--|\$\$)/.exec(line)?.[1] : undefined, end = within ?? (begins && (begins === "<!--" ? "-->" : begins));
      if (end) {
        plain = false; comment = end !== "$$";
        within = line.slice(begins ? line.indexOf(begins) + begins.length : 0).includes(end) ? undefined : end;
      }
    }
    lines.push({ text: line, start: at, end: at + line.length, next: Math.min(at + raw.length + 1, text.length), plain, comment });
    at += raw.length + 1;
  }
  return { lines, open: open || within !== undefined };
}

export function readRecord(text: string): SavedRecord | undefined {
  const found = linesOf(text).lines.flatMap(({ text: line, comment }) => { const data = comment && RECORD.exec(line)?.[1]; return data ? [data] : []; });
  if (!found.length) return undefined;
  const record: SavedRecord = { passages: [] };
  // After a sync there can be two. What both know is true of the same passages.
  for (const word of found.join(" ").split(/\s+/)) {
    const [, id, words] = /^\^([A-Za-z0-9-]+)=([0-9a-f]{16})?$/.exec(word) ?? [];
    if (id) record.passages.push([id, words ?? ""]);
    else if (word === "wide") record.wide = true;
    else if (/^question=[0-9a-f]{16}$/.test(word)) record.question = word.slice(9);
  }
  return record;
}
export const recordLine = ({ question, wide, passages }: SavedRecord): string =>
  `<!-- qualitative-query-saved: ${[...(question ? [`question=${question}`] : []), ...(wide ? ["wide"] : []), ...new Set(passages.map(([id, words]) => `^${id}=${words}`))].join(" ")} -->`;

export function readSaved(text: string): SavedNote {
  const { lines } = linesOf(text), slots: Slot[] = [], many = new Map<string, number>(), blank = (at: number) => !lines[at]?.text.trim() || (lines[at].comment && RECORD.test(lines[at].text));
  const name = (id: string) => { const nth = many.get(id) ?? 0; many.set(id, nth + 1); return `${id} ${nth}`; };
  lines.forEach((line, at) => {
    if (!line.plain && !line.comment) return;
    const alone = line.plain && blank(at - 1) && blank(at + 1) ? ALONE.exec(line.text) : null;
    if (alone) {
      const above = lines[at - 2], mark = above?.plain && blank(at - 3) ? MARKS.find(mark => mark === above.text) : undefined;
      const named = NAME.exec(lines.slice(at + 1).find(({ text }) => text.trim())?.text ?? "")?.[1];
      slots.push({ key: name(alone[2] ?? alone[4]), link: alone[1] ?? decoded(alone[3]), id: alone[2] ?? alone[4], own: false, ...(mark ? { mark } : {}), ...(named ? { named } : {}), start: mark ? above.start : line.start, at: line.start, end: line.end });
      return;
    }
    for (const match of line.text.matchAll(EMBED)) {
      const start = line.start + match.index;
      slots.push({ key: name(match[2] ?? match[4]), link: match[1] ?? decoded(match[3]), id: match[2] ?? match[4], own: true, start, at: start, end: start + match[0].length });
    }
  });
  const from = lines.flatMap(({ plain, text }) => plain ? FROM.exec(text)?.[2] ?? [] : [])[0], title = lines.find(({ plain, text }) => plain && text.startsWith("# "))?.text.slice(2);
  return { slots, record: readRecord(text), ...(from === undefined ? {} : { question: decoded(from) }), ...(title === undefined ? {} : { title }), ...(lines.some(({ plain, text }) => plain && SHARED.test(text)) ? { shared: true } : {}) };
}

export const namedBelow = (id: string): string => `You wrote the block ID ^${id} under it. Without the passage, that ID would name the text above, so the plugin does not take the passage out. Move or delete the ID first.`;

/** Whether a note is a saved selection, wherever it lies now. */
export const isSaved = (text: string): boolean => /^<!-- qualitative-query-saved: /m.test(text) || /^From \[Saved question\]\(.*\) · \d{4}-\d\d-\d\dT[\d:.]+Z/m.test(text);

/** What a write does to one passage of the note. */
export type SlotEdit = { kind: "out" } | { kind: "change"; /** The new embed. */ embed?: string; /** Null: none. */ mark?: Mark | null };
export interface SavedEdit {
  slots: ReadonlyMap<string, SlotEdit>;
  /** Passages that come, each with its mark. */
  add: readonly string[];
  record: SavedRecord;
  at: Date;
}

/**
 * The changes that make these edits, and no others. Throws before anything is written when one of them has no place.
 *
 * New passages go behind the last passage and what the person wrote under it, but before the next heading or rule,
 * because what follows that belongs to another part of the note.
 */
export function changesFor(text: string, { slots: edits, add, record, at }: SavedEdit): Change[] {
  const { lines, open } = linesOf(text), { slots } = readSaved(text), eol = text.includes("\r\n") ? "\r\n" : "\n", changes: Change[] = [];
  for (const [key, edit] of edits) {
    const slot = slots.find(slot => slot.key === key && !slot.own);
    if (!slot) throw new Error("A passage that you chose does not stand in the note any more as it did.");
    if (edit.kind === "out") {
      if (slot.named) throw new Error(namedBelow(slot.named));
      const last = lines.findIndex(line => line.end === slot.end), below = lines[last + 1];
      changes.push({ from: slot.start, to: below && !below.text.trim() ? below.next : lines[last].next, text: "" });
      continue;
    }
    if (edit.mark !== undefined) changes.push({ from: slot.start, to: slot.at, text: edit.mark ? `${edit.mark}${eol}${eol}` : "" });
    if (edit.embed !== undefined) changes.push({ from: slot.at, to: slot.end, text: edit.embed });
  }
  const from = lines.find(({ plain, text }) => plain && FROM.test(text));
  if (from) { const kept = FROM.exec(from.text)![1]; changes.push({ from: from.start + kept.length, to: from.end, text: ` · refreshed ${at.toISOString()}${lines.some(({ plain, text }) => plain && COUNTS.test(text)) ? ", the counts below are from the save" : ""}` }); }

  const records = lines.filter(({ comment, text }) => comment && RECORD.test(text)), close = () => { if (open) throw new Error("This note ends inside a code block, a formula or a comment that is not closed. Close it, then write again."); };
  if (add.length) {
    const last = slots.filter(({ own }) => !own).at(-1);
    let place = last ? last.end : undefined;
    if (last) for (let i = lines.findIndex(line => line.end === last.end) + 1; i < lines.length; i++) {
      const line = lines[i], underline = lines[i + 1]?.plain && /^ {0,3}(?:=+|-+)[ \t]*$/.test(lines[i + 1].text);
      if (records.includes(line) || (line.plain && line.text.trim() && (/^ {0,3}(?:#{1,6}(?:[ \t]|$)|([-*_])(?:[ \t]*\1){2,}[ \t]*$)/.test(line.text) || underline))) break;
      if (line.text.trim()) place = line.end;
      if (i === lines.length - 1 && open) place = last.end;
    }
    if (place === undefined) {
      const until = records.length ? lines.indexOf(records[0]) : lines.length, above = lines.slice(0, until).filter(line => line.text.trim()).at(-1);
      if (!records.length) close();
      place = above?.end ?? 0;
    }
    const words = add.join(eol + eol), gone = changes.find(change => change.from < place && place <= change.to && !change.text && edits.size && slots.some(slot => slot.start === change.from && edits.get(slot.key)?.kind === "out"));
    if (gone) gone.text = words + text.slice(place, gone.to);
    else {
      const below = lines[place ? lines.findIndex(line => line.end === place) + 1 : 0];
      changes.push({ from: place, to: place, text: `${place ? eol + eol : ""}${words}${below?.text.trim() ? place ? eol : eol + eol : ""}` });
    }
  }
  if (records.length) {
    const [first, ...others] = records;
    changes.push({ from: first.start, to: first.end, text: recordLine(record) }, ...others.map(({ start, next }) => ({ from: start, to: next, text: "" })));
  } else {
    close();
    changes.push({ from: text.length, to: text.length, text: `${/\n$/.test(text) ? "" : eol}${eol}${recordLine(record)}${eol}` });
  }
  return joined(text, changes.sort((a, b) => a.from - b.from || a.to - b.to));
}
/** Two changes that meet become one, so that nobody has to know which of them comes first. */
function joined(text: string, changes: Change[]): Change[] {
  const all: Change[] = [];
  for (const change of changes) {
    if (change.from === change.to && !change.text) continue;
    const last = all.at(-1);
    if (last && change.from <= last.to) { last.text += change.text; last.to = Math.max(last.to, change.to); } else all.push({ ...change });
  }
  return all.filter(({ from, to, text: words }) => text.slice(from, to) !== words);
}
export function applied(text: string, changes: readonly Change[]): string {
  let next = "", at = 0;
  for (const change of changes) { next += text.slice(at, change.from) + change.text; at = change.to; }
  return next + text.slice(at);
}
