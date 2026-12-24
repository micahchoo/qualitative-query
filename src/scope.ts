import { getAllTags, parseYaml, TFile, TFolder, type App, type CachedMetadata } from "obsidian";
import { questionKey } from "./manual-selection";
import { dayOf, exists, type DateFrom } from "./note-date";
import { CLOSED } from "./private-notes";
import type { QuerySpec } from "./types";

/**
 * Where a question looks: the lines `folder:`, `tag:` and `period:` of its block, each as it was typed. A note
 * must fit each kind of line that is there, and one line of that kind is enough. No line of a kind: all notes fit.
 *
 * A line that cannot be read, or names something that is not there, lets no note in and says so. It never means
 * “everything”. The lines stay on this device: they are in no request, and no part of what a score is stored under.
 */
export interface Scope { folders: string[]; tags: string[]; periods: string[] }

/** What a scope lets in now, and all that the reader must know about what it leaves out. */
export interface Look {
  notes: ReadonlySet<string>;
  /** All notes that are searched when a question has no scope. */
  of: number;
  /** Notes that fit the other lines and have no date. */
  undated: string[];
  /** Notes that fit the other lines and have a date that cannot be read, with what stands there. */
  unclear: Array<{ path: string; says: string }>;
  /** Notes that fit the folder and that Obsidian has not read yet, so their tags and properties are not known. */
  unread: number;
  /** How many of the notes got their date from where. Absent without a period. */
  dates?: Record<DateFrom, number>;
  /** What is wrong with a line, or what it does not find. */
  remarks: string[];
}

/** The same question in the same place. Two views share a check only when this is the same. */
export function askedKey(spec: QuerySpec): string {
  const key = questionKey(spec);
  return spec.scope ? JSON.stringify([...JSON.parse(key) as unknown[], spec.scope]) : key;
}
/** The same question, wherever it looks: its scores are the same. */
export function sameQuestion(a: string, b: string): boolean {
  const about = (key: string) => JSON.stringify((JSON.parse(key) as unknown[]).slice(0, 3));
  return a === b || about(a) === about(b);
}

const quoted = (name: string, line: string): string => `“${name}:${line && ` ${line}`}”`;
interface Period { from: string; to: string }
const HOW = "Write a year, a month or a day, such as 2025, 2025-03 or 2025-03-14, or two of them: 2025-03 to 2025-05.";
/** The days of a period, both ends included, or what is wrong with it. */
function periodOf(line: string): Period | string {
  const part = "(\\d{4}(?:-\\d{2}(?:-\\d{2})?)?)", wrong = `The line ${quoted("period", line)} cannot be read. ${HOW}`;
  const one = new RegExp(`^${part}$`).exec(line), two = new RegExp(`^(?:(?:from|since)\\s+)?${part}\\s+(?:to|until|[-–—])\\s+${part}$`, "i").exec(line);
  const since = new RegExp(`^(?:from|since)\\s+${part}$`, "i").exec(line), until = new RegExp(`^(?:to|until)\\s+${part}$`, "i").exec(line);
  const first = one?.[1] ?? two?.[1] ?? since?.[1], last = one?.[1] ?? two?.[2] ?? until?.[1];
  if (!first && !last) return wrong;
  for (const end of [first, last]) if (end) { const [year, month = 1, day = 1] = end.split("-").map(Number); if (!exists(year, month, day)) return wrong; }
  // Days are compared as text, so the end of a month needs no calendar.
  const period = { from: first ? first + "-01-01".slice(first.length - 4) : "", to: last ? last + "-12-31".slice(last.length - 4) : "9999" };
  return period.from > period.to ? `The period “${line}” ends before it begins.` : period;
}

/** Two names that a person takes for the same: other capitals, or the same letters stored in another way. */
const alike = (name: string): string => name.normalize("NFC").replace(/\u00a0/g, " ").toLowerCase();
const plainFolder = (line: string): string => line.trim().replace(/\/{2,}/g, "/").replace(/^\/|\/$/g, "");
/** The tags of a line. A `#` that stands alone begins a remark, as in the properties of a note. */
export const tagsIn = (line: string): string[] => line.replace(/(^|\s)#(?:\s.*)?$/, "$1").split(/[\s,[\]"']+/).map(tag => tag.replace(/^#+|\/+$/g, "")).filter(Boolean);
const either = (names: string[]): string => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;

interface Facts { tags: string[]; properties?: Record<string, unknown> }
type Fit = { state: "out" | "undated" | "unread" } | { state: "unclear"; says: string } | { state: "in"; from?: DateFrom };
interface Rules { folders?: string[]; tags?: string[]; periods?: Period[]; /** The folders by their real names, for the reader. */ named: string[]; remarks: string[] }
/** Scopes whose last look is kept: more than the questions that a person has open. */
const KEPT = 32;
const MAX_RENAMES = 500;

/** Which notes fit a scope now. Folders are as the vault has them; tags and properties are as Obsidian has read them. */
export class Scopes {
  private readonly facts = new WeakMap<CachedMetadata, Facts>();
  private readonly last = new Map<string, { scope: Scope; notes: ReadonlySet<string>; fits: Map<string, string> }>();
  /** Folders that were found under another writing of their name. */
  private readonly known = new Map<string, string[]>();
  /** New names of folders that were renamed while Obsidian runs. */
  private readonly moved = new Map<string, string>();

  constructor(private readonly app: App, /** Whether a note is left out of every search. */ private readonly excludes: (path: string) => boolean) {}

  renamed(from: string, to: string): void {
    from = alike(from);
    this.moved.delete(from); this.moved.set(from, to);
    if (this.moved.size > MAX_RENAMES) this.moved.delete(this.moved.keys().next().value!);
  }

  /** `once` is for a scope that is still being typed: nobody waits to hear when its notes change. */
  look(scope: Scope, once = false): Look {
    this.known.clear();
    const rules = this.rules(scope), remarks = [...rules.remarks], notes = new Set<string>(), undated: string[] = [], unclear: Look["unclear"] = [], skipped: TFile[] = [], dates = { date: 0, name: 0, created: 0 }, fits = new Map<string, string>();
    const empty = new Set(rules.folders), unused = new Set(rules.tags);
    let of = 0, unread = 0;
    for (const file of this.app.vault.getMarkdownFiles()) {
      const { path } = file;
      if (this.excludes(path)) { skipped.push(file); continue; }
      of++;
      for (const folder of empty) if (path.startsWith(`${folder}/`)) empty.delete(folder);
      if (unused.size) for (const tag of this.factsOf(file)?.tags ?? []) for (const wanted of unused) if (within(tag, wanted)) unused.delete(wanted);
      const fit = this.fit(rules, file);
      fits.set(path, nameOf(fit));
      if (fit.state === "in") { notes.add(path); if (fit.from) dates[fit.from]++; } else if (fit.state === "undated") undated.push(path); else if (fit.state === "unclear") unclear.push({ path, says: fit.says }); else if (fit.state === "unread") unread++;
    }
    for (const folder of empty) remarks.push(`The folder “${folder}” has no notes to search. Questions, saved selections and the folders in Skip folders are not searched.`);
    for (const tag of unused) remarks.push(skipped.some(file => this.factsOf(file)?.tags.some(has => within(has, tag))) ? `The tag #${tag} is only in notes that are not searched: questions, saved selections and the folders in Skip folders.` : `No note has the tag #${tag}.`);
    const seen = { of, undated: undated.sort(), unclear: unclear.sort((a, b) => a.path < b.path ? -1 : 1), unread, ...(rules.periods?.length ? { dates } : {}), remarks };
    if (once) return { notes, ...seen };
    const key = JSON.stringify(scope), before = this.last.get(key)?.notes, same = before?.size === notes.size && [...notes].every(path => before.has(path)) ? before : notes;
    this.last.delete(key); this.last.set(key, { scope, notes: same, fits });
    if (this.last.size > KEPT) this.last.delete(this.last.keys().next().value!);
    return { notes: same, ...seen };
  }

  /**
   * Whether this note fits at this moment. For the last look before a request. Obsidian can read a note late, or not
   * at all when a sync keeps its time and size, so each of its `texts` must fit too.
   */
  holds(scope: Scope, path: string, texts: string[] = []): boolean {
    const file = this.app.vault.getAbstractFileByPath(path), rules = this.rules(scope);
    if (!(file instanceof TFile) || this.excludes(path) || this.fit(rules, file).state !== "in") return false;
    return !rules.tags && !rules.periods || texts.every(text => this.fit(rules, file, this.factsIn(text, file)).state === "in");
  }

  /** Obsidian has read this note again. True when a scope that was looked at now sees it in another way. */
  reread(file: TFile): boolean {
    let changed = false;
    for (const { scope, fits } of this.last.values()) {
      const before = fits.get(file.path), now = nameOf(this.fit(this.rules(scope), file));
      if (before === undefined || before === now) continue; // A note that is new here has its own event.
      fits.set(file.path, now); changed = true;
    }
    return changed;
  }

  /** The scope in words, after “notes”. */
  words(scope: Scope): string {
    const { named } = this.rules(scope), tags = scope.tags.flatMap(tagsIn).map(tag => `#${tag}`), periods = scope.periods.filter(Boolean);
    return [named.length && `in the folder${named.length > 1 ? "s" : ""} ${either(named.map(name => `“${name}”`))}`, tags.length && `with the tag ${either(tags)}`, periods.length && `with a date in ${either(periods)}`].filter(Boolean).join(", ");
  }

  private rules({ folders, tags, periods }: Scope): Rules {
    const remarks: string[] = [], rules: Rules = { named: [], remarks };
    if (folders.length) rules.folders = folders.flatMap(line => {
      const wanted = plainFolder(line);
      if (!wanted) { remarks.push(`The line ${quoted("folder", line)} ${line ? "means every folder. Take the line out to search the whole vault" : "names no folder. Write a name, or take the line out"}.`); return []; }
      const found = this.foldersLike(wanted);
      rules.named.push(...found.length ? found : [wanted]);
      if (!found.length) remarks.push(this.noFolder(wanted));
      return found;
    });
    if (tags.length) rules.tags = tags.flatMap(line => {
      const found = tagsIn(line);
      if (!found.length) remarks.push(`The line ${quoted("tag", line)} names no tag. Write a name, or take the line out.`);
      return found.map(alike);
    });
    if (periods.length) rules.periods = periods.flatMap(line => { const period = periodOf(line); if (typeof period === "string") { remarks.push(period); return []; } return [period]; });
    return rules;
  }

  private foldersLike(wanted: string): string[] {
    if (this.app.vault.getAbstractFileByPath(wanted) instanceof TFolder) return [wanted];
    // A check asks this again for each passage. What was found since the last look holds while it is there.
    const known = this.known.get(wanted);
    if (known?.length && known.every(path => this.app.vault.getAbstractFileByPath(path) instanceof TFolder)) return known;
    const key = alike(wanted), found = this.allFolders().filter(path => alike(path) === key);
    this.known.set(wanted, found);
    return found;
  }
  private allFolders(): string[] { return this.app.vault.getAllLoadedFiles().filter(file => file instanceof TFolder).map(({ path }) => path); }

  private noFolder(wanted: string): string {
    let now: string | undefined = wanted;
    for (const seen = new Set<string>(); now !== undefined && !seen.has(now) && !(this.app.vault.getAbstractFileByPath(now) instanceof TFolder); now = this.moved.get(alike(now))) seen.add(now);
    const known = now !== undefined && this.app.vault.getAbstractFileByPath(now) instanceof TFolder ? now : undefined;
    const last = (path: string) => alike(path.slice(path.lastIndexOf("/") + 1)), like = known ? [] : this.allFolders().filter(path => last(path) === last(wanted)).slice(0, 3);
    return [`There is no folder “${wanted}”.`, known && `It was renamed to “${known}”.`, like.length && `Do you mean ${either(like.map(path => `“${path}”`))}?`, !known && wanted.includes(",") && "Write each folder on its own line."].filter(Boolean).join(" ");
  }

  private fit({ folders, tags, periods }: Rules, file: TFile, read?: Facts): Fit {
    if (folders && !folders.some(folder => file.path.startsWith(`${folder}/`))) return { state: "out" };
    if (!tags && !periods) return { state: "in" };
    // A line that cannot be read lets nothing in, whatever a note says.
    if (tags?.length === 0 || periods?.length === 0) return { state: "out" };
    const facts = read ?? this.factsOf(file);
    if (!facts) return { state: "unread" };
    if (tags && !facts.tags.some(tag => tags.some(wanted => within(tag, wanted)))) return { state: "out" };
    if (!periods) return { state: "in" };
    const date = dayOf(file.path, facts.properties);
    return !date ? { state: "undated" } : "unclear" in date ? { state: "unclear", says: date.unclear } : periods.some(({ from, to }) => date.day >= from && date.day <= to) ? { state: "in", from: date.from } : { state: "out" };
  }

  /** The facts in this text of a note. A tag in the text counts while Obsidian knew it and it still stands there. */
  private factsIn(text: string, file: TFile): Facts | undefined {
    const known = this.app.metadataCache.getFileCache(file), head = CLOSED.exec(text)?.[0];
    let properties: unknown;
    // Properties that are broken now are a matter for Obsidian.
    try { properties = head && parseYaml(head.replace(/\r\n?/g, "\n").replace(/^.*\n/, "").replace(/---[ \t]*\n?$/, "")); } catch { return undefined; }
    const frontmatter = properties && typeof properties === "object" ? properties as Record<string, unknown> : undefined, plain = alike(text);
    const stands = (tag: string) => plain.split(alike(tag)).slice(1).some(after => !/^[\p{L}\p{N}_/-]/u.test(after));
    return factsFrom({ tags: known?.tags?.filter(({ tag }) => stands(tag)), frontmatter });
  }

  private factsOf(file: TFile): Facts | undefined {
    const cache = this.app.metadataCache.getFileCache(file);
    if (!cache) return undefined;
    let facts = this.facts.get(cache);
    if (!facts) this.facts.set(cache, facts = factsFrom(cache));
    return facts;
  }
}

/** A tag holds its children, as in Obsidian's own search. */
const within = (tag: string, wanted: string): boolean => tag === wanted || tag.startsWith(`${wanted}/`);
const nameOf = (fit: Fit): string => fit.state === "in" ? `in ${fit.from ?? ""}` : fit.state === "unclear" ? `unclear ${fit.says}` : fit.state;
const factsFrom = (cache: CachedMetadata): Facts => ({ tags: (getAllTags(cache) ?? []).map(tag => alike(tag.replace(/^#/, ""))), properties: cache.frontmatter });
