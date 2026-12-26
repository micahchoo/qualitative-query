/** No letter for this long, and the person made a pause. */
const PAUSE_MS = 300;
/** A person who types on does not hold a write back for ever. */
const LONGEST_MS = 3000, BRIEF_MS = 1000;

/**
 * Lets a write in a note wait until nobody types there.
 *
 * A write beside a person who types costs something. A comment goes at the end of the note, and there a person often
 * types too: Obsidian put the cursor behind it, and a word was cut in two. And an editor that saves its letters at the
 * same moment can write over the line of a sync.
 */
export class TypingPause {
  private readonly waiting = new Set<{ path: string; since: number; end: () => void }>();
  private over = false;
  private last?: { path: string; at: number };
  constructor(/** This note stands in an editor. */ private readonly open: (path: string) => boolean) {}

  /** The text of an editor changed. */
  typed(path: string): void { this.last = { path, at: performance.now() }; for (const wait of this.waiting) if (wait.path === path) wait.since = performance.now(); }

  /** Until nobody typed for a moment. A person who pressed something in the note often types on right after it, so this begins with a pause. */
  rest(path: string): Promise<void> { const now = performance.now(); return this.until(path, now, now + LONGEST_MS); }
  /** The same for a write that protects something, so each moment counts: it waits only for somebody who types there now, and not for long. */
  async restBriefly(path: string): Promise<void> { if (this.last?.path === path) await this.until(path, this.last.at, performance.now() + BRIEF_MS); }

  private async until(path: string, since: number, latest: number): Promise<void> {
    const wait = { path, since, end: () => {} };
    this.waiting.add(wait);
    try {
      while (!this.over && this.open(path)) {
        const left = Math.min(wait.since + PAUSE_MS, latest) - performance.now();
        if (left <= 0) return;
        await new Promise<void>(resolve => { const timer = window.setTimeout(resolve, left); wait.end = () => { window.clearTimeout(timer); resolve(); }; });
      }
    } finally { this.waiting.delete(wait); }
  }
  /** Obsidian or the plugin ends: nothing waits any more. */
  end(): void { this.over = true; for (const wait of this.waiting) wait.end(); }
}
