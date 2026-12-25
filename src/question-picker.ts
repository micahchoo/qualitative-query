import { FuzzySuggestModal, type App, type FuzzyMatch } from "obsidian";
import type { Question } from "./questions";

/** Choose one of the questions of the vault, or one that is tried now. */
export class QuestionPicker extends FuzzySuggestModal<Question> {
  constructor(app: App, private readonly questions: readonly Question[], which: string, private readonly chosen: (question: Question) => void) {
    super(app);
    this.setPlaceholder(`Choose the ${which} question`);
    this.emptyStateText = "No question found. To save one, use “Ask your vault”.";
  }
  getItems(): Question[] { return [...this.questions]; }
  getItemText({ words, file }: Question): string { return `${words.replace(/\s+/g, " ")} ${file?.path ?? ""}`; }
  onChooseItem(question: Question): void { this.chosen(question); }
  renderSuggestion({ item: { words, file } }: FuzzyMatch<Question>, el: HTMLElement): void {
    el.addClass("qq-pick");
    el.createDiv({ text: words });
    el.createDiv({ cls: "qq-status", text: file?.path ?? "You are trying this one. It is in no note yet." });
  }
}
