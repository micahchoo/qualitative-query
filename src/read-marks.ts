import { cooperative } from "./cooperative";
import type { Fingerprints } from "./fingerprints";
import { markOf, newsOf, nothingNew, type AnswerNow, type KnownVault, type News, type ReadAnswer } from "./news";
import type { Block } from "./types";
import type { ReadStore } from "./read-store";

/** Questions whose marks stay in memory, and marks that can be taken back. */
const MAX_HELD = 100;

/**
 * What the reader marked as read, for each question, on this device.
 *
 * Only a press makes, moves or removes a mark. To look at a question changes nothing here, in whatever way it is shown.
 */
export class ReadMarks {
  /** How often a mark was made, taken back or forgotten since Obsidian started. */
  changes = 0;
  private turn: Promise<unknown> = Promise.resolve();
  private readonly held = new Map<number, ReadAnswer | undefined>();
  private known?: KnownVault;
  /** What a mark of this session replaced. */
  private readonly undo = new Map<number, { made: ReadAnswer; before?: ReadAnswer }>();

  constructor(private readonly store: ReadStore, private readonly prints: Fingerprints, private readonly clock = () => Date.now()) {}

  /** Undefined when the reader never marked this question here. `now` is asked for only when they did. */
  news(question: string, now: () => AnswerNow): Promise<News | undefined> {
    return this.inTurn(async () => {
      const read = await this.read(this.prints.text(question)), known = read && await this.vault();
      return read && known && cooperative(newsOf(read, known, now(), this.prints), undefined, true);
    });
  }

  /** Whether these words were in an answer of this question that the reader marked. Undefined when they marked none. */
  wasRead(question: string): Promise<((block: Block) => boolean) | undefined> {
    return this.inTurn(async () => {
      const read = await this.read(this.prints.text(question));
      if (!read) return undefined;
      const words = new Set([...read.last.map(({ words }) => words), ...read.older.map(([words]) => words)]);
      return block => words.has(this.prints.passage(block));
    });
  }

  /** The reader read this answer. False when it holds nothing that they had not marked already. */
  mark(question: string, answer: AnswerNow): Promise<boolean> {
    return this.inTurn(async () => {
      const key = this.prints.text(question), before = await this.read(key), known = await this.vault();
      if (before && known && nothingNew(await cooperative(newsOf(before, known, answer, this.prints), undefined, true))) return false;
      // Marks are numbered through the vault's record. Without it, those of other questions mean nothing.
      if (!known) { await this.store.clear(); this.held.clear(); this.undo.clear(); }
      const next = await cooperative(markOf(known && before, known, answer, this.clock(), this.prints), undefined, true);
      await this.store.put(key, next.read, next.known);
      this.hold(key, next.read); this.known = next.known; this.changes++;
      this.undo.delete(key); this.undo.set(key, { made: next.read, before: known && before });
      if (this.undo.size > MAX_HELD) this.undo.delete(this.undo.keys().next().value!);
      return true;
    });
  }

  /** Whether the mark that this question has was made since Obsidian started. */
  canUndo(question: string): boolean { return this.undo.has(this.prints.text(question)); }
  takeBack(question: string): Promise<boolean> {
    return this.inTurn(async () => {
      const key = this.prints.text(question), last = this.undo.get(key);
      if (!last) return false;
      await this.store.restore(key, last.before);
      this.hold(key, last.before); this.undo.delete(key); this.changes++;
      return true;
    });
  }

  size(): Promise<{ questions: number; bytes: number }> { return this.inTurn(() => this.store.size()); }
  forgetAll(): Promise<void> {
    return this.inTurn(async () => { await this.store.clear(); this.held.clear(); this.undo.clear(); this.known = undefined; this.changes++; });
  }
  close(): Promise<void> { return this.inTurn(() => this.store.close()); }

  private async read(key: number): Promise<ReadAnswer | undefined> {
    if (!this.held.has(key)) this.hold(key, await this.store.question(key));
    return this.held.get(key);
  }
  private async vault(): Promise<KnownVault | undefined> { return this.known ??= await this.store.vault(); }
  private hold(key: number, read: ReadAnswer | undefined): void {
    this.held.delete(key); this.held.set(key, read);
    if (this.held.size > MAX_HELD) this.held.delete(this.held.keys().next().value!);
  }
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.turn.then(work);
    this.turn = next.catch(() => undefined);
    return next;
  }
}
