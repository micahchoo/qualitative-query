import { MarkdownView, Notice, type App, type Editor, type TFile } from "obsidian";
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
/** The editors of this note, each with its text. */
export const openEditors = (app: App, path: string): Array<{ editor: Editor; text: string }> => { const file = app.vault.getFileByPath(path); return file ? editorsOf(app, file).map(view => ({ editor: view.editor, text: view.getViewData() })) : []; };
const alike = (views: readonly MarkdownView[]): boolean => new Set(views.map(view => view.getViewData())).size < 2;

/**
 * Save these panes of one note in one step, when all of them have the same words. A person can type meanwhile, and a pane
 * that did not get the last letter yet, also one in Reading view, would write the note without it. Obsidian then took
 * that letter out of the pane where it was typed.
 */
async function saveAlike(panes: readonly MarkdownView[]): Promise<void> {
  for (let i = 0; i < ALIKE_TRIES && !alike(panes); i++) await pause(ALIKE_MS);
  await Promise.all(panes.map(view => view.save()));
}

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

/** Obsidian needs a moment to see what another program wrote. After this many tries in a row, something goes on writing. */
const SEEN_MS = 25, SEEN_TRIES = 20, WRITE_TRIES = 6;
const pause = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
const plain = (text: string): string => text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
/** Whether each open pane of this note has the text of the disk, so that nothing waits to be saved or merged. */
export const panesSay = (app: App, file: TFile, disk: string): boolean => panesOf(app, file).every(view => plain(view.getViewData()) === plain(disk));
/** Whether the file on the disk is the one that Obsidian read or wrote last. If it is not, a save of an editor writes over the lines of another program. */
async function isAsKnown(app: App, file: TFile): Promise<boolean> {
  const stat = await app.vault.adapter.stat(file.path);
  return stat !== null && stat.mtime === file.stat.mtime && stat.size === file.stat.size;
}
async function outsideSeen(app: App, file: TFile): Promise<void> {
  for (let i = 0; i < SEEN_TRIES && !await isAsKnown(app, file); i++) await pause(SEEN_MS);
}

/**
 * Change some stretches of a note that can be open, in one step that Undo takes back.
 *
 * An open editor saves its own text over what was written beside it, so there the words are typed. With the note in
 * more panes, one can hold letters that the others have not seen. When only one pane was changed and saved, Obsidian
 * merged the file into the other one, and those letters stood there twice. So all panes first get to the same words,
 * and from then on nothing waits: one is changed, the others are told, and all are saved in one step.
 *
 * Until 0.11.0 this did not look at the disk. A sync that wrote just before the save lost its line, because the
 * editor did not have it yet. So the editor first gets to the words of the disk, and the disk is read once more
 * directly before the save. If it says something else by then, the change goes out of the editor again, and all of this begins anew.
 *
 * `plan` gets the words as they are at that moment, and can be asked again. If it throws, nothing is written.
 */
export async function changeInNote(app: App, file: TFile, plan: (text: string) => Change[]): Promise<void> {
  for (let i = 0; i < WRITE_TRIES; i++) if (await changeOnce(app, file, plan)) return;
  throw new Error("Another program is writing in this note at this moment, so nothing was written. Try again.");
}

/** False when the note was written from outside meanwhile. Then nothing of the change is left in it. */
async function changeOnce(app: App, file: TFile, plan: (text: string) => Change[]): Promise<boolean> {
  await outsideSeen(app, file);
  const inFile = async () => { await app.vault.process(file, text => applied(text, plan(text))); return true; };
  for (let i = 0; i < ALIKE_TRIES && !alike(editorsOf(app, file)); i++) await pause(ALIKE_MS);
  const open = panesOf(app, file), same = alike(editorsOf(app, file)), ahead = async () => { const disk = plain(await app.vault.read(file)); return open.some(view => plain(view.getViewData()) !== disk); };
  if (same && open.length && await ahead()) {
    // A person typed since the last save, or Obsidian has not merged the file yet. Only the first may be saved.
    if (!await isAsKnown(app, file)) return false;
    await saveAlike(open);
    // Obsidian passes over what is written from outside while it saves. The file has those lines, and the editor follows it.
    if (await ahead()) return inFile();
  }
  const views = editorsOf(app, file), [typing] = views;
  if (!typing) return inFile();
  const { editor } = typing, before = editor.getValue(), disk = await app.vault.read(file);
  // Something was typed, closed or opened while this waited.
  if (typing.file !== file || editor.getValue() !== before || (same && plain(disk) !== plain(before))) return false;
  const changes = plan(before);
  if (!changes.length) return true;
  const put = (changes: readonly Change[]) => {
    const told = alike(editorsOf(app, file));
    editor.transaction({ changes: changes.map(({ from, to, text }) => ({ from: editor.offsetToPos(from), to: editor.offsetToPos(to), text })) });
    // Not when one of them still has words of its own: they would be gone.
    if (told && views.length > 1) app.workspace.trigger("quick-preview", file, editor.getValue());
  };
  put(changes);
  const after = editor.getValue(), known = await isAsKnown(app, file), now = await app.vault.read(file);
  // Another save of this editor can have been quicker. Then the change is on the disk already.
  if ((known && now === disk) || [after, editor.getValue()].some(text => plain(text) === plain(now))) { await saveAlike(views); return true; }
  if (typing.file === file) put(takenBack(changes, before, after, editor.getValue()));
  return false;
}

/** The changes that take `changes` out again. What a person typed since `after` stays. */
export function takenBack(changes: readonly Change[], before: string, after: string, now: string): Change[] {
  const [typed] = difference(after, now), by = now.length - after.length;
  let moved = 0;
  return changes.flatMap(({ from, to, text }) => {
    const start = from + moved, end = start + text.length, back = before.slice(from, to);
    moved += text.length - (to - from);
    if (!typed || end <= typed.from) return [{ from: start, to: end, text: back }];
    return start >= typed.to ? [{ from: start + by, to: end + by, text: back }] : [];
  });
}
