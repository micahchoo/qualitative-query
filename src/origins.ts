import type { EventRef, Vault } from "obsidian";
import { record } from "./validation";

/** What a tab keeps of an origin between two starts. `origin` is its number, and `open` is there only when the last look found the note public. */
export interface OriginState { from: string; origin: string; open?: true; /** For words out of several notes. `from` is empty then, so version 0.11.0, which knows one note only, sends nothing of them. */ parts?: OriginState[] }
/** Why nobody can ever again tell what the note is: it went away, other text took its place, it comes from an earlier start of the plugin, its name is lost, or it was never known. */
export type Ended = "gone" | "replaced" | "earlier" | "nameless" | "unseen";

/**
 * The note whose question a try began with. All tries that began there share this one, also those in a closed tab, so
 * it knows what happened to the note while no tab was open.
 *
 * A path is no proof: any note can get the name of one that went away. So this remembers whether the note was private,
 * or could not be read, at the last look. If such a note goes away, that is the end: nothing at that path opens the
 * words again. Obsidian can report such a change as a mere edit, when git or a sync is quick. So a private note becomes
 * public here only when all that stood in it, without the mark, stands there still. A public note that a sync deletes and writes anew changes nothing, because its words were no secret.
 */
export class Origin {
  ended?: Ended;
  /** Public at the last look. Until the first one nobody knows. */
  open = false;
  /** Counts what happened to the note, and which of that was looked at. In between, nobody knows what stands in it. */
  turn = 1; looked = 0;
  /** What stood in the note when it was first seen to be private, until it is public again. */
  secret?: readonly string[];
  constructor(readonly id: string, public path: string, /** The origins of words that come from several notes. Each is asked, and this one has no note of its own. */ readonly parts?: readonly Origin[]) {}
  state(): OriginState { return this.parts ? { from: "", origin: this.id, parts: this.parts.map(part => part.state()) } : { from: this.path, origin: this.id, ...(this.open && !this.ended ? { open: true as const } : {}) }; }
}

/** The origins of all tries since the plugin started. */
export class Origins {
  private readonly session = crypto.randomUUID();
  private readonly all = new Map<string, Origin>();
  /** Something that a tab keeps has changed. */
  changed: () => void = () => {};

  constructor(private readonly look: (origin: Origin) => Promise<unknown>) {}

  /** Words are taken from this note now. */
  begin(path: string): Origin { return this.add(new Origin(this.newId(), path)); }
  /** Words are taken from these notes now. Without them nobody knows where the words come from, and that stays so. */
  beginAll(paths: readonly string[] | undefined): Origin {
    if (!paths?.length) { const origin = new Origin(this.newId(), ""); origin.ended = "unseen"; return this.add(origin); }
    return paths.length === 1 ? this.begin(paths[0]) : this.join(paths.map(path => this.begin(path)));
  }
  private join(parts: readonly Origin[], id = this.newId()): Origin { return this.add(new Origin(id, "", parts)); }

  /** The origin in what a tab kept, or undefined when its words came from no note. What cannot be read there must not open the words. */
  load(entry: Record<string, unknown>): Origin | undefined {
    if (!("from" in entry) && !("origin" in entry)) return undefined;
    const { from, origin: id } = entry, open = entry.open === true, known = typeof id === "string" ? this.all.get(id) : undefined;
    const parts = Array.isArray(entry.parts) ? entry.parts.map(part => record(part) ? this.load(part) : undefined) : [];
    if (known?.parts) return known;
    if (!known && parts.length && parts.every(part => part !== undefined)) return this.join(parts, typeof id === "string" ? id : undefined);
    if (known) {
      // One of this session was watched all the time, and knows better than what was kept.
      if (!open && !known.id.startsWith(this.session)) this.end(known, "earlier");
      return known;
    }
    const named = typeof from === "string" && from.trim() !== "", origin = new Origin(typeof id === "string" ? id : this.newId(), named ? from : "");
    // Nobody watched the note since. If it was private then, a public note there now can be another one.
    origin.ended = !named ? "nameless" : open ? undefined : "earlier";
    origin.open = open && named;
    return this.add(origin);
  }

  /** Listen from the start: a note must not go away unseen. */
  watch(vault: Vault): EventRef[] {
    return [
      vault.on("create", ({ path }) => this.touched(path)), vault.on("modify", ({ path }) => this.touched(path)),
      vault.on("delete", ({ path }) => { for (const origin of this.at(path, true)) if (!origin.open || origin.looked !== origin.turn) this.end(origin, "gone"); }),
      vault.on("rename", ({ path }, from) => { for (const origin of this.at(from, true)) { this.change(origin, () => { origin.path = path + origin.path.slice(from.length); }); this.again(origin); } this.touched(path); }),
    ];
  }

  /** The note at this path can say something else now. */
  touched(path: string): void { for (const origin of this.at(path)) this.again(origin); }
  lookAtAll(): void { for (const origin of this.all.values()) this.again(origin); }
  /** The text of an editor counts before it is saved. */
  typed(path: string, isPrivate: () => boolean): void { for (const origin of this.at(path)) if (isPrivate() === origin.open) this.again(origin); }

  /** What a look found that began at this turn, with what stands in the note, if it could be read. One that is late says nothing. */
  found(origin: Origin, turn: number, isPublic: boolean, lines?: readonly string[]): void {
    if (turn !== origin.turn) return;
    this.change(origin, () => {
      const { secret } = origin, there = new Set(lines);
      origin.looked = turn; origin.open = isPublic;
      if (!isPublic) origin.secret ??= lines;
      else if (secret && !(secret.length && secret.every(line => there.has(line)))) origin.ended ??= "replaced";
      else origin.secret = undefined;
    });
  }

  private newId(): string { return `${this.session}:${this.all.size}`; }
  private add(origin: Origin): Origin { this.all.set(origin.id, origin); this.again(origin); return origin; }
  /** `within`: also when this is the path of a folder around the note. */
  private at(path: string, within = false): Origin[] { return [...this.all.values()].filter(origin => !origin.ended && (origin.path === path || (within && origin.path.startsWith(`${path}/`)))); }
  private again(origin: Origin): void { if (origin.ended) return; origin.turn++; void this.look(origin).catch(() => undefined); }
  private end(origin: Origin, why: Ended): void { this.change(origin, () => { origin.ended ??= why; }); }
  private change(origin: Origin, act: () => void): void {
    const before = JSON.stringify(origin.state());
    act();
    if (JSON.stringify(origin.state()) !== before) this.changed();
  }
}
