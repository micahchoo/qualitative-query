import { TFile, type App } from "obsidian";
import { watchNotes } from "./went-private";

interface Read<F> { facts?: F; /** The look that goes on now. */ look?: Promise<void>; /** The note changed since that look began. */ again?: true }

/**
 * Whether words that were read some time ago still stand in their note.
 *
 * A list that stands still holds words of an older version of a note. The note can have been private then, and public
 * now, because the person took the mark and the secret line out together. To ask whether the note is private now says
 * nothing about such words. So before words of a list are shown for the first time or used, the note is read again, and
 * words that it does not have any more stay where they are. A note that changes after that is read again by itself.
 */
export class StillThere<F> {
  private readonly notes = new Map<TFile, Read<F>>();
  private readonly end: () => void;
  /** `facts`: what must be known of a note, from its texts: the saved one, and the typed one when that differs. */
  constructor(app: App, private readonly facts: (file: TFile) => Promise<F>) {
    this.end = watchNotes(app, at => {
      for (const [file, note] of this.notes) if (file === at || file.path === at.path || file.path.startsWith(`${at.path}/`)) {
        note.facts = undefined;
        if (note.look) note.again = true; else void this.look([file]);
      }
    });
  }
  stop(): void { this.end(); this.notes.clear(); }

  /** Forget all other notes. */
  keep(files: Iterable<TFile>): void { const wanted = new Set(files); for (const file of this.notes.keys()) if (!wanted.has(file)) this.notes.delete(file); }
  /** Read these notes now. */
  async look(files: Iterable<TFile>): Promise<void> { await Promise.all([...new Set(files)].map(file => this.read(file))); }
  private read(file: TFile): Promise<void> {
    const note = this.notes.get(file) ?? {};
    this.notes.set(file, note);
    if (note.look) { note.again = true; return note.look; }
    return note.look = (async () => {
      do { note.again = undefined; note.facts = undefined; const facts = await this.facts(file).catch(() => undefined); if (!note.again) note.facts = facts; } while (note.again);
      note.look = undefined;
    })();
  }
  /** What the note says now. Undefined when nobody looked, when it changes at this moment, or when it cannot be read. */
  of(file: TFile | undefined): F | undefined { return file && this.notes.get(file)?.facts; }
}
