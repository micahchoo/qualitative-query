import { TFile, type App, type EventRef, type TAbstractFile } from "obsidian";
import { parseMarkdown } from "./markdown";
import type { NoteTexts } from "./note-texts";
import type { PrivateNotes } from "./private-notes";

/** One row of a list with words of a note. */
export interface Listed {
  /** The note itself. Its path can change while the list stands, and it is still the same note. */
  file?: TFile;
  /** Why its words are not shown. */
  secret?: string;
  /** The passage that the row shows. */
  block?: { text: string };
}
interface Note { why?: string; /** The last look at it. An older one that ends later says nothing. */ look?: Promise<void> }

/** Tell of each note that says something else now, and of each folder that moved. What is typed counts before it is saved. */
export function watchNotes({ vault, metadataCache, workspace }: App, changed: (at: TAbstractFile) => void): () => void {
  const tell = (at: TAbstractFile | null) => { if (at) changed(at); };
  const from: Array<[{ offref(ref: EventRef): void }, EventRef]> = [
    ...[vault.on("modify", tell), vault.on("create", tell), vault.on("delete", tell), vault.on("rename", tell)].map((ref): [typeof vault, EventRef] => [vault, ref]),
    [metadataCache, metadataCache.on("changed", tell)], [workspace, workspace.on("editor-change", (_editor, { file }) => tell(file))],
  ];
  return () => { for (const [source, ref] of from) source.offref(ref); };
}

export const GONE = "the note is not there now";
/** The search reads a note a moment after it changed. Till then it can bring a line of a private time that is over, and the line is gone with it. */
export const CHANGED = "the passage changed just now";

/**
 * The notes whose words stand in a list, and which of them are private at this moment.
 *
 * A list that waits for a choice stays as it is while notes change. The words of a private note must not: somebody
 * else can be looking at them. So each list is asked about directly before it is drawn (`ask`), and `went` is called
 * when a note in it becomes private after that. The text of an editor counts before it is saved. A note that went away
 * counts as private: another program can have given it another name, and nobody can tell what is in it now.
 */
export class ListedNotes {
  private readonly notes = new Map<TFile, Note>();
  private readonly end: () => void;

  constructor(private readonly app: App, private readonly privacy: Pick<PrivateNotes, "now">, private readonly texts: Pick<NoteTexts, "read">, private readonly went: () => void) {
    this.end = watchNotes(app, at => { this.changed(at); });
  }
  stop(): void { this.end(); this.notes.clear(); }

  /** The rows as they may be drawn now. Draw them before anything else can happen. */
  async ask<R extends Listed>(rows: readonly R[]): Promise<R[]> {
    const files = new Set(rows.flatMap(({ file }) => file ?? []));
    for (const file of files) this.look(file);
    // A note that changes meanwhile is looked at again, and that look counts.
    for (let looks; (looks = [...files].flatMap(file => this.notes.get(file)?.look ?? [])).length;) await Promise.all(looks);
    const now = new Map(await Promise.all([...new Set(rows.flatMap(({ file, block, secret }) => file && block && secret === undefined ? file : []))].map(async file => [file, await this.passages(file)] as const)));
    return this.hide(rows).map(row => row.secret === undefined && row.file && row.block && now.get(row.file)?.has(row.block.text) === false ? { ...row, secret: CHANGED } : row);
  }
  /** Undefined when nobody can read the note. */
  private async passages(file: TFile): Promise<Set<string> | undefined> { try { return new Set((await this.texts.read(file, true)).flatMap(text => parseMarkdown(file.path, text).map(block => block.text))); } catch { return undefined; } }
  /** The rows without the words of each note that is private by now. What is hidden stays so until there is a new list: its words can be those of the private time. */
  hide<R extends Listed>(rows: readonly R[]): R[] {
    return rows.map(row => { const why = row.file && row.secret === undefined ? this.notes.get(row.file)?.why : undefined; return why === undefined ? row : { ...row, secret: why }; });
  }

  private changed(at: TAbstractFile): void {
    // The note itself, a new one that a sync wrote in its place, or a folder around it.
    for (const file of this.notes.keys()) if (file === at || file.path === at.path || file.path.startsWith(`${at.path}/`)) this.look(file, true);
  }
  private look(file: TFile, tell = false): void {
    const note = this.notes.get(file) ?? {}, there = this.app.vault.getAbstractFileByPath(file.path);
    this.notes.set(file, note);
    const look = (there instanceof TFile ? this.privacy.now(there) : Promise.resolve(GONE)).then(why => {
      if (note.look !== look) return;
      note.look = undefined; note.why = why;
      if (tell && why !== undefined) this.went();
    });
    note.look = look;
  }
}
