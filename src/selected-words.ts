import { TFile, type App, type Editor } from "obsidian";
import { pieceWithoutComments } from "./comments";
import type { NoteTexts } from "./note-texts";

/**
 * From which notes the words come that a person selected in Reading view.
 *
 * A page shows more than its own note: an embed, an embed in that one, the passages of a question, and what another
 * plugin draws. So the page says for each piece in which note it should stand, and then that note must really have it.
 * What no note is known to have counts as words from nowhere, and those do not go to Jev. That is so for each sign of
 * what would be sent: an emoji or an arrow can say as much as a word. Only white space needs no note. A private note on
 * the way counts too, also when the words stand in a public one that it shows.
 */
export interface Piece { text: string; /** What the piece stands in, from the page inwards: an embed, or a passage of ours. */ holders: HTMLElement[]; /** Drawn by something that takes words from other notes and does not say which. */ foreign: boolean; /** The note that a link names. */ link?: string; /** Obsidian wrote it: the number of a footnote. The notes around it count, and none of them has it. */ drawn?: true }

/** Marks an element that shows words of this note. */
export const SHOWS_NOTE = "data-qq-note";
const HOLDER = `.internal-embed, [${SHOWS_NOTE}]`;
/** A code block that a plugin draws, such as a list of Dataview or the results of a search, and the backlinks below a note. */
const FOREIGN = '[class*="block-language-"]:not(.block-language-qualitative-query), .embedded-backlinks, .dataview';
/** Obsidian writes the number of a footnote. The note has its name. */
const NUMBER = ".footnote-link, .footnote-ref, .footnote-backref";

/** What is selected in an editor, without the comments of the note: nobody sees those on its page, and the words can go to Jev. */
export function selectionOf(editor: Pick<Editor, "getSelection" | "getValue" | "getCursor" | "posToOffset">): string {
  const selected = editor.getSelection(), text = editor.getValue(), from = editor.posToOffset(editor.getCursor("from")), to = editor.posToOffset(editor.getCursor("to"));
  return text.slice(from, to) === selected ? pieceWithoutComments(text, from, to) : selected;
}

/** What is selected in `root`, now. The rest can wait, because the page can be drawn anew. */
export function selectedIn(root: HTMLElement): { words: string; pieces: Piece[] } {
  const selection = root.ownerDocument.getSelection();
  if (!selection?.rangeCount || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return { words: "", pieces: [] };
  const range = selection.getRangeAt(0), walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT), pieces: Piece[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || !range.intersectsNode(node)) continue;
    const text = (node.nodeValue ?? "").slice(node === range.startContainer ? range.startOffset : 0, node === range.endContainer ? range.endOffset : undefined);
    if (!text.trim() || hidden(parent)) continue;
    const holders: HTMLElement[] = [];
    for (let holder = parent.closest<HTMLElement>(HOLDER); holder && root.contains(holder); holder = holder.parentElement?.closest<HTMLElement>(HOLDER) ?? null) holders.unshift(holder);
    pieces.push({ text, holders, foreign: parent.closest(FOREIGN) !== null, link: parent.closest("a.internal-link")?.getAttribute("data-href") ?? undefined, ...(parent.closest(NUMBER) && { drawn: true }) });
  }
  const words = selection.toString();
  // The words of a field are selected in the field, and the page does not have them.
  if (!covers(pieces, words)) pieces.push({ text: words, holders: [], foreign: true });
  return { words, pieces };
}

/** Whether these words are pieces and white space, one after the other, and nothing else. A piece can be there that is not in the words. */
function covers(pieces: readonly Piece[], words: string): boolean {
  const all = inked(words);
  let at = 0;
  for (const { text } of pieces) { const piece = inked(text); if (all.startsWith(piece, at)) at += piece.length; }
  return at === all.length;
}

/** Obsidian draws the properties of an embedded note and hides them. A selection across them does not have their words. */
const hidden = (el: HTMLElement): boolean => ("checkVisibility" in el && !el.checkVisibility()) || el.ownerDocument.defaultView?.getComputedStyle(el).userSelect === "none";

/** Every note that these words can come from, or undefined when that is not certain for one of them. */
export async function notesOf(pieces: readonly Piece[], page: string, app: App, texts: Pick<NoteTexts, "read">, isPrivate: (path: string) => boolean): Promise<string[] | undefined> {
  const notes = new Set([page]), read = new Map<string, Array<(text: string) => boolean>>();
  for (const { text, holders, foreign, link, drawn } of pieces) {
    let path = page;
    if (foreign) return undefined;
    for (const holder of holders) {
      const shown = holder.getAttribute(SHOWS_NOTE) ?? linked(app, holder.getAttribute("src") ?? "", path)?.path;
      if (shown === undefined) return undefined;
      notes.add(path = shown);
    }
    if (drawn) continue;
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.extension !== "md") return undefined;
    if (!read.has(path)) try { read.set(path, (await texts.read(file, true)).flatMap(source => [source, source.replace(/%%[^]*?%%|<!--[^]*?-->/g, " ")]).map(source => has(`${source}\n${path}`))); } catch { return undefined; }
    if (!read.get(path)?.some(has => has(text))) return undefined;
    // The brackets of a link are gone on the page, and with them the sign that the words name another note.
    const named = link === undefined ? undefined : linked(app, link, path)?.path;
    if (named !== undefined && isPrivate(named)) notes.add(named);
  }
  return [...notes];
}

function linked(app: App, link: string, from: string): TFile | undefined {
  const [path] = link.split("#"), find = (path: string) => app.metadataCache.getFirstLinkpathDest(path, from);
  if (!path) { const same = app.vault.getAbstractFileByPath(from); return link && same instanceof TFile ? same : undefined; }
  const file = find(path);
  if (file) return file;
  try { return find(decodeURIComponent(path)) ?? undefined; } catch { return undefined; }
}
/** The signs that Markdown is written with. The page can lack them, or have them at another place. */
const MARKS = /[!-/:-@[-`{-~]/g;
/** `&hearts;` in a note is a sign on the page. */
const signsOf = (text: string): string => text.replace(/&#?\w+;/g, name => new DOMParser().parseFromString(name, "text/html").body.textContent ?? name).normalize("NFKC").toLowerCase();
const wordsOf = (text: string): string => signsOf(text).replace(MARKS, " ").replace(/\s+/g, " ").trim();
const solid = (text: string): string => signsOf(text).replace(/\s+/g, "");
/** Without white space. Letter by letter, because a small letter can depend on the next one, and that can be in another piece. */
const inked = (text: string): string => Array.from(text.replace(/\s+/g, ""), sign => sign.toLowerCase()).join("");

/**
 * Whether this note has the text that the page shows. The words and all signs outside ASCII must stand there in their order.
 * A sign that Markdown uses can have moved, so it must stand somewhere. When there is nothing else, those too must be in their order.
 */
function has(source: string): (text: string) => boolean {
  const words = wordsOf(source), signs = new Set(signsOf(source)), whole = source.replace(/^[ \t]*(?:>[ \t]*)+/gm, ""), solids = [whole, whole.replace(/\\(?=[!-/:-@[-`{-~])/g, "")].map(solid);
  // The title of an embed shows "Note > Heading" for "Note#Heading".
  if (signs.has("#")) signs.add(">");
  return text => { const shown = wordsOf(text); return shown ? words.includes(shown) && (signsOf(text).match(MARKS) ?? []).every(sign => signs.has(sign)) : solids.some(source => source.includes(solid(text))); };
}
