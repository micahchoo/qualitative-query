import { describe, expect, it } from "vitest";
import { VaultIndex } from "../src/indexer";

type FakeFile = { path: string; extension: string; stat: { mtime: number } };

const file = (path: string, mtime: number): FakeFile => ({ path, extension: "md", stat: { mtime } });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function vaultFor(files: FakeFile[], read: (file: FakeFile) => Promise<string> | string) {
  return {
    getMarkdownFiles: () => files,
    cachedRead: read,
    getAbstractFileByPath: (path: string) => files.find((item) => item.path === path) ?? null,
  } as any;
}

describe("vault index", () => {
  it("is not ready before the vault was read, and a wait ends only after the newest scan", async () => {
    const notes: FakeFile[] = [], first = deferred<string>();
    const index = new VaultIndex(vaultFor(notes, note => note.path === "slow.md" ? first.promise : "Words."));
    let ready = false;
    const waiting = index.whenReady().then(() => { ready = true; });
    await new Promise(resolve => setTimeout(resolve, 5));
    expect([index.ready, ready]).toEqual([false, false]);
    notes.push(file("slow.md", 1), file("b.md", 1));
    const superseded = index.initialScan(); void index.whenReady();
    const newest = index.initialScan();
    first.resolve("Slow."); await superseded; await waiting; await newest;
    expect(index.blocks.map(block => block.path).sort()).toEqual(["b.md", "slow.md"]);
  });

  it("does not answer from what an unreadable note said before", async () => {
    const note = file("a.md", 1); let locked = false;
    const index = new VaultIndex(vaultFor([note], () => { if (locked) throw new Error("EACCES"); return "Old words."; }));
    await index.initialScan(); expect(index.blocks).toHaveLength(1);
    locked = true; await index.indexFile(note as any);
    expect(index.blocks).toEqual([]);
  });

  it("does not let a deleted file's pending read reappear", async () => {
    const pending = deferred<string>();
    const note = file("a.md", 1);
    const index = new VaultIndex(vaultFor([note], () => pending.promise));
    const indexing = index.indexFile(note as any);
    index.remove("a.md");
    pending.resolve("conflict definition");
    await indexing;
    expect(index.blocks).toEqual([]);
  });

  it.each(["while it is read", "before it is read"])("does not call a note unreadable when it was deleted %s", async when => {
    const note = file("a.md", 1), files = [note];
    let index!: VaultIndex;
    const gone = () => { files.length = 0; index.remove("a.md"); };
    index = new VaultIndex(vaultFor(files, async () => { if (when === "while it is read") gone(); throw new Error("ENOENT"); }));
    if (when === "before it is read") gone();
    await index.indexFile(note as any);
    expect(index.unreadable).toEqual([]);
    expect(index.blocks).toEqual([]);
  });

  it("reports a note it cannot read until that note is read or deleted, and no longer", async () => {
    const a = file("a.md", 1), b = file("b.md", 1), locked = new Set(["a.md", "b.md"]);
    const index = new VaultIndex(vaultFor([a, b], async current => { if (locked.has(current.path)) throw new Error("EACCES"); return "words"; }));
    await index.indexFile(a as any); await index.indexFile(b as any);
    expect(index.unreadable).toEqual(["a.md", "b.md"]);
    index.remove("a.md");
    expect(index.unreadable).toEqual(["b.md"]);
    locked.clear();
    await index.retryUnreadable();
    expect(index.unreadable).toEqual([]);
  });

  it("reads the notes after one it cannot read, and still says so", async () => {
    const files = [file("a.md", 1), file("b.md", 1)];
    const index = new VaultIndex(vaultFor(files, async current => { if (current.path === "a.md") throw new Error("EACCES"); return "words"; }));
    await index.initialScan();
    expect(index.unreadable).toEqual(["a.md"]);
    expect(index.blocks.map(block => block.path)).toEqual(["b.md"]);
  });

  it("keeps the newer read when an older read resolves later", async () => {
    const oldRead = deferred<string>();
    const oldFile = file("a.md", 1);
    const files = [oldFile];
    const vault = vaultFor(files, (current) => current.stat.mtime === 1 ? oldRead.promise : "new conflict definition");
    const index = new VaultIndex(vault);
    const first = index.indexFile(oldFile as any);
    const newFile = file("a.md", 2);
    files[0] = newFile;
    const second = index.indexFile(newFile as any);
    await second;
    oldRead.resolve("old passage");
    await first;
    expect(index.blocks[0].text).toContain("new conflict");
  });

  it("removes already indexed files when exclusions change", async () => {
    let excluded: string[] = [];
    const note = file("Queries/a.md", 1);
    const index = new VaultIndex(vaultFor([note], () => "conflict definition"), () => excluded);
    await index.indexFile(note as any);
    expect(index.blocks).toHaveLength(1);
    excluded = ["Queries"];
    expect(index.blocks).toEqual([]);
  });

  it("yields between files during an initial scan", async () => {
    const files = [file("a.md", 1), file("b.md", 1)];
    let reads = 0;
    const index = new VaultIndex(vaultFor(files, () => { reads++; return "conflict definition"; }));
    const scan = index.initialScan();
    expect(index.ready).toBe(false);
    await scan;
    expect(reads).toBe(2);
    expect(index.ready).toBe(true);
    expect(index.blocks).toHaveLength(2);
  });
});

it("stops a scan and ignores its pending read after disposal", async () => {
  const pending = deferred<string>();
  let reads = 0;
  const notes = [file("a.md", 1), file("b.md", 1)];
  const index = new VaultIndex(vaultFor(notes, () => { reads++; return pending.promise; }));
  const scan = index.initialScan();
  index.dispose(); pending.resolve("Late passage"); await scan; await index.whenReady();
  await index.initialScan(); await index.indexFile(notes[1] as any);
  expect(reads).toBe(1); expect(index.blocks).toEqual([]); expect(index.ready).toBe(true);
});
it("clears indexed passages and rejects stale individual commits on disposal", async () => {
  const pending = deferred<string>();
  const notes = [file("a.md", 1), file("b.md", 1)];
  const index = new VaultIndex(vaultFor(notes, note => note.path === "a.md" ? "Existing" : pending.promise));
  await index.indexFile(notes[0] as any);
  const indexing = index.indexFile(notes[1] as any);
  index.dispose(); pending.resolve("Late"); await indexing;
  expect(index.blocks).toEqual([]); expect(index.blocksForPath("a.md")).toEqual([]);
});

it("does not repeat a full exclusion census for each reader of the same corpus", async () => {
  const notes = Array.from({ length: 100 }, (_, i) => file(`${i}.md`, 1));
  let exclusionReads = 0;
  const index = new VaultIndex(vaultFor(notes, () => "Passage"), () => { exclusionReads++; return []; });
  for (const note of notes) await index.indexFile(note as any);
  const first = index.blocks;
  exclusionReads = 0;
  for (let i = 0; i < 50; i++) expect(index.blocks).toBe(first);
  expect(exclusionReads).toBe(50);
});

it("refuses a renamed non-Markdown file when a delayed index callback arrives", async () => {
  const note = file("source.md", 1);
  const index = new VaultIndex(vaultFor([note], () => "A source passage."));
  await index.indexFile(note as any);
  const oldPath = note.path;
  note.path = "source.txt"; note.extension = "txt";
  index.remove(oldPath);
  await index.indexFile(note as any);
  expect(index.blocks).toEqual([]);
});

it("reads a corpus containing more source passages than the JS argument limit", async () => {
  const note = file("large.md", 1);
  const source = Array(150_000).fill("Passage.").join("\n\n");
  const index = new VaultIndex(vaultFor([note], () => source));
  await index.indexFile(note as any);
  expect(index.blocks).toHaveLength(150_000);
  expect(index.blocks.at(-1)?.lineStart).toBe(299_999);
  index.dispose();
});

it.each(["is written again", "is deleted and written again", "is renamed", "could not be read for a time"])("knows an edited passage again when its note %s", async how => {
  const note = file("a.md", 1), files = [note]; let text = "Teh state.\n\nMore.", locked = false;
  const index = new VaultIndex(vaultFor(files, () => { if (locked) throw new Error("EACCES"); return text; }));
  await index.initialScan(); text = "The state.\n\nMore."; note.stat.mtime = 2;
  if (how === "is deleted and written again") index.remove("a.md");
  if (how === "is renamed") { note.path = "b.md"; index.remove("a.md", "b.md"); }
  if (how === "could not be read for a time") { locked = true; await index.indexFile(note as any); locked = false; }
  await index.indexFile(note as any);
  expect(index.blocks.map(({ text, before }) => [text, before?.map(({ text }) => text)])).toEqual([["The state.", ["Teh state."]], ["More.", undefined]]);
});
