import { Notice, PluginSettingTab, Setting, type App, type ButtonComponent, type SettingDefinitionItem, type SettingDefinitionRender } from "obsidian";
import { MAX_CANDIDATES } from "./limits";
import type QualitativeQueryPlugin from "./main";
import { onePress } from "./one-press";

export interface Settings { apiKey: string; model: string; queryFolder: string; candidateLimit: number; passagesPerRequest: number; resultLimit: number; threshold: number; excludedFolders: string; }
export const MAX_PASSAGES_PER_REQUEST = 50;
export const DEFAULT_SETTINGS: Settings = { apiKey: "", model: "jev-1.13.0", queryFolder: "Queries", candidateLimit: 1000, passagesPerRequest: 10, resultLimit: 8, threshold: 0.45, excludedFolders: "" };

/** Whitelist retained settings; discard retired provider, endpoint and model paths. */
export function normalizeSettings(value: unknown): Settings {
  const data = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const result = { ...DEFAULT_SETTINGS };
  for (const key of ["queryFolder", "excludedFolders"] as const) if (typeof data[key] === "string") result[key] = data[key];
  if (typeof data.model === "string" && /^jev-[a-zA-Z0-9.-]+$/.test(data.model)) result.model = data.model;
  const ceiling: Record<string, number> = { candidateLimit: MAX_CANDIDATES, passagesPerRequest: MAX_PASSAGES_PER_REQUEST, resultLimit: 100 };
  for (const key of ["candidateLimit", "passagesPerRequest", "resultLimit", "threshold"] as const) {
    const value = data[key];
    if (typeof value === "number" && Number.isFinite(value)) result[key] = key === "threshold" ? Math.min(1, Math.max(0, value)) : Math.min(ceiling[key], Math.max(1, Math.floor(value)));
  }
  return result;
}

/** The listeners go with the button. */
const once = (button: ButtonComponent): ButtonComponent => { onePress(button.buttonEl); return button; };

export class SettingsTab extends PluginSettingTab {
  /** Fields with typing in them that is not finished, and what to do with it then. */
  private readonly typing = new Map<HTMLInputElement, () => Promise<void>>();
  constructor(app: App, private readonly plugin: QualitativeQueryPlugin) { super(app, plugin); }

  /**
   * A text field that counts when the reader leaves it, presses Enter, or closes the settings.
   * Letter by letter, a half-typed folder, key or model would reach open questions, and text could leave under it.
   */
  private field(setting: Setting, value: string, change: (value: string) => Partial<Settings>, secret = false): void {
    setting.addText(text => {
      text.setValue(value);
      if (secret) { text.setPlaceholder("ts_"); text.inputEl.type = "password"; }
      const finish = async () => {
        this.typing.delete(text.inputEl);
        await this.plugin.changeSettings(change(text.getValue()));
      };
      text.onChange(() => { this.typing.set(text.inputEl, finish); });
      text.inputEl.addEventListener("change", () => { void this.typing.get(text.inputEl)?.(); });
    });
  }
  private finishTyping(): void { for (const finish of [...this.typing.values()]) void finish(); }
  hide(): void { this.finishTyping(); super.hide(); }
  getSettingDefinitions(): SettingDefinitionItem[] { return this.definitions(); }
  private definitions(): Array<Omit<SettingDefinitionRender, "render"> & { render: (setting: Setting) => void }> {
    return [
      { name: "Jev API key", desc: "Jev selects passages that answer your question. Sends your question, shortlisted passages, and chosen context notes to TypeSafe. API charges may apply. Each question first shows what it would send. Nothing is sent until you press Check. A note with #private in it is never sent. Without a key, search stays local. The key uses Obsidian secret storage.", render: setting => { this.field(setting, this.plugin.settings.apiKey, value => ({ apiKey: value.trim() }), true); } },
      { name: "Jev model", desc: "Model used to score passages. Keep the default unless TypeSafe recommends another.", render: setting => { this.field(setting, this.plugin.settings.model, value => ({ model: /^jev-[a-zA-Z0-9.-]+$/.test(value.trim()) ? value.trim() : DEFAULT_SETTINGS.model })); } },
      { name: "Search by meaning", desc: "Optional local model finds related wording alongside keyword matches. " + this.plugin.embeddingStatus(), render: setting => { setting.addButton(button => once(button).setButtonText("Download search model").onClick(async () => { button.setDisabled(true); try { await this.plugin.restoreEmbeddings(); new Notice("Search model downloaded. Open a question to use it."); } catch (error) { new Notice(error instanceof Error ? error.message : String(error)); } finally { button.setDisabled(false); this.renderSettings(); } })); } },
      { name: "Restart local search", desc: "Reloads the downloaded model after a search failure. Does not download files.", render: setting => { setting.addButton(button => once(button).setButtonText("Restart local search").onClick(() => { this.plugin.restartLocalSearch(); this.renderSettings(); })); } },
      { name: "Questions folder", desc: "Where saved questions live. Local matches update when you open them or edit source notes.", render: setting => { this.field(setting, this.plugin.settings.queryFolder, value => ({ queryFolder: value.trim() || DEFAULT_SETTINGS.queryFolder })); } },
      { name: "Passages to check", desc: "Maximum passages shortlisted for each question, up to 1,000. Jev checks as many of these as you choose at each question. More passages take longer and can cost more.", render: setting => { this.field(setting, String(this.plugin.settings.candidateLimit), value => { const parsed = Number(value); return { candidateLimit: Math.min(MAX_CANDIDATES, Math.max(1, Number.isFinite(parsed) ? Math.floor(parsed) : DEFAULT_SETTINGS.candidateLimit)) }; }); } },
      { name: "Passages per request", desc: `How many passages travel to Jev in one request, up to ${MAX_PASSAGES_PER_REQUEST}. Fewer requests finish a question sooner and re-send the question and context notes fewer times. Set 1 to check every passage on its own.`, render: setting => { this.field(setting, String(this.plugin.settings.passagesPerRequest), value => { const parsed = Number(value); return { passagesPerRequest: Math.min(MAX_PASSAGES_PER_REQUEST, Math.max(1, Number.isFinite(parsed) ? Math.floor(parsed) : DEFAULT_SETTINGS.passagesPerRequest)) }; }); } },
      { name: "Passages to show", desc: "Maximum results when the saved question does not specify a limit.", render: setting => { this.field(setting, String(this.plugin.settings.resultLimit), value => { const parsed = Number(value); return { resultLimit: Math.min(100, Math.max(1, Number.isFinite(parsed) ? parsed : DEFAULT_SETTINGS.resultLimit)) }; }); } },
      { name: "Minimum Jev score", desc: "From 0 to 1. Raise it for fewer matches or lower it for more. A score is not a probability of correctness. Saved questions can override this. Local matches do not use this cutoff.", render: setting => { this.field(setting, String(this.plugin.settings.threshold), value => { const parsed = Number(value); return { threshold: Math.min(1, Math.max(0, Number.isFinite(parsed) ? parsed : DEFAULT_SETTINGS.threshold)) }; }); } },
      { name: "Answers that you marked as read", desc: "Kept on this device only, and not in your notes. Not your words, and not the names of notes or questions: only dates, and numbers from which no words can be read.", render: setting => {
        const size = setting.descEl?.createDiv();
        const count = () => { void this.plugin.marks.size().then(({ questions, bytes }) => size?.setText(questions ? `Now: ${questions.toLocaleString()} question${questions === 1 ? "" : "s"}, ${Math.ceil(bytes / 1000).toLocaleString()} KB.` : "Now: none."), () => size?.setText("The storage of this device cannot be read now.")); };
        count();
        setting.addButton(button => once(button).setButtonText("Forget all").onClick(async () => { button.setDisabled(true); try { await this.plugin.forgetMarks(); } catch (error) { new Notice(`Nothing was forgotten. ${error instanceof Error ? error.message : String(error)}`); } finally { button.setDisabled(false); count(); } }));
      } },
      { name: "Skip folders", desc: "Folder paths separated by commas. Questions, saved selections, and the vault settings folder are always skipped. To look in one folder for one question, write folder: and its name in the block of that question. To keep a note from Jev and still find it here, write #private in it instead.", render: setting => { this.field(setting, this.plugin.settings.excludedFolders, value => ({ excludedFolders: value })); } },
    ];
  }
  // Obsidian 1.11–1.12 requires display(); newer versions can search these same definitions.
  display(): void { this.renderSettings(); }
  private renderSettings(): void {
    this.finishTyping();
    const { containerEl } = this; containerEl.empty();
    containerEl.createEl("p", { text: "Ask your vault a question. Connect the passages that answer it." });
    for (const definition of this.definitions()) {
      const setting = new Setting(containerEl).setName(definition.name).setDesc(definition.desc ?? "");
      definition.render(setting);
    }
  }
}
