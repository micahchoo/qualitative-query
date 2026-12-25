import type { App, Editor, TFile } from "obsidian";
import { storedChoices } from "./manual-selection";

type Update = (text: string) => string;
export interface OpenEditor { editor: Editor; text: string }
interface Recent {
  /** The comments before the first of these updates, and after each. */ steps: string[]; updates: Update[];
  /** The whole note, as each update found it. */ found: string[];
  /** Editors that were open at the choice and did not get it yet, with the last texts that each of them had. */ behind: Map<Editor, string[]>;
  until: number; again: number;
}

/** An editor saves what was typed about two seconds later. A person who goes on typing can hold that back. */
const WATCHED_MS = 10_000, AGAIN = 3, LOOK_MS = 200;
/** A person types a few letters more while the editor saves, also just before the choice. */
const TEXTS = 24, BEFORE = 8;

/**
 * Sees to it that a choice stays in its note while a person types there.
 *
 * A choice is written in the file, beside an editor that can be open. That breaks no letter and no line of a sync. But
 * sometimes that editor saves its own older words over the choice. Then the choice is made once more.
 *
 * Only then. A sync, another device or Undo can take a choice back too, and that must stay. So the note is looked at
 * each time it is written. The write was one of our editor when the disk has a text that the editor had already at that
 * moment: what a sync writes comes in the editor only after it. The editor must be one that never had the choice, for
 * else a person pressed Undo there. After any other write without the choice, the choice is given up. A lost choice is a
 * smaller fault than words written in the note of another device.
 */
export class LastingChoices {
  private readonly recent = new Map<string, Recent>();
  /** The editor in which somebody typed last, with its last texts. */
  private typed?: { editor: Editor; texts: string[] };
  /** Writes that nobody looked at yet. */
  private unread = 0;
  private turn: Promise<unknown> = Promise.resolve();
  constructor(private readonly app: App, private readonly write: (file: TFile, update: Update) => Promise<void>, private readonly editors: (path: string) => OpenEditor[],
    /** Every open pane of this note has the text that is on the disk. */ private readonly same: (file: TFile, disk: string) => boolean) {}

  made(path: string, before: string, after: string, update: Update): void {
    const was = storedChoices(before), now = storedChoices(after), known = this.recent.get(path);
    if (was === now) return;
    const recent = known && known.until > performance.now() && known.steps[known.steps.length - 1] === was ? known : { steps: [was], updates: [], found: [], behind: new Map<Editor, string[]>(), until: 0, again: AGAIN };
    recent.steps.push(now); recent.updates.push(update); recent.found.push(before); recent.until = performance.now() + WATCHED_MS;
    for (const { editor, text } of this.editors(path)) if (storedChoices(text) === was && !recent.behind.has(editor)) {
      const typed = this.typed?.editor === editor ? this.typed.texts.filter(text => storedChoices(text) === was) : [];
      recent.behind.set(editor, [...typed, text]);
    }
    this.recent.set(path, recent);
  }

  /** This editor has this text now. */
  shows(path: string, editor: Editor, text: string): void {
    this.typed = { editor, texts: [...(this.typed?.editor === editor ? this.typed.texts.slice(1 - BEFORE) : []), text] };
    const recent = this.recent.get(path), texts = recent?.behind.get(editor);
    if (!recent || !texts) return;
    // It got the choice, or a person changes the comment by hand.
    if (storedChoices(text) !== storedChoices(texts[0])) { recent.behind.delete(editor); return; }
    texts.push(text);
    if (texts.length > TEXTS) texts.shift();
  }

  /** The note was written, by whomever. Call it in the event itself. True when a choice was lost and made again. */
  async look(file: TFile): Promise<boolean> {
    const recent = this.recent.get(file.path);
    if (!recent) return false;
    const had = new Set([...recent.behind.values()].flat());
    this.unread++;
    const looked = this.turn.then(async () => {
      try { return this.lost(file.path, recent, had, await this.app.vault.read(file)); }
      catch (error) { this.recent.delete(file.path); throw error; }
      finally { this.unread--; }
    });
    this.turn = looked.catch(() => undefined);
    return await looked && this.again(file, recent);
  }
  forget(): void { this.recent.clear(); this.typed = undefined; }

  /** Whether our own editor saved older words over a choice. If something else took the choice away, it is given up. */
  private lost(path: string, recent: Recent, had: ReadonlySet<string>, disk: string): boolean {
    if (this.recent.get(path) !== recent) return false;
    const now = storedChoices(disk);
    if (now === recent.steps[recent.steps.length - 1] && recent.until >= performance.now()) return false;
    // An editor saves when something was typed. The note as it was before the choice is one that a sync brings back.
    if (recent.until >= performance.now() && recent.steps.includes(now) && had.has(disk) && !recent.found.includes(disk)) return true;
    this.recent.delete(path);
    return false;
  }

  /** Not while a person types: a second write beside words that are not saved yet can cost a line of a sync. */
  private async again(file: TFile, recent: Recent): Promise<boolean> {
    for (;; await new Promise(resolve => window.setTimeout(resolve, LOOK_MS))) {
      const disk = await this.app.vault.read(file), at = recent.steps.lastIndexOf(storedChoices(disk));
      if (this.recent.get(file.path) !== recent || recent.until < performance.now() || at < 0 || at === recent.updates.length) return false;
      if (this.unread || !this.same(file, disk)) continue;
      if (recent.again-- <= 0) return false;
      let made = false;
      await this.write(file, text => { made = text === disk && !this.unread; return made ? recent.updates.slice(at).reduce((now, update) => update(now), text) : text; });
      return made;
    }
  }
}
