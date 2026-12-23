import type { Vault, TFile } from "obsidian";
import { parseMarkdown } from "./markdown";
import { prepareSearchBlocks } from "./search";
import type { IndexedFile, Block } from "./types";

type Progress = (done: number, total: number) => void;

/** A cooperative, path-versioned vault index. */
export class VaultIndex {
  private files = new Map<string, IndexedFile>();
  private flatBlocks: Block[] = [];
  private blocksDirty = true;
  private pathVersions = new Map<string, number>();
  /** Notes that are there and could not be read, so no answer can claim to cover them. */
  private readonly failed = new Set<string>();
  private scanToken = 0;
  private stopped = false;
  private scanInFlight?: Promise<void>;
  private exclusionSnapshot = "";

  constructor(private readonly vault: Vault, private readonly excluded: () => string[] = () => []) {}

  get ready(): boolean { return !this.scanInFlight; }
  whenReady(): Promise<void> { return this.scanInFlight ?? Promise.resolve(); }
  blocksForPath(path: string): Block[] {
    return this.isExcluded(path) ? [] : this.files.get(path)?.blocks ?? [];
  }

  /** A note that is in the vault and could not be read, or undefined. */
  get unreadable(): string | undefined { return [...this.failed].find(path => !this.isExcluded(path)); }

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
      this.failed.add(path);
      throw error;
    }
    if (this.stopped || version !== this.pathVersions.get(path) || this.isExcluded(path) || !this.fileIsCurrent(file, path, mtime)) return;
    const blocks = parseMarkdown(path, source);
    prepareSearchBlocks(blocks);
    if (this.stopped || version !== this.pathVersions.get(path) || this.isExcluded(path) || !this.fileIsCurrent(file, path, mtime)) return;
    this.failed.delete(path);
    this.files.set(path, { path, mtime, blocks });
    this.blocksDirty = true;
  }

  remove(path: string): void {
    if (this.stopped) return;
    this.bumpPathVersion(path);
    this.failed.delete(path);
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
    this.files.clear(); this.pathVersions.clear();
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
    let failure: Error | undefined;
    for (let i = 0; i < files.length; i++) {
      if (token !== this.scanToken) return;
      // The notes after it are still read, or they would be missing once this one is put right.
      try { await this.indexFile(files[i]); } catch (error) { failure ??= error instanceof Error ? error : new Error(String(error)); }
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
    if (failure && this.unreadable) throw failure;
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
