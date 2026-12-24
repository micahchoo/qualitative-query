import type { Vault, TFile } from "obsidian";
import { recognize } from "./edited";
import { parseMarkdown } from "./markdown";
import { prepareSearchBlocks } from "./search";
import type { IndexedFile, Block } from "./types";

/** Notes that went away and are remembered. */
const MAX_GONE = 100;

type Progress = (done: number, total: number) => void;

/** A cooperative, path-versioned vault index. */
export class VaultIndex {
  private files = new Map<string, IndexedFile>();
  private flatBlocks: Block[] = [];
  private blocksDirty = true;
  private pathVersions = new Map<string, number>();
  /** Notes that are there and could not be read. An answer must say that it does not cover them. */
  private readonly failed = new Set<string>();
  /** The passages of notes that went away. A sync can delete a note and write it again, and a rename moves it. */
  private readonly gone = new Map<string, Block[]>();
  private scanToken = 0;
  private stopped = false;
  private scanInFlight?: Promise<void>;
  private exclusionSnapshot = "";
  private scanned = false;
  private endFirstScan!: () => void;
  private readonly firstScan = new Promise<void>(resolve => { this.endFirstScan = () => { this.scanned = true; resolve(); }; });

  constructor(private readonly vault: Vault, private readonly excluded: () => string[] = () => []) {}

  get ready(): boolean { return this.scanned && !this.scanInFlight; }
  /**
   * Resolves when the whole vault has been read. Before the first scan nothing is known, and
   * "nothing" must not be taken for "no matches"; a newer scan replaces the one being waited for.
   */
  async whenReady(): Promise<void> {
    if (!this.scanned) await this.firstScan;
    while (this.scanInFlight) await this.scanInFlight;
  }
  blocksForPath(path: string): Block[] {
    return this.isExcluded(path) ? [] : this.files.get(path)?.blocks ?? [];
  }

  /** The notes that are in the vault and could not be read. */
  get unreadable(): string[] { return [...this.failed].filter(path => !this.isExcluded(path)).sort(); }

  /** The folders that are left out. */
  get skipped(): string[] { return this.excluded(); }

  /** The returned array is replaced on updates, so readers see one snapshot. */
  get blocks(): Block[] {
    this.removeExcludedFiles();
    if (this.blocksDirty) this.rebuildBlocks();
    return this.flatBlocks;
  }

  async indexFile(file: TFile): Promise<void> {
    if (this.stopped) return;
    if (file.extension !== "md") { this.remove(file.path); return; }
    const path = file.path;
    const version = this.bumpPathVersion(path);
    if (this.isExcluded(path)) {
      this.files.delete(path);
      this.blocksDirty = true;
      return;
    }
    const mtime = file.stat.mtime;
    let source: string;
    try { source = await this.vault.cachedRead(file); }
    catch (error) {
      // Deleted or changed since it was asked for: its own event has dealt with it, or will.
      if (this.stopped || version !== this.pathVersions.get(path) || !this.fileIsCurrent(file, path, mtime)) return;
      console.warn(`Qualitative Query: could not read ${path}`, error);
      this.failed.add(path);
      // What it said before may not be what it says now.
      this.forget(path);
      return;
    }
    if (this.stopped || version !== this.pathVersions.get(path) || this.isExcluded(path) || !this.fileIsCurrent(file, path, mtime)) return;
    const blocks = parseMarkdown(path, source);
    prepareSearchBlocks(blocks);
    if (this.stopped || version !== this.pathVersions.get(path) || this.isExcluded(path) || !this.fileIsCurrent(file, path, mtime)) return;
    recognize(this.files.get(path)?.blocks ?? this.gone.get(path) ?? [], blocks);
    this.gone.delete(path);
    this.failed.delete(path);
    this.files.set(path, { path, mtime, blocks });
    this.blocksDirty = true;
  }

  /** Read again the notes that could not be read. */
  async retryUnreadable(): Promise<void> {
    const unread = new Set(this.unreadable);
    for (const file of this.vault.getMarkdownFiles()) if (unread.has(file.path)) await this.indexFile(file);
  }

  /** The note is not at this path now. `movedTo` is its new path, when it was renamed. */
  remove(path: string, movedTo = path): void {
    if (this.stopped) return;
    this.bumpPathVersion(path);
    this.failed.delete(path);
    this.forget(path, movedTo);
  }

  private forget(path: string, next = path): void {
    const known = this.files.get(path)?.blocks;
    if (known) { this.gone.delete(next); this.gone.set(next, known); }
    while (this.gone.size > MAX_GONE) this.gone.delete(this.gone.keys().next().value!);
    if (this.files.delete(path)) this.blocksDirty = true;
  }

  refreshExclusions(): void { this.removeExcludedFiles(); }

  initialScan(onProgress?: Progress): Promise<void> {
    if (this.stopped) return Promise.resolve();
    const token = ++this.scanToken;
    const work = this.scan(token, onProgress);
    const completion = work.finally(() => {
      if (this.scanInFlight === completion) this.scanInFlight = undefined;
    });
    this.scanInFlight = completion;
    return completion;
  }

  /** Pending storage reads may settle, but cannot add data or start another read. */
  dispose(): void {
    this.stopped = true;
    this.scanToken++;
    this.endFirstScan();
    this.files.clear(); this.gone.clear(); this.pathVersions.clear();
    this.flatBlocks = []; this.blocksDirty = false;
  }

  private async scan(token: number, onProgress?: Progress): Promise<void> {
    const files = this.vault.getMarkdownFiles().filter((file) => !this.isExcluded(file.path));
    const paths = new Set(files.map((file) => file.path));
    for (const path of [...this.files.keys()]) {
      if (!paths.has(path) || this.isExcluded(path)) {
        this.bumpPathVersion(path);
        this.files.delete(path);
      }
    }
    this.blocksDirty = true;
    for (let i = 0; i < files.length; i++) {
      if (token !== this.scanToken) return;
      await this.indexFile(files[i]);
      if (token !== this.scanToken) return;
      onProgress?.(i + 1, files.length);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }
    if (token !== this.scanToken) return;
    const current = new Set(this.vault.getMarkdownFiles().map((file) => file.path));
    for (const path of [...this.files.keys()]) {
      if (!current.has(path) || this.isExcluded(path)) {
        this.bumpPathVersion(path);
        this.files.delete(path);
      }
    }
    for (const path of this.failed) if (!current.has(path)) this.failed.delete(path);
    this.blocksDirty = true;
    this.endFirstScan();
  }

  private bumpPathVersion(path: string): number {
    const version = (this.pathVersions.get(path) ?? 0) + 1;
    this.pathVersions.set(path, version);
    return version;
  }

  private fileIsCurrent(file: TFile, path: string, mtime: number): boolean {
    if (file.path !== path || file.stat.mtime !== mtime) return false;
    const vault = this.vault as Vault & { getAbstractFileByPath?: (path: string) => unknown };
    if (!vault.getAbstractFileByPath) return true;
    const current = vault.getAbstractFileByPath(path) as Partial<TFile> | null;
    return current === file || (!!current && current.path === path && current.stat?.mtime === mtime);
  }

  private removeExcludedFiles(): void {
    const snapshot = JSON.stringify(this.excluded());
    if (snapshot === this.exclusionSnapshot) return;
    this.exclusionSnapshot = snapshot;
    let changed = false;
    for (const path of [...this.files.keys()]) {
      if (!this.isExcluded(path)) continue;
      this.bumpPathVersion(path);
      this.files.delete(path);
      changed = true;
    }
    if (changed) this.blocksDirty = true;
  }

  private rebuildBlocks(): void {
    this.flatBlocks = [];
    for (const file of this.files.values()) for (const block of file.blocks) this.flatBlocks.push(block);
    this.blocksDirty = false;
  }

  /** Whether a note is left out of search. */
  excludes(path: string): boolean { return this.isExcluded(path); }

  private isExcluded(path: string): boolean {
    return this.excluded().some((prefix) => {
      const normalized = prefix.trim().replace(/^\/+|\/+$/g, "");
      return normalized && (path === normalized || path.startsWith(`${normalized}/`));
    });
  }
}
