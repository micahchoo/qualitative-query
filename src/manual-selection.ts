import { fencedSpans } from "./markdown";
import { byPlace, type ShownPassage } from "./selection";
import type { Block, Judgement, QueryResult, QuerySpec } from "./types";

/**
 * What a reader decided about a question's passages, kept in hidden comments in the query note.
 *
 * Two comments, not one: 0.3.15 and older rewrite the inclusions comment and drop a record
 * with no inclusions in it, so removals stored there would be lost when a note syncs to a
 * device that has not updated.
 *
 * Everything else in the note is the person's. A comment is added after their last byte and
 * changed where it stands; when the last choice is undone, their bytes are what they were.
 */

interface Inclusion { path: string; fingerprint: string; score: number; contribution: Judgement["contribution"]; scores: Record<string, number> }
/**
 * A passage named by its words, not its line. `nth` and `of` are present only when the note
 * repeats those words: this is copy `nth` of `of`, counted from 0.
 */
export interface PassageRef { path: string; fingerprint: string; nth?: number; of?: number; /** In an order only: see `Judgement.under`. */ under?: boolean }
export interface Choices { included: Inclusion[]; removed: PassageRef[]; order: PassageRef[] }

export type ChoiceEdit =
  | { kind: "include"; entry: Inclusion; clears: PassageRef[] }
  | { kind: "undo-include"; entry: Pick<Inclusion, "path" | "fingerprint"> }
  | { kind: "remove"; passage: PassageRef }
  | { kind: "put-back"; passages: PassageRef[] }
  /** `order` is the whole arrangement; `superseded` are stored places it replaces under another name. */
  | { kind: "order"; order: PassageRef[]; superseded: PassageRef[] }
  | { kind: "automatic-order" };

const INCLUSIONS = "qualitative-query-inclusions", REVIEW = "qualitative-query-review";
const marker = /^<!-- (qualitative-query-(?:inclusions|review)): (.*?) -->$/gm;

export const words = (block: Block): string =>
  block.text.replace(/\r\n/g, "\n").replace(/[ \t]+\^[A-Za-z0-9-]+[ \t]*$/gm, "").replace(/^\^[A-Za-z0-9-]+[ \t]*$/gm, "").trim();

/** Blocks are replaced, never edited, when their note changes, so a hash lives as long as its block. */
const hashes = new WeakMap<Block, Promise<string>>();
/** Ignore native IDs added by Save passages, but never silently match changed prose. */
function fingerprint(block: Block): Promise<string> {
  let hash = hashes.get(block);
  if (!hash) hashes.set(block, hash = hashOf(words(block)));
  return hash;
}
const hashOf = async (text: string): Promise<string> => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))), byte => byte.toString(16).padStart(2, "0")).join("");
/** Enough of the hash to tell passages of one note apart; the comment sits in the reader's note. */
const short = (hash: string): string => hash.slice(0, 16);

export const textName = async (text: string): Promise<string> => short(await hashOf(text));
/** The name of a passage's words, the same with and without its block ID. */
export const wordsName = async (block: Block): Promise<string> => short(await fingerprint(block));

/** Choices belong to the question, its rubric and its context. Changing any of them starts afresh. */
export function questionKey(spec: QuerySpec): string {
  return JSON.stringify([spec.question, spec.criteria, spec.contextPaths]);
}
export const refKey = (ref: PassageRef): string => `${ref.path}\u0000${ref.fingerprint}\u0000${ref.nth ?? 0}`;
const without = (refs: PassageRef[], gone: PassageRef[]): PassageRef[] => {
  const keys = new Set(gone.map(refKey));
  return refs.filter(ref => !keys.has(refKey(ref)));
};

type Stored = Record<string, unknown>;
const isObject = (value: unknown): value is Stored => Boolean(value) && typeof value === "object";
const isCount = (value: unknown): boolean => value === undefined || (Number.isInteger(value) && (value as number) >= 0);
const isRef = (value: unknown): value is PassageRef => isObject(value) && typeof value.path === "string" && typeof value.fingerprint === "string" && isCount(value.nth) && isCount(value.of) && (value.under === undefined || typeof value.under === "boolean");
const isInclusion = (value: unknown): value is Inclusion => isObject(value) && typeof value.path === "string" && typeof value.fingerprint === "string"
  && typeof value.score === "number" && Number.isFinite(value.score) && ["definition", "condition", "distinction", "other"].includes(String(value.contribution))
  && isObject(value.scores) && Object.values(value.scores).every(score => typeof score === "number" && Number.isFinite(score));
const isList = <T>(value: unknown, item: (entry: unknown) => entry is T): value is T[] => Array.isArray(value) && value.every(item);

interface Comment { start: number; end: number; name: string; value: Stored & { key: string } }
/** The comments as they stand in the note, to tell whether two texts have the same choices. */
export const storedChoices = (text: string): string => comments(text).map(({ start, end }) => text.slice(start, end)).join("\n");
/** The plugin's comments in a note. One quoted in a code block is the person's text. */
function comments(text: string): Comment[] {
  const { spans } = fencedSpans(text);
  return [...text.matchAll(marker)].filter(({ index }) => !spans.some(([start, end]) => index >= start && index < end)).map(match => {
    const [whole, name, data] = match;
    let value: unknown;
    try { value = JSON.parse(decodeURIComponent(data)); } catch { value = undefined; }
    const valid = isObject(value) && typeof value.key === "string"
      && (name === INCLUSIONS ? isList(value.entries, isInclusion) : isList(value.removed, isRef) && isList(value.order, isRef));
    if (!valid) throw new Error(`Saved manual selections could not be read. Check the ${name} comment in this query note.`);
    return { start: match.index, end: match.index + whole.length, name, value: value as Comment["value"] };
  });
}

function records(found: Comment[]): Map<string, Choices> {
  const all = new Map<string, Choices>();
  for (const { name, value } of found) {
    const choices = all.get(value.key) ?? { included: [], removed: [], order: [] };
    all.set(value.key, choices);
    if (name === INCLUSIONS) choices.included = value.entries as Inclusion[];
    else { choices.removed = value.removed as PassageRef[]; choices.order = value.order as PassageRef[]; }
  }
  return all;
}

/**
 * Replace the plugin's comments and no other byte.
 *
 * `gap` in the first comment says that the two line breaks before it are ours. 0.3.15 trimmed
 * the note instead and wrote one line break of its own there, so without `gap` one stays.
 */
function writeComments(text: string, found: Comment[], wanted: Array<{ name: string; value: Stored }>): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const render = (gap: boolean) => wanted.map(({ name, value }, index) =>
    `<!-- ${name}: ${encodeURIComponent(JSON.stringify(index || !gap ? value : { ...value, gap }))} -->`).join(eol);
  if (!found.length) {
    if (!wanted.length) return text;
    if (fencedSpans(text).open) throw new Error("This note ends inside a code block that is not closed. Add its closing line, ``` or ~~~, then choose again. Nothing was changed.");
    return text + eol + eol + render(true) + eol;
  }
  const [first, ...others] = found, gap = found.some(({ value }) => value.gap === true);
  let after = text.slice(first.end);
  for (const { start, end } of others.reverse()) after = after.slice(0, start - first.end) + after.slice(end - first.end).replace(/^\r?\n/, "");
  const before = text.slice(0, first.start);
  if (wanted.length) return before + render(gap) + after;
  const last = /^(?:\r?\n)?$/.test(after);
  if (gap) {
    const mine = before.replace(/(?:\r?\n){1,2}$/, "");
    if (last) return mine;
    // What came behind the comment began there as a paragraph of its own, and stays one. Only a line break that is not needed for that goes too.
    const apart = /(?:^|\n)[ \t]*\r?\n$|^$/.test(mine) || (/\n$/.test(mine) && /^\r?\n[ \t]*\r?\n/.test(after));
    return mine + (apart ? after.replace(/^\r?\n/, "") : /\n$/.test(mine) ? after : after.replace(/^(\r?\n)(?=[^\r\n])/, "$1$1"));
  }
  return last ? before.replace(/\r?\n$/, "") : before + after.replace(/^\r?\n/, "");
}

export function readChoices(text: string, spec: QuerySpec): Choices {
  return records(comments(text)).get(questionKey(spec)) ?? { included: [], removed: [], order: [] };
}

/** Applying the same edit twice gives the same choices, so an edit can be replayed over a fresher note. */
export function editChoices(choices: Choices, edit: ChoiceEdit): Choices {
  const { included, removed, order } = choices;
  const others = (entry: Pick<Inclusion, "path" | "fingerprint">) => included.filter(value => value.path !== entry.path || value.fingerprint !== entry.fingerprint);
  switch (edit.kind) {
    case "include": return { included: [...others(edit.entry), edit.entry], removed: without(removed, edit.clears), order };
    case "undo-include": return { included: others(edit.entry), removed, order };
    case "remove": return { included, removed: [...without(removed, [edit.passage]), edit.passage], order };
    case "put-back": return { included, removed: without(removed, edit.passages), order };
    case "automatic-order": return { included, removed, order: [] };
    case "order": {
      // A passage that does not match today keeps its place: behind the one it stood behind.
      const merged = [...edit.order], present = new Set(edit.order.map(refKey));
      const kept = without(order, edit.superseded);
      kept.forEach((ref, index) => {
        if (present.has(refKey(ref))) return;
        const before = index ? refKey(kept[index - 1]) : undefined;
        merged.splice(before === undefined ? 0 : merged.findIndex(value => refKey(value) === before) + 1, 0, ref);
      });
      return { included, removed, order: merged };
    }
  }
}

/** The note with these edits made. Throws, before anything is written, when it has no safe place for them. */
export function updateChoices(text: string, spec: QuerySpec, edits: readonly ChoiceEdit[]): string {
  const found = comments(text), all = records(found), key = questionKey(spec);
  all.set(key, edits.reduce(editChoices, all.get(key) ?? { included: [], removed: [], order: [] }));
  return writeComments(text, found, [...all].flatMap(([key, { included, removed, order }]) => [
    ...(included.length ? [{ name: INCLUSIONS, value: { key, entries: included } }] : []),
    ...(removed.length || order.length ? [{ name: REVIEW, value: { key, removed, order } }] : []),
  ]));
}

/** The end of a note that has the choices about this question, and none about others. */
export function choicesFor(text: string, spec: QuerySpec): string {
  const key = questionKey(spec);
  return writeComments("", [], comments(text).flatMap(({ name, value: { gap: _gap, ...value } }) => value.key === key ? [{ name, value }] : []));
}

/** Whether two notes hold the same choices about this question. In what sequence passages were removed or included says nothing. */
export function sameChoices(one: string, other: string, spec: QuerySpec): boolean {
  const said = (text: string) => { const { included, removed, order } = readChoices(text, spec), sorted = (list: readonly object[]) => list.map(entry => JSON.stringify(entry)).sort(); return JSON.stringify([sorted(included), sorted(removed), order]); };
  try { return one === other || said(one) === said(other); } catch { return false; }
}

/** The passages an order names, where they are now. */
export async function placedIds(choices: Choices, blocksFor: (path: string) => Block[]): Promise<Set<string>> {
  const locate = locator(blocksFor), ids = new Set<string>();
  for (const ref of choices.order) { const found = await locate.findEdited(ref); if (found) ids.add(found.block.id); }
  return ids;
}

/** Finds stored names in their notes, hashing each note once. */
function locator(blocksFor: (path: string) => Block[]) {
  const hashed = new Map<string, Promise<Array<{ block: Block; hash: string }>>>();
  const inNote = (path: string) => {
    let blocks = hashed.get(path);
    if (!blocks) hashed.set(path, blocks = Promise.all(blocksFor(path).map(async block => ({ block, hash: await fingerprint(block) }))));
    return blocks;
  };
  /** Where a stored name points now. Undefined when its note no longer holds those words the same number of times. */
  const find = async (ref: PassageRef): Promise<Block | undefined> => {
    const matches = (await inNote(ref.path)).filter(value => short(value.hash) === ref.fingerprint);
    return matches.length === (ref.of ?? 1) ? matches[ref.nth ?? 0]?.block : undefined;
  };
  /** The same, or the passage that said those words before it was edited. */
  const findEdited = async (ref: PassageRef): Promise<{ block: Block; edited: boolean } | undefined> => {
    const block = await find(ref);
    if (block) return { block, edited: false };
    const matches: Array<{ block: Block; edited: boolean }> = [];
    for (const { block, hash } of await inNote(ref.path)) {
      const now = short(hash) === ref.fingerprint, before = now ? [] : await Promise.all((block.before ?? []).map(fingerprint));
      if (now || before.some(hash => short(hash) === ref.fingerprint)) matches.push({ block, edited: !now });
    }
    return matches.length === (ref.of ?? 1) ? matches[ref.nth ?? 0] : undefined;
  };
  return { inNote, find, findEdited };
}

export async function inclusionFor(judgement: Judgement): Promise<Inclusion> {
  return { path: judgement.candidate.path, fingerprint: await fingerprint(judgement.candidate), score: judgement.score, contribution: judgement.contribution, scores: judgement.scores };
}

export interface MissingInclusion { entry: Inclusion; message: string }
/**
 * `active`: a match the reader took out. `dormant`: the passage is still in its note, but does
 * not match now. `lapsed`: those words are no longer there, or are there more often, so the
 * removal holds nothing back.
 */
export interface RemovedPassage { refs: PassageRef[]; state: "active" | "dormant" | "lapsed"; path: string; block?: Block; judgement?: Judgement }
/** The Selection's passages with the reader's choices marked on them, in rank order. */
export interface Review {
  result: QueryResult;
  missing: MissingInclusion[];
  /** Passages included by hand that are not where the question looks now. */
  outside: number;
  /** The same passages. The note of the question still holds the choice. */
  outsideBlocks: Block[];
  removed: RemovedPassage[];
  /** Each passage's lasting name, by block ID. */
  refs: Map<string, PassageRef>;
  ordered: boolean;
  /** The reader's whole order under the present names, when a passage in it was edited. The names in the note are older. */
  order?: PassageRef[];
  /** Stored places that found their passage under another name, or not at all. */
  superseded: PassageRef[];
}

export async function applyChoices(choices: Choices, result: QueryResult, blocksFor: (path: string) => Block[], unreadable: readonly string[] = []): Promise<Review> {
  const judgements = [...result.judgements], missing: MissingInclusion[] = [];
  const { inNote, find: locate, findEdited } = locator(blocksFor);
  const places = new Map<string, number>(), unfound: Array<{ ref: PassageRef; place: number }> = [];
  /** Places whose passage was edited since, with that passage. */
  const renamed = new Map<PassageRef, Block>();
  for (const [place, ref] of choices.order.entries()) {
    const found = await findEdited(ref);
    if (found && !places.has(found.block.id)) { places.set(found.block.id, place); if (found.edited) renamed.set(ref, found.block); } else unfound.push({ ref, place });
  }
  // Edited, and Obsidian started since. One lost place and one changed passage in a note are taken for each other.
  for (const { ref, place } of [...unfound]) {
    const changed = [...result.judgements, ...result.beyondLimit ?? []].filter(value => value.changed && value.candidate.path === ref.path && !places.has(value.candidate.id));
    if (changed.length !== 1 || unfound.filter(other => other.ref.path === ref.path).length !== 1 || (await inNote(ref.path)).some(value => short(value.hash) === ref.fingerprint)) continue;
    places.set(changed[0].candidate.id, place); unfound.splice(unfound.findIndex(other => other.ref === ref), 1); renamed.set(ref, changed[0].candidate);
  }
  // New matches count against the limit only among themselves. Without this, a new note could
  // push a passage the reader placed by hand out of what they are about to save.
  let newcomers = judgements.filter(({ candidate }) => !places.has(candidate.id)).length;
  for (const judgement of places.size ? result.beyondLimit ?? [] : []) {
    if (newcomers && places.has(judgement.candidate.id)) { judgements.push(judgement); newcomers--; }
  }

  const included = new Set<string>();
  const outsideBlocks: Block[] = [];
  for (const entry of choices.included) {
    const matches = (await inNote(entry.path)).filter(value => value.hash === entry.fingerprint);
    if (matches.length !== 1) { missing.push({ entry, message: `Manual inclusion unavailable: ${entry.path}. Its passage changed, disappeared, or has duplicate matches.` }); continue; }
    const block = matches[0].block;
    if (result.scope && !result.scope.notes.has(block.path)) { outsideBlocks.push(block); continue; }
    included.add(block.id);
    const existing = judgements.findIndex(value => value.candidate.id === block.id);
    const match: Judgement | undefined = judgements[existing] ?? [...result.belowThreshold ?? [], ...result.beyondLimit ?? []].find(value => value.candidate.id === block.id), { score, contribution, scores } = match ?? entry;
    // A private passage is included with its local rank, and without an answer of Jev.
    const why = result.keeps?.(block), local = match ? match.unjudged : !Object.keys(scores).length;
    const value: Judgement = { score, contribution, scores, ...(why ? { kept: why, ...((match ? match.readBefore || !(match.kept || match.unjudged) : !local) ? { readBefore: true as const } : {}) } : { ...(local ? { unjudged: true as const } : {}), ...(match?.changed ? { changed: true as const } : {}) }), candidate: { ...block, lexicalScore: 0 }, manuallyIncluded: true };
    if (existing >= 0) judgements[existing] = value; else judgements.push(value);
  }

  const refs = await passageRefs(judgements.map(({ candidate }) => candidate), blocksFor);
  /** The same words, gone from their old note, in exactly one passage of another: the note was renamed or the passage moved. */
  const followed = async (ref: PassageRef): Promise<Judgement | undefined> => {
    // A note that could not be read is no proof that its passage went elsewhere.
    if (unreadable.includes(ref.path) || (await inNote(ref.path)).some(value => short(value.hash) === ref.fingerprint)) return undefined;
    const same = judgements.filter(({ candidate }) => refs.get(candidate.id)!.fingerprint === ref.fingerprint);
    return same.length === 1 ? same[0] : undefined;
  };

  const newNames = await passageRefs([...renamed.values()], blocksFor);
  const byId = new Map(judgements.map(judgement => [judgement.candidate.id, judgement]));
  const removed: RemovedPassage[] = [], out = new Map<string, RemovedPassage>();
  for (const ref of choices.removed) {
    const block = await locate(ref);
    const judgement = block ? byId.get(block.id) : await followed(ref);
    if (!judgement) { removed.push({ refs: [ref], state: block ? "dormant" : "lapsed", path: ref.path, block }); continue; }
    const known = out.get(judgement.candidate.id);
    if (known) { known.refs.push(ref); continue; }
    const entry: RemovedPassage = { refs: [ref], state: "active", path: judgement.candidate.path, block: judgement.candidate, judgement };
    out.set(judgement.candidate.id, entry); removed.push(entry);
  }

  const lost: typeof unfound = [];
  for (const { ref, place } of unfound) {
    const moved = await followed(ref);
    if (moved && !places.has(moved.candidate.id)) places.set(moved.candidate.id, place); else lost.push({ ref, place });
  }
  // A place is not worth losing to a corrected typo. One place without its passage and one passage
  // without a place, in the same note, are taken as the same passage. A wrong guess only misplaces it.
  for (const path of new Set(lost.map(({ ref }) => ref.path))) {
    const empty = lost.filter(({ ref }) => ref.path === path);
    const unplaced = judgements.filter(({ candidate }) => candidate.path === path && !places.has(candidate.id));
    if (empty.length === 1 && unplaced.length === 1) places.set(unplaced[0].candidate.id, empty[0].place);
  }

  return {
    result: {
      ...result,
      judgements: judgements.map(judgement => {
        const place = places.get(judgement.candidate.id);
        return { ...judgement, removed: out.has(judgement.candidate.id) || undefined, place, under: (place !== undefined && choices.order[place].under) || undefined };
      }),
      belowThreshold: result.belowThreshold?.filter(value => !included.has(value.candidate.id)),
      status: judgements.length && result.status === "empty" ? "ready" : result.status,
    },
    missing, outside: outsideBlocks.length, outsideBlocks, removed, refs, ordered: choices.order.length > 0, order: renamed.size ? choices.order.map(ref => { const block = renamed.get(ref); return block ? { ...newNames.get(block.id)!, ...(ref.under ? { under: true } : {}) } : ref; }) : undefined,
    superseded: [...renamed.keys(), ...unfound.map(({ ref }) => ref)].filter(ref => !unreadable.includes(ref.path)),
  };
}

/** The lasting names of some passages, by block ID. Each note is read once, however many of its passages are named. */
export async function passageRefs(passages: readonly Block[], blocksFor: (path: string) => Block[]): Promise<Map<string, PassageRef>> {
  const notes = new Map<string, Map<string, string[]>>(), refs = new Map<string, PassageRef>();
  for (const block of passages) {
    let copies = notes.get(block.path);
    if (!copies) {
      notes.set(block.path, copies = new Map<string, string[]>());
      for (const value of blocksFor(block.path)) {
        const text = words(value), ids = copies.get(text);
        if (ids) ids.push(value.id); else copies.set(text, [value.id]);
      }
    }
    const same = copies.get(words(block)) ?? [], nth = same.indexOf(block.id);
    refs.set(block.id, { path: block.path, fingerprint: short(await fingerprint(block)), ...(same.length > 1 && nth >= 0 ? { nth, of: same.length } : {}) });
  }
  return refs;
}

/**
 * The whole arrangement after one shown passage moves by `by` positions. Undefined at either end.
 *
 * Passages the reader cannot see keep a place too: a covered one stays behind the passage that
 * covers it, so removing the wide passage reveals the narrow one where it stood; a removed one
 * stays behind the passage it followed, so it can be put back there.
 */
export function moveEdit(review: Review, shown: readonly ShownPassage[], from: number, by: number): ChoiceEdit | undefined {
  const to = from + by;
  if (from < 0 || to < 0 || to >= shown.length) return undefined;
  const lead: Judgement[] = [], behind = new Map<string, Judgement[]>(shown.map(passage => [passage.judgement.candidate.id, [...passage.covers]]));
  let last: string | undefined;
  for (const judgement of [...review.result.judgements].sort(byPlace)) {
    if (behind.has(judgement.candidate.id)) last = judgement.candidate.id;
    else if (judgement.removed) (last === undefined ? lead : behind.get(last)!).push(judgement);
  }
  const visible = shown.map(passage => passage.judgement);
  visible.splice(to, 0, ...visible.splice(from, 1));
  const name = (judgement: Judgement, under?: boolean) => ({ ...review.refs.get(judgement.candidate.id)!, ...(under ? { under } : {}) });
  const order = [...lead.map(judgement => name(judgement, judgement.under)), ...visible.flatMap(judgement =>
    [name(judgement), ...behind.get(judgement.candidate.id)!.map(hidden => name(hidden, hidden.removed ? hidden.under : true))])];
  return { kind: "order", order, superseded: review.superseded };
}
