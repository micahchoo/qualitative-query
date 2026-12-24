import { MarkdownView, type App, type TFile } from "obsidian";

/** Obsidian shows what is typed in one pane in the others some 10 ms later. */
const ALIKE_MS = 5, ALIKE_TRIES = 20;

const panesOf = (app: App, file: TFile): MarkdownView[] => {
  const active = app.workspace.getActiveViewOfType(MarkdownView), views = app.workspace.getLeavesOfType("markdown").flatMap(({ view }) => view instanceof MarkdownView && view.file === file ? [view] : []);
  // First the one that the person types in: there Undo takes the change back.
  return views.sort((a, b) => Number(b === active) - Number(a === active));
};
const editorsOf = (app: App, file: TFile): MarkdownView[] => panesOf(app, file).filter(view => view.getMode() === "source");
const alike = (views: MarkdownView[]): boolean => new Set(views.map(view => view.getViewData())).size < 2;

/**
 * Put one stretch of words in a note that can be open.
 *
 * An open editor saves its own text over what was written beside it, so there the words are typed. With the note in
 * more panes, one can hold letters that the others have not seen. When only one pane was changed and saved, Obsidian
 * merged the file into the other one, and those letters stood there twice. So all panes first get to the same words,
 * and from then on nothing waits: one is changed, the others are told, and all are saved in one step.
 */
export async function insertInNote(app: App, file: TFile, update: (text: string) => string): Promise<void> {
  if (!editorsOf(app, file).length) {
    for (const view of panesOf(app, file)) await view.save();
    await app.vault.process(file, update);
    return;
  }
  for (let i = 0; i < ALIKE_TRIES && !alike(editorsOf(app, file)); i++) await new Promise(resolve => window.setTimeout(resolve, ALIKE_MS));
  const views = editorsOf(app, file), [typing] = views;
  // Closed while this waited.
  if (!typing) return insertInNote(app, file, update);
  const same = alike(views), { editor } = typing, before = editor.getValue(), after = update(before);
  let at = 0;
  while (at < before.length && before[at] === after[at]) at++;
  if (after !== before) editor.replaceRange(after.slice(at, at + after.length - before.length), editor.offsetToPos(at));
  // Not when one of them still has words of its own: they would be gone.
  if (same && views.length > 1) app.workspace.trigger("quick-preview", file, editor.getValue());
  await Promise.all(views.map(view => view.save()));
}
