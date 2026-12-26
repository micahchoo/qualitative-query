import { TFile, TFolder, type App } from "obsidian";
import { Answers, type Answer, type AnswerHost } from "./answers";
import { BAKED_FOLDER } from "./bake";
import type { Checks } from "./check";
import { sentenceFrom } from "./against";
import { commentsIn } from "./comments";
import { cooperative } from "./cooperative";
import { ownIds } from "./edited";
import { displayText, parseMarkdown, withoutBlockIds } from "./markdown";
import type { NoteTexts } from "./note-texts";
import type { PrivateNotes } from "./private-notes";
import { questionKey } from "./manual-selection";
import { isPassage } from "./query";
import { Questions, type Question, type QuestionsHost } from "./questions";
import type { ReadMarks } from "./read-marks";
import { isSaved, readSaved } from "./saved-note";
import { blocksIn } from "./saved-notes";
import { record } from "./validation";
import type { Scopes } from "./scope";
import type { Block, Judgement } from "./types";

/**
 * From the notes to the questions: which passages of a note, a folder or a tag no question ever touched.
 *
 * Every other part of the plugin goes from a question to passages. This one asks all saved questions, with their
 * choices, limits and places, and then looks from the other side. It sends nothing and writes nothing.
 *
 * Only what is sure touches a passage: a question shows it now, or the person included it, took it out, marked it as
 * read or saved it. What a question showed some time ago is written nowhere, so it does not count. That Jev judged a
 * passage is told apart, because no person saw it for that.
 *
 * Questions cut a note in different places: one finds a list, another one item of it. So the note is counted by its
 * smallest passages, each line in one of them, and what touches a line touches its passage. A comment is no passage:
 * nobody sees it on the page.
 */
export interface UntouchedHost extends AnswerHost, QuestionsHost { index: AnswerHost["index"]; scopes: Pick<Scopes, "look">; marks: Pick<ReadMarks, "wasRead">; checks: Pick<Checks, "answers">; privacy: Pick<PrivateNotes, "look" | "why">; /** Whether search by meaning works now. */ embeddingStatus(): string }

/** What a person looks at. An empty folder is the whole vault. */
export type Place = { note: string } | { folder: string } | { tag: string };
export const nameOfPlace = (place: Place): string => "note" in place ? place.note : "tag" in place ? `#${place.tag}` : place.folder || "the whole vault";

/** `near`: a question shows it only as text near another passage. */
export type How = "shown" | "near" | "included" | "removed" | "read" | "saved" | "jev";
export interface Touch { how: How; /** Which of `sources`. */ by: number; /** Its place in the answer, from 1. */ place?: number }
/** A question, or a saved selection. */
export interface Source { file: TFile; words: string; /** As in `PlaceNote`. */ secret?: string }
export interface Passage { block: Block; /** The lines that no smaller passage has. */ lines: ReadonlySet<number>; /** The words of these lines, without comments and block IDs. */ words: string; touches: Touch[]; /** Questions that find it now and do not show it. */ found: number }
export interface PlaceNote { path: string; file?: TFile; /** Why it was private when its words were read. They stay so in this list, whatever the note says later. */ secret?: string; passages: Passage[]; /** It changed during the count, so what is said of it can be wrong. */ changed: boolean }
export interface Untouched {
  place: Place;
  /** Those with passages, first the ones that nothing touched. */
  notes: PlaceNote[];
  sources: Source[];
  questions: number;
  /** Questions that could not be asked, with the reason. What they show is not known. */
  unasked: Array<Source & { why: string; /** What the note must still say, or the reason is an old one. */ of: string }>;
  /** What the reader must know about the place. */
  remarks: string[];
}

export const isTouched = ({ touches }: Passage): boolean => touches.some(({ how }) => how !== "jev");
export const onlyJev = (passage: Passage): boolean => passage.touches.length > 0 && !isTouched(passage);

/** The place after a rename. */
export function movedPlace(place: Place, from: string, to: string): Place {
  const moved = (path: string) => path === from ? to : path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
  return "note" in place ? { note: moved(place.note) } : "folder" in place ? { folder: moved(place.folder) } : place;
}
/** Obsidian keeps this between two starts, and a sync or a person can have changed it. */
export function readPlace(value: unknown): Place | undefined {
  if (!record(value)) return undefined;
  const { note, folder, tag } = value;
  return typeof note === "string" ? { note } : typeof folder === "string" ? { folder } : typeof tag === "string" ? { tag } : undefined;
}

interface Lines { lineStart: number; lineEnd: number }
interface Trace extends Lines { touch?: Touch; found?: true }

/** The smallest passages of a note, each with the lines that no smaller one has. */
export function smallest(blocks: readonly Block[]): Array<Pick<Passage, "block" | "lines" | "words">> {
  const owner = new Map<number, Block>(), seen = visible(blocks);
  // The wider one first, so that the narrower one takes its lines from it.
  for (const block of [...blocks].sort((a, b) => (b.lineEnd - b.lineStart) - (a.lineEnd - a.lineStart)))
    block.text.split("\n").forEach((line, i) => { if (line.trim() && seen(block.lineStart + i)) owner.set(block.lineStart + i, block); });
  const lines = new Map<Block, Set<number>>();
  for (const [line, block] of owner) { const own = lines.get(block); if (own) own.add(line); else lines.set(block, new Set([line])); }
  return blocks.flatMap(block => { 
    const own = lines.get(block);
    if (!own || !isPassage(block)) return [];
    const words = withoutBlockIds([...own].sort((a, b) => a - b).map(line => seen(line)!).join("\n")).trim();
    return [{ block, lines: own, words }];
  });
}

/** What a page shows of each line of a note. Undefined: nothing but a comment. One comment can hide many passages, so this looks at the whole note. */
function visible(blocks: readonly Block[]): (line: number) => string | undefined {
  const lines: string[] = [];
  for (const { lineStart, text } of blocks) text.split("\n").forEach((line, i) => { lines[lineStart + i] = line; });
  const note = Array.from(lines, line => line ?? ""), hidden = new Map<number, string>();
  let start = 0, at = 0;
  const comments = commentsIn(note.join("\n"));
  for (const [i, line] of note.entries()) {
    const end = start + line.length;
    while (at < comments.length && comments[at][1] <= start) at++;
    let rest = "", from = start, cut = false;
    for (let c = at; c < comments.length && comments[c][0] < end; c++) { cut = true; rest += line.slice(from - start, Math.max(from, comments[c][0]) - start); from = Math.min(end, comments[c][1]); }
    if (cut) hidden.set(i, rest + line.slice(from - start));
    start = end + 1;
  }
  // With the comment gone, the sign of an item or a quote alone says nothing.
  return line => { const rest = hidden.get(line); return rest === undefined ? note[line] : sentenceFrom(rest) ? rest : undefined; };
}

/** What a list must know of a note before it shows or uses words that were read some time ago. */
export interface NoteNow { /** Whether the note still has this passage, under the same headings and items. */ has(block: Block): boolean; /** Whether it still asks this, in these words or as this whole block, or is a saved selection with this title. */ says(words: string): boolean }
export async function noteNow(host: QuestionsHost & { texts: Pick<NoteTexts, "read"> }, file: TFile): Promise<NoteNow> {
  const texts = await host.texts.read(file, true), name = (block: Block) => JSON.stringify([block.text, block.headingPath, displayText(block)]);
  const last = texts.at(-1)!, passages = texts.map(text => new Set(parseMarkdown(file.path, text).map(name))), words = new Set([last, ...blocksIn(last, true), ...new Questions(host).asks(file, last)]);
  if (isSaved(last)) words.add(readSaved(last).title ?? file.path);
  // The saved text and the typed one: what somebody just deleted is gone, also before Obsidian saves.
  return { has: block => passages.every(there => there.has(name(block))), says: said => words.has(said) };
}

/** `tell` hears how many of the questions were asked. */
export async function findUntouched(host: UntouchedHost, place: Place, signal: AbortSignal, tell: (asked: number, of: number) => void = () => {}, known = new KnownAnswers()): Promise<Untouched> {
  const { app, index } = host;
  await index.whenReady();
  signal.throwIfAborted();
  const { paths, remarks } = pathsIn(host, place), before = new Map(paths.map(path => [path, index.blocksForPath(path)])), records = new Map<string, Trace[]>();
  const sources: Source[] = [], unasked: Untouched["unasked"] = [];
  const add = (path: string, record: Trace): void => { if (!before.has(path)) return; const known = records.get(path); if (known) known.push(record); else records.set(path, [record]); };

  // Directly after the words were taken: whether they came from a private note.
  await host.privacy.look();
  const secrets = new Map(paths.map(path => [path, host.privacy.why(path)]));
  signal.throwIfAborted();
  const { questions, unread } = await new Questions(host).everywhere();
  await host.privacy.look();
  const from = (file: TFile) => ({ file, secret: host.privacy.why(file.path) }), askers = questions.map(({ file }) => from(file));
  // Its own words can be what nobody can read, so it goes by the name of its note.
  for (const { file, why } of unread) unasked.push({ ...from(file), words: "", why, of: why });
  const said = await each(questions, AT_ONCE, async question => { signal.throwIfAborted(); return known.answerOf(host, question, signal); }, done => tell(done, questions.length));
  signal.throwIfAborted();
  known.keep(questions);
  for (const [i, { words }] of questions.entries()) {
    const answer = said[i];
    if ("why" in answer) { unasked.push({ ...askers[i], words, why: answer.why, of: questions[i].asked.block ?? questions[i].asked.text }); continue; }
    const by = sources.push({ ...askers[i], words }) - 1;
    for (const { path, touch, ...lines } of answer.traces) add(path, touch ? { ...lines, touch: { ...touch, by } } : { ...lines, found: true });
    const wasRead = await host.marks.wasRead(answer.key);
    if (wasRead) await cooperative((function* () { let n = 0; for (const [path, blocks] of before) for (const block of blocks) { if (wasRead(block)) add(path, { ...linesOf(block), touch: { how: "read", by } }); if (++n % 256 === 0) yield; } })(), signal);
  }
  const saved = await savedPassages(app, before, signal);
  await host.privacy.look();
  for (const { source, blocks } of saved) { const by = sources.push({ ...source, secret: host.privacy.why(source.file.path) }) - 1; for (const block of blocks) add(block.path, { ...linesOf(block), touch: { how: "saved", by } }); }

  const notes = await cooperative((function* () {
    const notes: PlaceNote[] = [];
    for (const [path, blocks] of before) {
      const passages = touched(smallest(blocks), records.get(path) ?? []), file = app.vault.getAbstractFileByPath(path);
      if (passages.length) notes.push({ path, file: file instanceof TFile ? file : undefined, secret: secrets.get(path), passages, changed: index.blocksForPath(path) !== blocks });
      yield;
    }
    return notes;
  })(), signal);
  signal.throwIfAborted();
  return { place, notes: inOrder(notes), sources, questions: questions.length, unasked, remarks };
}

const linesOf = ({ lineStart, lineEnd }: Lines): Lines => ({ lineStart, lineEnd });

/** What one question says of the lines of a note. Without a touch, it finds them and does not show them. */
interface Said extends Lines { path: string; touch?: Omit<Touch, "by"> }
/** `key`: the name of the question for the marks. */
type QuestionSays = { key: string; traces: Said[] } | { why: string };

/** So many questions are asked at once. While one waits for the stored scores, another one can search. */
const AT_ONCE = 4;
async function each<T, R>(all: readonly T[], atOnce: number, work: (one: T) => Promise<R>, done: (many: number) => void): Promise<R[]> {
  const results: R[] = [];
  let next = 0, ended = 0;
  done(0);
  await Promise.all(Array.from({ length: Math.min(atOnce, all.length) }, async () => { while (next < all.length) { const at = next++; results[at] = await work(all[at]); done(++ended); } }));
  return results;
}

/**
 * What each question said, as long as nothing changed that could change it. So a person who goes from a note to its
 * folder does not wait for 200 questions again.
 */
export class KnownAnswers {
  private readonly said = new Map<string, QuestionSays>();
  private of?: { blocks: unknown; rest: string };

  async answerOf(host: UntouchedHost, { asked }: Question, signal: AbortSignal): Promise<QuestionSays> {
    const { index, checks } = host, { apiKey, ...settings } = host.settings, now = { blocks: index.blocks, rest: JSON.stringify([settings, Boolean(apiKey), checks.answers.size, host.embeddingStatus()]) };
    if (this.of?.blocks !== now.blocks || this.of.rest !== now.rest) { this.said.clear(); this.of = now; }
    const { of } = this;
    const name = nameOf(asked), known = this.said.get(name);
    if (known) return known;
    try {
      const answer = await new Answers(host).to(asked, signal), { scope, contextPaths } = answer.spec, says = { key: questionKey(answer.spec), traces: tracesOf(answer, path => index.blocksForPath(path)) };
      // Obsidian reads tags and dates later than the words of a note, and a context note can be one that is not searched. Nobody says here when those change.
      if (answer.base.corpus === undefined || this.of !== of || scope?.tags.length || scope?.periods.length || contextPaths.length) return says;
      this.said.set(name, says);
      return says;
    } catch (error) { signal.throwIfAborted(); return { why: error instanceof Error ? error.message : String(error) }; }
  }
  /** Forget those that nobody asks any more. */
  keep(questions: readonly Question[]): void { const names = new Set(questions.map(({ asked }) => nameOf(asked))); for (const name of this.said.keys()) if (!names.has(name)) this.said.delete(name); }
}
const nameOf = ({ path, text, block }: Question["asked"]): string => JSON.stringify([path, block, text]);

function tracesOf({ base, review, shown }: Answer, notes: (path: string) => readonly Block[]): Said[] {
  const traces: Said[] = [], put = ({ path, lineStart, lineEnd }: Lines & { path: string }, touch?: Said["touch"]) => { traces.push({ path, lineStart, lineEnd, ...(touch ? { touch } : {}) }); };
  // Without a key nobody judged anything, whatever a score says.
  const judged = ({ unjudged, kept, readBefore }: Judgement) => Boolean(base.keeps) && (kept ? readBefore === true : !unjudged);
  shown.forEach(({ judgement, block }, i) => {
    put(judgement.candidate, { how: judgement.manuallyIncluded ? "included" : "shown", place: i + 1 });
    if (block !== judgement.candidate) for (const part of block.parts ?? [block]) put(part, { how: "near" });
    // An item of a list is shown with the first line of each item that it stands under.
    const above = judgement.candidate.parentId ? notes(judgement.candidate.path) : [];
    for (let at = above.find(({ id }) => id === judgement.candidate.parentId); at; at = above.find(({ id }) => id === at.parentId)) put({ ...at, lineEnd: at.lineStart }, { how: "near" });
  });
  // The question looks elsewhere now, and its note still holds the choice.
  for (const block of review.outsideBlocks) put(block, { how: "included" });
  // One that says other words by now was not taken out.
  for (const { block, state } of review.removed) if (block && state !== "lapsed") put(block, { how: "removed" });
  for (const judgement of [...base.belowThreshold ?? [], ...base.beyondLimit ?? []]) put(judgement.candidate, judged(judgement) ? { how: "jev" } : undefined);
  return traces;
}

function touched(units: ReturnType<typeof smallest>, records: readonly Trace[]): Passage[] {
  return units.map(({ block, lines, words }) => {
    const about = records.filter(({ lineStart, lineEnd }) => { for (const line of lines) if (line >= lineStart && line <= lineEnd) return true; return false; }), touches = new Map<string, Touch>();
    // A question shows some lines, and others near them. That it shows them says more.
    for (const { touch } of about) if (touch && !touches.has(`${touch.by} ${touch.how}`)) touches.set(`${touch.by} ${touch.how}`, touch);
    for (const { by, how } of [...touches.values()]) if (how === "shown" || how === "included") { touches.delete(`${by} near`); touches.delete(`${by} jev`); }
    return { block, lines, words, touches: [...touches.values()], found: about.filter(({ found }) => found).length };
  });
}

/** Where a look is worth most comes first: notes that nothing touched, then those with the most untouched passages. */
function inOrder(notes: readonly PlaceNote[]): PlaceNote[] {
  const left = new Map(notes.map(note => [note, note.passages.filter(passage => !isTouched(passage)).length])), whole = (note: PlaceNote) => left.get(note) === note.passages.length;
  return [...notes].sort((a, b) => Number(whole(b)) - Number(whole(a)) || left.get(b)! - left.get(a)! || a.path.localeCompare(b.path));
}

function pathsIn({ app, index, scopes }: UntouchedHost, place: Place): { paths: string[]; remarks: string[] } {
  const unread = (paths: readonly string[]) => { const among = index.unreadable.filter(path => paths.includes(path)); return among.length ? [`${among.length === 1 ? "One note" : `${among.length} notes`} could not be read, so nothing is known about ${among.length === 1 ? "it" : "them"}: ${among.slice(0, 3).join(", ")}${among.length > 3 ? " and more" : ""}.`] : []; };
  if ("note" in place) {
    const file = app.vault.getAbstractFileByPath(place.note);
    if (!(file instanceof TFile)) throw new Error(`${place.note} is not there now. Choose another place.`);
    return { paths: [place.note], remarks: index.excludes(place.note) ? ["Questions do not look in this note. It is a question, a saved selection, or in one of the folders in Skip folders."] : unread([place.note]) };
  }
  if ("folder" in place && !place.folder) { const paths = app.vault.getMarkdownFiles().map(({ path }) => path).filter(path => !index.excludes(path)); return { paths, remarks: unread(paths) }; }
  if ("folder" in place && !(app.vault.getAbstractFileByPath(place.folder) instanceof TFolder)) throw new Error(`The folder “${place.folder}” is not there now. Choose another place.`);
  const look = scopes.look({ folders: "folder" in place ? [place.folder] : [], tags: "tag" in place ? [place.tag] : [], periods: [] }, true), paths = [...look.notes];
  return { paths, remarks: [...look.remarks, ...unread(paths), ...(look.unread ? [`Obsidian has not read ${look.unread} of the notes yet, so their tags are not known.`] : [])] };
}

/** The passages of these notes that saved selections hold. A selection can lie in any folder. */
async function savedPassages(app: App, notes: ReadonlyMap<string, readonly Block[]>, signal: AbortSignal): Promise<Array<{ source: Source; blocks: Block[] }>> {
  const byId = new Map<string, Map<string, Block>>(), found: Array<{ source: Source; blocks: Block[] }> = [];
  for (const file of app.vault.getMarkdownFiles()) {
    const embeds = app.metadataCache.getFileCache(file)?.embeds?.some(({ link }) => link.includes("#^"));
    if (!embeds && !file.path.startsWith(`${BAKED_FOLDER}/`)) continue;
    const text = await app.vault.cachedRead(file).catch(() => "");
    signal.throwIfAborted();
    if (!isSaved(text)) continue;
    const { slots, title } = readSaved(text), blocks = slots.flatMap(({ link, id }) => {
      const path = app.metadataCache.getFirstLinkpathDest(link, file.path)?.path, all = path === undefined ? undefined : notes.get(path);
      if (path === undefined || !all) return [];
      if (!byId.has(path)) { const ids = ownIds(all); byId.set(path, new Map(all.flatMap((block, i) => ids[i] ? [[ids[i], block] as const] : []))); }
      return byId.get(path)!.get(id) ?? [];
    });
    if (blocks.length) found.push({ source: { file, words: title ?? file.path }, blocks });
  }
  return found;
}
