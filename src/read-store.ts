import { request, transactionDone } from "./score-cache";
import type { KnownVault, ReadAnswer } from "./news";

/** Questions that are remembered. Of more, the one that was marked longest ago is forgotten. */
export const MAX_QUESTIONS = 500;

/** Where marks are kept: on this device, apart from the notes and from what syncs. */
export interface ReadStore {
  question(key: number): Promise<ReadAnswer | undefined>;
  vault(): Promise<KnownVault | undefined>;
  /** Both or neither. */
  put(key: number, read: ReadAnswer, known: KnownVault): Promise<void>;
  /** Take a mark back: what was before it, or nothing. */
  restore(key: number, read: ReadAnswer | undefined): Promise<void>;
  size(): Promise<{ questions: number; bytes: number }>;
  clear(): Promise<void>;
  close(): Promise<void>;
}

/** A database of the app. It is opened when a question first needs it, and again if the system closed it. */
export class DeviceReadStore implements ReadStore {
  private opened?: Promise<IDBDatabase>;
  constructor(private readonly name: string) {}

  question(key: number): Promise<ReadAnswer | undefined> { return this.use("readonly", async tx => { const value = await request(tx.objectStore("questions").get(key)); return isAnswer(value) ? value : undefined; }); }
  vault(): Promise<KnownVault | undefined> { return this.use("readonly", async tx => { const value = await request(tx.objectStore("vault").get("known")); return isVault(value) ? value : undefined; }); }

  put(key: number, read: ReadAnswer, known: KnownVault): Promise<void> {
    return this.use("readwrite", async tx => {
      const questions = tx.objectStore("questions");
      tx.objectStore("vault").put(known, "known"); questions.put(read, key);
      const excess = await request<number>(questions.count()) - MAX_QUESTIONS;
      if (excess > 0) for (const old of await request<IDBValidKey[]>(questions.index("at").getAllKeys(undefined, excess))) questions.delete(old);
    });
  }
  restore(key: number, read: ReadAnswer | undefined): Promise<void> {
    return this.use("readwrite", async tx => { const questions = tx.objectStore("questions"); if (read) questions.put(read, key); else questions.delete(key); });
  }
  size(): Promise<{ questions: number; bytes: number }> {
    return this.use("readonly", async tx => {
      const [answers, known] = await Promise.all([request<unknown[]>(tx.objectStore("questions").getAll()), request(tx.objectStore("vault").get("known"))]);
      return { questions: answers.length, bytes: answers.filter(isAnswer).reduce((sum, { last, older }) => sum + last.length * 48 + older.length * 16, 0) + (isVault(known) ? known.words.byteLength + known.first.byteLength : 0) };
    });
  }
  clear(): Promise<void> { return this.use("readwrite", async tx => { tx.objectStore("questions").clear(); tx.objectStore("vault").clear(); }); }
  async close(): Promise<void> { const { opened } = this; this.opened = undefined; (await opened?.catch(() => undefined))?.close(); }

  private async use<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    let tx: IDBTransaction;
    try { tx = (await this.open()).transaction(["questions", "vault"], mode); }
    catch { this.opened = undefined; tx = (await this.open()).transaction(["questions", "vault"], mode); }
    const done = transactionDone(tx);
    const value = await work(tx);
    await done;
    return value;
  }
  private open(): Promise<IDBDatabase> {
    return this.opened ??= new Promise((resolve, reject) => {
      const open = window.indexedDB.open(this.name, 1);
      open.onupgradeneeded = () => { open.result.createObjectStore("questions").createIndex("at", "at"); open.result.createObjectStore("vault"); };
      open.onsuccess = () => { const db = open.result; db.onversionchange = () => db.close(); resolve(db); };
      open.onerror = () => reject(open.error ?? new Error("The storage of this device could not be opened."));
    });
  }
}

/** By its name, because `instanceof` fails for an array that comes from another window. */
const isKind = (value: unknown, kind: string): boolean => Object.prototype.toString.call(value) === `[object ${kind}]`;
const numbers = (value: unknown): value is number[] => Array.isArray(value) && value.every(Number.isFinite);
function isAnswer(value: unknown): value is ReadAnswer {
  const { at, epoch, last, older } = (value ?? {}) as Partial<ReadAnswer>;
  return Number.isFinite(at) && Number.isInteger(epoch) && Array.isArray(last) && last.every(({ words, own, note, above, below, id }) => numbers([words, own, note, above, below, id])) && Array.isArray(older) && older.every(numbers);
}
function isVault(value: unknown): value is KnownVault {
  const { epoch, words, first, skipped, unread } = (value ?? {}) as Partial<KnownVault>;
  return Number.isInteger(epoch) && isKind(words, "Float64Array") && isKind(first, "Int32Array") && words!.length === first!.length && numbers(skipped) && numbers(unread);
}
