import { choicesFor } from "./manual-selection";
import type { Origin, Origins, OriginState } from "./origins";
import { AGAINST, isBlank, kept, newWording, noteOf, readable, sameWording, unkept, type Wording } from "./wording";
import { record } from "./validation";

/**
 * One wording that a person tries. `id` names it while the tab is open.
 *
 * `from` is the note whose question it began with. While that note is private, and for good when it went away as a
 * private one (see `Origin`), Jev gets nothing of this try: a short
 * question can never be known again from its text. No change of the words ends this, because nobody can tell from the
 * letters whether something of the note is left in the words, the rules or the context, and an undo or a paste can bring
 * it back. Only a try that begins with empty fields has no such note, and there nothing of it is left.
 */
export interface Try { readonly id: number; wording: Wording; readonly from?: Origin }
/**
 * What a tab hands to Obsidian, so that an open tab is there again after a restart. `notes`: where it saved questions.
 * `seen`: for each of them, the choices about passages with which the tab and the note agreed last.
 */
export interface TriesState { tries: Array<{ wording: Wording } & Partial<OriginState>>; at: number; choices: string; notes?: string[]; seen?: Record<string, string> }
/** Words of a tab that stand in no note, and those whose note does not have what was chosen in the tab later. */
export interface Unsaved { words: Wording[]; changed: Array<{ wording: Wording; path: string }> }
/** A tab, or a dialog, that was closed, and what was in no note at that moment. */
export interface ClosedTries extends Unsaved { state: TriesState }

export const MAX_TRIES = 10;
/** A note that is forgotten counts as not saved. */
const MAX_NOTES = 100;

/**
 * The wordings of one tab: the one in the fields, and those kept beside it.
 *
 * The tab owns the typed words. An answer, a change of a note or a new drawing reads them from here and never writes
 * them. They are in no note until a save, and the choices about their passages stand here as they would in a note.
 */
export class Tries {
  private serial = 0;
  private list: Try[] = [this.make(newWording())];
  private index = 0;
  /** The hidden comments of all tries, as they would stand at the end of a note. */
  private choices = "";
  /** The notes that this tab made. Whether one still asks what a try asks, only `SavedNotes` can tell. */
  private made: string[] = [];
  private seen = new Map<string, string>();
  /** Those that were taken out and can be put back. */
  private out: Try[] = [];

  private make(wording: Wording, from?: Origin): Try { return { id: ++this.serial, wording, ...(from === undefined ? {} : { from }) }; }

  get all(): readonly Try[] { return this.list; }
  get now(): Try { return this.list[this.index]; }
  get notes(): readonly string[] { return this.made; }
  get full(): boolean { return this.list.length >= MAX_TRIES; }

  change(change: Partial<Wording>): void { this.now.wording = { ...this.now.wording, ...change }; }

  /** Keep the words in the fields, and go on with a copy of them. False when they are kept already, or when there is no place. */
  keep(): boolean {
    const { now } = this;
    if (this.full || isBlank(now.wording) || this.twice(now)) return false;
    this.list = [...this.list, this.make({ ...now.wording }, now.from)];
    this.index = this.list.length - 1;
    return true;
  }

  private twice(one: Try): boolean { return this.list.some(other => other !== one && other.from === one.from && sameWording(other.wording, one.wording)); }

  /** Go on with empty fields, and with nothing of the note that this try began with. False when there is no place. */
  empty(): boolean {
    if (this.full) return false;
    this.list = [...this.list, this.make(newWording())];
    this.index = this.list.length - 1;
    return true;
  }

  /** Go on with a sentence that the person holds for true, in the same place. What this try finds stays beside it. False when there is no place. */
  against(): boolean {
    const { now } = this;
    if (this.full) return false;
    this.list = [...this.list, this.make(sentenceFor(now.wording), now.from)];
    this.index = this.list.length - 1;
    return true;
  }

  /** Put another try in the fields. The one that was there stays, unless it stands at the end and says nothing of its own. */
  go(id: number): boolean {
    const to = this.list.findIndex(other => other.id === id), { now } = this;
    if (to < 0 || to === this.index) return false;
    if (this.index === this.list.length - 1 && (isBlank(now.wording) || this.twice(now))) this.list = this.list.slice(0, -1);
    this.index = to;
    return true;
  }

  /** Not for the one in the fields. */
  takeOut(id: number): Try | undefined {
    const { now } = this, out = this.list.find(other => other.id === id);
    if (!out || out === now) return undefined;
    this.list = this.list.filter(other => other !== out);
    this.index = this.list.indexOf(now);
    this.out.push(out);
    return out;
  }
  putBack(out: Try): boolean {
    if (this.full || this.list.includes(out)) return false;
    const { now } = this;
    this.list = [...this.list, out].sort((a, b) => a.id - b.id);
    this.index = this.list.indexOf(now);
    return true;
  }

  /** The question note as it would be now, with the choices of every try. */
  text(wording = this.now.wording): string { return this.note(wording) + this.choices; }
  private note(wording: Wording): string { return isBlank(wording) ? "" : noteOf(wording); }
  /** A change of the choices. They name their own question, so it does not matter which try is in the fields by now. */
  write(update: (text: string) => string): void {
    const note = this.note(this.now.wording), next = update(note + this.choices);
    if (!next.startsWith(note)) throw new Error("The choice could not be kept.");
    this.choices = next.slice(note.length);
  }
  /** What a save writes: this wording, and the choices about its passages only. */
  toSave(wording: Wording): string { const note = noteOf(wording), spec = readable(wording); return spec ? note + choicesFor(note + this.choices, spec) : note; }
  savedIn(path: string, text: string): void { this.made = [...this.made.filter(other => other !== path), path].slice(-MAX_NOTES); this.agreed(path, text); }
  /** The note at this path and the tab have the same choices now. */
  agreed(path: string, text: string): void { this.seen.set(path, text); }
  /** The text with which they agreed last. */
  seenIn(path: string): string { return this.seen.get(path) ?? ""; }
  /** True when it was a note of this tab. */
  renamed(from: string, to: string): boolean {
    const before = this.state(), after = renamedIn(before, from, to);
    if (after === before) return false;
    this.made = after.notes ?? []; this.seen = new Map(Object.entries(after.seen ?? {}));
    return true;
  }

  state(): TriesState { return { tries: this.list.map(({ wording, from }) => ({ wording: kept(wording), ...from?.state() })), at: this.index, choices: this.choices, notes: this.made, seen: Object.fromEntries([...this.seen].filter(([path]) => this.made.includes(path))) }; }
  /** False when this holds no tries, and then nothing changes. */
  load(state: unknown, origins: Origins): boolean {
    if (!record(state) || !Array.isArray(state.tries)) return false;
    const tries = state.tries.flatMap((entry: unknown) => { if (!record(entry)) return []; const wording = readWording(entry.wording); return wording ? [this.make(wording, origins.load(entry))] : []; }).slice(0, MAX_TRIES);
    if (!tries.length) return false;
    this.list = tries;
    this.index = typeof state.at === "number" && state.at in tries ? state.at : tries.length - 1;
    this.choices = typeof state.choices === "string" && canRead(state.choices) ? state.choices : "";
    this.seen = new Map(record(state.seen) ? Object.entries(state.seen).filter((entry): entry is [string, string] => typeof entry[1] === "string") : []);
    this.out = [];
    this.made = Array.isArray(state.notes) ? state.notes.filter((path): path is string => typeof path === "string").slice(-MAX_NOTES) : [];
    return true;
  }
}

/** Empty words that look for what argues against them, where `wording` looks. Its context stays behind: it was chosen for other words, and Jev would read it. */
const sentenceFor = ({ folder, tag, period }: Wording): Wording => newWording({ lookFor: AGAINST, folder, tag, period });
/** A question, and beside it an empty place for the answer that the person expects. */
export const againstStateOf = (wording: Wording, choices: string, from: Origin): TriesState => ({ tries: [wording, sentenceFor(wording)].map(wording => ({ wording, ...from.state() })), at: 1, choices });
export const stateOf = (wording: Wording, choices = "", from?: Origin): TriesState => ({ tries: [{ wording, ...from?.state() }], at: 0, choices });

/** The same state after a note got another name. Words that were closed can be opened again, and must still know which notes they made. Their origins know it by themselves. */
export function renamedIn(state: TriesState, from: string, to: string): TriesState {
  const { notes = [], seen = {} } = state;
  if (!notes.includes(from)) return state;
  const { [from]: there, [to]: _replaced, ...others } = seen;
  return { ...state, notes: notes.filter(path => path !== to).map(path => path === from ? to : path), seen: there === undefined ? others : { ...others, [to]: there } };
}

/** Choices that cannot be read would stop each look at the words. */
function canRead(choices: string): boolean { try { choicesFor(choices, { question: "", folder: "", contextPaths: [], criteria: { mode: "generic" } }); return true; } catch { return false; } }

/** Obsidian keeps this between two starts, and a sync or a person can have changed it. */
function readWording(value: unknown): Wording | undefined {
  if (!record(value) || typeof value.question !== "string") return undefined;
  const text = (name: string) => typeof value[name] === "string" ? value[name] : "", number = (name: string, from: number, to: number, whole = true) => { const number = value[name]; return typeof number === "number" && number >= from && number <= to && (!whole || Number.isInteger(number)) ? number : undefined; };
  return unkept({ question: value.question, lookFor: text("lookFor") || "relevant", include: text("include"), exclude: text("exclude"), folder: text("folder"), tag: text("tag"), period: text("period"), mode: value.mode === "default" ? "default" : "generic",
    instructions: text("instructions"), limit: number("limit", 1, 100), threshold: number("threshold", 0, 1, false), adjacent: number("adjacent", 0, 5), context: Array.isArray(value.context) ? value.context.filter((path): path is string => typeof path === "string") : [] });
}
