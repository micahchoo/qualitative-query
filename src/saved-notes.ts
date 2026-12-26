import { TFile, type App } from "obsidian";
import { sameChoices } from "./manual-selection";
import type { NoteTexts } from "./note-texts";
import { CLOSED } from "./private-notes";
import { parseQuery } from "./query";
import type { Tries, Unsaved } from "./tries";
import type { QuerySpec } from "./types";
import { isBlank, readable, sameWording, type Wording } from "./wording";

/** A read that takes longer counts as one that failed. */
const READ_MS = 2_000;
const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*?)[ \t]*$/;

/** What stands before a fence in a list: more space than a fence can have elsewhere, or the sign of the item. */
const DEEP = /^((?:[ \t]*(?:[-*+]|\d+[.)])[ \t]+)+|[ \t]{4,})(?=[`~]{3})/;
/**
 * The questions that a note asks, each as what stands between its fences. Not those in a comment, in the properties or
 * in the code block of another language: there they are only text.
 */
export function blocksIn(note: string, /** Also a block that stands deep in a list. */ inLists = false): string[] {
  const text = note.replace(/\r\n?/g, "\n"), blocks: string[] = [];
  let fence: { sign: string; deep: number; lines?: string[] } | undefined, /** What ends the comment that this line stands in. */ comment: string | undefined;
  for (const raw of text.slice(CLOSED.exec(text)?.[0].length ?? 0).split("\n")) {
    const quoted = raw.replace(/^(?: {0,3}>[ \t]?)+/, ""), deep = !inLists ? 0 : fence ? Math.min(fence.deep, /^[ \t]*/.exec(quoted)![0].length) : DEEP.exec(quoted)?.[1].length ?? 0, line = quoted.slice(deep), [, sign, language] = FENCE.exec(line) ?? [];
    if (fence) {
      if (sign && !language && sign.startsWith(fence.sign)) { if (fence.lines) blocks.push(fence.lines.join("\n")); fence = undefined; } else fence.lines?.push(line);
      continue;
    }
    if (sign && !(sign.startsWith("`") && language.includes("`"))) { fence = { sign, deep, ...(!comment && /^(?:qualitative-query|qq)$/.test(language) ? { lines: [] } : {}) }; continue; }
    // A comment goes on over other lines only when it begins a line. Inside a line it can stand in the words of a question.
    const opens = comment ? undefined : /^ {0,3}(%%|<!--)/.exec(line)?.[1], end = comment ?? (opens && (opens === "%%" ? "%%" : "-->"));
    if (end) comment = line.slice(opens ? line.indexOf(opens) + opens.length : 0).includes(end) ? undefined : end;
  }
  return blocks;
}

/** What a question asks, for a comparison: its words, rules, limits, context and place. */
const asks = ({ question, criteria, contextPaths, limit, threshold, adjacent, scope }: QuerySpec): string =>
  JSON.stringify([question, criteria.mode, criteria.instructions ?? null, criteria.true ?? null, criteria.false ?? null, contextPaths, limit ?? null, threshold ?? null, adjacent ?? 0, scope ? [scope.folders, scope.tags, scope.periods] : null]);

/** The note that asks a question. `changed`: passages were chosen in the tab later, and the note does not have that. */
export interface Saved { file: TFile; changed: boolean }
interface Known { text: string; asks: Set<string> }

/**
 * Whether words of a tab stand in a note. This is the only place that answers it, and it asks the notes as they are now:
 * a note can be edited, renamed, deleted, brought back or replaced after a save. What cannot be read counts as not saved,
 * because one message too many is better than words that go in silence.
 */
export class SavedNotes {
  /** What the notes of the tab say, by path. Without an entry a note is not there, or could not be read. */
  private readonly known = new Map<string, Known[]>();
  private readonly turns = new Map<string, number>();
  private reads = 0;

  constructor(private readonly app: App, private readonly texts: Pick<NoteTexts, "read">, private readonly folder: () => string, private readonly tries: Tries) {}

  /** A note is being read, so nothing is certain. */
  get reading(): boolean { return this.reads > 0; }

  /** Read these notes again: all of the tab, or one of which Obsidian said that it changed. */
  async look(paths: readonly string[] = this.tries.notes): Promise<void> {
    this.reads++;
    try { await Promise.all(paths.map(path => this.read(path))); } finally { this.reads--; }
  }
  private async read(path: string): Promise<void> {
    const turn = (this.turns.get(path) ?? 0) + 1, file = this.app.vault.getAbstractFileByPath(path);
    this.turns.set(path, turn);
    let texts: string[] | undefined, timer: number | undefined;
    if (file instanceof TFile) try { texts = await Promise.race([this.texts.read(file, true), new Promise<undefined>(resolve => { timer = window.setTimeout(() => resolve(undefined), READ_MS); })]); } catch { /* Not saved, as far as anybody can tell. */ } finally { window.clearTimeout(timer); }
    // A later look began meanwhile, and what it finds is newer.
    if (this.turns.get(path) !== turn) return;
    if (texts) this.known.set(path, texts.map(text => ({ text, asks: this.asked(path, text) }))); else this.known.delete(path);
    this.agree([path]);
  }
  /** Remember the choices of the tab where the note has the same ones. What the note alone changes after that is only newer. */
  agree(paths: readonly string[] = this.tries.notes): void {
    for (const { wording } of paths.length ? this.tries.all : []) {
      const spec = isBlank(wording) ? undefined : readable(wording), mine = spec && this.tries.toSave(wording);
      if (spec && mine) for (const path of paths) if (this.known.get(path)?.every(({ text, asks: asked }) => asked.has(asks(spec)) && sameChoices(text, mine, spec))) this.tries.agreed(path, mine);
    }
  }
  private asked(path: string, text: string): Set<string> {
    return new Set(blocksIn(text).flatMap(block => { try { return [asks(parseQuery(path, text, this.folder(), block))]; } catch { return []; } }));
  }

  /**
   * The note that asks this now. What is typed in it and not written yet must ask it too.
   *
   * Its choices about passages can be others than those of the tab. When only the note changed, it is newer, and nothing
   * is lost. When the tab changed after they agreed, that stands in no note, and `changed` says so.
   */
  holding(wording: Wording, saved?: string): Saved | undefined {
    const spec = isBlank(wording) ? undefined : readable(wording);
    if (!spec) return undefined;
    const question = asks(spec);
    let found: Saved | undefined;
    for (const path of [...this.tries.notes].reverse()) {
      const known = this.known.get(path), file = known?.every(text => text.asks.has(question)) ? this.app.vault.getAbstractFileByPath(path) : undefined;
      if (!(file instanceof TFile)) continue;
      const mine = saved ??= this.tries.toSave(wording);
      if (sameChoices(this.tries.seenIn(path), mine, spec) || known!.every(({ text }) => sameChoices(text, mine, spec))) return { file, changed: false };
      found ??= { file, changed: true };
    }
    return found;
  }

  /** What is in no note, each once. */
  unsaved(): Unsaved {
    const words: Wording[] = [], changed: Unsaved["changed"] = [];
    for (const { wording } of this.tries.all) {
      if (isBlank(wording) || words.some(other => sameWording(other, wording)) || changed.some(other => sameWording(other.wording, wording))) continue;
      const saved = this.holding(wording);
      if (!saved) words.push(wording); else if (saved.changed) changed.push({ wording, path: saved.file.path });
    }
    return { words, changed };
  }
}
