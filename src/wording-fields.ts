import { Setting } from "obsidian";
import type { Scopes } from "./scope";
import { AGAINST, lookingFor, OWN, PRESETS, readable, type Wording } from "./wording";

type Field = "include" | "exclude" | "folder" | "tag" | "period";

/** The fields for the rules and the place of a question, in the dialog and in the tab where a person tries words. */
export class WordingFields {
  private readonly areas = new Map<Field, HTMLTextAreaElement>();
  private readonly look: HTMLSelectElement;
  private readonly defaults: HTMLElement;
  private readonly found: HTMLElement;
  private readonly refine: HTMLDetailsElement;
  private readonly place: HTMLDetailsElement;

  constructor(el: HTMLElement, private readonly scopes: Pick<Scopes, "look">, private readonly wording: () => Wording, private readonly change: (change: Partial<Wording>) => void, /** Whether the words can be a sentence that a passage argues against. */ against = false) {
    let look: HTMLSelectElement | undefined;
    new Setting(el).setName("Look for").addDropdown(({ selectEl }) => {
      look = selectEl;
      selectEl.setAttribute("aria-label", "Look for");
      for (const [id, { name }] of Object.entries(PRESETS)) if (against || id !== AGAINST) selectEl.createEl("option", { text: name, attr: { value: id } });
      selectEl.addEventListener("change", () => { change(lookingFor(selectEl.value, wording())); this.describe(); });
    });
    this.look = look!;
    this.defaults = el.createEl("p");
    this.refine = el.createEl("details");
    this.refine.createEl("summary", { text: "Refine matches (optional)" });
    this.field(this.refine, "include", "Include when", "What must a passage explain or show? Leave blank to use the default.");
    this.field(this.refine, "exclude", "Exclude when", "What should be left out? Leave blank to use the default.");
    this.place = el.createEl("details");
    this.place.createEl("summary", { text: "Look only in some notes (optional)" });
    this.field(this.place, "folder", "Folder", "With the folders in it.", "Projects/Workshop");
    this.field(this.place, "tag", "Tag", "In the text or the properties of a note.", "#garden");
    this.field(this.place, "period", "Period", "The date in the name of a note, or in its property “date” or “created”.", "2025-03 to 2025-05");
    this.found = this.place.createEl("p", { attr: { role: "status" } });
    this.describe();
  }

  private field(el: HTMLElement, name: Field, title: string, help: string, example = ""): void {
    new Setting(el).setName(title).setDesc(help).addTextArea(({ inputEl }) => {
      inputEl.placeholder = example;
      inputEl.setAttribute("aria-label", title);
      if (example) inputEl.rows = 1;
      this.areas.set(name, inputEl);
      inputEl.addEventListener("input", () => { if (example) inputEl.rows = inputEl.value.split("\n").length; this.change({ [name]: inputEl.value }); if (example) this.count(); });
    });
  }

  /** Put another wording in the fields. */
  fill(): void {
    const wording = this.wording(), own = Array.from(this.look.options).find(({ value }) => value === OWN);
    if (wording.lookFor === OWN && !own) this.look.createEl("option", { text: "As in the saved question", attr: { value: OWN } });
    this.look.value = wording.lookFor;
    for (const [name, area] of this.areas) { area.value = wording[name]; if (name !== "include" && name !== "exclude") area.rows = Math.max(1, wording[name].split("\n").length); }
    if (wording.include || wording.exclude) this.refine.open = true;
    if (wording.folder || wording.tag || wording.period) this.place.open = true;
    this.describe();
  }

  private describe(): void {
    const wording = this.wording(), preset = PRESETS[wording.lookFor] as typeof PRESETS[string] | undefined;
    this.defaults.setText(preset ? `${preset.yes} Excludes: ${preset.no}` : wording.instructions || (wording.mode === "default" ? "Definitions first, then conditions and distinctions." : "No instructions."));
    this.count();
  }

  private count(): void {
    const scope = readable({ ...this.wording(), question: "?" })?.scope, look = scope && this.scopes.look(scope, true);
    this.found.setText(look ? [`${look.notes.size.toLocaleString()} of ${look.of.toLocaleString()} notes.`, look.undated.length && `${look.undated.length.toLocaleString()} left out: no date found.`, look.unclear.length && `${look.unclear.length.toLocaleString()} left out: the date cannot be read.`, ...look.remarks].filter(Boolean).join(" ") : "");
  }
}
