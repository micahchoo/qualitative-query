import { TFile, type App, type CachedMetadata } from "obsidian";
import { withoutBlockIds } from "./markdown";
import { PRESETS } from "./wording";

/**
 * The help, beside the promise of `private-notes.ts`: a passage of another note is held back when it is recognized
 * that it links to a private note or repeats one. It is not certain, so no text may promise it. A short copy, the same facts in other words,
 * and a name without a link are not recognized.
 */

/** So many words in a row that also stand in a private note are its text. Fewer are too common to mean anything. */
const RUN = 8;
/** A line, or a whole block of lines, that stands in so many notes that are not private is from a template, or a saying. It gives nothing away. */
const COMMON = 5;
/** A sync can take a note away and bring it back, or move it in two steps. For so long its words stay known. */
const GAP_MS = 10_000;

/** Texts whose runs are kept: enough for three full questions. */
const EXTRACTED = 3_000;

interface Known { /** Of a private note. */ runs?: Set<number>; /** The long lines of a note that is not private, and its blocks of several lines. */ lines?: Set<number>; goneAt?: number }

export class HeldBack {
  private readonly notes = new Map<string, Known>();
  /** How many private notes hold each run of words, and how many other notes hold each long line or block. */
  private readonly runs = new Map<number, number>();
  private readonly lines = new Map<number, number>();
  /** Names of private notes that were deleted or renamed. A link with the old name still tells it. Known while Obsidian runs. */
  private readonly oldNames = new Set<string>();
  /** What was found since the last look, because each passage asks it again. */
  private readonly toPrivate = new Map<string, string[]>();
  private readonly lost = new Map<string, boolean>();
  private readonly extracted = new Map<string, number[]>();

  constructor(private readonly app: App, /** For a link that leads nowhere, its text: that can hold the name of a private folder. */
    private readonly isPrivate: (note: TFile | string) => boolean) {}

  take(path: string, texts: string[], isPrivate: boolean): void {
    this.forget(path);
    const known: Known = isPrivate ? { runs: new Set(texts.flatMap(text => [...pieces(text)].flatMap(runsOfPerson))) } : { lines: new Set(texts.flatMap(text => [...longLines(text), ...[...pieces(text)].flatMap(blockOf)])) };
    this.notes.set(path, known);
    count(this.runs, known.runs, 1); count(this.lines, known.lines, 1);
  }
  gone(path: string): void {
    const known = this.notes.get(path);
    if (!known?.runs) { this.forget(path); return; }
    known.goneAt = performance.now();
    this.oldNames.add(nameOf(path));
  }
  private forget(path: string): void {
    const known = this.notes.get(path);
    count(this.runs, known?.runs, -1); count(this.lines, known?.lines, -1);
    this.notes.delete(path);
  }
  /** After each look. */
  settle(): void {
    this.toPrivate.clear(); this.lost.clear();
    for (const [path, { goneAt }] of this.notes) if (goneAt !== undefined && performance.now() - goneAt > GAP_MS) this.forget(path);
  }

  /** What this text, from the note `from`, tells about a private note. */
  shows(text: string, from: string): string | undefined {
    const { metadataCache } = this.app;
    for (const link of linksIn(text)) {
      const note = metadataCache.getFirstLinkpathDest(link, from);
      if (this.isPrivate(note ?? link)) return `links to ${note?.path ?? link}, which is private`;
      if (!note && this.wasPrivate(link)) return `links to “${link}”, a name of a private note`;
    }
    for (const link of this.linksToPrivate(from)) if (text.includes(link)) return `links to a private note: ${link}`;
    if (!this.runs.size) return undefined;
    if (!this.runsIn(text).some(run => this.runs.has(run))) return undefined;
    // Now without what is common. A blank line keeps the words beside a common one apart.
    const common = (key: number) => (this.lines.get(key) ?? 0) >= COMMON;
    const left = [...pieces(withTitles(text))].filter(piece => !blockOf(piece).some(common)).flatMap(piece => piece.split("\n").map(line => longLines(line).some(common) ? "" : line).join("\n").split(/\n{2,}/));
    for (const piece of left) for (const run of runsOf(piece)) if (this.runs.has(run)) return `repeats words of ${[...this.notes].find(([, known]) => known.runs?.has(run))?.[0] ?? "a private note"}, which is private`;
    return undefined;
  }
  /** A question asks this of the same thousand passages each time it is drawn. What a text holds does not change; what is private does. */
  private runsIn(text: string): number[] {
    let found = this.extracted.get(text);
    if (!found) {
      if (this.extracted.size >= EXTRACTED) this.extracted.clear();
      this.extracted.set(text, found = [...pieces(withTitles(text))].flatMap(runsOf));
    }
    return found;
  }

  /** The links to private notes that Obsidian itself found in a note, as they are written there. */
  private linksToPrivate(path: string): string[] {
    let found = this.toPrivate.get(path);
    if (!found) {
      const cache = this.cacheOf(path);
      const links = [...cache?.links ?? [], ...cache?.embeds ?? [], ...cache?.frontmatterLinks ?? []];
      found = links.filter(({ link }) => { const note = this.app.metadataCache.getFirstLinkpathDest(link.split("#")[0], path); return note && note.path !== path && this.isPrivate(note); }).map(({ original }) => original);
      this.toPrivate.set(path, found);
    }
    return found;
  }

  /** A link that leads nowhere can still hold the old name of a private note, or its other name. */
  private wasPrivate(link: string): boolean {
    const name = nameOf(link);
    let was = this.lost.get(name);
    if (was === undefined) {
      was = this.oldNames.has(name) || [...this.notes].some(([path, { runs }]) => runs && (nameOf(path) === name || this.otherNames(path).includes(name)));
      this.lost.set(name, was);
    }
    return was;
  }
  private cacheOf(path: string): CachedMetadata | null {
    const file = this.app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? this.app.metadataCache.getFileCache(file) : null;
  }
  private otherNames(path: string): string[] {
    const front: Record<string, unknown> | undefined = this.cacheOf(path)?.frontmatter;
    return [front?.aliases, front?.alias].flat().flatMap(name => typeof name === "string" ? name.split(",") : []).map(nameOf);
  }
}

/** The headings that go with a passage are lines of their own. */
const withTitles = (text: string): string => text.replace(/^\[Headings: (.*)\]\n/, (_whole, titles: string) => `${titles.split(" > ").join("\n\n")}\n\n`);
const nameOf = (path: string): string => (path.split("/").pop() ?? "").replace(/\.md$/i, "").trim().toLowerCase();
function count(all: Map<number, number>, some: Set<number> | undefined, by: 1 | -1): void {
  for (const key of some ?? []) { const now = (all.get(key) ?? 0) + by; if (now) all.set(key, now); else all.delete(key); }
}

const PREFIX = /^[\s>]*(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?)?/;
/** Lines that are long enough to hold a run by themselves, as numbers. */
function longLines(text: string): number[] {
  return text.split(/\r\n?|\n/).map(line => withoutBlockIds(line.replace(PREFIX, "")).trim()).filter(line => line.length > RUN && (line.match(/\s+/g)?.length ?? 0) >= RUN - 1 || UNSPACED.test(line)).map(line => numberOf([line.toLowerCase()], 0, 1));
}

/** The parts of a text through which words can run on: a paragraph, a list item, a heading, a row, the value of a property. */
function* pieces(text: string): Generator<string> {
  const lines = withoutBlockIds(text).split(/\r\n?|\n/), end = /^\uFEFF?---[ \t]*$/.test(lines[0]) ? lines.findIndex((line, at) => at > 0 && /^---[ \t]*$/.test(line)) : -1;
  let piece: string[] = [];
  for (const [at, line] of lines.entries()) {
    const property = at <= end ? /^(?:---[ \t]*$|\s*(?:-\s+)?["']?[^\s:"'][^:]*:(?=\s|$)|\s*-\s)/.exec(line) : null, heading = /^[\s>]*#{1,6}\s/.test(line);
    if (property || /^[\s>]*$/.test(line) || heading || /^[\s>]*(?:(?:[-*+]|\d+[.)])\s|\||\[[^\]]+\]:)/.test(line)) { if (piece.length) yield piece.join("\n"); piece = []; }
    piece.push(property ? line.slice(property[0].length) : line.replace(PREFIX, ""));
    if (heading) { yield piece.join("\n"); piece = []; }
  }
  if (piece.length) yield piece.join("\n");
}

/** A piece of several lines that is long enough to hold a run, as a number: an empty form, or the block of a plugin. Its lines can all be too short to count by themselves. */
function blockOf(piece: string): number[] {
  const block = piece.trim();
  return block.includes("\n") && (block.match(/\s+/g)?.length ?? 0) >= RUN - 1 ? [numberOf([block.toLowerCase()], 0, 1)] : [];
}

/** The words as a person reads them, without addresses, marks and HTML. */
function plain(text: string): string {
  return text.normalize("NFKC").replace(/\p{Cf}/gu, "")
    .replace(/\[![\w-]+\][+-]?|\[\^[^\]\s]+\](?::)?/g, " ").replace(/!?\[\[([^\]]*)\]\]/g, (_whole, link: string) => link.slice(link.lastIndexOf("|") + 1))
    .replace(/!?\[([^\]]*)\](?:\((?:[^()<]|<[^>]*>|\([^()]*\))*\)|\[[^\]]*\])/g, "$1").replace(/^\s*\[[^\]]+\]:\s.*$/gm, " ")
    .replace(/<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/gi, " ").replace(/<?\b[a-z][a-z0-9+.-]*:\/\/[^\s>)]+>?/gi, " ").replace(/&#?\w+;/g, " ").replace(/\*|_|`|~~|==/g, "");
}
/** Writing without spaces has no words to count, so there each character counts as one. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const wordsOf = (text: string): string[] => plain(text).toLowerCase().replace(new RegExp(UNSPACED, "gu"), " $& ").match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];

function runsOf(piece: string): number[] {
  const words = wordsOf(piece), found: number[] = [];
  for (let at = 0; at + RUN <= words.length; at++) found.push(numberOf(words, at, RUN));
  return found;
}
/** The sentences that the plugin itself writes in each question note. No version that was published had others. */
const PLUGIN_SENTENCES = Object.values(PRESETS).flatMap(({ instructions, yes, no }) => [instructions, yes, no]);
/**
 * The runs of a private note, without those that lie wholly inside a sentence of the plugin. Each question note holds
 * these sentences, so one private question closed Jev for all others with the same rules.
 *
 * Only a whole sentence counts, letter for letter: with one word changed it is a sentence of a person. A run that also
 * has a word from before, behind or between such sentences stays.
 */
function runsOfPerson(piece: string): number[] {
  const ours = PLUGIN_SENTENCES.filter(sentence => piece.includes(sentence));
  if (!ours.length) return runsOf(piece);
  // Each word of such a sentence is replaced by the name of the place where the sentence stands. The rest is read as always.
  let places = 0;
  const named = wordsOf(ours.reduce((text, sentence) => text.replaceAll(sentence, () => { const name = `qqsentence${places++}`; return sentence.replace(/[\p{L}\p{N}]+/gu, name); }), piece)), words = wordsOf(piece);
  if (named.length !== words.length) return runsOf(piece);
  const placeAt = (at: number) => /^qqsentence\d+$/.test(named[at]) && named[at] !== words[at] ? named[at] : undefined;
  return runsOf(piece).filter((_run, at) => { const place = placeAt(at); return place === undefined || named.slice(at, at + RUN).some(name => name !== place); });
}
/** 53 bits, so that two different runs do not meet by chance in a large vault. */
function numberOf(words: string[], from: number, count: number): number {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = from; i < from + count; i++) {
    const word = words[i];
    for (let at = 0; at <= word.length; at++) {
      const code = at < word.length ? word.charCodeAt(at) : 32;
      a = Math.imul(a ^ code, 2654435761); b = Math.imul(b ^ code, 1597334677);
    }
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}


/** The notes that a text links to or embeds, as they are written there: in Markdown, in HTML, or as an address of Obsidian. */
function linksIn(text: string): string[] {
  const find = (pattern: RegExp) => [...text.matchAll(pattern)].map(match => (match[1] ?? match[2] ?? match[3] ?? "").trim());
  const inside = find(/\[\[([^\]|#]+)/g).map(link => link.replace(/\\$/, "")); // In a table the line before the other name is escaped.
  const addressed = [...find(/\]\(\s*<([^>#]+)/g), ...find(/\]\(\s*((?:[^()<#\n]|\([^()]*\))+)/g), ...find(/^[\s>]*\[[^\]]+\]:\s*(?:<([^>#]+)|([^>#\s]+))/gm), ...find(/\s(?:href|src|data-href)\s*=\s*(?:"([^"#]+)|'([^'#]+)|([^\s"'>#]+))/gi)]
    .map(link => link.replace(/\s+(?:"[^"]*"|'[^']*')$/, "")).filter(link => !/^[a-z][a-z0-9+.-]*:/i.test(link));
  const obsidian = [...find(/obsidian:\/\/[^\s)>"']*?[?&](?:file|path|filepath|filename)=([^&)\s>#"']+)/gi), ...find(/obsidian:\/\/vault\/[^/\s]+\/([^?)\s>#"']+)/gi)];
  return [...inside, ...[...addressed, ...obsidian].map(link => { try { return decodeURIComponent(link); } catch { return link; } })].filter(Boolean);
}
