import { Modal, Notice, Setting, type App } from "obsidian";
import { createUniqueNote } from "./notes";
import { onePress } from "./one-press";
import type { Scopes } from "./scope";
import { stateOf, type ClosedTries, type TriesState } from "./tries";
import { isBlank, newWording, noteOf, type Wording } from "./wording";
import { WordingFields } from "./wording-fields";

/** The way from the dialog to the tab where a person tries words. */
export interface TryDoor {
  openTry(state: TriesState): Promise<void>;
  /** Words that a person typed and did not save are gone from the screen. */
  closedTry(closed: ClosedTries): void;
}

export class QueryBuilder extends Modal {
  private wording = newWording();
  /** The words went somewhere: in a note or in a tab. */
  private kept = false;
  private letGo?: () => void;

  constructor(app: App, private readonly folder: string, private readonly scopes: Pick<Scopes, "look">, private readonly door: TryDoor) { super(app); }

  onOpen(): void {
    const el = this.contentEl, change = (change: Partial<Wording>) => { this.wording = { ...this.wording, ...change }; };
    this.letGo = onePress(this.containerEl);
    el.empty();
    el.addClass("qq-ask");
    el.createEl("h2", { text: "Ask your vault" });
    el.createEl("p", { text: "Find passages that answer your question. Save them in a note to connect their sources." });
    new Setting(el).setName("Question").addTextArea(area => area.setPlaceholder("How does solitude differ from loneliness?").onChange(question => change({ question })).inputEl.setAttribute("aria-label", "Question"));
    new WordingFields(el, this.scopes, () => this.wording, change);
    el.createEl("p", { text: "Saves your question and finds up to 6 passages. Results update as your notes change. With a Jev key, the question first shows how much text would go to TypeSafe, and you decide." });
    el.createEl("p", { text: "Not sure of the words? Try it first: the passages come while you type, and nothing is saved." });
    new Setting(el).addButton(button => button.setButtonText("Try it first").onClick(() => { this.kept = true; this.close(); void this.door.openTry(stateOf(this.wording)); }))
      .addButton(button => button.setButtonText("Save question and search").setCta().onClick(async () => {
        button.setDisabled(true);
        try {
          const { question } = this.wording, file = await createUniqueNote(this.app, this.folder, question, noteOf(this.wording));
          this.kept = true; this.close();
          await this.app.workspace.getLeaf(false).openFile(file, { state: { mode: "preview" } });
        } catch (error) { new Notice(error instanceof Error ? error.message : String(error)); button.setDisabled(false); }
      }));
  }

  onClose(): void {
    this.letGo?.();
    this.contentEl.empty();
    if (!this.kept && !isBlank(this.wording)) this.door.closedTry({ state: stateOf(this.wording), words: [this.wording], changed: [] });
  }
}
