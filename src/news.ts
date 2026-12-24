import type { Fingerprints } from "./fingerprints";
import type { Block } from "./types";

/**
 * What came, changed or went in an answer since the reader marked it as read.
 *
 * Everything here is said about words that stood on the screen; see `shownWords`. “Read” means that these words were in an answer that the reader marked. A passage
 * that moved, whose note has another name, or that stands twice has the same words, so it is not news. Nothing else is
 * known, because no words are kept.
 */

/** One passage of an answer that was marked, in numbers. 0 is none. */
export interface ReadPassage {
  words: number;
  /** The same without the lines that stand above a list item. */
  own: number;
  /** The note that held it, the passages before and after it there, and its block ID. */
  note: number; above: number; below: number; id: number;
}
/** What the reader read of one question. */
export interface ReadAnswer {
  at: number;
  /** The mark of the vault that was made with it. */
  epoch: number;
  /** The answer that was marked last. */
  last: ReadPassage[];
  /** Words of answers marked before, with their note, while they are still in the vault. */
  older: Array<[words: number, note: number]>;
}
/** The passages that were in the vault at the last mark of any question: which, and since which mark they are known. */
export interface KnownVault {
  epoch: number;
  /** In order, so that one is found quickly. */
  words: Float64Array;
  /** The first mark at which each was there. Below 0: its note was not searched before that mark, so nobody knows how long it was there. */
  first: Int32Array;
  /** Folders that were skipped, and notes that could not be read, at the last mark. */
  skipped: number[]; unread: number[];
}
/** An answer as it is on the screen, and the vault that it was found in. */
export interface AnswerNow {
  /** The passages of the list, and those that they cover. */
  shown: readonly Block[];
  /** Other matches, best first. */
  rest: readonly Block[];
  corpus: readonly Block[];
  /** Every note, searched or not. */
  notes: readonly string[];
  /** The notes that could not be read, and the folders that are left out. */
  unread: readonly string[]; skipped: readonly string[];
}

/**
 * `new`: its words came to the searched notes since then. `listed`: they were there, or their note was not searched, and
 * only this list is new to it. `changed`: it is known to be a passage that was read, with other words. `replaced`: it stands
 * exactly where such a passage stood.
 */
export type Novelty = "new" | "listed" | "changed" | "replaced";
export interface News {
  at: number;
  /** By the ID of the block. A passage that is not here was read. */
  shown: Map<string, Novelty>;
  /** Passages that were read and whose words are in no searched note now. With the note, if it is still there. */
  gone: Array<{ path?: string }>;
  /** Passages that were read in a note that is not searched now. */
  unsearched: number;
  /** Passages that were read, and that are still there but not in this list. */
  elsewhere: Array<{ block: Block; changed: boolean }>;
  /** Matches whose words came since then, and that are not in this list. */
  more: Block[];
}
export const nothingNew = ({ shown, gone, unsearched, elsewhere, more }: News): boolean => !shown.size && !gone.length && !unsearched && !elsewhere.length && !more.length;

/** Work between two pauses. */
const STEP = 64;
/** Words of older answers that are remembered for one question. */
const MAX_OLDER = 2_000;

/** Whether a note is in one of these folders, given as numbers. */
function inFolder(path: string, folders: ReadonlySet<number>, prints: Fingerprints): boolean {
  if (!folders.size) return false;
  for (let at = path.indexOf("/"); at >= 0; at = path.indexOf("/", at + 1)) if (folders.has(prints.text(path.slice(0, at)))) return true;
  return folders.has(prints.text(path));
}
const folderNames = (skipped: readonly string[]): string[] => skipped.map(name => name.trim().replace(/^\/+|\/+$/g, "")).filter(Boolean);

/** The first mark at which these words were in the vault; undefined when they were not there at the last one. */
export function since({ words, first }: KnownVault, wanted: number): number | undefined {
  let low = 0, high = words.length;
  while (low < high) { const mid = (low + high) >>> 1; if (words[mid] < wanted) low = mid + 1; else high = mid; }
  return words[low] === wanted ? first[low] : undefined;
}

export function* newsOf(read: ReadAnswer, known: KnownVault, now: AnswerNow, prints: Fingerprints): Generator<void, News> {
  const was = new Set([...read.last.map(({ words }) => words), ...read.older.map(([words]) => words)]);
  const listed = new Set(now.shown.map(block => prints.passage(block)));
  const unread = now.shown.filter(block => !was.has(prints.passage(block))), away = read.last.filter(({ words }) => !listed.has(words));
  const shown = new Map<string, Novelty>(), news: News = { at: read.at, shown, gone: [], unsearched: 0, elsewhere: [], more: [] };

  // Where the passages that are not in the list are now, if they are anywhere.
  const paths = new Map<number, string>(), wantedNotes = new Set(away.map(({ note }) => note));
  if (away.length) for (const path of now.notes) { const note = prints.text(path); if (wantedNotes.has(note)) paths.set(note, path); }
  const unreadNow = new Set(now.unread), skippedNow = new Set(folderNames(now.skipped).map(name => prints.text(name)));
  const hidden = (path: string | undefined) => path !== undefined && (unreadNow.has(path) || inFolder(path, skippedNow, prints));
  const near = new Set(away.length ? [...paths.values(), ...unread.map(({ path }) => path)] : []), notes = new Map<string, Block[]>();
  const earlier = unread.map(block => (block.before ?? []).map(version => prints.passage(version)).filter(words => was.has(words)));
  const missing = new Set([...away.map(({ words }) => words), ...earlier.flat()].filter(words => !listed.has(words))), standing = new Map<number, Block>();
  let steps = 0;
  if (near.size) for (const block of now.corpus) {
    if (near.has(block.path)) { const note = notes.get(block.path); if (note) note.push(block); else notes.set(block.path, [block]); }
    if (++steps % (STEP * 64) === 0) yield;
  }
  // Most stand in their old note. Only for the others is every passage looked at.
  for (const note of notes.values()) for (const block of note) { const words = prints.passage(block); if (missing.delete(words)) standing.set(words, block); }
  if (missing.size) for (const block of now.corpus) {
    const words = prints.passage(block);
    if (missing.delete(words)) { standing.set(words, block); if (!missing.size) break; }
    if (++steps % STEP === 0) yield;
  }
  const lost = away.filter(({ words }) => !standing.has(words)), found = new Map<ReadPassage, Block>(), taken = new Set<string>();

  // A passage with other words is one that was read only when the old words are gone, else it is a copy that went its own way.
  const places = placesOf(notes, prints);
  const passed = (block: Block): number[] => (block.before ?? []).map(version => prints.passage(version));
  const sameId = (block: Block) => { const at = places.get(block.id); return lost.find(old => !found.has(old) && at && old.id && old.id === at.id && old.note === at.note); };
  const underOther = (block: Block) => lost.find(old => !found.has(old) && old.own === prints.own(block) && old.note === prints.text(block.path));
  const samePlace = (block: Block) => { const at = places.get(block.id); return lost.find(old => !found.has(old) && at && (old.above || old.below) && old.note === at.note && old.above === at.above && old.below === at.below); };
  const edited = (block: Block) => { const before = passed(block); return lost.find(old => !found.has(old) && before.includes(old.words)); };
  const others = [...notes.values()].flat().filter(block => { const words = prints.passage(block); return !was.has(words) && !listed.has(words); });
  for (const [find, novelty] of [[edited, "changed"], [sameId, "changed"], [underOther, "changed"], [samePlace, "replaced"]] as const) for (const block of [...unread, ...others]) {
    if (lost.length === found.size || taken.has(block.id)) continue;
    const old = find(block);
    if (!old) continue;
    found.set(old, block); taken.add(block.id);
    if (listed.has(prints.passage(block))) shown.set(block.id, novelty);
  }
  unread.forEach((block, i) => {
    if (shown.has(block.id)) return;
    // Read in an answer before the last one, and edited since.
    if (earlier[i].length && earlier[i].every(words => !standing.has(words) && !listed.has(words) && !lost.some(old => old.words === words))) shown.set(block.id, "changed");
    else shown.set(block.id, came(block) ? "new" : "listed");
  });

  for (const old of away) {
    const block = standing.get(old.words) ?? found.get(old), path = paths.get(old.note);
    if (block) { if (!shown.has(block.id)) news.elsewhere.push({ block, changed: found.has(old) }); }
    else if (hidden(path)) news.unsearched++;
    else news.gone.push({ path });
  }
  const told = new Set(news.elsewhere.map(({ block }) => prints.passage(block)));
  for (const block of now.rest) {
    const words = prints.passage(block);
    if (was.has(words) || listed.has(words) || told.has(words) || !came(block)) continue;
    told.add(words); news.more.push(block);
  }
  return news;

  function came(block: Block): boolean {
    const first = since(known, prints.passage(block));
    return first === undefined ? !notSearched(known, block.path, prints) : first > read.epoch;
  }
}

/** Where each passage of these notes stands, by the ID of its block. */
function placesOf(notes: ReadonlyMap<string, readonly Block[]>, prints: Fingerprints): Map<string, Omit<ReadPassage, "words" | "own">> {
  const places = new Map<string, Omit<ReadPassage, "words" | "own">>();
  for (const [path, blocks] of notes) {
    const ids = prints.ids(blocks), note = prints.text(path), twice = new Set(ids.filter((id, i) => ids.indexOf(id) !== i));
    blocks.forEach(({ id }, i) => places.set(id, { note, above: i ? prints.passage(blocks[i - 1]) : 0, below: i + 1 < blocks.length ? prints.passage(blocks[i + 1]) : 0, id: twice.has(ids[i]) ? 0 : ids[i] }));
  }
  return places;
}

const lists = new WeakMap<KnownVault, { skipped: Set<number>; unread: Set<number> }>();
/** The note was not searched when a question was marked last. */
function notSearched(known: KnownVault, path: string, prints: Fingerprints): boolean {
  let sets = lists.get(known);
  if (!sets) lists.set(known, sets = { skipped: new Set(known.skipped), unread: new Set(known.unread) });
  return sets.unread.has(prints.text(path)) || inFolder(path, sets.skipped, prints);
}

/** The reader marks this answer: what is remembered of it, and of the vault that it came from. Of what is not there any more, nothing stays. */
export function* markOf(before: ReadAnswer | undefined, known: KnownVault | undefined, now: AnswerNow, at: number, prints: Fingerprints): Generator<void, { read: ReadAnswer; known: KnownVault }> {
  const epoch = (known?.epoch ?? 0) + 1, first = new Map<number, number>(), unsearched = new Map<string, boolean>();
  let steps = 0;
  for (const block of [...now.corpus, ...now.shown]) {
    if (++steps % STEP === 0) yield;
    const words = prints.passage(block), mark = first.get(words);
    if (mark !== undefined && mark !== -epoch) continue;
    const older = known && since(known, words);
    if (older !== undefined) { first.set(words, older); continue; }
    let hidden = false;
    if (known) { hidden = unsearched.get(block.path) ?? notSearched(known, block.path, prints); unsearched.set(block.path, hidden); }
    first.set(words, hidden ? -epoch : epoch);
  }
  yield;
  const words = Float64Array.from(first.keys()).sort();
  yield;
  const skipped = folderNames(now.skipped).map(name => prints.text(name)), skippedNow = new Set(skipped), unread = now.unread.map(path => prints.text(path));
  const near = new Set(now.shown.map(({ path }) => path)), notes = new Map<string, Block[]>();
  for (const block of now.corpus) if (near.has(block.path)) { const note = notes.get(block.path); if (note) note.push(block); else notes.set(block.path, [block]); }
  const places = placesOf(notes, prints);
  const last = now.shown.map(block => ({ words: prints.passage(block), own: prints.own(block), ...places.get(block.id) ?? { note: prints.text(block.path), above: 0, below: 0, id: 0 } }));
  const have = new Set(last.map(({ words }) => words)), hidden = new Set(unread);
  const old = [...before?.last.map(({ words, note }): [number, number] => [words, note]) ?? [], ...before?.older ?? []];
  if (old.length && (skipped.length || unread.length)) for (const path of now.notes) if (inFolder(path, skippedNow, prints)) hidden.add(prints.text(path));
  const older = old.filter(([words, note]) => !have.has(words) && (first.has(words) || hidden.has(note)) && have.add(words)).slice(0, MAX_OLDER);
  return { read: { at, epoch, last, older }, known: { epoch, words, first: Int32Array.from(words, value => first.get(value)!), skipped, unread } };
}
