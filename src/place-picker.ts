import { FuzzySuggestModal, TFolder, getAllTags, type App, type FuzzyMatch, type TAbstractFile } from "obsidian";
import { nameOfPlace, type Place } from "./untouched";

const kind = (place: Place): string => "note" in place ? "Note" : "tag" in place ? "Tag" : "Folder";

/** Choose a note, a folder or a tag. The folders come first, because most people have fewer of them. */
export class PlacePicker extends FuzzySuggestModal<Place> {
  constructor(app: App, private readonly places: readonly Place[], private readonly chosen: (place: Place) => void) {
    super(app);
    this.setPlaceholder("Choose a folder, a tag or a note");
    this.emptyStateText = "Nothing with this name has notes that questions search.";
  }
  getItems(): Place[] { return [...this.places]; }
  getItemText(place: Place): string { return nameOfPlace(place); }
  onChooseItem(place: Place): void { this.chosen(place); }
  renderSuggestion({ item }: FuzzyMatch<Place>, el: HTMLElement): void {
    el.addClass("qq-pick");
    el.createDiv({ text: nameOfPlace(item) });
    el.createDiv({ cls: "qq-status", text: kind(item) });
  }
}

/** All that can be chosen. `searched`: whether questions look in this note. */
export function placesOf(app: App, searched: (path: string) => boolean): Place[] {
  const notes = app.vault.getMarkdownFiles().filter(({ path }) => searched(path)), folders = new Set<string>(), tags = new Map<string, string>();
  for (const file of notes) {
    for (let at: TAbstractFile | null = file.parent; at instanceof TFolder && at.path !== "/" && !folders.has(at.path); at = at.parent) folders.add(at.path);
    const cache = app.metadataCache.getFileCache(file);
    for (const tag of cache ? getAllTags(cache) ?? [] : []) { const name = tag.replace(/^#/, ""); if (!tags.has(name.toLowerCase())) tags.set(name.toLowerCase(), name); }
  }
  const byName = (a: string, b: string) => a.localeCompare(b);
  return [{ folder: "" }, ...[...folders].sort(byName).map(folder => ({ folder })), ...[...tags.values()].sort(byName).map(tag => ({ tag })), ...notes.map(({ path }) => path).sort(byName).map(note => ({ note }))];
}
