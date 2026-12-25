import { TFile } from "obsidian";
import { findings, isAgainst } from "./against";
import { unreadNote, whyAbsent, type Absence, type Extent } from "./absence";
import { Answers, type Answer, type AnswerHost } from "./answers";
import { anchored, embedOf, idOf, markFor } from "./bake";
import { refKey, textName, wordsName } from "./manual-selection";
import { displayText, parseMarkdown, withoutBlockIds } from "./markdown";
import type { NoteTexts } from "./note-texts";
import { changeInNote, difference } from "./open-note";
import type { PrivateNotes } from "./private-notes";
import { parseQuery, QUERY_FENCE } from "./query";
import { applied, changesFor, namedBelow, readSaved, type Mark, type SavedNote, type SavedRecord, type Slot, type SlotEdit } from "./saved-note";
import { blocksIn } from "./saved-notes";
import type { Block, Judgement } from "./types";
import type { Listed } from "./went-private";

/**
 * What would change in a saved selection if it were saved today, and the writing of the changes that a person chose.
 *
 * To compare writes nothing and sends nothing. A write compares again first: what is written is what stood on the
 * screen, or nothing is.
 */
export interface RefreshHost extends AnswerHost {
  texts: Pick<NoteTexts, "read">;
  privacy: Pick<PrivateNotes, "now">;
}

export type ActName = "add" | "out" | "link" | "mark" | "seen";
export interface Act { name: ActName; text: string; /** “Choose all” may choose it: nothing of the person or of a private note is touched. */ easy?: true }
/**
 * `comes`: the question shows it, and the note does not have it. `goes`: the note has it, and the question does not
 * show it now, or it is gone. `moved`: its link leads nowhere, and its words stand elsewhere. `taken`: the note had
 * it, and a person took it out. `own`: it stands in words of the person.
 */
export type Kind = "comes" | "goes" | "moved" | "reworded" | "private" | "same" | "taken" | "own";
export interface Row extends Listed {
  key: string; kind: Kind;
  /** The note of the passage, or what the link names. */
  path: string;
  about: string[];
  acts: Act[];
  /** Undefined when the passage is not there. */
  words?: () => string;
  /** Two rows with the same sign say the same and would write the same. */
  sign: string;
  slot?: Slot; block?: Block;
  /** The block ID that the passage has now. */
  id?: string;
  /** The fingerprint of its words now. Empty for a private one. */
  now?: string;
  mark?: Mark;
}
export interface Comparison { rows: Row[]; /** What the reader must know about the whole. */ notes: string[]; record?: SavedRecord; question?: string }
export interface Written { file: TFile; before: string; after: string; added: number; out: number; other: number }

/** The index follows a change of a note after a moment. */
const BEHIND_MS = 250, BEHIND_TRIES = 16;
const HASHED = 2_000;
class Behind extends Error { constructor() { super("Your notes are still being read. Try again in a moment."); } }
const pause = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
const oneLine = (text: string): string => text.replace(/\r?\n/g, " ").trim();

interface Source { file: TFile; blocks: Block[]; ids: Map<string, Block>; names: Map<string, string>; secret?: string }

/** One look at the vault. Each source note is read once, so all rows speak of the same moment. */
class Look {
  private readonly sources = new Map<string, Promise<Source | undefined>>();
  constructor(private readonly host: RefreshHost, private readonly saved: TFile, private readonly signal: AbortSignal) {}

  /** Undefined when the note is there and cannot be read. */
  source(file: TFile): Promise<Source | undefined> {
    let source = this.sources.get(file.path);
    if (!source) this.sources.set(file.path, source = this.read(file));
    return source;
  }
  private async read(file: TFile): Promise<Source | undefined> {
    const { app, privacy } = this.host;
    let text: string;
    try { text = await app.vault.read(file); } catch { return undefined; }
    const blocks = parseMarkdown(file.path, text), lines = text.split(/\r?\n/), ids = new Map<string, Block>(), names = new Map<string, string>();
    for (const block of blocks) { const id = idOf(lines, block); if (id && !ids.has(id)) { ids.set(id, block); names.set(block.id, id); } }
    return { file, blocks, ids, names, secret: await privacy.now(file) };
  }
  private file(path: string): TFile | undefined { const file = this.host.app.vault.getAbstractFileByPath(path); return file instanceof TFile ? file : undefined; }

  /** Passages near the sentence of the question, of which nobody says that they argue against it. */
  private unsaid: ReadonlySet<string> = new Set();

  async compare(): Promise<Comparison> {
    const { app, texts, index } = this.host;
    if (this.file(this.saved.path) !== this.saved) throw new Error("The saved note is not there now.");
    const text = (await texts.read(this.saved)).at(-1)!, note = readSaved(text), record = note.record, notes: string[] = [], rows: Row[] = [];
    await index.whenReady();
    const answer = await this.answer(note, record, notes), found = !answer ? [] : isAgainst(answer.spec.criteria) ? findings(answer.shown, answer.base.selection) : answer.shown;
    this.unsaid = new Set(answer?.shown.filter(passage => !found.includes(passage)).map(({ judgement }) => judgement.candidate.id));
    const shown = new Map(found.map(({ judgement }) => [judgement.candidate.id, judgement])), used = new Set<string>();
    notes.push(...unreadNote(index));
    if (answer?.base.warning) notes.push(answer.base.warning);
    const known = new Map<string, Set<string>>();
    for (const [id, words] of record?.passages ?? []) known.set(id, (known.get(id) ?? new Set()).add(words));

    let unknown = false;
    const missing: Array<{ slot: Slot; file?: TFile }> = [], place = new Map<Slot, Row>();
    for (const slot of note.slots) {
      const file = app.metadataCache.getFirstLinkpathDest(slot.link, this.saved.path) ?? undefined, source = file && await this.source(file), block = source?.ids.get(slot.id);
      if (file && !source) { place.set(slot, { key: slot.key, kind: "same", path: file.path, slot, about: ["This note cannot be read now, so nothing is known about the passage."], acts: [], sign: "unread" }); continue; }
      if (!source || !block) { missing.push({ slot, file }); continue; }
      used.add(block.id);
      const row = await this.there(slot, source, block, known.get(slot.id), answer, shown.get(block.id));
      if (!source.secret && !known.get(slot.id)?.has(row.now!) && row.kind !== "reworded" && !row.about.includes(REWORDED)) unknown = true;
      place.set(slot, row);
    }
    // All of them at once: with sixty notes gone, a pass for each took 19 s in a vault of 20,000 notes.
    if (missing.length) await this.seek(missing.map(({ slot }) => slot.id), missing.flatMap(({ slot }) => [...known.get(slot.id) ?? []]));
    for (const { slot, file } of missing) place.set(slot, await this.lost(slot, file, known.get(slot.id), answer, shown, used));
    rows.push(...note.slots.map(slot => {
      const row = place.get(slot)!;
      return slot.named && row.acts.some(({ name }) => name === "out") ? { ...row, about: [...row.about, namedBelow(slot.named)], acts: row.acts.filter(({ name }) => name !== "out"), sign: `${row.sign} named` } : row;
    }));
    if (unknown) notes.push(record ? "For some passages, the note does not say which words they had when you saved it. If they were reworded, that is not told." : "Version 0.9.0 or an older one saved this note. Such a note does not say which words the passages had, so reworded ones are not told here. After you write a change, the next look can tell them.");

    const inNote = new Map<string, number>(), had = new Map<string, number>();
    for (const { id } of note.slots) inNote.set(id, (inNote.get(id) ?? 0) + 1);
    for (const [id] of new Set(record?.passages)) had.set(id, (had.get(id) ?? 0) + 1);
    const mixed = found.some(({ judgement }) => !judgement.unjudged && !judgement.kept) && answer?.base.selection === "jev";
    for (const { judgement } of found) {
      const { candidate } = judgement;
      if (used.has(candidate.id)) continue;
      const file = this.file(candidate.path), source = file && await this.source(file), block = source?.blocks.find(({ id }) => id === candidate.id);
      if (!source || !block || block.text !== candidate.text) throw new Behind();
      const id = source.names.get(block.id), taken = id !== undefined && (had.get(id) ?? 0) > (inNote.get(id) ?? 0), now = await wordsName(block), { secret } = source;
      const mark = secret ? "Private:" : markFor(judgement, mixed === true), kept = judgement.kept && !judgement.kept.marked;
      rows.push({
        key: `+ ${refKey(answer!.review.refs.get(candidate.id)!)}`, kind: taken ? "taken" : "comes", path: candidate.path, file, block, id, now: secret ? "" : now, mark, secret, words: wordsOf(block),
        about: [rankOf(judgement, answer!.base.selection === "local"), ...(kept ? [`Held back from Jev, because ${judgement.kept!.why}.`] : [])],
        acts: [{ name: "add", text: taken ? "Bring it back" : "Add it", ...(taken || secret ? {} : { easy: true }) }], sign: JSON.stringify([taken, candidate.path, now, secret, mark]),
      });
    }
    return { rows, notes, record, question: answer?.spec.question };
  }

  /** A passage that stands where its link says. */
  private async there(slot: Slot, { file, secret }: Source, block: Block, before: ReadonlySet<string> | undefined, answer: Answer | undefined, judgement: Judgement | undefined): Promise<Row> {
    const now = await wordsName(block), reworded = before !== undefined && !before.has("") && !before.has(now), unmarked = secret !== undefined && slot.mark !== "Private:";
    const why = answer && !judgement ? this.whyNot(block, answer) : undefined, out: Act = { name: "out", text: "Take it out" }, mark: Act = { name: "mark", text: "Write “Private:” above it" };
    const row = { key: slot.key, path: file.path, file, slot, block, id: slot.id, now: secret ? "" : now, secret, words: wordsOf(block), sign: JSON.stringify([file.path, now, secret, why, reworded, slot.own]) };
    if (slot.own) return { ...row, kind: "own", about: [OWN, ...(why ? [why] : []), ...(reworded ? [REWORDED] : [])], acts: [] };
    if (why) return { ...row, kind: "goes", about: [why, ...(reworded ? [REWORDED] : [])], acts: [{ ...out, ...(secret ? {} : { easy: true }) }, ...(unmarked ? [mark] : [])] };
    if (unmarked) return { ...row, kind: "private", about: reworded ? [REWORDED] : [], acts: [mark, out] };
    if (reworded) return { ...row, kind: "reworded", about: ["The note shows these words already, because it shows the passage as it is in its source."], acts: [...(secret ? [] : [{ name: "seen" as const, text: "I have seen it. Do not tell me again" }]), out] };
    return { ...row, kind: "same", about: secret === undefined && slot.mark === "Private:" ? ["Its note is not private now. If you want, take the word “Private:” out of the saved note."] : [], acts: [] };
  }

  /** A passage that does not stand where its link says. Its block ID names it, and else its words, when they stand in one place only. */
  private async lost(slot: Slot, file: TFile | undefined, before: ReadonlySet<string> | undefined, answer: Answer | undefined, shown: ReadonlyMap<string, Judgement>, used: Set<string>): Promise<Row> {
    const { index } = this.host, path = file?.path ?? slot.link, gone = file ? "The passage is not in this note now." : "Its note is not there now. If a sync is still at work, wait for it.";
    const found = await this.byId(slot.id) ?? await this.byWords(before), { block, source } = found ?? {};
    if (!block || !source || used.has(block.id)) {
      const unread = !file && index.unreadable.some(name => name.endsWith(`${slot.link}.md`));
      const twice = block && "The same passage stands in this note another time.";
      return { key: slot.key, kind: slot.own ? "own" : "goes", path, slot, about: [...(slot.own ? [OWN] : []), gone, ...(twice ? [twice] : ["Its words are not known, because the plugin keeps no copy of them."])], acts: slot.own || unread ? [] : [{ name: "out", text: "Take it out", ...(file ? { easy: true } : {}) }], sign: JSON.stringify(["gone", path, slot.own]) };
    }
    used.add(block.id);
    const now = await wordsName(block), { secret } = source, why = answer && !shown.has(block.id) ? this.whyNot(block, answer) : undefined;
    const moved = `It stood in ${path}, and stands in ${source.file.path === path ? "another place there" : source.file.path} now, so the note shows an error in its place.`;
    return {
      key: slot.key, kind: slot.own ? "own" : "moved", path: source.file.path, file: source.file, slot, block, id: source.names.get(block.id), now: secret ? "" : now, secret, words: wordsOf(block),
      about: [...(slot.own ? [OWN] : []), moved, ...(why ? [why] : []), ...(before && !before.has("") && !before.has(now) ? [REWORDED] : [])],
      acts: slot.own ? [] : [{ name: "link", text: "Show it from there", ...(secret ? {} : { easy: true }) }, { name: "out", text: "Take it out" }], sign: JSON.stringify(["moved", block.path, now, secret, why, slot.own]),
    };
  }
  /** The passages of the vault that carry one of these block IDs, by note, and those that say one of these words. */
  private readonly withId = new Map<string, Set<string>>();
  private readonly withWords = new Map<string, Block[]>();
  /** One pass over the vault for all that is lost. */
  private async seek(lostIds: readonly string[], lostWords: readonly string[]): Promise<void> {
    // A person can use the same ID in many notes, and then it names nothing.
    const ids = new Set(lostIds.filter(id => id.startsWith("qq-"))), names = new Set(lostWords.filter(Boolean)), { blocks } = this.host.index;
    for (let at = 0; (ids.size || names.size) && at < blocks.length; at += HASHED) {
      this.signal.throwIfAborted();
      const some = blocks.slice(at, at + HASHED), hashes = names.size ? await Promise.all(some.map(wordsName)) : [];
      some.forEach((block, i) => {
        if (names.has(hashes[i])) this.withWords.set(hashes[i], [...this.withWords.get(hashes[i]) ?? [], block]);
        if (ids.size && block.text.includes("^qq-")) for (const [, id] of block.text.matchAll(/\^(qq-[A-Za-z0-9-]+)/g)) if (ids.has(id)) this.withId.set(id, (this.withId.get(id) ?? new Set()).add(block.path));
      });
      await pause(0);
    }
  }
  private async byId(id: string): Promise<{ block: Block; source: Source } | undefined> {
    const found: Array<{ block: Block; source: Source }> = [];
    for (const path of this.withId.get(id) ?? []) {
      const file = this.file(path), source = file && await this.source(file), block = source?.ids.get(id);
      if (source && block) found.push({ block, source });
    }
    return found.length === 1 ? found[0] : undefined;
  }
  private async byWords(names: ReadonlySet<string> | undefined): Promise<{ block: Block; source: Source } | undefined> {
    const found = [...names ?? []].flatMap(name => this.withWords.get(name) ?? []);
    if (found.length !== 1) return undefined;
    const file = this.file(found[0].path), source = file && await this.source(file), block = source?.blocks.find(({ id }) => id === found[0].id);
    if (!source || block?.text !== found[0].text) throw new Behind();
    return { block, source };
  }

  private whyNot(block: Block, answer: Answer): string {
    if (this.unsaid.has(block.id)) return "Nobody says now that it argues against your sentence.";
    const { why, extent } = whyAbsent(block, answer, this.host.index);
    if (why === "unknown") throw new Behind();
    return whyNot(why, extent, answer);
  }

  /** What the question shows now. Undefined, with a reason in `notes`, when nobody can tell. */
  private async answer({ question: path, title, shared }: SavedNote, record: SavedRecord | undefined, notes: string[]): Promise<Answer | undefined> {
    const only = "So this looks only at the passages that the note has.", { app, texts, settings } = this.host;
    if (shared) { notes.push("Two questions shared these passages. This does not ask them again, so it looks only at the passages that the note has. To see what they share now, put the two questions side by side."); return undefined; }
    if (path === undefined) { notes.push(`The note does not name its question. ${only}`); return undefined; }
    const file = app.metadataCache.getFirstLinkpathDest(path, this.saved.path) ?? this.file(path);
    if (!(file instanceof TFile)) { notes.push(`The question ${path} is not there now. ${only}`); return undefined; }
    try {
      const text = (await texts.read(file)).at(-1)!, asked = blocksIn(text), all = asked.length ? asked : [undefined];
      if (!asked.length && QUERY_FENCE.test(text)) throw new Error("Its question stands in a comment.");
      const named = await Promise.all(all.map(async block => { const { question } = parseQuery(file.path, text, settings.queryFolder, block); return { block, question, same: record?.question ? record.question === await textName(question) : oneLine(question) === title?.trim() }; }));
      const own = named.find(({ same }) => same) ?? (named.length === 1 ? named[0] : undefined);
      if (!own) throw new Error("The note has more than one question, and none has the words that this selection was saved for.");
      if (!own.same) notes.push(`The question has other words now: “${oneLine(own.question)}”.`);
      const answer = await new Answers(this.host).to({ path: file.path, text, block: own.block }, this.signal, record?.wide);
      if (record?.wide) notes.push("When you saved this, the question looked in the whole vault. So does this.");
      return answer;
    } catch (error) {
      if (this.signal.aborted) throw error;
      notes.push(`The question ${file.path} cannot be answered now. ${error instanceof Error ? error.message : String(error)} ${only}`); return undefined;
    }
  }
}
/** The question finds lines, and the note has a passage with some of them. What is said must be true for the passage in the note. */
function whyNot(why: Exclude<Absence, "unknown">, extent: Extent, { shown, base }: Answer): string {
  const part = extent === "part", longer = extent === "wider" ? ", as a part of a longer passage" : "";
  switch (why) {
    case "skipped": return "Its folder is one that questions skip.";
    case "unread": return "Its note could not be searched.";
    case "place": return "The question does not look in that note now.";
    case "removed": return part ? "You removed a part of it from the question." : `You removed it from the question${longer}.`;
    case "shown": return part ? "The question shows only a part of it now." : "The question shows it as a part of a longer passage now.";
    case "nearby": return `In the question, a passage with nearby text shows ${part ? "a part of it" : "it"} already.`;
    case "below": return part ? "The question finds only a part of it now, and the score of that part is below the minimum score." : longer ? "The question finds it as a part of a longer passage now, and the score of that passage is below the minimum score." : "Its score is below the minimum score of the question.";
    case "limit": return `${part ? "The question finds only a part of it now. " : longer ? "The question finds it as a part of a longer passage now. " : ""}Other passages come before it now, and the question shows ${shown.length}.`;
    case "window": return `The question does not look so far now: it takes the best ${base.stats!.windowLimit.toLocaleString()} matches in your notes, and more are there. So this can be a match too.`;
    case "none": return "It is not among the matches of the question now.";
  }
}
const REWORDED = "Its words changed since you saved it.", OWN = "You made it a part of your own words, so the plugin leaves it as it is.";
const wordsOf = (block: Block) => (): string => withoutBlockIds(displayText(block)).trim();
const rankOf = ({ kept, unjudged, score, changed }: Judgement, local: boolean): string => local || kept || unjudged ? "Local match" : `Jev score ${score.toFixed(2)}${changed ? ", changed since Jev read it" : ""}`;

export async function compare(host: RefreshHost, saved: TFile, signal: AbortSignal): Promise<Comparison> {
  for (let tries = 1; ; tries++) {
    signal.throwIfAborted();
    try { return await new Look(host, saved, signal).compare(); }
    catch (error) { if (!(error instanceof Behind) || tries >= BEHIND_TRIES) throw error; }
    await pause(BEHIND_MS);
  }
}

export type Chosen = ReadonlyMap<string, ActName>;
const agree = (seen: Comparison, now: Comparison, chosen: Chosen): boolean => [...chosen].every(([key, name]) => {
  const before = seen.rows.find(row => row.key === key), after = now.rows.find(row => row.key === key);
  return before && after && before.kind === after.kind && before.sign === after.sign && after.acts.some(act => act.name === name);
});

/** Write what was chosen from `seen`. When something else would be written than what stood there, nothing is, and the new comparison comes back. */
export async function write(host: RefreshHost, saved: TFile, seen: Comparison, chosen: Chosen, signal: AbortSignal): Promise<Written | Comparison> {
  const { app } = host, needs = (row: Row) => ["add", "link"].includes(chosen.get(row.key) ?? "");
  let now = await compare(host, saved, signal);
  if (!agree(seen, now, chosen)) return now;
  const blocks = now.rows.filter(needs).map(({ block }) => block!);
  if (blocks.length) {
    await anchored(app, blocks, { signal });
    // The notes went on while Obsidian took in the new block IDs. One of them can be private by now.
    now = await compare(host, saved, signal);
    if (!agree(seen, now, chosen)) return now;
  }
  const embed = ({ path, id }: Row) => { const file = app.vault.getAbstractFileByPath(path); if (!(file instanceof TFile) || !id) throw new Error(`The passage in ${path} has no block ID now. Try again.`); return embedOf(app, file, id, saved.path); };
  const slots = new Map<string, SlotEdit>(), add: string[] = [], passages: SavedRecord["passages"] = [], known = new Map<string, Set<string>>();
  for (const [id, words] of now.record?.passages ?? []) known.set(id, (known.get(id) ?? new Set()).add(words));
  for (const row of now.rows) {
    const act = chosen.get(row.key);
    if (act === "add") { add.push(`${row.mark ? `${row.mark}\n\n` : ""}${embed(row)}`); passages.push([row.id!, row.now!]); continue; }
    if (!row.slot) continue;
    if (act === "out") { slots.set(row.key, { kind: "out" }); continue; }
    if (act === "mark") slots.set(row.key, { kind: "change", mark: "Private:" });
    if (act === "link") slots.set(row.key, { kind: "change", embed: embed(row), ...(row.secret && row.slot.mark !== "Private:" ? { mark: "Private:" as const } : {}) });
    const id = act === "link" ? row.id! : row.slot.id, before = [...known.get(row.slot.id) ?? []].filter(Boolean);
    if (row.secret) passages.push([id, ""]);
    else if (act === "seen" || !before.length) passages.push([id, row.now ?? ""]);
    // Notes can use the same ID. Then only the fingerprint of these very words is surely not one of a private note.
    else passages.push([id, before.length === 1 ? before[0] : before.find(words => words === row.now) ?? ""]);
  }
  // What a person took out stays known as that, but without its fingerprint: nobody looks here whether its note is
  // private by now. What this write takes out can come again.
  const there = [...now.rows.flatMap(({ slot }) => slot ? [slot.id] : []), ...now.rows.flatMap(row => chosen.get(row.key) === "add" ? [row.id!] : [])];
  for (const [id, prints] of known) if (prints.size > there.filter(name => name === id).length) passages.push([id, ""]);
  const record: SavedRecord = { question: now.question === undefined ? now.record?.question : await textName(now.question), wide: now.record?.wide, passages };
  let before = "", after = "";
  await changeInNote(app, saved, text => {
    const eol = text.includes("\r\n") ? "\r\n" : "\n", changes = changesFor(text, { slots, add: add.map(words => words.replace(/\n/g, eol)), record, at: new Date() });
    before = text; after = applied(text, changes);
    return changes;
  });
  return { file: saved, before, after, added: add.length, out: [...slots.values()].filter(({ kind }) => kind === "out").length, other: chosen.size - add.length - [...slots.values()].filter(({ kind }) => kind === "out").length };
}

const plain = (text: string): string => text.replace(/\r\n/g, "\n");
/** Give the note back as it was before this write. The block IDs in the sources stay, as after a save. */
export async function takeBack({ app }: AnswerHost, { file, before, after }: Written): Promise<void> {
  await changeInNote(app, file, text => {
    if (text === after) return difference(text, before);
    // An editor holds the note with other line ends than the disk.
    if (plain(text) === plain(after)) return difference(text, text.includes("\r\n") ? plain(before).replace(/\n/g, "\r\n") : plain(before));
    throw new Error("The note changed after that, so nothing was taken back. In an open editor, Undo still works.");
  });
}
