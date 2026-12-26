import { TFile, type App, type CachedMetadata } from "obsidian";
import { HeldBack } from "./held-back";
import type { NoteTexts } from "./note-texts";
import { Origins, type Origin } from "./origins";
import type { Offer, QuerySpec } from "./types";

/**
 * The promise: a note with the mark never goes to Jev.
 *
 * The mark is one word, private, and it lives in the note or in its place: anywhere in a tag, anywhere in the
 * properties, or in the name of a folder. It is found by its letters, not by reading Markdown or YAML. A tag in a
 * code block or a comment, a list, quotes, capitals, a value such as “yes” and properties that no reader can parse
 * all count. A note can be kept from Jev without need, and the screen says why; it cannot be sent because its mark
 * was written in an odd way. The one thing that is read as “not private” is a property with that name at the margin
 * and the value false, no, off or 0, alone or in a list.
 *
 * What other notes tell about a private note is not part of the promise. See `held-back.ts`.
 */
export function markOf(path: string, text: string): string | undefined {
  const folder = privateFolder(path);
  if (folder) return `its folder is “${folder}”`;
  const tag = text.match(TAGS)?.find(holdsWord);
  if (tag) return `the note has ${tag.length > 60 ? "#private" : tag.replace(/[^\p{L}\p{N}\p{M}\p{S}/_-]+$/u, "")}`;
  const { rest, empty } = properties(text);
  return holdsWord(rest) ? "the properties of the note say private" : empty ? "its property “private” has no value. To say that it is not private, write false there" : undefined;
}
/** A # and what follows it without a space. A # inside starts another one, and that is looked at too. */
const TAGS = /[#\uFF03\uFE5F][^\s#\uFF03\uFE5F]*/g;
/** The property that can say no: its name at the margin, and its value. In any other form the word is the mark, because only a YAML parser could tell what it means. */
const PROPERTY = /^(["']?)(?:is[ _-]?)?private\1[ \t]*:(?:[ \t]+(.*))?$/i, NAME = /^(?:is[ _-]?)?private$/i;
const NO = /^(["']?)(?:false|no|off|0)\1(?:[ \t]+#.*|[ \t]*)$/i, NO_LIST = /^\[[ \t]*(["']?)(?:false|no|off|0)\1[ \t]*\](?:[ \t]+#.*|[ \t]*)$/i, NO_ITEM = /^([ \t]*)-[ \t]+(.*)$/;
/** A value in quotes, and one that is not closed: what stands in it is text, also at the margin. */
const QUOTED = /((?:^|[:?,[{-])[ \t]*(?:[!&]\S*[ \t]+)*)(?:"(?:[^"\\]|\\[^])*"|'(?:[^']|'')*')/gm, QUOTE_OPEN = /(?:^|[:?,[{-])[ \t]*(?:[!&]\S*[ \t]+)*["']/m;
const NOTHING = /^(?:""|''|\[[ \t]*\]|null|~)?(?:(?:^|[ \t]+)#.*|[ \t]*)$/i;

/** Letters that look the same count as the same: wide ones, ones with a dot more, and ones with something between that nobody sees. */
function holdsWord(text: string): boolean {
  return /private/i.test(text) || (/[^\s -~]/.test(text) && /private/i.test(text.normalize("NFKD").replace(/[\p{Cf}\p{M}]/gu, "")));
}

function privateFolder(path: string): string | undefined {
  const folder = path.split("/").slice(0, -1);
  return folder.some(holdsWord) ? folder.join("/") : undefined;
}

/**
 * The properties end where Obsidian ends them, or later: at a line of three dashes with no space before it. An
 * indented one belongs to a value. Three dots end nothing.
 */
export const CLOSED = /^\uFEFF?---[ \t]*(?:\r\n?|\n)(?:[^\r\n]*(?:\r\n?|\n))*?---[ \t]*(?:\r\n?|\n|$)/;

interface Properties { /** All that can hold the mark, with its escapes read. */ rest: string; /** A property says that the note is not private. */ no: boolean; /** The property is there without a value. */ empty: boolean }
/** Without a closing line, or with a merge that was not finished, every line could be a property. */
function properties(text: string): Properties {
  const lines = text.split(/\r\n?|\n/), first = lines.findIndex(line => line.replace(/\uFEFF/g, "").trim());
  const merge = lines.some(line => /^<{7}(?:\s|$)/.test(line));
  if (!merge && (first < 0 || !/^\uFEFF?\s*---\s*$/.test(lines[first]))) return { rest: "", no: false, empty: false };
  const length = merge ? -1 : lines.slice(first + 1).findIndex(line => /^---[ \t]*$/.test(line));
  const block = length < 0 ? lines : lines.slice(first, first + 1 + length), rest: string[] = [];
  let no = false, empty = false;
  for (let at = 0; at < block.length; at++) {
    const value = PROPERTY.exec(block[at]);
    let end = at + 1, says = value ? NO.test(value[2] ?? "") || NO_LIST.test(value[2] ?? "") : false;
    const nothing = value !== null && NOTHING.test(value[2] ?? "");
    if (value && !value[2]?.trim()) {
      // An item with another margin goes on with the one before it.
      const margin = NO_ITEM.exec(block[end] ?? "")?.[1];
      for (let item; (item = NO_ITEM.exec(block[end] ?? "")) && item[1] === margin && NO.test(item[2]); end++) says = true;
    }
    // The value ends here only when the next line is not indented and is no item of a list.
    const over = !/^(?:\s|-)/.test(block.slice(end).find(line => line.trim()) ?? "");
    if (over && says && !QUOTE_OPEN.test(block.slice(0, at).join("\n").replace(QUOTED, "$1"))) { no = true; at = end - 1; } else if (over && nothing) empty = true; else rest.push(block[at]);
  }
  return { rest: readEscapes(rest.join("\n")), no, empty };
}
/** In double quotes, YAML can write a letter as a number, and can go on in the next line. The kind of the escape is its letter: \u has 4 digits and \U has 8. */
function readEscapes(text: string): string {
  return text.replace(/\\\n\s*/g, "").replace(/\\(?:x([\da-fA-F]{2})|u([\da-fA-F]{4})|U([\da-fA-F]{8}))/g, (whole, a?: string, b?: string, c?: string) => { const code = parseInt(a ?? b ?? c ?? "", 16); return code <= 0x10FFFF ? String.fromCodePoint(code) : whole; });
}

/** The person wrote in the properties that this note is not private. A mark elsewhere in it is stronger. */
function saysPublic(text: string): boolean { return CLOSED.test(text) && properties(text).no; }

/** How a passage can have read before the mark was written in it: with the space before the tag gone, or the space after it. */
export function beforeMark(text: string): string[] {
  const without = (pattern: RegExp) => text.replace(pattern, tag => holdsWord(tag) ? "" : tag);
  return [without(/\s*[#\uFF03\uFE5F][\p{L}\p{N}\p{M}\p{S}\p{Cf}/_-]*/gu), without(/[#\uFF03\uFE5F][\p{L}\p{N}\p{M}\p{S}\p{Cf}/_-]*\s*/gu)].filter(before => before !== text);
}

/** What stands in the note without its properties and without the mark. Taking the mark away changes none of it. */
function linesOf(path: string, text: string): string[] {
  const lines = isCanvas(path) ? text.split("\n").filter(line => !holdsWord(line)).map(line => line.replace(/,\s*$/, "")) : text.replace(CLOSED, "").split(/\r\n?|\n/).map(line => line.replace(TAGS, tag => holdsWord(tag) ? "" : tag));
  return lines.map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** What Obsidian itself reads in the note. It can add privacy, and never takes it away: it can be behind, or fail on broken properties. */
function seenByObsidian(cache: CachedMetadata | null | undefined): string | undefined {
  const tag = cache?.tags?.find(({ tag }) => holdsWord(tag))?.tag;
  return tag ? `Obsidian shows the tag ${tag} in it` : cache?.frontmatter && saysPrivate(cache.frontmatter) ? "Obsidian shows a property that says private" : undefined;
}
function saysPrivate(value: unknown): boolean {
  if (typeof value === "string") return holdsWord(value);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([name, inside]) => (holdsWord(name) && !(NAME.test(name) && saysNo(inside))) || saysPrivate(inside));
}

const saysNo = (value: unknown): boolean => Array.isArray(value) ? value.length > 0 && value.every(saysNo) : ["string", "number", "boolean"].includes(typeof value) && /^(?:false|no|off|0)$/i.test(String(value));

const isNote = (path: string): boolean => /\.md$/i.test(path), isCanvas = (path: string): boolean => /\.canvas$/i.test(path);
/** What a canvas says and shows. It is one file of JSON, so its words are read from there. Throws when it cannot be read. */
function readCanvas(text: string): { words: string[]; files: string[]; marked: boolean } {
  const canvas: unknown = JSON.parse(text.trim() || "{}"), words: string[] = [], files: string[] = [];
  const walk = (value: unknown, name = "") => {
    if (typeof value === "string") (name === "file" || name === "background" ? files : words).push(value);
    else if (value && typeof value === "object") for (const [key, inside] of Object.entries(value)) walk(inside, key);
  };
  walk(canvas);
  return { words, files, marked: saysPrivate((canvas as { metadata?: unknown } | null)?.metadata) };
}

/** The note with the mark as its first line after the properties, where a person sees it and can delete it. Nothing else changes. */
export function withMark(path: string, text: string): string {
  if (markOf(path, text)) return text;
  const eol = text.includes("\r\n") ? "\r\n" : "\n", mark = `#private${eol}${eol}`, closed = CLOSED.exec(text);
  if (!closed) return /^\uFEFF?---[ \t]*(?:\r?\n|$)/.test(text) ? `${text}${eol}${eol}#private${eol}` : text.startsWith("\uFEFF") ? `\uFEFF${mark}${text.slice(1)}` : mark + text;
  const head = closed[0];
  return `${head}${/[\r\n]$/.test(head) ? "" : eol}${mark}${text.slice(head.length)}`;
}

/** Why something does not go to Jev. */
export interface Kept {
  why: string;
  /** Its own note has the mark: the promise. Otherwise it is held back, because it links to a private note or repeats one. */
  marked: boolean;
  /** The words of a tried question came from a private note, or nobody can tell whether it is private. */
  origin?: boolean;
  /** That note went away, or can be another one by now. Nothing that happens to it opens the words again. */
  forGood?: boolean;
}

/** A note that asks a question, or the note that a question which is only tried would be saved in. */
export type Asker = string | { path: string; text: string; /** The note that its words came from. */ from?: Origin };
/** A view asks this question now, in the form `askedKey` gives. */
export interface Asking { question: string; asker: Asker }
/** A note that was read for the words that came from it. `turn` is what the origin knew when the look began. */
interface OriginLook { origin: Origin; turn: number; path: string; vanished: boolean }

interface Facts { file: TFile; mtime: number; typed?: string; stale?: true; mark?: string; /** What Obsidian showed then. */ seen?: string; /** It says that it is not private. */ open?: boolean }

/**
 * What is private in the vault now.
 *
 * Nothing about it is stored: each look reads every note that changed since the last one, with what is typed and not
 * saved. It covers skipped folders too, because a note there can be copied, linked or given as context.
 */
export class PrivateNotes {
  private readonly facts = new Map<string, Facts>();
  /** Notes that are being marked now, until the mark is written. */
  private readonly marking = new Set<TFile>();
  private readonly held: HeldBack;
  readonly origins = new Origins(origin => this.origin(origin));
  private turn: Promise<void> = Promise.resolve();
  private waiting?: Promise<void>;

  constructor(private readonly app: App, private readonly texts: Pick<NoteTexts, "read" | "unsaved">) { this.held = new HeldBack(app, note => Boolean(typeof note === "string" ? privateFolder(note) : note.extension === "md" ? this.why(note.path) : privateFolder(note.path))); }

  /** Obsidian said that this note changed. Its time and size can be the same after a sync. */
  changed(path: string): void { const facts = this.facts.get(path); if (facts) facts.stale = true; }

  /** Obsidian has read the note again. True when that changes whether it shows the mark. */
  reread(path: string): boolean {
    const facts = this.facts.get(path), file = this.app.vault.getAbstractFileByPath(path);
    if (!facts || !(file instanceof TFile) || facts.seen === this.seen(file)) return false;
    return facts.stale = true;
  }
  private seen(file: TFile): string | undefined { return seenByObsidian(this.app.metadataCache.getFileCache(file)); }

  /** Take in all that changed. Ask the other questions directly after this, before anything else can happen. */
  look(): Promise<void> {
    // One that waits and has not begun will see everything until now, so all who ask meanwhile share it.
    return this.waiting ??= this.turn = this.turn.catch(() => undefined).then(() => { this.waiting = undefined; return this.read(); });
  }

  private async read(): Promise<void> {
    const files = this.app.vault.getMarkdownFiles(), paths = new Set(files.map(file => file.path));
    for (const path of this.facts.keys()) if (!paths.has(path)) { this.facts.delete(path); this.held.gone(path); }
    for (const file of files) {
      const { path, stat } = file, before = this.facts.get(path), mtime = stat?.mtime ?? 0, typed = this.texts.unsaved(path);
      if (before && !before.stale && before.file === file && before.mtime === mtime && before.typed === typed) continue;
      if (before) before.stale = undefined;
      // What cannot be read cannot be sent either. If it was private, it stays so.
      try {
        const texts = await this.texts.read(file), seen = this.seen(file), mark = texts.map(text => markOf(path, text)).find(Boolean) ?? seen;
        this.held.take(path, texts, mark !== undefined);
        const stale = this.facts.get(path)?.stale;
        this.facts.set(path, { file, mtime, typed, mark, seen, open: texts.every(text => saysPublic(text)), ...(stale ? { stale } : {}) });
      } catch { if (before) before.stale = true; }
    }
    this.held.settle();
  }

  /** Why this note is private. A note of which nothing is known counts as private. With `texts`, what the note says at this moment. */
  why(path: string, texts: string[] = []): string | undefined {
    if (this.marked(path)) return "you marked the note just now";
    const facts = this.facts.get(path), now = texts.map(text => markOf(path, text)).find(Boolean);
    return markOf(path, "") ?? now ?? (facts ? facts.mark ?? this.seen(facts.file) : "the note could not be read");
  }

  /** Why this one note is private, from what it says at this moment. Unlike `why`, it needs no look at the other notes. */
  async now(file: TFile): Promise<string | undefined> {
    if (this.marking.has(file)) return "you marked the note just now";
    try { return (await this.texts.read(file, true)).map(text => markOf(file.path, text)).find(Boolean) ?? this.seen(file); }
    catch { return "the note could not be read"; }
  }

  /** Why this passage does not go to Jev. */
  passage(path: string, text: string, texts?: string[]): Kept | undefined {
    const why = this.why(path, texts), shown = why ? undefined : this.shown(text, path);
    return why ? { why, marked: true } : shown ? { why: `the passage ${shown}`, marked: false } : undefined;
  }
  /** A person who wrote that a note is not private has decided about its links and quotes too. */
  private shown(text: string, from: string): string | undefined { return this.facts.get(from)?.open ? undefined : this.held.shows(text, from); }

  /** The texts of a file from the disk, and of each canvas that a canvas shows. */
  private async gather(path: string, texts: Map<string, string[]>): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || texts.has(path)) return;
    const read = await this.texts.read(file, true);
    texts.set(path, read);
    if (isCanvas(path)) for (const shown of readCanvas(read[0]).files) if (isCanvas(shown)) await this.gather(shown, texts);
  }
  /** Why a file that is not a note may not be context. A canvas has no properties and shows other notes, so what is recognized in it closes it. */
  private otherFile(path: string, texts: Map<string, string[]>, seen = new Set<string>()): string | undefined {
    const folder = privateFolder(path), [saved, ...typed] = texts.get(path) ?? [""];
    if (folder) return `is private: its folder is “${folder}”`;
    seen.add(path);
    const { words, files, marked } = isCanvas(path) ? readCanvas(saved) : { words: [saved], files: [], marked: false };
    if (marked) return "has the mark";
    for (const word of [...words, ...typed]) {
      if (markOf("", word)) return isCanvas(path) ? "has a card with the mark" : "has the mark";
      const shown = this.held.shows(word, path);
      if (shown) return shown;
    }
    for (const shown of files) {
      const why = isNote(shown) && this.app.vault.getAbstractFileByPath(shown) ? this.why(shown) : privateFolder(shown) ?? this.held.shows(`[[${shown}]]`, path);
      if (why) return `shows ${shown}, which is private`;
      const inside = texts.has(shown) && !seen.has(shown) ? this.otherFile(shown, texts, seen) : undefined;
      if (inside) return `shows ${shown}, which ${inside}`;
    }
    return undefined;
  }

  /** Why the words that came from this note may not go. When nobody can tell whether it is private, they stay. */
  async origin(origin: Origin): Promise<string | undefined> {
    if (origin.parts) { for (const part of origin.parts) { const why = await this.origin(part); if (why) return why; } return undefined; }
    for (;;) {
      const texts = new Map<string, string[]>(), look = await this.lookAt(origin, texts);
      if (look.turn === origin.turn) return this.cameFrom(look, texts);
    }
  }
  /** An editor holds this now. */
  typed(path: string, text: string): void { this.origins.typed(path, () => markOf(path, text) !== undefined); }
  private async lookAt(origin: Origin, texts: Map<string, string[]>): Promise<OriginLook> {
    const { turn, path } = origin, { vault } = this.app;
    let vanished = false;
    // A note that a sync takes away can be gone from the disk before Obsidian says so. That is not a note that cannot be read.
    try { await this.gather(path, texts); } catch { try { vanished = !await vault.adapter.exists(path); } catch { /* Then it counts as there. */ } }
    return { origin, turn, path, vanished };
  }
  private cameFrom({ origin, turn, path, vanished }: OriginLook, texts: Map<string, string[]>, mark?: string): string | undefined {
    const began = `it began with the question in ${path}`;
    if (origin.ended === "unseen") return "its words were selected in a place that does not show from which note they come, and that note can be private";
    if (origin.ended === "nameless") return "it began with the question in another note, and this tab does not know any more in which one";
    if (vanished || !(this.app.vault.getAbstractFileByPath(path) instanceof TFile)) return `${began}, and that note is not there now, so nobody can tell whether it is private`;
    const why = this.closedNow(path, texts, mark);
    this.origins.found(origin, turn, !why, texts.get(path)?.flatMap(text => linesOf(path, text)));
    const { ended } = origin;
    if (why) return `${began}, ${why}`;
    return ended && `${began}, which was private, or could not be read, ${ended === "gone" ? "and then went away" : ended === "replaced" ? "and then more of it changed than the mark" : "when this tab was here last"}. Nobody can tell whether the note there now is the same one`;
  }
  private closedNow(path: string, texts: Map<string, string[]>, mark?: string): string | undefined {
    const file = this.app.vault.getAbstractFileByPath(path), read = texts.get(path);
    if (!read || !(file instanceof TFile)) return "and that note could not be read, so nobody can tell whether it is private";
    if (!isNote(path)) { const why = this.otherFile(path, texts); return why && `which ${why}`; }
    const why = this.marked(path) ? "you marked the note just now" : read.map(text => markOf(path, text)).find(Boolean) ?? this.seen(file) ?? mark;
    return why && `which is private: ${why}`;
  }

  /** Why nothing of a question may go: the note that asks it, its words, its rules, or its context. `from` are the notes that ask it. */
  async question({ question, criteria, contextPaths }: Pick<QuerySpec, "question" | "criteria" | "contextPaths">, context: string, askers: Asker[]): Promise<Kept | undefined> {
    const from = askers.filter(asker => typeof asker === "string"), tried = askers.filter(asker => typeof asker !== "string");
    const roleOf = (path: string) => isCanvas(path) ? "its context canvas" : "its context note";
    const notes: Array<[string, string]> = [...from.map((path): [string, string] => [path, "the note that asks it"]), ...contextPaths.map(path => path.split("#")[0]).map((path): [string, string] => [path, roleOf(path)])];
    const texts = new Map<string, string[]>();
    for (const [path, role] of notes) try { await this.gather(path, texts); } catch { return { why: `${role}, ${path}, could not be read, and it can be private`, marked: true }; }
    let began = new Map<string, string[]>();
    const origins = tried.flatMap(({ from }) => from === undefined ? [] : from.parts ?? [from]);
    let looks: OriginLook[];
    do {
      const read = new Map<string, string[]>();
      looks = [];
      for (const origin of origins) looks.push(await this.lookAt(origin, read));
      // Before any answer: whoever asks this relies on it for the passages too.
      await this.look();
      began = read;
    } while (looks.some(({ origin, turn }) => origin.turn !== turn));
    for (const { path, text } of tried) { const why = markOf(path, text); if (why) return { why: `the note that it would be saved in, ${path}, is private: ${why}`, marked: true }; }
    for (const look of looks) { const why = this.cameFrom(look, began, this.facts.get(look.path)?.mark); if (why) return { why, marked: true, origin: true, forGood: look.origin.ended !== undefined }; }
    for (const [path, role] of notes) {
      const other = texts.has(path) && !isNote(path), why = other ? this.otherFile(path, texts) : this.why(path, texts.get(path));
      if (why) return { why: `${role}, ${path}, ${other ? why : `is private: ${why}`}`, marked: true };
    }
    const words = [question, criteria.instructions, criteria.true, criteria.false].filter(Boolean).join("\n"), asked = this.shown(words, from[0] ?? tried[0]?.path ?? "");
    if (asked) return { why: `its text ${asked}`, marked: false };
    for (const path of contextPaths) { const shown = this.shown(context, path.split("#")[0]); if (shown) return { why: `its context ${shown}`, marked: false }; }
    return undefined;
  }

  /** The same for an offer, just before a request. Without an asker nobody knows where its words came from. */
  async offer(offer: Offer, from: Asker[]): Promise<Kept | undefined> { return from.length ? this.question(offer.asked, offer.context, from) : { why: "no open note or tab asks it now", marked: true }; }

  /** Write the mark in a note. From the press on, nothing of it goes. Returns why the note is private now. */
  async mark(file: TFile, write: (update: (text: string) => string) => Promise<unknown>): Promise<string> {
    // The note itself and not its path: it can get another name while the write waits.
    this.marking.add(file);
    try {
      await write(text => withMark(file.path, text)); this.changed(file.path); await this.look();
      const mark = this.facts.get(file.path)?.mark;
      if (!mark) throw new Error("The mark did not stay in the note. Write #private in it yourself.");
      return mark;
    } finally { this.marking.delete(file); }
  }
  private marked(path: string): boolean { for (const file of this.marking) if (file.path === path) return true; return false; }
}
