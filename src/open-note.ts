import { MarkdownView, Notice, type App, type TFile } from "obsidian";
import { onePress } from "./one-press";
import { applied, type Change } from "./saved-note";

/** Obsidian shows what is typed in one pane in the others some 10 ms later. */
const ALIKE_MS = 5, ALIKE_TRIES = 20;

const panesOf = (app: App, file: TFile): MarkdownView[] => {
  const active = app.workspace.getActiveViewOfType(MarkdownView), views = app.workspace.getLeavesOfType("markdown").flatMap(({ view }) => view instanceof MarkdownView && view.file === file ? [view] : []);
  // First the one that the person types in: there Undo takes the change back.
  return views.sort((a, b) => Number(b === active) - Number(a === active));
};
const editorsOf = (app: App, file: TFile): MarkdownView[] => panesOf(app, file).filter(view => view.getMode() === "source");
const alike = (views: MarkdownView[]): boolean => new Set(views.map(view => view.getViewData())).size < 2;

const EDITABLE = "input, textarea, [contenteditable=true]";
/**
 * Did a person type in a field or a note since this began? Ask it, then stop it.
 * A cursor that stands in another field or note than `at` counts too: the next letter can be a moment away.
 */
export function watchTyping(at: HTMLElement): { typed(): boolean; stop(): void } {
  const all = [...new Set([at.ownerDocument.defaultView ?? window, window])];
  let typed = false;
  const heard = ({ type, target }: Event) => { typed ||= type === "input" || Boolean((target as Element | null)?.closest?.(EDITABLE)); };
  for (const win of all) for (const type of ["keydown", "input", "compositionstart"]) win.addEventListener(type, heard, true);
  const elsewhere = () => all.some(win => { const field = win.document.hasFocus() && win.document.activeElement?.closest(EDITABLE); return Boolean(field) && !(field as Element).contains(at); });
  return { typed: () => typed || elsewhere(), stop: () => { for (const win of all) for (const type of ["keydown", "input", "compositionstart"]) win.removeEventListener(type, heard, true); } };
}

/** A message with a button that opens the note. */
export function offerNote(words: string, open: () => void): void {
  const text = createFragment();
  text.append(words);
  const button = text.appendChild(createEl("button", { text: "Open it", attr: { type: "button" } })), notice = new Notice(text, 15_000);
  onePress(button);
  button.addEventListener("click", () => { notice.hide(); open(); });
}

/** In Reading view, in a tab of its own, in front. */
export const openInFront = (app: App, file: TFile): Promise<void> => app.workspace.getLeaf("tab").openFile(file, { state: { mode: "preview" } });

/** The one stretch in which two texts differ. */
export function difference(before: string, after: string): Change[] {
  let from = 0, end = 0;
  const most = Math.min(before.length, after.length);
  while (from < most && before[from] === after[from]) from++;
  while (end < most - from && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return before === after ? [] : [{ from, to: before.length - end, text: after.slice(from, after.length - end) }];
}

/** Put one stretch of words in a note that can be open. */
export const insertInNote = (app: App, file: TFile, update: (text: string) => string): Promise<void> => changeInNote(app, file, text => difference(text, update(text)));

/**
 * Change some stretches of a note that can be open, in one step that Undo takes back.
 *
 * An open editor saves its own text over what was written beside it, so there the words are typed. With the note in
 * more panes, one can hold letters that the others have not seen. When only one pane was changed and saved, Obsidian
 * merged the file into the other one, and those letters stood there twice. So all panes first get to the same words,
 * and from then on nothing waits: one is changed, the others are told, and all are saved in one step.
 *
 * `plan` gets the words as they are at that moment. If it throws, nothing is written.
 */
export async function changeInNote(app: App, file: TFile, plan: (text: string) => Change[]): Promise<void> {
  if (!editorsOf(app, file).length) {
    for (const view of panesOf(app, file)) await view.save();
    await app.vault.process(file, text => applied(text, plan(text)));
    return;
  }
  for (let i = 0; i < ALIKE_TRIES && !alike(editorsOf(app, file)); i++) await new Promise(resolve => window.setTimeout(resolve, ALIKE_MS));
  const views = editorsOf(app, file), [typing] = views;
  // Closed while this waited.
  if (!typing) return changeInNote(app, file, plan);
  const same = alike(views), { editor } = typing, changes = plan(editor.getValue());
  if (changes.length) editor.transaction({ changes: changes.map(({ from, to, text }) => ({ from: editor.offsetToPos(from), to: editor.offsetToPos(to), text })) });
  // Not when one of them still has words of its own: they would be gone.
  if (same && views.length > 1) app.workspace.trigger("quick-preview", file, editor.getValue());
  await Promise.all(views.map(view => view.save()));
}
