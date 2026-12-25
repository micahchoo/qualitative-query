import { MarkdownView, type App, type TFile } from "obsidian";

/** Obsidian saves about two seconds after typing. Words older than this are saved, or an open view still holds them. */
const SAVED_MS = 5_000;

/**
 * A note as it is now, with what was typed and is not saved yet. Until Obsidian saves, the saved note still holds
 * words that a person deleted.
 */
export class NoteTexts {
  /** What the editors last held, by path, until the saved note says the same. */
  private readonly typing = new Map<string, { text: string; at: number }>();

  constructor(private readonly app: App) {}

  typed(path: string, text: string): void { this.typing.set(path, { text: plain(text), at: performance.now() }); }

  /** An editor tells what is typed only while the plugin listens. What was typed before that stands in the open views. */
  takeOpen(): void {
    for (const { view } of this.app.workspace.getLeavesOfType("markdown")) if (view instanceof MarkdownView && view.file) {
      this.typed(view.file.path, view.getViewData());
      // Most of these are saved, and nobody typed in them. Such a text must not stand beside the next one that a sync writes.
      void this.read(view.file).catch(() => undefined);
    }
  }

  /** What an editor held last and Obsidian had not saved then. */
  unsaved(path: string): string | undefined { return this.typing.get(path)?.text; }

  /** The saved text, and the typed text when it differs. `now` reads the disk: a sync can have written what Obsidian has not noticed yet. */
  async read(file: TFile, now = false): Promise<string[]> {
    const saved = await (now ? this.app.vault.read(file) : this.app.vault.cachedRead(file)), typed = this.typing.get(file.path);
    if (!typed) return [saved];
    if (typed.text === plain(saved) || (performance.now() - typed.at > SAVED_MS && !this.open(file, typed.text))) { this.typing.delete(file.path); return [saved]; }
    return [saved, typed.text];
  }

  /** The note was written. */
  async saved(file: TFile): Promise<void> { if (this.typing.has(file.path)) await this.read(file); }

  private open(file: TFile, text: string): boolean {
    return this.app.workspace.getLeavesOfType("markdown").some(({ view }) => view instanceof MarkdownView && view.file === file && plain(view.getViewData()) === text);
  }
}
const plain = (text: string): string => text.replace(/\r\n?/g, "\n");
