import { CHANGED, GONE } from "./went-private";

/** A longer passage is folded behind its beginning. */
const LONG = 280;

export interface Words {
  /** Names the passage while the list stands. */
  key: string;
  /** Why its note is private. Then its words are shown only when the person asks: somebody else can be looking at the screen. */
  secret?: string;
  /** Undefined when the passage is not there. */
  words?: () => string;
}

/** The words of a passage as plain text. `open`: the folds that the person had opened before the list was drawn again. */
export function showWords(parent: HTMLElement, { key, secret, words }: Words, open: ReadonlySet<string | undefined>): void {
  if (secret !== undefined) {
    parent.createDiv({ cls: "qq-warning", text: secret === GONE ? "The note is not there now, so nobody can tell whether it is private. Its words are not shown here." : secret === CHANGED ? "This passage changed just now. Its words are not shown here." : `This note is private: ${secret}. Its words are not shown here.` });
    if (words && secret !== CHANGED) fold(parent, `secret ${key}`, "Show its words", words, open);
  } else if (words) {
    const text = words();
    if (text.length <= LONG) parent.createDiv({ cls: "qq-change-words", text });
    else fold(parent, key, `${text.slice(0, LONG).replace(/[\ud800-\udbff]$/, "").replace(/\s+/g, " ").trimEnd()}…`, () => text, open);
  }
}

/** The names of the folds that are open in this list. */
export const openFolds = (list: HTMLElement): Set<string | undefined> => new Set(Array.from(list.querySelectorAll<HTMLDetailsElement>("details[open]")).map(({ dataset }) => dataset.qqFold));

function fold(parent: HTMLElement, name: string, title: string, words: () => string, open: ReadonlySet<string | undefined>): void {
  const el = parent.createEl("details"), fill = () => { el.querySelector(".qq-change-words")?.remove(); if (el.open) el.createDiv({ cls: "qq-change-words", text: words() }); };
  el.createEl("summary", { text: title });
  el.dataset.qqFold = name;
  el.addEventListener("toggle", fill);
  if (open.has(name)) { el.open = true; fill(); }
}
